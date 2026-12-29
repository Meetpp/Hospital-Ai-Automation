import { describe, it, expect, afterAll, afterEach, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { setAiProviderForTests } from '../src/providers/ai';
import { claimReadyForPapers, FILES, resetClaims } from './helpers';

const app = createApp();
beforeEach(resetClaims);
afterEach(() => setAiProviderForTests(null));
afterAll(() => prisma.$disconnect());

type Check = { code: string; level: string; message: string };
const upload = (id: string, type: string, name = 'paper.jpg') =>
  request(app).post(`/api/claims/${id}/documents`).field('type', type).attach('file', FILES.jpg, name);
const confirm = (docId: string, body: object) => request(app).patch(`/api/documents/${docId}/confirm`).send(body);
const claimOf = async (id: string) => (await request(app).get(`/api/claims/${id}`)).body.claim;
const check = (claim: { paperChecks: Check[] }, code: string) => claim.paperChecks.find((c) => c.code === code)!;

/** Upload a paper and confirm exactly what the AI read. */
async function uploadAndConfirm(id: string, type: string, name?: string, extra: object = {}) {
  const doc = (await upload(id, type, name)).body.document;
  return confirm(doc.id, { fields: doc.extracted.fields, ...extra });
}

describe('Step 5: fake AI reading, correction and confirmation', () => {
  it('the AI reads a paper on upload; staff then see it as "needs check" with the AI answer', async () => {
    const id = await claimReadyForPapers(app);
    const res = await upload(id, 'POLICY_CARD');
    expect(res.status).toBe(201);
    expect(res.body.document).toMatchObject({ status: 'NEEDS_CHECK', type: 'POLICY_CARD', unclearFields: [] });
    expect(res.body.document.extracted.fields).toMatchObject({ patientName: 'Neha Kapoor', memberId: 'B-77302', insurer: 'Sample Health B', doctorName: null });
    const history = (await claimOf(id)).history.map((h: { action: string }) => h.action);
    expect(history).toContain('AI read the policy card');
  });

  it('an unclear field stops the claim until staff fix it', async () => {
    const id = await claimReadyForPapers(app);
    await uploadAndConfirm(id, 'POLICY_CARD');
    await uploadAndConfirm(id, 'PHOTO_ID');
    await uploadAndConfirm(id, 'TEST_REPORT');
    const note = (await upload(id, 'DOCTOR_NOTE', 'note-blur.jpg')).body.document;
    expect(note.unclearFields).toEqual(['illnessSince']);

    // Confirming without touching the unclear field keeps it unclear, and the claim is stopped.
    await confirm(note.id, { fields: note.extracted.fields });
    let claim = await claimOf(id);
    expect(check(claim, 'PAPERS_CONFIRMED').level).toBe('OK');
    expect(check(claim, 'UNCLEAR_FIELDS')).toMatchObject({ level: 'BLOCK' });
    expect(check(claim, 'UNCLEAR_FIELDS').message).toContain("Illness since on the doctor's note");

    // Staff tick that they checked it against the paper: the stop is gone.
    await confirm(note.id, { fields: note.extracted.fields, checkedFields: ['illnessSince'] });
    claim = await claimOf(id);
    expect(check(claim, 'UNCLEAR_FIELDS').level).toBe('OK');
    expect(claim.paperChecks.every((c: Check) => c.level === 'OK')).toBe(true);
  });

  it('correcting an unclear field also clears it, and the AI answer is kept apart from the staff answer', async () => {
    const id = await claimReadyForPapers(app);
    const note = (await upload(id, 'DOCTOR_NOTE', 'blur.jpg')).body.document;
    const res = await confirm(note.id, { fields: { ...note.extracted.fields, illnessSince: '2026-12-01', doctorName: 'Dr. S. Rao' } });
    expect(res.body.document.unclearFields).toEqual([]);
    const saved = await prisma.document.findUniqueOrThrow({ where: { id: note.id } });
    expect((saved.extracted as { fields: { doctorName: string } }).fields.doctorName).toBe('Dr. Rao');
    expect((saved.confirmed as { doctorName: string }).doctorName).toBe('Dr. S. Rao');
    const history = (await claimOf(id)).history.map((h: { action: string }) => h.action);
    expect(history).toContain("Confirmed the doctor's note (2 corrections)");
  });

  it('missing papers stop the claim and are named', async () => {
    const id = await claimReadyForPapers(app);
    await uploadAndConfirm(id, 'POLICY_CARD');
    await upload(id, 'PHOTO_ID'); // uploaded but not confirmed
    const c = check(await claimOf(id), 'PAPERS_CONFIRMED');
    expect(c.level).toBe('BLOCK');
    expect(c.message).toBe("Still to upload and confirm: photo ID, doctor's note, test report.");
  });

  it('a different name on a paper stops the claim until corrected or confirmed', async () => {
    const id = await claimReadyForPapers(app);
    const doc = (await upload(id, 'PHOTO_ID')).body.document;
    await confirm(doc.id, { fields: { ...doc.extracted.fields, patientName: 'Neha Sharma' } });
    expect(check(await claimOf(id), 'NAME_ON_PAPERS')).toMatchObject({ level: 'BLOCK' });
    await confirm(doc.id, { fields: { ...doc.extracted.fields, patientName: 'Neha Sharma' }, nameConfirmed: true });
    expect(check(await claimOf(id), 'NAME_ON_PAPERS').level).toBe('OK');
  });

  it('a bad AI answer is retried once, then the paper is FAILED and staff type the details', async () => {
    let calls = 0;
    setAiProviderForTests({ writePaEmail: async () => ({}), readDocument: async () => { calls++; return { nonsense: true }; } });
    const id = await claimReadyForPapers(app);
    const doc = (await upload(id, 'PHOTO_ID')).body.document;
    expect(calls).toBe(2);
    expect(doc).toMatchObject({ status: 'FAILED', extracted: null, readError: 'The AI answer was not in the expected format.' });
    const res = await confirm(doc.id, { fields: { patientName: 'Neha Kapoor', age: 34 } });
    expect(res.body.document).toMatchObject({ status: 'CONFIRMED', confirmed: { patientName: 'Neha Kapoor', age: 34, memberId: null } });
  });

  it('a good answer on the second try is used', async () => {
    let calls = 0;
    const good = { type: 'PHOTO_ID', fields: { patientName: 'Neha Kapoor', age: 34, insurer: null, tpa: null, memberId: null, validUntil: null, doctorName: null, illness: null, illnessSince: null, treatment: null, testName: null, testDate: null }, unclearFields: [] };
    setAiProviderForTests({ writePaEmail: async () => ({}), readDocument: async () => (++calls === 1 ? Promise.reject(new Error('timeout')) : good) });
    const id = await claimReadyForPapers(app);
    const doc = (await upload(id, 'PHOTO_ID')).body.document;
    expect(calls).toBe(2);
    expect(doc.status).toBe('NEEDS_CHECK');
  });

  it('the fake AI "fail" file name gives FAILED', async () => {
    const id = await claimReadyForPapers(app);
    expect((await upload(id, 'POLICY_CARD', 'fail.jpg')).body.document.status).toBe('FAILED');
  });

  it('refuses a bad date or an unknown field from staff', async () => {
    const id = await claimReadyForPapers(app);
    const doc = (await upload(id, 'TEST_REPORT')).body.document;
    expect((await confirm(doc.id, { fields: { testDate: '12/03/2026' } })).status).toBe(400);
    expect((await confirm(doc.id, { fields: { hack: 'x' } })).status).toBe(400);
  });

  it('changing a confirmed paper after PA_READY moves the claim back', async () => {
    const id = await claimReadyForPapers(app);
    const doc = (await upload(id, 'PHOTO_ID')).body.document;
    await confirm(doc.id, { fields: doc.extracted.fields });
    await prisma.claim.update({ where: { id }, data: { status: 'PA_READY' } });
    await confirm(doc.id, { fields: { ...doc.extracted.fields, age: 35 } });
    expect((await claimOf(id)).status).toBe('PA_PREPARING');
  });

  it('PA address check: Sample TPA has an address', async () => {
    const id = await claimReadyForPapers(app);
    expect(check(await claimOf(id), 'PAYER_ADDRESS').level).toBe('OK');
  });
});
