import express from 'express';
import { healthRouter } from './routes/health.js';
import { claimsRouter } from './routes/claims.js';
import { policiesRouter } from './routes/policies.js';
import { documentsRouter } from './routes/documents.js';
import { paRouter } from './routes/pa.js';
import { repliesRouter } from './routes/replies.js';
import { paymentsRouter } from './routes/payments.js';
import { errorHandler, notFound } from './errors.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', healthRouter);
  app.use('/api', claimsRouter);
  app.use('/api', policiesRouter);
  app.use('/api', documentsRouter);
  app.use('/api', paRouter);
  app.use('/api', repliesRouter);
  app.use('/api', paymentsRouter);
  app.use('/api', notFound);
  app.use(errorHandler);
  return app;
}
