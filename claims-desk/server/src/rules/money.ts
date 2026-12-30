import type { CheckResult } from './types.js';

export type DeductionAction = 'PATIENT' | 'WRITE_OFF' | 'DISPUTE';
export interface Deduction { reason: string; amount: number; action: DeductionAction }
export interface PaymentFacts { amount: number; deductions: Deduction[] }

export interface MoneySummary {
  claimed: number;
  paid: number;
  /** Deductions the hospital collects from the patient (co-pay, items the policy does not pay for). */
  patientDue: number;
  /** Deductions the hospital accepts as lost. */
  writtenOff: number;
  /** Deductions the hospital does not accept: still owed by the insurer. */
  disputed: number;
  /** Claimed money that is neither paid nor explained. Disputed money counts as missing. */
  missing: number;
}

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Fixed sums, no AI: where every claimed rupee went. */
export function moneySummary(claimed: number, payments: PaymentFacts[]): MoneySummary {
  const all = payments.flatMap((p) => p.deductions);
  const by = (a: DeductionAction) => sum(all.filter((d) => d.action === a).map((d) => d.amount));
  const paid = sum(payments.map((p) => p.amount));
  const patientDue = by('PATIENT');
  const writtenOff = by('WRITE_OFF');
  return { claimed, paid, patientDue, writtenOff, disputed: by('DISPUTE'), missing: Math.max(0, claimed - paid - patientDue - writtenOff) };
}

export function checkMoney(m: MoneySummary): CheckResult[] {
  const out: CheckResult[] = [];
  const accounted = m.paid + m.patientDue + m.writtenOff;
  if (accounted > m.claimed) {
    out.push({ code: 'MONEY_OVER', level: 'WARNING', message: `Paid and deducted together (${rupees(accounted)}) is more than the claim (${rupees(m.claimed)}). Check the amounts against the settlement letter.` });
  }
  if (m.missing > 0) {
    out.push({
      code: 'MONEY_MISSING', level: 'WARNING',
      message: `${rupees(m.missing)} is missing${m.disputed ? `, including ${rupees(m.disputed)} you dispute` : ''}. Ask the insurer for it, or accept the rest as written off.`,
    });
  } else {
    out.push({ code: 'MONEY_MISSING', level: 'OK', message: 'Every rupee claimed is paid or explained.' });
  }
  if (m.patientDue > 0) out.push({ code: 'PATIENT_DUE', level: 'WARNING', message: `Collect ${rupees(m.patientDue)} from the patient for the deductions.` });
  return out;
}

/** Days after the final claim before a missing payment is followed up. A hospital setting, not a rule from the insurer. */
export const PAYMENT_DUE_DAYS = 30;
