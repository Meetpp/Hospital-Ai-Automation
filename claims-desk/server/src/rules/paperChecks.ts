import type { DocumentType } from '@prisma/client';
import { namesMatch } from './names.js';
import type { CheckResult } from './types.js';
import type { FieldKey, Fields } from '../providers/ai/schema.js';

export const NEEDED_PAPERS: DocumentType[] = ['POLICY_CARD', 'PHOTO_ID', 'DOCTOR_NOTE', 'TEST_REPORT'];

export const PAPER_LABEL: Record<DocumentType, string> = {
  POLICY_CARD: 'policy card',
  PHOTO_ID: 'photo ID',
  DOCTOR_NOTE: "doctor's note",
  TEST_REPORT: 'test report',
  FINAL_BILL: 'final bill',
  DISCHARGE_SUMMARY: 'discharge summary',
  OTHER: 'other paper',
};

/** Fields that must be clear on each paper. An unclear one here stops the claim. */
export const REQUIRED_FIELDS: Record<DocumentType, FieldKey[]> = {
  POLICY_CARD: ['patientName', 'insurer', 'memberId'],
  PHOTO_ID: ['patientName'],
  DOCTOR_NOTE: ['patientName', 'doctorName', 'illness', 'illnessSince', 'treatment'],
  TEST_REPORT: ['patientName', 'testName', 'testDate'],
  FINAL_BILL: ['patientName', 'dischargeDate', 'billTotal'],
  DISCHARGE_SUMMARY: ['patientName', 'illness', 'admissionDate', 'dischargeDate'],
  OTHER: [],
};

export const FIELD_LABEL: Record<FieldKey, string> = {
  patientName: 'Patient name', age: 'Age', insurer: 'Insurer', tpa: 'TPA', memberId: 'Member ID', validUntil: 'Valid until',
  doctorName: 'Doctor', illness: 'Illness', illnessSince: 'Illness since', treatment: 'Treatment', testName: 'Test', testDate: 'Test date',
  admissionDate: 'Admitted on', dischargeDate: 'Discharged on', billNo: 'Bill number', billTotal: 'Bill total',
};

export interface PaperFacts {
  type: DocumentType;
  status: string;
  confirmed: Fields | null;
  unclearFields: string[];
  nameConfirmed: boolean;
}

const list = (xs: string[]) => xs.join(', ');

/** Fixed rules, no AI. Every BLOCK must be fixed by staff before the PA request is ready. */
export function checkPapers(papers: PaperFacts[], patientName: string): CheckResult[] {
  const results: CheckResult[] = [];
  const confirmed = papers.filter((p) => p.status === 'CONFIRMED' && p.confirmed);

  // 1. The four needed papers are confirmed
  const missing = NEEDED_PAPERS.filter((t) => !confirmed.some((p) => p.type === t)).map((t) => PAPER_LABEL[t]);
  results.push(
    missing.length
      ? { code: 'PAPERS_CONFIRMED', level: 'BLOCK', message: `Still to upload and confirm: ${list(missing)}.` }
      : { code: 'PAPERS_CONFIRMED', level: 'OK', message: 'Policy card, photo ID, doctor\'s note and test report are confirmed.' },
  );

  // 2. No confirmed paper has an unclear required field
  const unclear = confirmed.flatMap((p) =>
    p.unclearFields.filter((f) => REQUIRED_FIELDS[p.type].includes(f as FieldKey)).map((f) => `${FIELD_LABEL[f as FieldKey]} on the ${PAPER_LABEL[p.type]}`),
  );
  results.push(
    unclear.length
      ? { code: 'UNCLEAR_FIELDS', level: 'BLOCK', message: `Hard to read, check against the paper: ${list(unclear)}.` }
      : { code: 'UNCLEAR_FIELDS', level: 'OK', message: 'No needed detail is unclear.' },
  );

  // 3. The name matches on every paper
  const wrongName = confirmed
    .filter((p) => !p.nameConfirmed && !namesMatch(p.confirmed?.patientName, patientName))
    .map((p) => `${PAPER_LABEL[p.type]} says "${p.confirmed?.patientName ?? 'no name'}"`);
  results.push(
    wrongName.length
      ? { code: 'NAME_ON_PAPERS', level: 'BLOCK', message: `Name differs from "${patientName}": ${list(wrongName)}. Correct it, or confirm it is the same person.` }
      : { code: 'NAME_ON_PAPERS', level: confirmed.length ? 'OK' : 'BLOCK', message: confirmed.length ? 'The name matches on every confirmed paper.' : 'No paper is confirmed yet.' },
  );

  return results;
}

export function checkPayerAddress(payer: { name: string; address: string | null } | null, wanted: string | null): CheckResult {
  if (payer?.address) return { code: 'PAYER_ADDRESS', level: 'OK', message: `Address saved for ${payer.name}.` };
  return { code: 'PAYER_ADDRESS', level: 'BLOCK', message: `No address saved for ${wanted ?? 'the TPA or insurer'}. Add it before sending.` };
}
