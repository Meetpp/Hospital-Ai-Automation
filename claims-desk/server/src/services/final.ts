import type { Fields } from '../providers/ai/schema.js';
import { prisma } from '../db.js';
import { AppError } from '../errors.js';
import { getAiProvider } from '../providers/ai/index.js';
import { PaEmailSchema, type FinalClaimFacts } from '../providers/ai/schema.js';
import { checkFinal } from '../rules/finalChecks.js';
import { checkPayerAddress, PAPER_LABEL } from '../rules/paperChecks.js';
import { hasBlock } from '../rules/policyChecks.js';
import { logAction } from './audit.js';
import { moveClaim } from './claimStatus.js';
import { loadFull, paperFacts } from './pa.js';
import { findPayer } from './policies.js';

type FullClaim = Awaited<ReturnType<typeof loadFull>>;

/** The patient is going home: staff start the final claim. */
export async function startFinal(claimId: string) {
  const c = await loadFull(claimId);
  if (c.status !== 'PA_APPROVED') throw new AppError(409, 'WRONG_STEP', 'Start the final claim after cashless is approved.');
  await prisma.$transaction(async (tx) => {
    await moveClaim(c, 'FINAL_PREPARING', tx);
    await logAction(claimId, 'Started the final claim: the patient is going home', tx);
  });
}

/** Every check before the final claim. */
export async function finalChecks(c: FullClaim) {
  const payer = await findPayer(c.policy);
  return {
    payer,
    checks: [
      ...checkFinal(paperFacts(c), { patientName: c.patient.name, approvedAmount: c.approvedAmount }),
      checkPayerAddress(payer, c.policy?.tpa ?? c.policy?.insurer ?? null),
    ],
  };
}

const latestConfirmed = (c: FullClaim, type: 'FINAL_BILL' | 'DISCHARGE_SUMMARY') =>
  ([...c.documents].reverse().find((d) => d.type === type && d.status === 'CONFIRMED')?.confirmed as Fields | undefined) ?? null;

/** Facts for the final claim, built only from confirmed details. */
export async function buildFinalFacts(c: FullClaim): Promise<FinalClaimFacts> {
  const bill = latestConfirmed(c, 'FINAL_BILL');
  const summary = latestConfirmed(c, 'DISCHARGE_SUMMARY');
  // Attach the final papers, plus any paper confirmed since the last email: the insurer already has the rest.
  const lastSent = await prisma.message.findFirst({ where: { claimId: c.id, sentAt: { not: null } }, orderBy: { sentAt: 'desc' } });
  const attached = c.documents.filter((d) => d.status === 'CONFIRMED'
    && (d.type === 'FINAL_BILL' || d.type === 'DISCHARGE_SUMMARY' || !lastSent?.sentAt || d.createdAt > lastSent.sentAt));
  return {
    patientName: c.patient.name,
    memberId: c.policy?.memberId ?? null,
    insurer: c.policy?.insurer ?? null,
    tpa: c.policy?.tpa ?? null,
    insurerRef: c.insurerRef,
    approvedAmount: c.approvedAmount,
    admissionDate: summary?.admissionDate ?? bill?.admissionDate ?? null,
    dischargeDate: summary?.dischargeDate ?? bill?.dischargeDate ?? null,
    diagnosis: summary?.illness ?? null,
    procedure: summary?.treatment ?? null,
    doctorName: summary?.doctorName ?? c.doctorName,
    billNo: bill?.billNo ?? null,
    billTotal: bill?.billTotal ?? null,
    attachedPapers: [...new Set(attached.map((d) => PAPER_LABEL[d.type]))],
  };
}

/** The AI writes the final claim email from confirmed facts; staff check and send it. */
export async function draftFinal(claimId: string) {
  const c = await loadFull(claimId);
  if (c.status !== 'FINAL_PREPARING' && c.status !== 'FINAL_READY') throw new AppError(409, 'WRONG_STEP', 'Start the final claim first.');
  if (c.documents.some((d) => d.status !== 'CONFIRMED')) throw new AppError(409, 'CHECKS_BLOCK', 'Check and confirm every paper first.');
  const { payer, checks } = await finalChecks(c);
  if (hasBlock(checks)) throw new AppError(409, 'CHECKS_BLOCK', `Fix this first: ${checks.find((x) => x.level === 'BLOCK')!.message}`);

  const facts = await buildFinalFacts(c);
  const ai = getAiProvider();
  let email = null;
  for (let attempt = 1; attempt <= 2 && !email; attempt++) {
    try {
      const parsed = PaEmailSchema.safeParse(await ai.writeFinalClaim(facts));
      if (parsed.success) email = parsed.data;
    } catch (err) {
      console.error('AI final claim writing failed:', (err as Error)?.message);
    }
  }
  if (!email) throw new AppError(502, 'AI_FAILED', 'The AI could not write the email. Please try again.');

  return prisma.$transaction(async (tx) => {
    await tx.message.updateMany({ where: { claimId, status: 'DRAFT' }, data: { status: 'OUT_OF_DATE' } });
    const msg = await tx.message.create({
      data: { claimId, kind: 'FINAL_CLAIM', toAddress: payer!.address, subject: email.subject, body: email.body, missing: email.missing, status: 'DRAFT', requestedAmount: facts.billTotal },
    });
    if (c.status === 'FINAL_PREPARING') await moveClaim(c, 'FINAL_READY', tx);
    await logAction(claimId, `AI wrote the final claim email${email.missing.length ? ` (${email.missing.length} fact(s) missing)` : ''}`, tx);
    return msg;
  });
}
