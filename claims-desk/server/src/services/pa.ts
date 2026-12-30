import type { Document, Patient, Policy, Claim, ClaimStatus, MessageKind, Payer, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { AppError } from '../errors.js';
import { getAiProvider } from '../providers/ai/index.js';
import { getEmailProvider } from '../providers/email/index.js';
import { PaEmailSchema, type Fields, type PaFacts } from '../providers/ai/schema.js';
import { toIsoDate } from '../rules/dates.js';
import { checkPolicy, hasBlock } from '../rules/policyChecks.js';
import { checkPapers, checkPayerAddress, PAPER_LABEL, type PaperFacts } from '../rules/paperChecks.js';
import { checkFinal } from '../rules/finalChecks.js';
import { logAction } from './audit.js';
import { moveClaim } from './claimStatus.js';
import { findPayer, policyFacts } from './policies.js';

type FullClaim = Claim & { patient: Patient; policy: Policy | null; documents: Document[] };

const confirmedOf = (docs: Document[], type: Document['type']) =>
  docs.filter((d) => d.type === type && d.status === 'CONFIRMED').map((d) => d.confirmed as Fields);

/** Facts for the PA form and email, built only from confirmed details. Never from raw AI answers. */
export function buildPaFacts(c: FullClaim): PaFacts {
  const [note] = confirmedOf(c.documents, 'DOCTOR_NOTE');
  const [photoId] = confirmedOf(c.documents, 'PHOTO_ID');
  const tests = confirmedOf(c.documents, 'TEST_REPORT').map((t) => ({ name: t.testName, date: t.testDate }));
  const attached = c.documents.filter((d) => d.status === 'CONFIRMED').map((d) => PAPER_LABEL[d.type]);
  return {
    patientName: c.patient.name,
    age: c.patient.age ?? photoId?.age ?? null,
    insurer: c.policy?.insurer ?? null,
    tpa: c.policy?.tpa ?? null,
    memberId: c.policy?.memberId ?? null,
    policyValidUntil: toIsoDate(c.policy?.validUntil),
    doctorName: note?.doctorName ?? c.doctorName,
    illness: note?.illness ?? null,
    illnessSince: note?.illnessSince ?? null,
    treatment: note?.treatment ?? c.treatment,
    tests,
    roomType: c.roomType,
    roomRentPerDay: c.roomRentPerDay,
    expectedDays: c.expectedDays,
    expectedCost: c.expectedCost,
    attachedPapers: [...new Set(attached)],
  };
}

export const paperFacts = (c: { documents: Document[] }): PaperFacts[] =>
  c.documents.map((d) => ({ type: d.type, status: d.status, confirmed: d.confirmed as Fields | null, unclearFields: d.unclearFields, nameConfirmed: d.nameConfirmed }));

/** Every check before a PA request: the policy checks plus the paper checks. */
export function allPaChecks(c: FullClaim, payer: Payer | null) {
  const policy = c.policy
    ? checkPolicy(policyFacts(c.policy), { patientName: c.patient.name, expectedCost: c.expectedCost, roomRentPerDay: c.roomRentPerDay, nameConfirmed: c.nameConfirmed })
    : [];
  const papers = checkPapers(paperFacts(c), c.patient.name);
  return [...policy, ...papers, checkPayerAddress(payer, c.policy?.tpa ?? c.policy?.insurer ?? null)];
}

export async function loadFull(id: string) {
  const c = await prisma.claim.findUnique({ where: { id }, include: { patient: true, policy: true, documents: { orderBy: { createdAt: 'asc' } } } });
  if (!c) throw new AppError(404, 'NOT_FOUND', 'This claim does not exist.');
  return c;
}

export async function draftPa(claimId: string) {
  const c = await loadFull(claimId);
  if (c.status !== 'PA_PREPARING' && c.status !== 'PA_READY') {
    throw new AppError(409, 'WRONG_STEP', c.status === 'PA_SENT' ? 'The PA request was already sent.' : 'Confirm the policy and papers first.');
  }
  const payer = await findPayer(c.policy);
  const checks = allPaChecks(c, payer);
  if (hasBlock(checks)) throw new AppError(409, 'CHECKS_BLOCK', `Fix this first: ${checks.find((x) => x.level === 'BLOCK')!.message}`);

  const facts = buildPaFacts(c);
  const ai = getAiProvider();
  let email = null;
  for (let attempt = 1; attempt <= 2 && !email; attempt++) {
    try {
      const parsed = PaEmailSchema.safeParse(await ai.writePaEmail(facts));
      if (parsed.success) email = parsed.data;
    } catch (err) {
      console.error('AI email writing failed:', (err as Error)?.message);
    }
  }
  if (!email) throw new AppError(502, 'AI_FAILED', 'The AI could not write the email. Please try again.');

  return prisma.$transaction(async (tx) => {
    await tx.message.updateMany({ where: { claimId, status: 'DRAFT' }, data: { status: 'OUT_OF_DATE' } });
    const msg = await tx.message.create({
      data: { claimId, kind: 'PA_REQUEST', toAddress: payer!.address, subject: email.subject, body: email.body, missing: email.missing, status: 'DRAFT' },
    });
    if (c.status === 'PA_PREPARING') await moveClaim(c, 'PA_READY', tx);
    await logAction(claimId, `AI wrote the PA email draft${email.missing.length ? ` (${email.missing.length} fact(s) missing)` : ''}`, tx);
    return msg;
  });
}

/** Which claim statuses each kind of email is sent from, and where sending moves the claim. */
const SEND_FROM: Record<MessageKind, ClaimStatus[]> = { PA_REQUEST: ['PA_READY'], QUERY_ANSWER: ['PA_QUERY'], ENHANCEMENT: ['PA_APPROVED', 'FINAL_PREPARING'], FINAL_CLAIM: ['FINAL_READY'] };
const SEND_TO: Record<MessageKind, ClaimStatus> = { PA_REQUEST: 'PA_SENT', QUERY_ANSWER: 'PA_SENT', ENHANCEMENT: 'PA_SENT', FINAL_CLAIM: 'FINAL_SENT' };
const KIND_LABEL: Record<MessageKind, string> = { PA_REQUEST: 'PA email', QUERY_ANSWER: "answer to the insurer's question", ENHANCEMENT: 'request for a higher amount', FINAL_CLAIM: 'final claim' };

/** Data saved on the claim when an email is sent. */
function onSend(msg: { kind: MessageKind; requestedAmount: number | null }): Prisma.ClaimUpdateManyMutationInput {
  if (msg.requestedAmount === null) return {};
  if (msg.kind === 'ENHANCEMENT') return { expectedCost: msg.requestedAmount }; // the new amount becomes the expected cost
  if (msg.kind === 'FINAL_CLAIM') return { claimedAmount: msg.requestedAmount }; // the bill total claimed
  return {};
}

export const EditMessageSchema = z.object({
  subject: z.string().trim().min(3, 'Enter a subject').max(200),
  body: z.string().trim().min(10, 'The email is too short').max(5000),
});

async function loadDraft(id: string) {
  const msg = await prisma.message.findUnique({ where: { id }, include: { claim: true } });
  if (!msg) throw new AppError(404, 'NOT_FOUND', 'This message does not exist.');
  return msg;
}

export async function editMessage(id: string, input: z.infer<typeof EditMessageSchema>) {
  const msg = await loadDraft(id);
  if (msg.status !== 'DRAFT' || !SEND_FROM[msg.kind].includes(msg.claim.status)) throw new AppError(409, 'NOT_DRAFT', 'Only the current draft can be edited.');
  return prisma.$transaction(async (tx) => {
    const saved = await tx.message.update({ where: { id }, data: input });
    await logAction(msg.claimId, `Edited the ${KIND_LABEL[msg.kind]}`, tx);
    return saved;
  });
}

export const SendSchema = z.object({ idempotencyKey: z.string().trim().min(8, 'Missing idempotency key').max(100) });

/**
 * Staff approve and send. One key, one message: a second click with the same key gets the first result.
 * The draft is claimed with a conditional update, so two clicks at the same moment cannot both send.
 */
export async function sendMessage(id: string, idempotencyKey: string) {
  try {
    return await sendOnce(id, idempotencyKey);
  } catch (err) {
    // Two clicks at once with the same key: whichever step the second click fails at
    // (draft already sent, or the unique key taken), give it the first click's result.
    const again = await prisma.message.findUnique({ where: { idempotencyKey } });
    if (again?.id === id) return { message: again, replayed: true };
    throw err;
  }
}

async function sendOnce(id: string, idempotencyKey: string) {
  const replay = await prisma.message.findUnique({ where: { idempotencyKey } });
  if (replay) {
    if (replay.id !== id) throw new AppError(409, 'KEY_USED', 'This send key was already used for another message.');
    return { message: replay, replayed: true };
  }

  const msg = await loadDraft(id);
  if (msg.status !== 'DRAFT') throw new AppError(409, 'ALREADY_SENT', msg.status === 'OUT_OF_DATE' ? 'This draft is out of date. Write the PA email again.' : 'This PA request was already sent.');
  if (!SEND_FROM[msg.kind].includes(msg.claim.status)) throw new AppError(409, 'WRONG_STEP', 'The claim is not ready to send this email.');
  const c = await loadFull(msg.claimId);
  const payer = await findPayer(c.policy);
  if (!payer?.address) throw new AppError(409, 'NO_ADDRESS', 'No address is saved for the TPA or insurer.');
  if (msg.kind === 'PA_REQUEST' && hasBlock(allPaChecks(c, payer))) throw new AppError(409, 'CHECKS_BLOCK', 'Something changed. Refresh the page and check the claim again.');
  if (msg.kind !== 'PA_REQUEST' && c.documents.some((d) => d.status !== 'CONFIRMED')) throw new AppError(409, 'CHECKS_BLOCK', 'Check and confirm the new papers first.');
  if (msg.kind === 'FINAL_CLAIM' && hasBlock(checkFinal(paperFacts(c), { patientName: c.patient.name, approvedAmount: c.approvedAmount }))) {
    throw new AppError(409, 'CHECKS_BLOCK', 'Something changed. Refresh the page and check the final claim again.');
  }
  const label = KIND_LABEL[msg.kind];
  const testNote = config.EMAIL_MODE === 'fake' ? ' (test only: no email was sent)' : '';

  const byWebsite = payer.sendBy === 'WEBSITE';
  const sent = await prisma.$transaction(async (tx) => {
    const { count } = await tx.message.updateMany({
      where: { id, status: 'DRAFT' },
      data: { status: byWebsite ? 'SUBMITTED' : 'SENT', idempotencyKey, sentAt: new Date(), toAddress: payer.address },
    });
    if (count === 0) throw new AppError(409, 'ALREADY_SENT', 'This PA request was already sent.');
    await moveClaim(msg.claim, SEND_TO[msg.kind], tx, onSend(msg));
    const what = msg.kind === 'PA_REQUEST' ? 'PA request' : label;
    await logAction(msg.claimId, byWebsite ? `Marked the ${what} as submitted on ${payer.name}'s website` : `Approved and sent the ${label} to ${payer.address}${testNote}`, tx);
    return tx.message.findUniqueOrThrow({ where: { id } });
  });
  if (!byWebsite) await getEmailProvider().send({ to: payer.address, subject: sent.subject, body: sent.body, idempotencyKey });
  return { message: sent, replayed: false };
}
