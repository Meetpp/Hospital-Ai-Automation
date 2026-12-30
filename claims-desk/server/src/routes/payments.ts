import { Router } from 'express';
import { getClaim } from '../services/claims.js';
import { missingMoney, PaymentSchema, recordPayment, writeOffRest, WriteOffSchema } from '../services/payments.js';

export const paymentsRouter = Router();

paymentsRouter.post('/claims/:id/payments', async (req, res) => {
  const payment = await recordPayment(req.params.id, PaymentSchema.parse(req.body));
  res.status(201).json({ payment, claim: await getClaim(req.params.id) });
});

paymentsRouter.post('/claims/:id/write-off', async (req, res) => {
  await writeOffRest(req.params.id, WriteOffSchema.parse(req.body));
  res.json({ claim: await getClaim(req.params.id) });
});

paymentsRouter.get('/money/missing', async (_req, res) => {
  res.json(await missingMoney());
});
