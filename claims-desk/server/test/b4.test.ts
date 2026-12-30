import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { todayIso } from '../src/rules/dates';
import { claimFinalSent, claimWithReply, resetClaims } from './helpers';

const app = createApp();
beforeEach(() => resetClaims());
afterAll(() => prisma.$disconnect());

const pay = (id: string, body: object) => request(app).post(`/api/claims/${id}/payments`).send({ paidOn: todayIso(), ...body });
const missing = () => request(app).get('/api/money/missing');
type Check = { code: string; level: string; message: string };

describe('B4: payments and missing money', () => {
  it('a full payment settles the claim', async () => {
    const id = await claimFinalSent(app);
    const res = await pay(id, { amount: 92500, utr: 'UTR0001' });
    expect(res.status).toBe(201);
    expect(res.body.claim).toMatchObject({ status: 'SETTLED', nextStep: 'Nothing: claim is settled' });
    expect(res.body.claim.money.summary).toMatchObject({ claimed: 92500, paid: 92500, missing: 0 });
    expect(res.body.claim.history[0].action).toBe('Recorded a payment of ₹92,500 (UTR UTR0001). Claim settled.');
  });

  it('deductions collected from the patient or written off explain the difference; a dispute is still missing', async () => {
    const id = await claimFinalSent(app);
    const res = await pay(id, {
      amount: 80000, utr: 'UTR0002',
      deductions: [
        { reason: 'Items the policy does not pay for', amount: 2500, action: 'PATIENT' },
        { reason: 'Room rent above the limit', amount: 4000, action: 'WRITE_OFF' },
        { reason: 'Medicines cut without reason', amount: 6000, action: 'DISPUTE' },
      ],
    });
    expect(res.body.claim.status).toBe('PAID_SHORT');
    expect(res.body.claim.money.summary).toEqual({ claimed: 92500, paid: 80000, patientDue: 2500, writtenOff: 4000, disputed: 6000, missing: 6000 });
    const checks: Check[] = res.body.claim.money.checks;
    expect(checks.find((c) => c.code === 'MONEY_MISSING')!.message).toBe('₹6,000 is missing, including ₹6,000 you dispute. Ask the insurer for it, or accept the rest as written off.');
    expect(checks.find((c) => c.code === 'PATIENT_DUE')!.message).toBe('Collect ₹2,500 from the patient for the deductions.');

    // It shows on the missing-money list.
    const list = (await missing()).body;
    expect(list.rows).toEqual([expect.objectContaining({ claimId: id, reason: 'PAID_SHORT', missing: 6000, patientName: 'Neha Kapoor' })]);
    expect(list.totalMissing).toBe(6000);

    // The insurer pays the disputed amount later: settled.
    const later = await pay(id, { amount: 6000, utr: 'UTR0003' });
    expect(later.body.claim.status).toBe('SETTLED');
    expect((await missing()).body.rows).toEqual([]);
  });

  it('staff can write off what is still missing, with a reason', async () => {
    const id = await claimFinalSent(app);
    await pay(id, { amount: 90000 });
    const res = await request(app).post(`/api/claims/${id}/write-off`).send({ reason: 'Small amount, not worth chasing' });
    expect(res.body.claim.status).toBe('SETTLED');
    expect(res.body.claim.money.summary).toMatchObject({ writtenOff: 2500, missing: 0 });
    expect(res.body.claim.history[0].action).toBe('Wrote off the missing ₹2,500: Small amount, not worth chasing. Claim settled.');
  });

  it('the same UTR cannot be recorded twice, even with two clicks at once', async () => {
    const id = await claimFinalSent(app);
    const [a, b] = await Promise.all([pay(id, { amount: 50000, utr: 'UTR-DUP' }), pay(id, { amount: 50000, utr: 'UTR-DUP' })]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    expect(await prisma.payment.count({ where: { claimId: id } })).toBe(1);
  });

  it('paid and deducted above the claim is a warning', async () => {
    const id = await claimFinalSent(app);
    const res = await pay(id, { amount: 92500, deductions: [{ reason: 'Co-pay', amount: 1000, action: 'PATIENT' }] });
    expect(res.body.claim.money.checks.find((c: Check) => c.code === 'MONEY_OVER').level).toBe('WARNING');
  });

  it('bad input is refused: future date, nothing entered, and no payment before the final claim', async () => {
    const id = await claimFinalSent(app);
    expect((await pay(id, { amount: 100, paidOn: '2999-01-01' })).body.error.message).toContain('cannot be in the future');
    expect((await pay(id, { amount: 0 })).body.error.message).toContain('Enter the amount paid, or a deduction');
    const approved = await claimWithReply(app, 'APPROVED');
    expect((await pay(approved, { amount: 1000 })).status).toBe(409);
    expect((await request(app).post(`/api/claims/${id}/write-off`).send({ reason: 'nothing missing yet' })).status).toBe(409);
  });

  it('a final claim with no payment after 30 days shows as overdue', async () => {
    const id = await claimFinalSent(app);
    expect((await missing()).body.rows).toEqual([]);
    await prisma.message.updateMany({ where: { claimId: id, kind: 'FINAL_CLAIM' }, data: { sentAt: new Date(Date.now() - 31 * 86_400_000) } });
    const list = (await missing()).body;
    expect(list.rows).toEqual([expect.objectContaining({ claimId: id, reason: 'OVERDUE', missing: 92500, daysWaiting: 31 })]);
  });
});
