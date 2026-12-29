import { Router } from 'express';
import { prisma } from '../db.js';
import { config } from '../config.js';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  let database = 'ok';
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    database = 'down';
  }
  res.status(database === 'ok' ? 200 : 503).json({
    status: database === 'ok' ? 'ok' : 'error',
    database,
    modes: { ai: config.AI_MODE, policy: config.POLICY_MODE, email: config.EMAIL_MODE },
  });
});
