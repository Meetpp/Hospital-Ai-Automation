import type { Fields } from '../providers/ai/schema.js';
import { namesMatch } from './names.js';
import { FIELD_LABEL, PAPER_LABEL, REQUIRED_FIELDS, type PaperFacts } from './paperChecks.js';
import type { CheckResult } from './types.js';

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;
/** 2026-12-27 → 27 Dec 2026 */
const day = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const FINAL_TYPES = ['FINAL_BILL', 'DISCHARGE_SUMMARY'] as const;

/** Fixed rules, no AI, before the final claim: the final bill and discharge summary agree with each other and the claim. */
export function checkFinal(papers: PaperFacts[], claim: { patientName: string; approvedAmount: number | null }): CheckResult[] {
  const out: CheckResult[] = [];
  const latest = (t: (typeof FINAL_TYPES)[number]) => [...papers].reverse().find((p) => p.type === t && p.status === 'CONFIRMED' && p.confirmed);
  const bill = latest('FINAL_BILL');
  const summary = latest('DISCHARGE_SUMMARY');

  // 1. Both papers are confirmed
  const missing = FINAL_TYPES.filter((t) => !latest(t)).map((t) => PAPER_LABEL[t]);
  if (missing.length) {
    out.push({ code: 'FINAL_PAPERS', level: 'BLOCK', message: `Still to upload and confirm: ${missing.join(', ')}.` });
    return out;
  }
  out.push({ code: 'FINAL_PAPERS', level: 'OK', message: 'Final bill and discharge summary are confirmed.' });
  const b = bill!.confirmed as Fields;
  const s = summary!.confirmed as Fields;

  // 2. No needed detail is unclear
  const unclear = [bill!, summary!].flatMap((p) =>
    p.unclearFields.filter((f) => REQUIRED_FIELDS[p.type].includes(f as keyof Fields)).map((f) => `${FIELD_LABEL[f as keyof Fields]} on the ${PAPER_LABEL[p.type]}`));
  out.push(unclear.length
    ? { code: 'UNCLEAR_FIELDS', level: 'BLOCK', message: `Hard to read, check against the paper: ${unclear.join(', ')}.` }
    : { code: 'UNCLEAR_FIELDS', level: 'OK', message: 'No needed detail is unclear.' });

  // 3. Both papers are about this patient
  const wrong = [bill!, summary!].filter((p) => !p.nameConfirmed && !namesMatch((p.confirmed as Fields).patientName, claim.patientName));
  out.push(wrong.length
    ? { code: 'NAME_ON_PAPERS', level: 'BLOCK', message: `The name on the ${wrong.map((p) => PAPER_LABEL[p.type]).join(' and ')} does not match ${claim.patientName}. Check it is the same person.` }
    : { code: 'NAME_ON_PAPERS', level: 'OK', message: `Both papers are for ${claim.patientName}.` });

  // 4. Stay dates make sense and the two papers agree (ISO dates compare as text)
  if (!s.admissionDate || !s.dischargeDate) {
    out.push({ code: 'STAY_DATES', level: 'BLOCK', message: 'Enter the admission and discharge dates from the discharge summary.' });
  } else if (s.dischargeDate < s.admissionDate) {
    out.push({ code: 'STAY_DATES', level: 'BLOCK', message: `The discharge date (${day(s.dischargeDate)}) is before the admission date (${day(s.admissionDate)}). Check the discharge summary.` });
  } else if ((b.admissionDate && b.admissionDate !== s.admissionDate) || (b.dischargeDate && b.dischargeDate !== s.dischargeDate)) {
    out.push({ code: 'STAY_DATES', level: 'WARNING', message: 'The dates on the final bill and the discharge summary are different. The insurer may ask about this.' });
  } else {
    out.push({ code: 'STAY_DATES', level: 'OK', message: `Admitted ${day(s.admissionDate)}, discharged ${day(s.dischargeDate)}.` });
  }

  // 5. The bill total is known, and compared with what was approved
  if (b.billTotal === null) {
    out.push({ code: 'BILL_TOTAL', level: 'BLOCK', message: 'Enter the total from the final bill.' });
  } else if (claim.approvedAmount !== null && b.billTotal > claim.approvedAmount) {
    out.push({ code: 'BILL_TOTAL', level: 'WARNING', message: `The bill ${rupees(b.billTotal)} is ${rupees(b.billTotal - claim.approvedAmount)} more than the approved ${rupees(claim.approvedAmount)}. Ask for more first, or collect the difference from the patient.` });
  } else {
    out.push({ code: 'BILL_TOTAL', level: 'OK', message: `Bill total ${rupees(b.billTotal)}${claim.approvedAmount !== null ? `, within the approved ${rupees(claim.approvedAmount)}` : ''}.` });
  }
  return out;
}
