import { Router } from 'express';
import { getClaim } from '../services/claims.js';
import { draftPa, editMessage, EditMessageSchema, sendMessage, SendSchema } from '../services/pa.js';

export const paRouter = Router();

paRouter.post('/claims/:id/pa/draft', async (req, res) => {
  const message = await draftPa(req.params.id);
  res.status(201).json({ message, claim: await getClaim(req.params.id) });
});

paRouter.patch('/messages/:id', async (req, res) => {
  res.json({ message: await editMessage(req.params.id, EditMessageSchema.parse(req.body)) });
});

paRouter.post('/messages/:id/send', async (req, res) => {
  const { idempotencyKey } = SendSchema.parse({ idempotencyKey: req.get('Idempotency-Key') ?? req.body?.idempotencyKey });
  const { message, replayed } = await sendMessage(req.params.id, idempotencyKey);
  res.status(replayed ? 200 : 201).json({ message, replayed, claim: await getClaim(message.claimId) });
});
