import { describe, it, expect, afterAll, afterEach, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { setAiProviderForTests } from '../src/providers/ai';
import { claimReadyForPa, claimSent, FILES, resetClaims } from './helpers';

const app = createApp();
beforeEach(async () => {
  await prisma.insurerReply.deleteMany();
  await resetClaims();
});
afterEach(() => setAiProviderForTests(null));
afterAll(() => prisma.$disconnect());

type Check = { code: string; level: string; message: string };
const paste = (id: string, text: string) => request(app).post(`/api/claims/${id}/replies`).send({ text });
const confirm = (replyId: string, body: object) => request(app).patch(`/api/replies/${replyId}/confirm`).send(body);
const actions = (claim: { history: { action: string }[] }) => claim.history.map((h) => h.action);

describe('B1: insurer replies', () => {
  it('a pasted approval is read by the AI; the claim only changes when staff confirm', async () => {
    const id = await claimSent(app);
    const res = await paste(id, 'Dear Hospital, cashless approved for Rs 80,000. Ref PA-SAMPLE-1001.');
    expect(res.status).toBe(201);
    expect(res.body.reply).toMatchObject({ source: 'PASTE', status: 'NEEDS_CHECK', decision: 'APPROVED', fileUrl: null });
    expect(res.body.reply.extracted).toMatchObject({ approvedAmount: 80000, referenceNo: 'PA-SAMPLE-1001' });
    expect(res.body.claim.status).toBe('PA_SENT'); // the AI never changes the claim
    // Approved 80,000 is less than the expected 85,000: a warning, not a stop.
    const decision = res.body.claim.replyChecks.find((c: Check) => c.code === 'REPLY_DECISION');
    expect(decision).toMatchObject({ level: 'WARNING' });
    expect(decision.message).toContain('₹5,000 less than the expected cost');

    const ok = await confirm(res.body.reply.id, { decision: 'APPROVED', approvedAmount: 80000, referenceNo: 'PA-SAMPLE-1001' });
    expect(ok.status).toBe(200);
    expect(ok.body.claim).toMatchObject({ status: 'PA_APPROVED', approvedAmount: 80000, insurerRef: 'PA-SAMPLE-1001', nextStep: 'Cashless approved: admit the patient' });
    expect(actions(ok.body.claim)).toContain("Confirmed the insurer's reply: approved ₹80,000 (ref PA-SAMPLE-1001)");
  });

  it('an uploaded query letter gives the questions; confirming moves the claim to PA_QUERY', async () => {
    const id = await claimSent(app);
    const up = await request(app).post(`/api/claims/${id}/replies`).attach('file', FILES.pdf, 'query-letter.pdf');
    expect(up.body.reply).toMatchObject({ source: 'UPLOAD', decision: 'QUERY', mimeType: 'application/pdf' });
    expect(up.body.reply.filePath).toBeUndefined();
    expect(up.body.reply.extracted.questions).toHaveLength(2);
    const file = await request(app).get(up.body.reply.fileUrl);
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('application/pdf');
    const ok = await confirm(up.body.reply.id, { decision: 'QUERY', questions: up.body.reply.extracted.questions });
    expect(ok.body.claim.status).toBe('PA_QUERY');
  });

  it('a denial moves the claim to PA_DENIED, and then it can be closed', async () => {
    const id = await claimSent(app);
    const r = (await paste(id, 'We regret the request is denied: waiting period.')).body.reply;
    const ok = await confirm(r.id, { decision: 'DENIED', denialReason: r.extracted.denialReason });
    expect(ok.body.claim.status).toBe('PA_DENIED');
    const closed = await request(app).post(`/api/claims/${id}/close`).send({ reason: 'Cashless denied; patient informed' });
    expect(closed.body.claim.status).toBe('CLOSED');
  });

  it('a reply about another patient stops until staff confirm it is this patient', async () => {
    const id = await claimSent(app);
    setAiProviderForTests({ readReply: async () => ({ decision: 'APPROVED', approvedAmount: 90000, referenceNo: null, patientName: 'Ravi Kumar', memberId: 'X-1', questions: [], denialReason: null }) });
    const r = (await paste(id, 'Approved Rs 90,000 for Ravi Kumar')).body;
    expect(r.claim.replyChecks.find((c: Check) => c.code === 'REPLY_MATCH').level).toBe('BLOCK');
    const blocked = await confirm(r.reply.id, { decision: 'APPROVED', approvedAmount: 90000 });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.message).toContain('Ravi Kumar');
    const ok = await confirm(r.reply.id, { decision: 'APPROVED', approvedAmount: 90000, matchConfirmed: true });
    expect(ok.body.claim.status).toBe('PA_APPROVED');
  });

  it('an approval without an amount, or a query without questions, is refused', async () => {
    const id = await claimSent(app);
    const r = (await paste(id, 'Cashless approved.')).body.reply;
    expect((await confirm(r.id, { decision: 'APPROVED', approvedAmount: null })).body.error.message).toBe('Enter the approved amount from the reply.');
    expect((await confirm(r.id, { decision: 'QUERY', questions: [] })).body.error.message).toBe('Write down what the insurer asked.');
  });

  it('a bad AI answer is retried, then FAILED, and staff fill in the reply', async () => {
    const id = await claimSent(app);
    const r = (await paste(id, 'This one will fail to read.')).body.reply;
    expect(r).toMatchObject({ status: 'FAILED', readError: 'The AI answer was not in the expected format.' });
    // No AI reading, so no name to compare: staff confirm it is this patient.
    expect((await confirm(r.id, { decision: 'APPROVED', approvedAmount: 85000 })).status).toBe(409);
    const ok = await confirm(r.id, { decision: 'APPROVED', approvedAmount: 85000, matchConfirmed: true });
    expect(ok.body.claim.status).toBe('PA_APPROVED');
  });

  it('a reply can only be added after the PA is sent, and needs a file or text', async () => {
    const id = await claimReadyForPa(app);
    expect((await paste(id, 'Approved for Rs 80,000 thank you')).status).toBe(409);
    const sentId = await claimSent(app);
    expect((await request(app).post(`/api/claims/${sentId}/replies`).send({})).body.error.message).toBe('Upload the reply or paste its text.');
    expect((await request(app).post(`/api/claims/${sentId}/replies`).attach('file', Buffer.from('hello'), 'r.jpg')).status).toBe(415);
  });

  it('a confirmed reply cannot be confirmed again', async () => {
    const id = await claimSent(app);
    const r = (await paste(id, 'Approved Rs 80,000')).body.reply;
    await confirm(r.id, { decision: 'APPROVED', approvedAmount: 80000 });
    expect((await confirm(r.id, { decision: 'DENIED' })).status).toBe(409);
  });
});
