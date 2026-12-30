import type { ClaimStatus } from '@prisma/client';
import { AppError } from '../errors.js';
import { checkPolicy } from '../rules/policyChecks.js';
import { toIsoDate } from '../rules/dates.js';
import { findPayer, policyFacts } from './policies.js';
import { publicDocument } from './documents.js';
import { publicReply } from './replies.js';
import { buildFinalFacts } from './final.js';
import { moneyFor } from './payments.js';
import { checkFinal } from '../rules/finalChecks.js';
import { checkReply } from '../rules/replyChecks.js';
import type { ReplyResult } from '../providers/ai/schema.js';
import { checkPapers, checkPayerAddress } from '../rules/paperChecks.js';
import { buildPaFacts, paperFacts } from './pa.js';
import { config } from '../config.js';
import type { Fields } from '../providers/ai/schema.js';
import { z } from 'zod';
import { prisma } from '../db.js';
import { logAction } from './audit.js';

const rupees = z.number({ error: 'Enter a number' }).int('Use whole rupees').min(0, 'Cannot be negative');
const optionalText = z.string().trim().max(200).optional().transform((v) => (v ? v : null));

export const NewClaimSchema = z.object({
  patientName: z.string().trim().min(1, 'Enter the patient name').max(120),
  age: z.number().int('Use whole years').min(0).max(120).nullable().optional(),
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, 'Enter a 10-digit Indian mobile number'),
  doctorName: optionalText,
  treatment: optionalText,
  roomType: optionalText,
  roomRentPerDay: rupees.nullable().optional(),
  expectedDays: z.number().int().min(1, 'At least 1 day').max(365).nullable().optional(),
  expectedCost: rupees.nullable().optional(),
});
export type NewClaim = z.infer<typeof NewClaimSchema>;

/** What staff should do next, in simple words. */
export const NEXT_STEP: Record<ClaimStatus, string> = {
  POLICY_CHECK: 'Find and check the policy',
  PA_PREPARING: 'Upload and confirm the papers',
  PA_READY: 'Check and send the PA request',
  PA_SENT: "Wait for the insurer's reply, then add it",
  PA_APPROVED: 'Cashless approved: admit the patient',
  PA_QUERY: "Answer the insurer's question",
  PA_DENIED: 'Cashless denied: tell the patient, then close',
  FINAL_PREPARING: 'Upload and confirm the final bill and discharge summary',
  FINAL_READY: 'Check and send the final claim',
  FINAL_SENT: 'Wait for the insurer to pay, then record the payment',
  PAID_SHORT: 'Money is missing: ask the insurer, or write it off',
  SETTLED: 'Nothing: claim is settled',
  CLOSED: 'Nothing: claim is closed',
};

export async function createClaim(input: NewClaim) {
  return prisma.$transaction(async (tx) => {
    const patient = await tx.patient.create({
      data: { name: input.patientName, age: input.age ?? null, mobile: input.mobile },
    });
    const claim = await tx.claim.create({
      data: {
        patientId: patient.id,
        doctorName: input.doctorName,
        treatment: input.treatment,
        roomType: input.roomType,
        roomRentPerDay: input.roomRentPerDay ?? null,
        expectedDays: input.expectedDays ?? null,
        expectedCost: input.expectedCost ?? null,
      },
      include: { patient: true },
    });
    await logAction(claim.id, 'Created the claim', tx);
    return claim;
  });
}

export async function listClaims() {
  const claims = await prisma.claim.findMany({
    orderBy: { createdAt: 'desc' },
    include: { patient: true, policy: true },
  });
  return claims.map((c) => ({
    id: c.id,
    patientName: c.patient.name,
    mobile: c.patient.mobile,
    insurer: c.policy?.insurer ?? null,
    treatment: c.treatment,
    status: c.status,
    nextStep: NEXT_STEP[c.status],
    createdAt: c.createdAt,
  }));
}

export async function getClaim(id: string) {
  const claim = await prisma.claim.findUnique({
    where: { id },
    include: {
      patient: true,
      policy: true,
      documents: { orderBy: { createdAt: 'asc' } },
      messages: { orderBy: { createdAt: 'desc' } },
      replies: { orderBy: { createdAt: 'asc' } },
      payments: { orderBy: { createdAt: 'asc' } },
      auditLogs: { orderBy: { createdAt: 'desc' } },
    },
  });
  if (!claim) throw new AppError(404, 'NOT_FOUND', 'This claim does not exist.');

  const policy = claim.policy ? { ...claim.policy, validFrom: toIsoDate(claim.policy.validFrom), validUntil: toIsoDate(claim.policy.validUntil) } : null;
  const checks = claim.policy
    ? checkPolicy(policyFacts(claim.policy), { patientName: claim.patient.name, expectedCost: claim.expectedCost, roomRentPerDay: claim.roomRentPerDay, nameConfirmed: claim.nameConfirmed })
    : [];
  const payer = await findPayer(claim.policy);
  const paperChecksInput = paperFacts(claim);
  const paperChecks = [
    ...checkPapers(paperChecksInput, claim.patient.name),
    checkPayerAddress(payer, claim.policy?.tpa ?? claim.policy?.insurer ?? null),
  ];
  const paFacts = buildPaFacts(claim);
  // Checks on the AI's reading of the newest unconfirmed reply, to guide staff. The server checks again on confirm.
  const pending = [...claim.replies].reverse().find((r) => r.status === 'NEEDS_CHECK' || r.status === 'FAILED');
  const ai = (pending?.extracted as ReplyResult | null) ?? null;
  const replyChecks = pending
    ? checkReply(
        { decision: ai?.decision ?? null, approvedAmount: ai?.approvedAmount ?? null, patientName: ai?.patientName ?? null, memberId: ai?.memberId ?? null, questions: ai?.questions ?? [], denialReason: ai?.denialReason ?? null, matchConfirmed: false },
        { patientName: claim.patient.name, memberId: claim.policy?.memberId ?? null, expectedCost: claim.expectedCost },
      )
    : [];
  // B3: once the final claim is started, the final checks and facts guide staff. The server checks again on draft and send.
  const isFinal = claim.status.startsWith('FINAL_');
  const finalChecks = isFinal
    ? [...checkFinal(paperChecksInput, { patientName: claim.patient.name, approvedAmount: claim.approvedAmount }), checkPayerAddress(payer, claim.policy?.tpa ?? claim.policy?.insurer ?? null)]
    : [];
  const finalFacts = isFinal ? await buildFinalFacts(claim) : null;
  const { auditLogs, documents, replies, ...rest } = claim;
  return { ...rest, money: moneyFor(claim), finalChecks, finalFacts, replies: replies.map(publicReply), replyChecks, documents: documents.map(publicDocument), policy, payer, checks, paperChecks, paFacts, emailTestMode: config.EMAIL_MODE === 'fake', history: auditLogs, nextStep: NEXT_STEP[claim.status] };
}
