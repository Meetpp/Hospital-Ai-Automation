import { prisma } from '../src/db';

/** Empty the claim tables between tests. Payers are kept. */
export async function resetClaims() {
  await prisma.auditLog.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.insurerReply.deleteMany();
  await prisma.message.deleteMany();
  await prisma.document.deleteMany();
  await prisma.claim.deleteMany();
  await prisma.policy.deleteMany();
  await prisma.patient.deleteMany();
}

import request from 'supertest';
import type { Express } from 'express';

/** A claim whose policy is confirmed (status PA_PREPARING), ready for papers. */
export async function claimReadyForPapers(app: Express) {
  const c = await request(app).post('/api/claims').send({ patientName: 'Neha Kapoor', mobile: '9000000001', expectedCost: 85000, roomRentPerDay: 4000 });
  const id = c.body.claim.id as string;
  await request(app).put(`/api/claims/${id}/policy`).send({ source: 'FAKE', memberId: 'B-77302' });
  await request(app).post(`/api/claims/${id}/policy/confirm`).send({});
  return id;
}

/** Tiny files with real headers for each allowed type. */
export const FILES = {
  jpg: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]),
  png: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]),
  webp: Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x24, 0, 0, 0]), Buffer.from('WEBPVP8 ')]),
  pdf: Buffer.from('%PDF-1.4\n%test\n'),
};

/** Neha's claim with all four papers uploaded and confirmed as read: ready for the PA draft. */
export async function claimReadyForPa(app: Express) {
  const id = await claimReadyForPapers(app);
  for (const type of ['POLICY_CARD', 'PHOTO_ID', 'DOCTOR_NOTE', 'TEST_REPORT']) {
    const doc = (await request(app).post(`/api/claims/${id}/documents`).field('type', type).attach('file', FILES.jpg, 'p.jpg')).body.document;
    await request(app).patch(`/api/documents/${doc.id}/confirm`).send({ fields: doc.extracted.fields });
  }
  return id;
}

/** Neha's claim with the PA request sent (status PA_SENT), waiting for the insurer's reply. */
export async function claimSent(app: Express) {
  const id = await claimReadyForPa(app);
  const msg = (await request(app).post(`/api/claims/${id}/pa/draft`)).body.message;
  await request(app).post(`/api/messages/${msg.id}/send`).set('Idempotency-Key', `key-${id}`);
  return id;
}

/** Neha's claim after the insurer's reply was confirmed: PA_QUERY (two questions), PA_APPROVED (₹80,000) or PA_DENIED. */
export async function claimWithReply(app: Express, decision: 'QUERY' | 'APPROVED' | 'DENIED') {
  const id = await claimSent(app);
  const text = { QUERY: 'We have a query: please answer the questions.', APPROVED: 'Cashless approved for Rs 80,000.', DENIED: 'The request is denied.' }[decision];
  const reply = (await request(app).post(`/api/claims/${id}/replies`).send({ text })).body.reply;
  const { questions, denialReason } = reply.extracted;
  await request(app).patch(`/api/replies/${reply.id}/confirm`).send({ decision, approvedAmount: decision === 'APPROVED' ? 80000 : null, referenceNo: 'PA-SAMPLE-1001', questions, denialReason });
  return id;
}

/** Neha's claim with the final claim sent (FINAL_SENT), claiming ₹92,500 (the fake final bill). */
export async function claimFinalSent(app: Express) {
  const id = await claimWithReply(app, 'APPROVED');
  await request(app).post(`/api/claims/${id}/final/start`);
  for (const type of ['FINAL_BILL', 'DISCHARGE_SUMMARY']) {
    const doc = (await request(app).post(`/api/claims/${id}/documents`).field('type', type).attach('file', FILES.jpg, 'final.jpg')).body.document;
    await request(app).patch(`/api/documents/${doc.id}/confirm`).send({ fields: doc.extracted.fields });
  }
  const msg = (await request(app).post(`/api/claims/${id}/final/draft`)).body.message;
  await request(app).post(`/api/messages/${msg.id}/send`).set('Idempotency-Key', `final-${id}`);
  return id;
}
