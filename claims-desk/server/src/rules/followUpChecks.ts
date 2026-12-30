import type { CheckResult } from './types.js';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** Every question the insurer asked has an answer from staff. */
export function checkQueryAnswers(questions: string[], answers: string[]): CheckResult {
  if (questions.length === 0) return { code: 'ANSWERS', level: 'BLOCK', message: 'No questions were saved from the insurer’s reply.' };
  const open = questions.map((_, i) => i + 1).filter((n) => !answers[n - 1]?.trim());
  if (open.length) {
    return { code: 'ANSWERS', level: 'BLOCK', message: `Answer question${open.length > 1 ? 's' : ''} ${open.join(', ')} first.` };
  }
  return { code: 'ANSWERS', level: 'OK', message: `All ${questions.length} question${questions.length > 1 ? 's have' : ' has'} an answer.` };
}

/** A request for a higher amount asks for more than was approved, and within the cover left. */
export function checkEnhancement(f: { approvedAmount: number | null; newExpectedCost: number; coverLeft: number | null }): CheckResult[] {
  const out: CheckResult[] = [];
  if (f.approvedAmount !== null && f.newExpectedCost <= f.approvedAmount) {
    out.push({ code: 'NEW_AMOUNT', level: 'BLOCK', message: `The new amount ${rupees(f.newExpectedCost)} must be more than the approved ${rupees(f.approvedAmount)}.` });
  } else {
    out.push({ code: 'NEW_AMOUNT', level: 'OK', message: f.approvedAmount !== null ? `Asking for ${rupees(f.newExpectedCost - f.approvedAmount)} more than approved.` : `Asking for ${rupees(f.newExpectedCost)}.` });
  }
  if (f.coverLeft !== null && f.newExpectedCost > f.coverLeft) {
    out.push({ code: 'COVER_LEFT', level: 'WARNING', message: `${rupees(f.newExpectedCost)} is more than the cover left (${rupees(f.coverLeft)}). The insurer may not approve all of it.` });
  }
  return out;
}
