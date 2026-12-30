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

const followUp = (id: string, body: object) => request(app).post(`/api/claims/${id}/follow-up`).send(body);
const send = (msgId: string, key: string) => request(app).post(`/api/messages/${msgId}/send`).set('Idempotency-Key', key);
const actions = (claim: { history: { action: string }[] }) => claim.history.map((h) => h.action);

describe('B2: answer a question, or ask for a higher amount', () => {
  it('staff answer every question; the AI writes the email; sending moves the claim back to PA_SENT', async () => {
    const id = await claimWithReply(app, 'QUERY');
    const res = await followUp(id, { kind: 'QUERY_ANSWER', answers: ['Pain started on 2 December.', 'No earlier treatment for this illness.'] });
    expect(res.status).toBe(201);
    const msg = res.body.message;
    expect(msg).toMatchObject({ kind: 'QUERY_ANSWER', status: 'DRAFT', toAddress: 'preauth@sampletpa.example' });
    expect(msg.subject).toBe('Reply to query (ref PA-SAMPLE-1001): Neha Kapoor, B-77302');
    expect(msg.body).toContain('Pain started on 2 December.');
    expect(res.body.claim.status).toBe('PA_QUERY'); // a draft changes nothing

    const sent = await send(msg.id, 'answer-key-1');
    expect(sent.status).toBe(201);
    expect(sent.body.claim.status).toBe('PA_SENT');
    expect(actions(sent.body.claim)).toContain("Approved and sent the answer to the insurer's question to preauth@sampletpa.example (test only: no email was sent)");
    // The insurer can now reply again.
    expect((await request(app).post(`/api/claims/${id}/replies`).send({ text: 'Cashless approved for Rs 80,000.' })).status).toBe(201);
  });

  it('a question without an answer stops the draft', async () => {
    const id = await claimWithReply(app, 'QUERY');
    const res = await followUp(id, { kind: 'QUERY_ANSWER', answers: ['Pain started on 2 December.', '  '] });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Answer question 2 first.');
  });

  it('a new paper can be added to answer a question, and only new papers are attached', async () => {
    const id = await claimWithReply(app, 'QUERY');
    const doc = (await request(app).post(`/api/claims/${id}/documents`).field('type', 'TEST_REPORT').attach('file', FILES.png, 'ultrasound.png')).body.document;
    // Not confirmed yet: it stops the draft.
    expect((await followUp(id, { kind: 'QUERY_ANSWER', answers: ['a', 'b'] })).body.error.message).toBe('Check and confirm the new papers first.');
    await request(app).patch(`/api/documents/${doc.id}/confirm`).send({ fields: doc.extracted.fields, checkedFields: doc.unclearFields, nameConfirmed: false });
    const msg = (await followUp(id, { kind: 'QUERY_ANSWER', answers: ['Pain started on 2 December.', 'Report attached.'] })).body.message;
    expect(msg.body).toContain('Attached: test report.');
    expect(msg.body).not.toContain('policy card');
  });

  it('after approval, staff can ask for more; sending sets the new expected cost', async () => {
    const id = await claimWithReply(app, 'APPROVED');
    const res = await followUp(id, { kind: 'ENHANCEMENT', newExpectedCost: 120000, extraDays: 2, reason: 'Complication after surgery: 2 more days in hospital.' });
    expect(res.status).toBe(201);
    expect(res.body.message).toMatchObject({ kind: 'ENHANCEMENT', requestedAmount: 120000 });
    expect(res.body.message.body).toContain('raised to Rs 1,20,000');
    expect(res.body.claim.expectedCost).toBe(85000); // nothing changes until it is sent

    const sent = await send(res.body.message.id, 'enh-key-123');
    expect(sent.body.claim).toMatchObject({ status: 'PA_SENT', expectedCost: 120000, approvedAmount: 80000 });
    expect(actions(sent.body.claim)).toContain('AI wrote the request for a higher amount (₹1,20,000)');
  });

  it('asking for no more than was approved is stopped; more than the cover left is a warning only', async () => {
    const id = await claimWithReply(app, 'APPROVED');
    const low = await followUp(id, { kind: 'ENHANCEMENT', newExpectedCost: 80000, reason: 'Two more days in hospital.' });
    expect(low.status).toBe(409);
    expect(low.body.error.message).toBe('The new amount ₹80,000 must be more than the approved ₹80,000.');
    const high = await followUp(id, { kind: 'ENHANCEMENT', newExpectedCost: 9_000_000, reason: 'Two more days in hospital.' });
    expect(high.status).toBe(201);
    expect((await followUp(id, { kind: 'ENHANCEMENT', newExpectedCost: 120000, reason: 'short' })).body.error.message).toContain('Say why more money is needed');
  });

  it('a follow-up only fits its step: no answer without a question, no request for more before approval', async () => {
    const approved = await claimWithReply(app, 'APPROVED');
    expect((await followUp(approved, { kind: 'QUERY_ANSWER', answers: ['x'] })).status).toBe(409);
    const query = await claimWithReply(app, 'QUERY');
    expect((await followUp(query, { kind: 'ENHANCEMENT', newExpectedCost: 120000, reason: 'Two more days in hospital.' })).status).toBe(409);
    const denied = await claimWithReply(app, 'DENIED');
    expect((await followUp(denied, { kind: 'ENHANCEMENT', newExpectedCost: 120000, reason: 'Two more days in hospital.' })).status).toBe(409);
  });

  it('writing again makes the older draft out of date; it can be edited, and sent only once', async () => {
    const id = await claimWithReply(app, 'QUERY');
    const first = (await followUp(id, { kind: 'QUERY_ANSWER', answers: ['a1', 'b1'] })).body.message;
    const second = (await followUp(id, { kind: 'QUERY_ANSWER', answers: ['a2', 'b2'] })).body.message;
    expect((await prisma.message.findUniqueOrThrow({ where: { id: first.id } })).status).toBe('OUT_OF_DATE');
    expect((await send(first.id, 'old-draft-key')).status).toBe(409);
    const edited = await request(app).patch(`/api/messages/${second.id}`).send({ subject: second.subject, body: `${second.body}\nP.S. Edited by staff.` });
    expect(edited.status).toBe(200);
    expect((await send(second.id, 'new-draft-key')).status).toBe(201);
    expect((await send(second.id, 'another-key-1')).status).toBe(409);
  });

  it('a broken AI answer is retried, then an error staff can read', async () => {
    const id = await claimWithReply(app, 'QUERY');
    let calls = 0;
    setAiProviderForTests({ writeFollowUp: async () => { calls++; return { subject: 'x' }; } });
    const res = await followUp(id, { kind: 'QUERY_ANSWER', answers: ['a', 'b'] });
    expect(res.status).toBe(502);
    expect(calls).toBe(2);
  });
});
