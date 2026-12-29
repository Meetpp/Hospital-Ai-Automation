import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { moveClaim, canMove } from '../src/services/claimStatus';
import { checkPolicy } from '../src/rules/policyChecks';
import { namesMatch } from '../src/rules/names';
import { resetClaims } from './helpers';

const app = createApp();
beforeEach(resetClaims);
afterAll(() => prisma.$disconnect());

async function newClaim(patientName: string, mobile: string, extra: Record<string, unknown> = {}) {
  const res = await request(app).post('/api/claims').send({ patientName, mobile, expectedCost: 85000, roomRentPerDay: 4000, ...extra });
  return res.body.claim.id as string;
}
const search = (id: string, value: string, type = 'MOBILE') => request(app).post(`/api/claims/${id}/policy/search`).send({ type, value });
const choose = (id: string, memberId: string) => request(app).put(`/api/claims/${id}/policy`).send({ source: 'FAKE', memberId });
const level = (checks: { code: string; level: string }[], code: string) => checks.find((c) => c.code === code)?.level;

describe('Step 3: the six fake policies give the expected result', () => {
  it('9000000001 Neha Kapoor: all checks pass, and staff can confirm', async () => {
    const id = await newClaim('Neha Kapoor', '9000000001');
    const s = await search(id, '9000000001');
    expect(s.body.results).toHaveLength(1);
    expect(s.body.results[0]).toMatchObject({ holderName: 'Neha Kapoor', insurer: 'Sample Health B', tpa: 'Sample TPA', memberId: 'B-77302', coverLeft: 300000, roomRentLimit: 5000 });
    const saved = await choose(id, 'B-77302');
    expect(saved.body.claim.checks.every((c: { level: string }) => c.level === 'OK')).toBe(true);
    expect(saved.body.claim.payer).toMatchObject({ name: 'Sample TPA', sendBy: 'EMAIL' });
    const ok = await request(app).post(`/api/claims/${id}/policy/confirm`).send({});
    expect(ok.status).toBe(200);
    expect(ok.body.claim.status).toBe('PA_PREPARING');
    expect(ok.body.claim.history.map((h: { action: string }) => h.action)).toContain('Confirmed the policy');
  });

  it('9000000002 Arun Das: warning, cover is lower than the cost (can still confirm)', async () => {
    const id = await newClaim('Arun Das', '9000000002');
    const saved = await choose(id, (await search(id, '9000000002')).body.results[0].memberId);
    expect(level(saved.body.claim.checks, 'COVER_LEFT')).toBe('WARNING');
    expect(saved.body.claim.checks.find((c: { code: string }) => c.code === 'COVER_LEFT').message).toContain('lower than the expected cost');
    expect(saved.body.claim.payer).toMatchObject({ name: 'Sample Health A', sendBy: 'WEBSITE' }); // no TPA: send to insurer
    expect((await request(app).post(`/api/claims/${id}/policy/confirm`).send({})).body.claim.status).toBe('PA_PREPARING');
  });

  it('9000000003 Meena Joshi: warning, room rent is above the limit', async () => {
    const id = await newClaim('Meena Joshi', '9000000003');
    const saved = await choose(id, 'B-55110');
    expect(level(saved.body.claim.checks, 'ROOM_RENT')).toBe('WARNING');
    expect(level(saved.body.claim.checks, 'COVER_LEFT')).toBe('OK');
  });

  it('9000000004 Vikram Singh: blocked, policy has ended; claim can be closed', async () => {
    const id = await newClaim('Vikram Singh', '9000000004');
    const saved = await choose(id, 'A-90871');
    expect(level(saved.body.claim.checks, 'POLICY_DATES')).toBe('BLOCK');
    const res = await request(app).post(`/api/claims/${id}/policy/confirm`).send({ namesConfirmed: true });
    expect(res.status).toBe(409);
    expect(res.body.error.message).toContain('ended');
    const closed = await request(app).post(`/api/claims/${id}/close`).send({ reason: 'Policy has ended' });
    expect(closed.body.claim.status).toBe('CLOSED');
  });

  it('9000000005: not found, then staff enter the policy by hand', async () => {
    const id = await newClaim('Sunil Rao', '9000000005');
    expect((await search(id, '9000000005')).body.results).toEqual([]);
    const manual = await request(app).put(`/api/claims/${id}/policy`).send({
      source: 'MANUAL', insurer: 'Sample Health A', holderName: 'Sunil Rao', memberId: 'A-11111', validFrom: '2026-01-01', validUntil: '2099-12-31', coverLeft: null, roomRentLimit: null,
    });
    expect(manual.status).toBe(200);
    expect(manual.body.claim.policy.source).toBe('MANUAL');
    // Unknown values are never OK: they say "Check with the insurer".
    const cover = manual.body.claim.checks.find((c: { code: string }) => c.code === 'COVER_LEFT');
    expect(cover).toMatchObject({ level: 'WARNING' });
    expect(cover.message).toContain('Check with the insurer');
  });

  it('9000000006 Kavita and Rohan Nair: two results, staff choose the patient', async () => {
    const id = await newClaim('Rohan Nair', '9000000006');
    const s = await search(id, '9000000006');
    expect(s.body.results.map((r: { holderName: string }) => r.holderName)).toEqual(['Kavita Nair', 'Rohan Nair']);
    // Choosing the wrong family member blocks on the name until fixed or confirmed.
    const wrong = await choose(id, 'B-61001');
    expect(level(wrong.body.claim.checks, 'NAME_MATCH')).toBe('BLOCK');
    expect((await request(app).post(`/api/claims/${id}/policy/confirm`).send({})).status).toBe(409);
    const right = await choose(id, 'B-61002');
    expect(level(right.body.claim.checks, 'NAME_MATCH')).toBe('OK');
  });
});

describe('Step 3: other rules', () => {
  it('a name mismatch can be confirmed by staff, and that is logged', async () => {
    const id = await newClaim('Neha K', '9000000001');
    await choose(id, 'B-77302');
    const res = await request(app).post(`/api/claims/${id}/policy/confirm`).send({ namesConfirmed: true });
    expect(res.body.claim.status).toBe('PA_PREPARING');
    expect(level(res.body.claim.checks, 'NAME_MATCH')).toBe('OK');
    expect(res.body.claim.history.map((h: { action: string }) => h.action)).toContain('Confirmed the policy holder is the same person as the patient');
  });

  it('search by member ID works, and the browser cannot change a searched policy', async () => {
    const id = await newClaim('Meena Joshi', '9000000003');
    expect((await search(id, 'b-55110', 'MEMBER_ID')).body.results[0].holderName).toBe('Meena Joshi');
    const res = await request(app).put(`/api/claims/${id}/policy`).send({ source: 'FAKE', memberId: 'B-55110', coverLeft: 9999999 });
    expect(res.body.claim.policy.coverLeft).toBe(250000);
  });

  it('policy cannot be changed after it is confirmed', async () => {
    const id = await newClaim('Neha Kapoor', '9000000001');
    await choose(id, 'B-77302');
    await request(app).post(`/api/claims/${id}/policy/confirm`).send({});
    expect((await choose(id, 'B-77302')).status).toBe(409);
    expect((await request(app).post(`/api/claims/${id}/close`).send({ reason: 'test' })).status).toBe(409);
  });

  it('moveClaim allows only the listed changes', async () => {
    expect(canMove('POLICY_CHECK', 'PA_PREPARING')).toBe(true);
    expect(canMove('POLICY_CHECK', 'CLOSED')).toBe(true);
    expect(canMove('PA_READY', 'PA_PREPARING')).toBe(true);
    expect(canMove('POLICY_CHECK', 'PA_SENT')).toBe(false);
    expect(canMove('CLOSED', 'POLICY_CHECK')).toBe(false);
    expect(canMove('PA_SENT', 'PA_READY')).toBe(false);
    const id = await newClaim('Neha Kapoor', '9000000001');
    await expect(moveClaim({ id, status: 'POLICY_CHECK' }, 'PA_SENT')).rejects.toThrow(/cannot move/);
    await moveClaim({ id, status: 'POLICY_CHECK' }, 'PA_PREPARING');
    // A second move from the old status fails: the claim already changed.
    await expect(moveClaim({ id, status: 'POLICY_CHECK' }, 'CLOSED')).rejects.toThrow(/refresh/);
  });

  it('names match in any order, without titles or case', () => {
    expect(namesMatch('Mrs. Neha Kapoor', 'kapoor neha')).toBe(true);
    expect(namesMatch('Neha Kapoor', 'Neha Kapur')).toBe(false);
    expect(namesMatch(null, 'Neha')).toBe(false);
  });

  it('policy that has not started yet is blocked', () => {
    const checks = checkPolicy(
      { holderName: 'A', validFrom: '2027-02-01', validUntil: '2028-01-31', coverLeft: 1, roomRentLimit: 1 },
      { patientName: 'A', expectedCost: 1, roomRentPerDay: 1, nameConfirmed: false },
      '2026-12-29',
    );
    expect(level(checks, 'POLICY_DATES')).toBe('BLOCK');
  });

  it('unknown claim gives a clear 404', async () => {
    const res = await request(app).get('/api/claims/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('This claim does not exist.');
  });
});
