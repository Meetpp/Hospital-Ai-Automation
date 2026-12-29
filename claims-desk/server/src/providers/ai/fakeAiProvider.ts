import { addDays, todayIso } from '../../rules/dates.js';
import { emptyFields, type Fields, type PaFacts, type ReadResult } from './schema.js';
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
}
