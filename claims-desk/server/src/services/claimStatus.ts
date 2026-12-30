import type { Claim, ClaimStatus, Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../db.js';
import { AppError } from '../errors.js';

type Db = PrismaClient | Prisma.TransactionClient;

/** Every allowed status change. Anything else is refused. */
const ALLOWED: Record<ClaimStatus, ClaimStatus[]> = {
  POLICY_CHECK: ['PA_PREPARING', 'CLOSED'],
  PA_PREPARING: ['PA_READY'],
  PA_READY: ['PA_SENT', 'PA_PREPARING'], // back to preparing if a confirmed paper changes
  PA_SENT: ['PA_APPROVED', 'PA_QUERY', 'PA_DENIED'], // staff confirm the insurer's reply
  PA_QUERY: ['PA_SENT'], // answer sent
  PA_APPROVED: ['PA_SENT', 'FINAL_PREPARING'], // higher amount requested, or the patient is going home
  PA_DENIED: ['CLOSED'],
  FINAL_PREPARING: ['FINAL_READY', 'PA_SENT'], // final claim drafted, or a higher amount requested at discharge
  FINAL_READY: ['FINAL_SENT', 'FINAL_PREPARING'], // back to preparing if a confirmed paper changes
  FINAL_SENT: ['SETTLED', 'PAID_SHORT'], // staff record the payment
  PAID_SHORT: ['SETTLED'], // the rest paid, or written off
  SETTLED: [],
  CLOSED: [],
};

export const canMove = (from: ClaimStatus, to: ClaimStatus) => ALLOWED[from].includes(to);

/**
 * The only way a claim changes status. The update only succeeds if the claim is still
 * in the status we read, so two clicks at once cannot both move it.
 */
export async function moveClaim(claim: Pick<Claim, 'id' | 'status'>, nextStatus: ClaimStatus, db: Db = prisma, data: Prisma.ClaimUpdateManyMutationInput = {}) {
  if (!canMove(claim.status, nextStatus)) {
    throw new AppError(409, 'WRONG_STEP', `This claim is at "${claim.status}" and cannot move to "${nextStatus}".`);
  }
  const { count } = await db.claim.updateMany({ where: { id: claim.id, status: claim.status }, data: { ...data, status: nextStatus } });
  if (count === 0) throw new AppError(409, 'CHANGED', 'Someone else changed this claim. Please refresh the page.');
}
