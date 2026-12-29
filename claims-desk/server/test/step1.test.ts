import { describe, it, expect, afterAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { seed } from '../prisma/seed';

const app = createApp();
afterAll(() => prisma.$disconnect());

describe('Step 1: project, database and sample payers', () => {
  it('health check says the server and database are up, all in fake mode', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', database: 'ok', modes: { ai: 'fake', policy: 'fake', email: 'fake' } });
  });

  it('unknown routes give the standard error shape', async () => {
    const res = await request(app).get('/api/nothing-here');
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(typeof res.body.error.message).toBe('string');
  });

  it('seed adds the two sample payers and is safe to run twice', async () => {
    await seed(prisma);
    await seed(prisma);
    const payers = await prisma.payer.findMany({ orderBy: { name: 'asc' } });
    expect(payers.map(({ name, type, sendBy, address }) => ({ name, type, sendBy, address }))).toEqual([
      { name: 'Sample Health A', type: 'INSURER', sendBy: 'WEBSITE', address: 'https://claims.samplehealtha.example' },
      { name: 'Sample TPA', type: 'TPA', sendBy: 'EMAIL', address: 'preauth@sampletpa.example' },
    ]);
  });

  it('all tables exist', async () => {
    await expect(prisma.patient.count()).resolves.toBeTypeOf('number');
    await expect(prisma.claim.count()).resolves.toBeTypeOf('number');
    await expect(prisma.policy.count()).resolves.toBeTypeOf('number');
    await expect(prisma.document.count()).resolves.toBeTypeOf('number');
    await expect(prisma.message.count()).resolves.toBeTypeOf('number');
    await expect(prisma.auditLog.count()).resolves.toBeTypeOf('number');
  });
});
