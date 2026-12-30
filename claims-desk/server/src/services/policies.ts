import type { Payer, Policy } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError } from '../errors.js';
import { getPolicyProvider } from '../providers/policy/index.js';
import { checkPolicy, hasBlock } from '../rules/policyChecks.js';
import { fromIsoDate, toIsoDate } from '../rules/dates.js';
import { logAction } from './audit.js';
import { moveClaim } from './claimStatus.js';

export const SearchSchema = z.object({
  type: z.enum(['MOBILE', 'MEMBER_ID']),
  value: z.string().trim().min(1, 'Enter a mobile number or member ID').max(40),
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-31').nullable().optional();
const text = z.string().trim().max(120).nullable().optional().transform((v) => v || null);
const int = z.number().int().min(0).nullable().optional();

export const SavePolicySchema = z.discriminatedUnion('source', [
  // From a search: the server looks the policy up again, so the browser cannot change its details.
  z.object({ source: z.literal('FAKE'), memberId: z.string().trim().min(1) }),
  z.object({ source: z.literal('EKA'), memberId: z.string().trim().min(1) }),
  // Typed in by staff when no policy was found.
  z.object({
    source: z.literal('MANUAL'),
    insurer: z.string().trim().min(1, 'Enter the insurer').max(120),
    tpa: text,
    memberId: text,
    holderName: z.string().trim().min(1, 'Enter the policy holder name').max(120),
    validFrom: isoDate,
    validUntil: isoDate,
    coverLeft: int,
    roomRentLimit: int,
    coPayPercent: z.number().int().min(0).max(100).nullable().optional(),
  }),
]);

export const ConfirmSchema = z.object({ namesConfirmed: z.boolean().optional() });
export const CloseSchema = z.object({ reason: z.string().trim().min(3, 'Say why the claim is closed').max(300) });

export function policyFacts(p: Policy) {
  return {
    holderName: p.holderName,
    validFrom: toIsoDate(p.validFrom),
    validUntil: toIsoDate(p.validUntil),
    coverLeft: p.coverLeft,
    roomRentLimit: p.roomRentLimit,
    inForce: p.inForce,
  };
}

/** If the policy has a TPA, send to the TPA. Otherwise to the insurer. */
export async function findPayer(policy: Policy | null): Promise<Payer | null> {
  const name = policy?.tpa ?? policy?.insurer;
  return name ? prisma.payer.findUnique({ where: { name } }) : null;
}

async function loadClaim(id: string) {
  const claim = await prisma.claim.findUnique({ where: { id }, include: { patient: true, policy: true } });
  if (!claim) throw new AppError(404, 'NOT_FOUND', 'This claim does not exist.');
  return claim;
}

function needPolicyStep(status: string) {
  if (status !== 'POLICY_CHECK') throw new AppError(409, 'WRONG_STEP', 'The policy is already confirmed or the claim is closed.');
}

export async function searchPolicy(claimId: string, input: z.infer<typeof SearchSchema>) {
  const claim = await loadClaim(claimId);
  needPolicyStep(claim.status);
  const results = await getPolicyProvider().search(input);
  await logAction(claimId, `Searched policies by ${input.type === 'MOBILE' ? 'mobile' : 'member ID'}: ${results.length} found`);
  return results;
}

export async function savePolicy(claimId: string, input: z.infer<typeof SavePolicySchema>) {
  const claim = await loadClaim(claimId);
  needPolicyStep(claim.status);

  let data;
  if (input.source !== 'MANUAL') {
    // Look it up again by member ID from the live source, so the browser cannot change any detail.
    const found = (await getPolicyProvider().search({ type: 'MEMBER_ID', value: input.memberId }))
      .find((p) => p.source === input.source && p.memberId?.toUpperCase() === input.memberId.toUpperCase());
    if (!found) throw new AppError(404, 'POLICY_NOT_FOUND', 'That policy was not found. Search again.');
    data = found;
  } else {
    const { source: _s, ...rest } = input;
    data = { ...rest, tpa: rest.tpa ?? null, memberId: rest.memberId ?? null, coverLeft: rest.coverLeft ?? null, roomRentLimit: rest.roomRentLimit ?? null, coPayPercent: rest.coPayPercent ?? null, validFrom: rest.validFrom ?? null, validUntil: rest.validUntil ?? null, inForce: null, productName: null, payerId: null, externalId: null, source: 'MANUAL' as const };
  }

  await prisma.$transaction(async (tx) => {
    const policy = await tx.policy.create({
      data: { ...data, validFrom: fromIsoDate(data.validFrom), validUntil: fromIsoDate(data.validUntil) },
    });
    // A new policy means any earlier "same person" confirmation no longer applies.
    await tx.claim.update({ where: { id: claimId }, data: { policyId: policy.id, nameConfirmed: false } });
    await logAction(claimId, `Chose policy ${data.memberId ?? '(no member ID)'} from ${data.insurer} (${data.source === 'MANUAL' ? 'typed by hand' : data.source === 'EKA' ? 'live search through Eka Care' : 'search'})`, tx);
  });
}

export async function confirmPolicy(claimId: string, input: z.infer<typeof ConfirmSchema>) {
  const claim = await loadClaim(claimId);
  needPolicyStep(claim.status);
  if (!claim.policy) throw new AppError(409, 'NO_POLICY', 'Choose or enter a policy first.');

  const nameConfirmed = claim.nameConfirmed || input.namesConfirmed === true;
  const checks = checkPolicy(policyFacts(claim.policy), { patientName: claim.patient.name, expectedCost: claim.expectedCost, roomRentPerDay: claim.roomRentPerDay, nameConfirmed });
  if (hasBlock(checks)) {
    const first = checks.find((c) => c.level === 'BLOCK')!;
    throw new AppError(409, 'CHECKS_BLOCK', first.message);
  }

  await prisma.$transaction(async (tx) => {
    await moveClaim(claim, 'PA_PREPARING', tx, { nameConfirmed, policyConfirmedAt: new Date() });
    if (nameConfirmed && !claim.nameConfirmed) await logAction(claimId, 'Confirmed the policy holder is the same person as the patient', tx);
    const warnings = checks.filter((c) => c.level === 'WARNING').length;
    await logAction(claimId, `Confirmed the policy${warnings ? ` with ${warnings} warning(s)` : ''}`, tx);
  });
}

export async function closeClaim(claimId: string, input: z.infer<typeof CloseSchema>) {
  const claim = await loadClaim(claimId);
  await prisma.$transaction(async (tx) => {
    await moveClaim(claim, 'CLOSED', tx, { closeReason: input.reason });
    await logAction(claimId, `Closed the claim: ${input.reason}`, tx);
  });
}
