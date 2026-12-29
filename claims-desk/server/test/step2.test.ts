import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { resetClaims } from './helpers';

const app = createApp();
beforeEach(resetClaims);
afterAll(() => prisma.$disconnect());

const neha = {
  patientName: 'Neha Kapoor', age: 34, mobile: '9000000001', doctorName: 'Dr. Rao',
  treatment: 'Appendix surgery', roomType: 'Single room', roomRentPerDay: 4000, expectedDays: 3, expectedCost: 85000,
};

describe('Step 2: create and list claims', () => {
  it('creates a patient and a claim in POLICY_CHECK, and logs it', async () => {
    const res = await request(app).post('/api/claims').send(neha);
    expect(res.status).toBe(201);
    expect(res.body.claim).toMatchObject({ status: 'POLICY_CHECK', expectedCost: 85000, patient: { name: 'Neha Kapoor', mobile: '9000000001' } });
    const logs = await prisma.auditLog.findMany({ where: { claimId: res.body.claim.id } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({ actor: 'Test staff', action: 'Created the claim' });
  });

  it('the new claim shows in the list (as after a page refresh) with its next step', async () => {
    await request(app).post('/api/claims').send(neha);
    await request(app).post('/api/claims').send({ patientName: 'Arun Das', mobile: '9000000002' });
    const res = await request(app).get('/api/claims');
    expect(res.status).toBe(200);
    expect(res.body.claims).toHaveLength(2);
    expect(res.body.claims[0]).toMatchObject({ patientName: 'Arun Das', status: 'POLICY_CHECK', nextStep: 'Find and check the policy', insurer: null });
    expect(res.body.claims[1].patientName).toBe('Neha Kapoor');
  });

  it('empty list is an empty array', async () => {
    const res = await request(app).get('/api/claims');
    expect(res.body.claims).toEqual([]);
  });

  it.each([
    [{ ...neha, patientName: '  ' }, 'patientName'],
    [{ ...neha, mobile: '12345' }, 'mobile'],
    [{ ...neha, expectedCost: -5 }, 'expectedCost'],
    [{ ...neha, roomRentPerDay: 99.5 }, 'roomRentPerDay'],
  ])('refuses bad input with a clear message (%#)', async (body, field) => {
    const res = await request(app).post('/api/claims').send(body);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_INPUT');
    expect(res.body.error.message).toContain(field);
    expect(await prisma.claim.count()).toBe(0);
  });
});
