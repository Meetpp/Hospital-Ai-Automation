import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError } from '../errors.js';
import { getAiProvider } from '../providers/ai/index.js';
import { PaEmailSchema, type FollowUpFacts, type ReplyResult } from '../providers/ai/schema.js';
import { checkEnhancement, checkQueryAnswers } from '../rules/followUpChecks.js';
import { checkPayerAddress, PAPER_LABEL } from '../rules/paperChecks.js';
import { hasBlock } from '../rules/policyChecks.js';
import type { CheckResult } from '../rules/types.js';
import { logAction } from './audit.js';
import { loadFull } from './pa.js';
import { findPayer } from './policies.js';

const QueryAnswerSchema = z.object({
  kind: z.literal('QUERY_ANSWER'),
  answers: z.array(z.string().trim().max(1000, 'Keep each answer under 1000 characters')).max(20),
});
const EnhancementSchema = z.object({
  kind: z.literal('ENHANCEMENT'),
  newExpectedCost: z.number({ message: 'Enter the new expected cost' }).int().min(1).max(100_000_000),
  extraDays: z.number().int().min(1).max(90).nullable().default(null),
  reason: z.string().trim().min(10, 'Say why more money is needed').max(1000),
});
export const FollowUpSchema = z.discriminatedUnion('kind', [QueryAnswerSchema, EnhancementSchema]);
export type FollowUpInput = z.infer<typeof FollowUpSchema>;

const NEEDS: Record<FollowUpInput['kind'], string[]> = { QUERY_ANSWER: ['PA_QUERY'], ENHANCEMENT: ['PA_APPROVED', 'FINAL_PREPARING'] };
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** The insurer's question being answered: the newest confirmed QUERY reply. */
async function openQuery(claimId: string) {
  const reply = await prisma.insurerReply.findFirst({ where: { claimId, status: 'CONFIRMED', decision: 'QUERY' }, orderBy: { createdAt: 'desc' } });
  if (!reply) throw new AppError(409, 'NO_QUERY', 'There is no question from the insurer to answer.');
  return { reply, questions: (reply.confirmed as Pick<ReplyResult, 'questions'> | null)?.questions ?? [] };
}

/** Staff give the answers (or the new amount and reason); the AI writes the email; staff check it before it is sent. */
export async function draftFollowUp(claimId: string, input: FollowUpInput) {
  const c = await loadFull(claimId);
  if (!NEEDS[input.kind].includes(c.status)) {
    throw new AppError(409, 'WRONG_STEP', input.kind === 'QUERY_ANSWER' ? 'The insurer has not asked a question on this claim.' : 'You can ask for more only after cashless is approved.');
  }
  if (c.documents.some((d) => d.status !== 'CONFIRMED')) throw new AppError(409, 'CHECKS_BLOCK', 'Check and confirm the new papers first.');
  const payer = await findPayer(c.policy);
  const checks: CheckResult[] = [checkPayerAddress(payer, c.policy?.tpa ?? c.policy?.insurer ?? null)];

  let replyId: string | null = null;
  let answers: FollowUpFacts['answers'] = [];
  if (input.kind === 'QUERY_ANSWER') {
    const q = await openQuery(claimId);
    replyId = q.reply.id;
    checks.push(checkQueryAnswers(q.questions, input.answers));
    answers = q.questions.map((question, i) => ({ question, answer: input.answers[i] ?? '' }));
  } else {
    checks.push(...checkEnhancement({ approvedAmount: c.approvedAmount, newExpectedCost: input.newExpectedCost, coverLeft: c.policy?.coverLeft ?? null }));
  }
  if (hasBlock(checks)) throw new AppError(409, 'CHECKS_BLOCK', checks.find((x) => x.level === 'BLOCK')!.message);

  // Attach only papers confirmed since the last email went out: the insurer already has the rest.
  const lastSent = await prisma.message.findFirst({ where: { claimId, sentAt: { not: null } }, orderBy: { sentAt: 'desc' } });
  const newPapers = c.documents.filter((d) => d.status === 'CONFIRMED' && (!lastSent?.sentAt || d.createdAt > lastSent.sentAt));

  const facts: FollowUpFacts = {
    kind: input.kind,
    patientName: c.patient.name,
    memberId: c.policy?.memberId ?? null,
    insurer: c.policy?.insurer ?? null,
    tpa: c.policy?.tpa ?? null,
    insurerRef: c.insurerRef,
    treatment: c.treatment,
    answers,
    approvedAmount: c.approvedAmount,
    newExpectedCost: input.kind === 'ENHANCEMENT' ? input.newExpectedCost : null,
    extraDays: input.kind === 'ENHANCEMENT' ? input.extraDays : null,
    reason: input.kind === 'ENHANCEMENT' ? input.reason : null,
    attachedPapers: [...new Set(newPapers.map((d) => PAPER_LABEL[d.type]))],
  };

  const ai = getAiProvider();
  let email = null;
  for (let attempt = 1; attempt <= 2 && !email; attempt++) {
    try {
      const parsed = PaEmailSchema.safeParse(await ai.writeFollowUp(facts));
      if (parsed.success) email = parsed.data;
    } catch (err) {
      console.error('AI follow-up writing failed:', (err as Error)?.message);
    }
  }
  if (!email) throw new AppError(502, 'AI_FAILED', 'The AI could not write the email. Please try again.');

  return prisma.$transaction(async (tx) => {
    await tx.message.updateMany({ where: { claimId, status: 'DRAFT' }, data: { status: 'OUT_OF_DATE' } });
    const msg = await tx.message.create({
      data: {
        claimId, kind: input.kind, toAddress: payer!.address, subject: email.subject, body: email.body, missing: email.missing, status: 'DRAFT',
        replyId, requestedAmount: input.kind === 'ENHANCEMENT' ? input.newExpectedCost : null,
      },
    });
    await logAction(claimId, input.kind === 'QUERY_ANSWER'
      ? "AI wrote the answer to the insurer's question"
      : `AI wrote the request for a higher amount (${rupees(input.newExpectedCost)})`, tx);
    return msg;
  });
}
