import { addDays, todayIso } from '../../rules/dates.js';
import { emptyFields, type Fields, type FinalClaimFacts, type FollowUpFacts, type PaFacts, type ReadResult } from './schema.js';
import type { AiProvider, PaperFile } from './types.js';

/** Fixed test answers that match Neha Kapoor's fake policy. No network, no key. */
function answerFor(type: string): ReadResult {
  const t = todayIso();
  const f = (x: Partial<Fields>): Fields => ({ ...emptyFields(), patientName: 'Neha Kapoor', ...x });
  switch (type) {
    case 'POLICY_CARD':
      return { type, fields: f({ insurer: 'Sample Health B', tpa: 'Sample TPA', memberId: 'B-77302', validUntil: addDays(t, 185) }), unclearFields: [] };
    case 'PHOTO_ID':
      return { type, fields: f({ age: 34 }), unclearFields: [] };
    case 'DOCTOR_NOTE':
      return { type, fields: f({ age: 34, doctorName: 'Dr. Rao', illness: 'Acute appendicitis', illnessSince: addDays(t, -9), treatment: 'Laparoscopic appendectomy' }), unclearFields: [] };
    case 'TEST_REPORT':
      return { type, fields: f({ testName: 'Ultrasound abdomen', testDate: addDays(t, -2) }), unclearFields: [] };
    case 'FINAL_BILL':
      return { type, fields: f({ admissionDate: addDays(t, -3), dischargeDate: t, billNo: 'SH/2026/4471', billTotal: 92500 }), unclearFields: [] };
    case 'DISCHARGE_SUMMARY':
      return { type, fields: f({ age: 34, doctorName: 'Dr. Rao', illness: 'Acute appendicitis', treatment: 'Laparoscopic appendectomy', admissionDate: addDays(t, -3), dischargeDate: t }), unclearFields: [] };
    default:
      return { type: 'OTHER', fields: f({}), unclearFields: [] };
  }
}

export class FakeAiProvider implements AiProvider {
  async readDocument(file: PaperFile): Promise<unknown> {
    const name = (file.fileName ?? '').toLowerCase();
    // Test hooks: "fail" in the name gives a broken answer every time, "blur" makes one field unclear.
    if (name.includes('fail')) return { type: 'POLICY_CARD', fields: { patientName: 42 } };
    const answer = answerFor(file.typeHint ?? 'OTHER');
    if (name.includes('blur')) answer.unclearFields = ['illnessSince'];
    return answer;
  }

  /** Fixed test answers: "query" or "question" gives a question, "denied" or "reject" a denial, anything else an approval. */
  async readReply(input: { file?: PaperFile; text?: string }): Promise<unknown> {
    const hint = `${input.text ?? ''} ${input.file?.fileName ?? ''}`.toLowerCase();
    if (hint.includes('fail')) return { decision: 'MAYBE' };
    const base = { referenceNo: 'PA-SAMPLE-1001', patientName: 'Neha Kapoor', memberId: 'B-77302', approvedAmount: null, questions: [], denialReason: null };
    if (/query|question/.test(hint)) return { ...base, decision: 'QUERY', questions: ['Please send the earlier consultation papers for this illness.', 'Please confirm when the pain first started.'] };
    if (/denied|deny|reject/.test(hint)) return { ...base, decision: 'DENIED', denialReason: 'Illness is not covered in the first 30 days of the policy.' };
    return { ...base, decision: 'APPROVED', approvedAmount: 80000 };
  }

  /** A fixed template that uses only the facts given. Missing facts are listed, never invented. */
  async writePaEmail(f: PaFacts): Promise<unknown> {
    const rs = (n: number | null) => (n === null ? null : `Rs ${n.toLocaleString('en-IN')}`);
    const important: [string, unknown][] = [
      ['Member ID', f.memberId], ['Illness', f.illness], ['Treatment', f.treatment], ['Doctor', f.doctorName], ['Expected cost', f.expectedCost],
    ];
    const missing = important.filter(([, v]) => v === null || v === undefined).map(([k]) => k);
    const line = (label: string, v: string | number | null) => (v === null ? null : `${label}: ${v}`);
    const lines = [
      line('Patient', `${f.patientName}${f.age !== null ? `, ${f.age} years` : ''}`),
      line('Insurer', f.insurer), line('TPA', f.tpa), line('Member ID', f.memberId),
      line('Illness', f.illness ? `${f.illness}${f.illnessSince ? ` (since ${f.illnessSince})` : ''}` : null),
      line('Planned treatment', f.treatment), line('Treating doctor', f.doctorName),
      line('Room', f.roomType ? `${f.roomType}${f.roomRentPerDay !== null ? `, ${rs(f.roomRentPerDay)} a day` : ''}` : null),
      line('Expected stay', f.expectedDays !== null ? `${f.expectedDays} days` : null),
      line('Expected cost', rs(f.expectedCost)),
    ].filter(Boolean);
    const body = [
      'Dear Sir or Madam,',
      '',
      `We request cashless pre-authorisation for the patient below.`,
      '',
      ...lines,
      '',
      f.attachedPapers.length ? `Attached: ${f.attachedPapers.join(', ')}.` : null,
      'Please let us know if you need anything else.',
      '',
      'Regards,',
      'Insurance Desk',
    ].filter((l) => l !== null).join('\n');
    return { subject: `Cashless PA request: ${f.patientName}${f.memberId ? `, ${f.memberId}` : ''}`, body, missing };
  }

  async writeFollowUp(f: FollowUpFacts): Promise<unknown> {
    const rs = (n: number | null) => (n === null ? null : `Rs ${n.toLocaleString('en-IN')}`);
    const who = `${f.patientName}${f.memberId ? `, ${f.memberId}` : ''}`;
    const ref = f.insurerRef ? ` (ref ${f.insurerRef})` : '';
    const middle = f.kind === 'QUERY_ANSWER'
      ? ['Thank you for your questions. Our answers are below.', '', ...f.answers.flatMap((a, i) => [`${i + 1}. ${a.question}`, `   ${a.answer}`])]
      : [
          `Cashless was approved for ${rs(f.approvedAmount) ?? 'an amount'}. We request that the approved amount be raised to ${rs(f.newExpectedCost)}.`,
          '',
          `Reason: ${f.reason}`,
          f.extraDays ? `Extra stay: ${f.extraDays} day${f.extraDays > 1 ? 's' : ''}` : null,
        ];
    const body = [
      'Dear Sir or Madam,', '',
      `Patient: ${who}${ref}`, '',
      ...middle, '',
      f.attachedPapers.length ? `Attached: ${f.attachedPapers.join(', ')}.` : null,
      'Please let us know if you need anything else.', '',
      'Regards,', 'Insurance Desk',
    ].filter((l) => l !== null).join('\n');
    const subject = f.kind === 'QUERY_ANSWER' ? `Reply to query${ref}: ${who}` : `Request for higher approved amount${ref}: ${who}`;
    return { subject, body, missing: f.insurerRef ? [] : ['Insurer reference number'] };
  }

  async writeFinalClaim(f: FinalClaimFacts): Promise<unknown> {
    const rs = (n: number | null) => (n === null ? null : `Rs ${n.toLocaleString('en-IN')}`);
    const ref = f.insurerRef ? ` (PA ref ${f.insurerRef})` : '';
    const line = (label: string, v: string | null) => (v === null ? null : `${label}: ${v}`);
    const facts = [
      line('Patient', `${f.patientName}${f.memberId ? `, ${f.memberId}` : ''}`),
      line('Admitted', f.admissionDate), line('Discharged', f.dischargeDate),
      line('Final diagnosis', f.diagnosis), line('Procedure', f.procedure), line('Treating doctor', f.doctorName),
      line('Bill number', f.billNo), line('Final bill total', rs(f.billTotal)), line('Approved at pre-authorisation', rs(f.approvedAmount)),
    ].filter(Boolean);
    const body = [
      'Dear Sir or Madam,', '',
      `The patient below has been discharged. We request settlement of the final bill under the approved pre-authorisation${ref}.`, '',
      ...facts, '',
      f.attachedPapers.length ? `Attached: ${f.attachedPapers.join(', ')}.` : null,
      'Please let us know if you need anything else.', '',
      'Regards,', 'Insurance Desk',
    ].filter((l) => l !== null).join('\n');
    const missing = [['Bill total', f.billTotal], ['Discharge date', f.dischargeDate], ['PA reference', f.insurerRef]].filter(([, v]) => v === null).map(([k]) => k as string);
    return { subject: `Final claim${ref}: ${f.patientName}${f.memberId ? `, ${f.memberId}` : ''}`, body, missing };
  }
}
