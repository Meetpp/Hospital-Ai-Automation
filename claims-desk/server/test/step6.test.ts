import { describe, it, expect, afterAll, afterEach, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { setAiProviderForTests } from '../src/providers/ai';
import { FakeAiProvider } from '../src/providers/ai/fakeAiProvider';
import { claimReadyForPa, claimReadyForPapers, resetClaims } from './helpers';

const app = createApp();
beforeEach(resetClaims);
afterEach(() => setAiProviderForTests(null));
afterAll(() => prisma.$disconnect());

const draft = (id: string) => request(app).post(`/api/claims/${id}/pa/draft`);
const send = (msgId: string, key: string) => request(app).post(`/api/messages/${msgId}/send`).set('Idempotency-Key', key);

describe('Step 6: PA form, draft, approval and fake sending', () => {
  it('two clicks on send create one sent message', async () => {
    const id = await claimReadyForPa(app);
    const msg = (await draft(id)).body.message;
    const [a, b] = await Promise.all([send(msg.id, 'key-12345678'), send(msg.id, 'key-12345678')]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.message.id).toBe(b.body.message.id);
    const sent = await prisma.message.findMany({ where: { claimId: id, status: 'SENT' } });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ toAddress: 'preauth@sampletpa.example', idempotencyKey: 'key-12345678' });
    expect((await prisma.claim.findUniqueOrThrow({ where: { id } })).status).toBe('PA_SENT');
    // A later click, even with a new key, cannot send it again.
    const again = await send(msg.id, 'other-key-999');
    expect(again.status).toBe(409);
    expect(await prisma.message.count({ where: { claimId: id, status: 'SENT' } })).toBe(1);
  });

  it('the draft uses only confirmed facts, is sent to the TPA, and moves the claim to PA_READY', async () => {
    const id = await claimReadyForPa(app);
    const res = await draft(id);
    expect(res.status).toBe(201);
    expect(res.body.message).toMatchObject({ status: 'DRAFT', toAddress: 'preauth@sampletpa.example', missing: [] });
    expect(res.body.message.subject).toBe('Cashless PA request: Neha Kapoor, B-77302');
    expect(res.body.message.body).toContain('Illness: Acute appendicitis');
    expect(res.body.message.body).toContain('Insurance Desk');
    expect(res.body.claim.status).toBe('PA_READY');
    expect(res.body.claim.paFacts).toMatchObject({ patientName: 'Neha Kapoor', memberId: 'B-77302', treatment: 'Laparoscopic appendectomy', expectedCost: 85000 });
    expect(res.body.claim.paFacts.attachedPapers).toEqual(['policy card', 'photo ID', "doctor's note", 'test report']);
  });

  it('the AI gets confirmed details, not the raw AI reading', async () => {
    const id = await claimReadyForPapers(app);
    for (const type of ['POLICY_CARD', 'PHOTO_ID', 'DOCTOR_NOTE', 'TEST_REPORT']) {
      const doc = (await request(app).post(`/api/claims/${id}/documents`).field('type', type).attach('file', Buffer.from([0xff, 0xd8, 0xff, 0]), 'p.jpg')).body.document;
      const fields = type === 'DOCTOR_NOTE' ? { ...doc.extracted.fields, illness: 'Appendicitis (corrected)' } : doc.extracted.fields;
      await request(app).patch(`/api/documents/${doc.id}/confirm`).send({ fields });
    }
    let seen: { illness: string | null } | null = null;
    const fake = new FakeAiProvider();
    setAiProviderForTests({ readDocument: (f) => fake.readDocument(f), writePaEmail: async (facts) => { seen = facts; return fake.writePaEmail(facts); } });
    await draft(id);
    expect(seen!.illness).toBe('Appendicitis (corrected)');
  });

  it('cannot draft while a check is red, and says what to fix', async () => {
    const id = await claimReadyForPapers(app);
    const res = await draft(id);
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('Still to upload and confirm');
  });

  it('staff can edit the draft; a new draft marks the old one out of date', async () => {
    const id = await claimReadyForPa(app);
    const first = (await draft(id)).body.message;
    const edited = await request(app).patch(`/api/messages/${first.id}`).send({ subject: 'PA request for Neha Kapoor', body: 'Dear team, please approve cashless treatment.' });
    expect(edited.status).toBe(200);
    expect(edited.body.message.subject).toBe('PA request for Neha Kapoor');
    const second = (await draft(id)).body.message;
    expect((await prisma.message.findUniqueOrThrow({ where: { id: first.id } })).status).toBe('OUT_OF_DATE');
    expect((await send(first.id, 'key-aaaaaaaa')).body.error.message).toContain('out of date');
    expect((await send(second.id, 'key-bbbbbbbb')).status).toBe(201);
  });

  it('send needs an idempotency key', async () => {
    const id = await claimReadyForPa(app);
    const msg = (await draft(id)).body.message;
    const res = await request(app).post(`/api/messages/${msg.id}/send`);
    expect(res.status).toBe(400);
  });

  it('a website payer is marked as submitted, not emailed', async () => {
    const c = await request(app).post('/api/claims').send({ patientName: 'Neha Kapoor', mobile: '9000000002', expectedCost: 10000, roomRentPerDay: 4000 });
    const id = c.body.claim.id;
    // Arun's policy (Sample Health A, no TPA) but name confirmed as the same person, for this test.
    await request(app).put(`/api/claims/${id}/policy`).send({ source: 'FAKE', memberId: 'A-20418' });
    await request(app).post(`/api/claims/${id}/policy/confirm`).send({ namesConfirmed: true });
    for (const type of ['POLICY_CARD', 'PHOTO_ID', 'DOCTOR_NOTE', 'TEST_REPORT']) {
      const doc = (await request(app).post(`/api/claims/${id}/documents`).field('type', type).attach('file', Buffer.from([0xff, 0xd8, 0xff, 0]), 'p.jpg')).body.document;
      await request(app).patch(`/api/documents/${doc.id}/confirm`).send({ fields: doc.extracted.fields });
    }
    const msg = (await draft(id)).body.message;
    expect(msg.toAddress).toBe('https://claims.samplehealtha.example');
    const res = await send(msg.id, 'key-website1');
    expect(res.body.message.status).toBe('SUBMITTED');
    expect(res.body.claim.history.map((h: { action: string }) => h.action)).toContain("Marked the PA request as submitted on Sample Health A's website");
  });

  it('a bad AI email is retried once, then staff get a clear error', async () => {
    let calls = 0;
    const id = await claimReadyForPa(app);
    setAiProviderForTests({ readDocument: async () => ({}), writePaEmail: async () => { calls++; return { subject: 'x' }; } });
    const res = await draft(id);
    expect(calls).toBe(2);
    expect(res.status).toBe(502);
    expect(res.body.error.message).toBe('The AI could not write the email. Please try again.');
    expect((await prisma.claim.findUniqueOrThrow({ where: { id } })).status).toBe('PA_PREPARING');
  });

  it('the sent message is saved with "test only" in history', async () => {
    const id = await claimReadyForPa(app);
    const msg = (await draft(id)).body.message;
    const res = await send(msg.id, 'key-history1');
    expect(res.body.claim.emailTestMode).toBe(true);
    expect(res.body.claim.history.map((h: { action: string }) => h.action)).toContain('Approved and sent the PA email to preauth@sampletpa.example (test only: no email was sent)');
  });
});
