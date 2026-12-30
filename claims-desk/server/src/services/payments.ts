import { Prisma, type Payment } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError } from '../errors.js';
import { todayIso } from '../rules/dates.js';
import { checkMoney, moneySummary, PAYMENT_DUE_DAYS, type Deduction } from '../rules/money.js';
import { logAction } from './audit.js';
import { moveClaim } from './claimStatus.js';

const rupees = z.number().int().min(0).max(100_000_000);
const DeductionSchema = z.object({
  reason: z.string().trim().min(3, 'Say what each deduction is for').max(200),
  amount: rupees.min(1, 'A deduction must be more than ₹0'),
  action: z.enum(['PATIENT', 'WRITE_OFF', 'DISPUTE']),
});
export const PaymentSchema = z.object({
  amount: rupees,
  paidOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the payment date').refine((d) => d <= todayIso(), 'The payment date cannot be in the future'),
  utr: z.string().trim().max(60).nullable().default(null).transform((v) => v || null),
  deductions: z.array(DeductionSchema).max(30).default([]),
  note: z.string().trim().max(500).nullable().default(null).transform((v) => v || null),
}).refine((p) => p.amount > 0 || p.deductions.length > 0, { message: 'Enter the amount paid, or a deduction', path: ['amount'] });
export const WriteOffSchema = z.object({ reason: z.string().trim().min(3, 'Say why the rest is written off').max(200) });

const fmt = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const facts = (ps: Payment[]) => ps.map((p) => ({ amount: p.amount, deductions: p.deductions as unknown as Deduction[] }));
const OPEN = ['FINAL_SENT', 'PAID_SHORT'];

async function loadForMoney(claimId: string) {
  const c = await prisma.claim.findUnique({ where: { id: claimId }, include: { payments: true } });
  if (!c) throw new AppError(404, 'NOT_FOUND', 'This claim does not exist.');
  if (!OPEN.includes(c.status)) throw new AppError(409, 'WRONG_STEP', c.status === 'SETTLED' ? 'This claim is already settled.' : 'Send the final claim first.');
  if (c.claimedAmount === null) throw new AppError(409, 'NO_CLAIM_AMOUNT', 'The claimed amount is not known.');
  return c as typeof c & { claimedAmount: number };
}

/** Record money from the insurer. Fixed sums decide if the claim is settled or money is still missing. */
export async function recordPayment(claimId: string, input: z.infer<typeof PaymentSchema>) {
  const c = await loadForMoney(claimId);
  if (input.utr && c.payments.some((p) => p.utr === input.utr)) throw new AppError(409, 'DUPLICATE_PAYMENT', `A payment with UTR ${input.utr} is already recorded on this claim.`);
  try {
    return await prisma.$transaction(async (tx) => {
      const p = await tx.payment.create({ data: { claimId, amount: input.amount, paidOn: new Date(`${input.paidOn}T00:00:00Z`), utr: input.utr, deductions: input.deductions, note: input.note } });
      const m = moneySummary(c.claimedAmount, facts([...c.payments, p]));
      const next = m.missing > 0 ? 'PAID_SHORT' : 'SETTLED';
      if (next !== c.status) await moveClaim(c, next, tx);
      const ded = input.deductions.length ? `, ${input.deductions.length} deduction(s) of ${fmt(input.deductions.reduce((a, d) => a + d.amount, 0))}` : '';
      await logAction(claimId, `Recorded a payment of ${fmt(input.amount)}${input.utr ? ` (UTR ${input.utr})` : ''}${ded}. ${next === 'SETTLED' ? 'Claim settled.' : `${fmt(m.missing)} still missing.`}`, tx);
      return p;
    });
  } catch (err) {
    // Two clicks at once with the same UTR: the unique index stops the second one.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new AppError(409, 'DUPLICATE_PAYMENT', `A payment with UTR ${input.utr} is already recorded on this claim.`);
    throw err;
  }
}

/** Staff accept that the missing money will not come. Saved as a write-off, so the sums stay true. */
export async function writeOffRest(claimId: string, input: z.infer<typeof WriteOffSchema>) {
  const c = await loadForMoney(claimId);
  if (c.status !== 'PAID_SHORT') throw new AppError(409, 'WRONG_STEP', 'Nothing is missing on this claim.');
  const m = moneySummary(c.claimedAmount, facts(c.payments));
  return prisma.$transaction(async (tx) => {
    const p = await tx.payment.create({ data: { claimId, amount: 0, paidOn: new Date(`${todayIso()}T00:00:00Z`), deductions: [{ reason: input.reason, amount: m.missing, action: 'WRITE_OFF' }] } });
    await moveClaim(c, 'SETTLED', tx);
    await logAction(claimId, `Wrote off the missing ${fmt(m.missing)}: ${input.reason}. Claim settled.`, tx);
    return p;
  });
}

/** Money facts for the claim page. */
export function moneyFor(claim: { status: string; claimedAmount: number | null; payments: Payment[] }) {
  if (claim.claimedAmount === null || !['FINAL_SENT', 'PAID_SHORT', 'SETTLED'].includes(claim.status)) return null;
  const summary = moneySummary(claim.claimedAmount, facts(claim.payments));
  return { summary, checks: claim.payments.length ? checkMoney(summary) : [] };
}

const daysSince = (d: Date) => Math.floor((Date.now() - d.getTime()) / 86_400_000);

/** Every claim with money missing: paid short, or no payment long after the final claim. */
export async function missingMoney() {
  const claims = await prisma.claim.findMany({
    where: { status: { in: ['FINAL_SENT', 'PAID_SHORT'] } },
    include: { patient: true, policy: true, payments: true, messages: { where: { kind: 'FINAL_CLAIM', sentAt: { not: null } }, orderBy: { sentAt: 'desc' }, take: 1 } },
  });
  const rows = claims.flatMap((c) => {
    const sentAt = c.messages[0]?.sentAt ?? null;
    const waiting = sentAt ? daysSince(sentAt) : 0;
    const m = moneySummary(c.claimedAmount ?? 0, facts(c.payments));
    const overdue = c.status === 'FINAL_SENT' && waiting >= PAYMENT_DUE_DAYS;
    if (c.status !== 'PAID_SHORT' && !overdue) return [];
    return [{
      claimId: c.id, patientName: c.patient.name, insurer: c.policy?.tpa ?? c.policy?.insurer ?? null, insurerRef: c.insurerRef,
      reason: c.status === 'PAID_SHORT' ? ('PAID_SHORT' as const) : ('OVERDUE' as const),
      claimed: m.claimed, paid: m.paid, disputed: m.disputed, missing: m.missing, daysWaiting: waiting, finalSentAt: sentAt,
    }];
  }).sort((a, b) => b.missing - a.missing);
  const waitingCount = claims.filter((c) => c.status === 'FINAL_SENT').length;
  return { rows, totalMissing: rows.reduce((a, r) => a + r.missing, 0), dueDays: PAYMENT_DUE_DAYS, waitingCount };
}
