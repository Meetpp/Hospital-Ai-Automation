import { describe, it, expect, afterAll, afterEach, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { setAiProviderForTests } from '../src/providers/ai';
import { claimWithReply, FILES, resetClaims } from './helpers';

const app = createApp();
beforeEach(() => resetClaims());
afterEach(() => setAiProviderForTests(null));
afterAll(() => prisma.$disconnect());

type Check = { code: string; level: string; message: string };
const start = (id: string) => request(app).post(`/api/claims/${id}/final/start`);
const draft = (id: string) => request(app).post(`/api/claims/${id}/final/draft`);
const send = (msgId: string, key: string) => request(app).post(`/api/messages/${msgId}/send`).set('Idempotency-Key', key);
const check = (claim: { finalChecks: Check[] }, code: string) => claim.finalChecks.find((c) => c.code === code);

/** Upload a final paper and confirm what the AI read, with optional corrections. */
async function finalPaper(id: string, type: 'FINAL_BILL' | 'DISCHARGE_SUMMARY', changes: Record<string, unknown> = {}, nameConfirmed = false) {
  const doc = (await request(app).post(`/api/claims/${id}/documents`).field('type', type).attach('file', FILES.jpg, 'final.jpg')).body.document;
  const res = await request(app).patch(`/api/documents/${doc.id}/confirm`).send({ fields: { ...doc.extracted.fields, ...changes }, nameConfirmed });
  expect(res.status).toBe(200);
  return (await request(app).get(`/api/claims/${id}`)).body.claim;
}

describe('B3: final claim', () => {
  it('approved, then the final bill and discharge summary are checked, and the final claim is sent', async () => {
    const id = await claimWithReply(app, 'APPROVED');
    const started = await start(id);
    expect(started.body.claim).toMatchObject({ status: 'FINAL_PREPARING', nextStep: 'Upload and confirm the final bill and discharge summary' });
    expect(check(started.body.claim, 'FINAL_PAPERS')).toMatchObject({ level: 'BLOCK', message: 'Still to upload and confirm: final bill, discharge summary.' });
    expect((await draft(id)).status).toBe(409);

    await finalPaper(id, 'FINAL_BILL');
    const claim = await finalPaper(id, 'DISCHARGE_SUMMARY');
    expect(claim.finalChecks.filter((c: Check) => c.level === 'BLOCK')).toEqual([]);
    // The bill (₹92,500) is more than the approved ₹80,000: a warning, not a stop.
    expect(check(claim, 'BILL_TOTAL')).toMatchObject({ level: 'WARNING', message: expect.stringContaining('₹12,500 more than the approved ₹80,000') });
    expect(claim.finalFacts).toMatchObject({ billTotal: 92500, billNo: 'SH/2026/4471', diagnosis: 'Acute appendicitis', insurerRef: 'PA-SAMPLE-1001', attachedPapers: ['final bill', 'discharge summary'] });

    const d = await draft(id);
    expect(d.status).toBe(201);
    expect(d.body.message).toMatchObject({ kind: 'FINAL_CLAIM', requestedAmount: 92500, subject: 'Final claim (PA ref PA-SAMPLE-1001): Neha Kapoor, B-77302' });
    expect(d.body.message.body).toContain('Final bill total: Rs 92,500');
    expect(d.body.claim.status).toBe('FINAL_READY');

    const sent = await send(d.body.message.id, 'final-key-1');
    expect(sent.status).toBe(201);
    expect(sent.body.claim).toMatchObject({ status: 'FINAL_SENT', claimedAmount: 92500, nextStep: 'Wait for the insurer to pay, then record the payment' });
    expect(sent.body.claim.history.map((h: { action: string }) => h.action)).toContain('Approved and sent the final claim to preauth@sampletpa.example (test only: no email was sent)');
  });

  it('a discharge date before admission stops the final claim; different dates on the two papers are a warning', async () => {
    const id = await claimWithReply(app, 'APPROVED');
    await start(id);
    await finalPaper(id, 'FINAL_BILL', { admissionDate: '2026-12-20', dischargeDate: '2026-12-24' });
    let claim = await finalPaper(id, 'DISCHARGE_SUMMARY', { admissionDate: '2026-12-24', dischargeDate: '2026-12-20' });
    expect(check(claim, 'STAY_DATES')).toMatchObject({ level: 'BLOCK', message: expect.stringContaining('is before the admission date') });
    claim = await finalPaper(id, 'DISCHARGE_SUMMARY', { admissionDate: '2026-12-20', dischargeDate: '2026-12-23' });
    expect(check(claim, 'STAY_DATES')!.level).toBe('WARNING');
  });

  it('a missing bill total or another patient’s name stops it until staff fix or confirm it', async () => {
    const id = await claimWithReply(app, 'APPROVED');
    await start(id);
    await finalPaper(id, 'FINAL_BILL', { billTotal: null, patientName: 'Ravi Kumar' });
    let claim = await finalPaper(id, 'DISCHARGE_SUMMARY');
    expect(check(claim, 'BILL_TOTAL')!.level).toBe('BLOCK');
    expect(check(claim, 'NAME_ON_PAPERS')).toMatchObject({ level: 'BLOCK', message: expect.stringContaining('final bill') });
    claim = await finalPaper(id, 'FINAL_BILL', { billTotal: 78000, patientName: 'Neha Kapoor' });
    expect(check(claim, 'BILL_TOTAL')).toMatchObject({ level: 'OK', message: 'Bill total ₹78,000, within the approved ₹80,000.' });
    expect(check(claim, 'NAME_ON_PAPERS')!.level).toBe('OK');
  });

  it('a new paper after the draft moves the claim back and makes the draft out of date', async () => {
    const id = await claimWithReply(app, 'APPROVED');
    await start(id);
    await finalPaper(id, 'FINAL_BILL');
    await finalPaper(id, 'DISCHARGE_SUMMARY');
    const msg = (await draft(id)).body.message;
    const claim = await finalPaper(id, 'FINAL_BILL', { billTotal: 95000 });
    expect(claim.status).toBe('FINAL_PREPARING');
    expect((await send(msg.id, 'stale-final-key')).status).toBe(409);
    expect((await draft(id)).body.message.requestedAmount).toBe(95000);
  });

  it('at discharge, staff can still ask for more; the final papers stay for later', async () => {
    const id = await claimWithReply(app, 'APPROVED');
    await start(id);
    await finalPaper(id, 'FINAL_BILL');
    const enh = await request(app).post(`/api/claims/${id}/follow-up`).send({ kind: 'ENHANCEMENT', newExpectedCost: 92500, reason: 'Final bill is higher than approved.' });
    expect(enh.status).toBe(201);
    const sent = await send(enh.body.message.id, 'final-enh-key');
    expect(sent.body.claim.status).toBe('PA_SENT');
    expect(sent.body.claim.documents.some((d: { type: string }) => d.type === 'FINAL_BILL')).toBe(true);
  });

  it('the final claim can only start after approval', async () => {
    const id = await claimWithReply(app, 'QUERY');
    expect((await start(id)).status).toBe(409);
    expect((await draft(id)).status).toBe(409);
  });
});
