import { expect, type APIRequestContext } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

// Set-up through the API (port 4010, test database), so a browser test only clicks through its own part.
export const PAPERS = path.join(__dirname, '../server/test/papers');
const PAPER_FILES = { POLICY_CARD: '01-policy-card', PHOTO_ID: '02-photo-id', DOCTOR_NOTE: '03-doctor-note', TEST_REPORT: '04-test-report-photo' };

/** Neha's claim set up through the API up to a confirmed insurer reply: PA_QUERY or PA_APPROVED (₹80,000). */
export async function claimWithReply(api: APIRequestContext, decision: 'QUERY' | 'APPROVED') {
  const ok = async (p: Promise<{ ok(): boolean; json(): Promise<any>; status(): number }>) => {
    const res = await p;
    expect(res.ok(), `API call failed with ${res.status()}`).toBeTruthy();
    return res.json();
  };
  const { claim } = await ok(api.post('/api/claims', { data: { patientName: 'Neha Kapoor', mobile: '9000000001', expectedCost: 85000, roomRentPerDay: 4000, treatment: 'Appendix surgery' } }));
  await ok(api.put(`/api/claims/${claim.id}/policy`, { data: { source: 'FAKE', memberId: 'B-77302' } }));
  await ok(api.post(`/api/claims/${claim.id}/policy/confirm`, { data: {} }));
  for (const [type, dir] of Object.entries(PAPER_FILES)) {
    const file = { name: 'paper.png', mimeType: 'image/png', buffer: readFileSync(path.join(PAPERS, dir, 'paper.png')) };
    const { document } = await ok(api.post(`/api/claims/${claim.id}/documents`, { multipart: { type, file } }));
    await ok(api.patch(`/api/documents/${document.id}/confirm`, { data: { fields: document.extracted.fields, checkedFields: document.unclearFields } }));
  }
  const { message } = await ok(api.post(`/api/claims/${claim.id}/pa/draft`));
  await ok(api.post(`/api/messages/${message.id}/send`, { headers: { 'Idempotency-Key': `e2e-${claim.id}` } }));
  const text = decision === 'QUERY' ? 'We have a query on this request. Please answer the questions below.' : 'Cashless approved for Rs 80,000.';
  const { reply } = await ok(api.post(`/api/claims/${claim.id}/replies`, { data: { text } }));
  await ok(api.patch(`/api/replies/${reply.id}/confirm`, { data: { decision, referenceNo: 'PA-SAMPLE-1001', questions: reply.extracted.questions, approvedAmount: decision === 'APPROVED' ? 80000 : null } }));
  return claim.id as string;
}


/** Neha's claim with the final claim sent (FINAL_SENT), claiming ₹92,500. */
export async function claimFinalSent(api: APIRequestContext) {
  const id = await claimWithReply(api, 'APPROVED');
  const ok = async (p: Promise<{ ok(): boolean; json(): Promise<any> }>) => { const r = await p; expect(r.ok()).toBeTruthy(); return r.json(); };
  await ok(api.post(`/api/claims/${id}/final/start`));
  for (const type of ['FINAL_BILL', 'DISCHARGE_SUMMARY']) {
    const file = { name: 'paper.png', mimeType: 'image/png', buffer: readFileSync(path.join(PAPERS, '03-doctor-note', 'paper.png')) };
    const { document } = await ok(api.post(`/api/claims/${id}/documents`, { multipart: { type, file } }));
    await ok(api.patch(`/api/documents/${document.id}/confirm`, { data: { fields: document.extracted.fields } }));
  }
  const { message } = await ok(api.post(`/api/claims/${id}/final/draft`));
  await ok(api.post(`/api/messages/${message.id}/send`, { headers: { 'Idempotency-Key': `e2e-final-${id}` } }));
  return id;
}
