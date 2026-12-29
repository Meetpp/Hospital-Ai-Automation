import { Router } from 'express';
import { getClaim } from '../services/claims.js';
import { closeClaim, CloseSchema, confirmPolicy, ConfirmSchema, savePolicy, SavePolicySchema, searchPolicy, SearchSchema } from '../services/policies.js';

export const policiesRouter = Router();

policiesRouter.post('/claims/:id/policy/search', async (req, res) => {
  const results = await searchPolicy(req.params.id, SearchSchema.parse(req.body));
  res.json({ results });
});

policiesRouter.put('/claims/:id/policy', async (req, res) => {
  await savePolicy(req.params.id, SavePolicySchema.parse(req.body));
  res.json({ claim: await getClaim(req.params.id) });
});

policiesRouter.post('/claims/:id/policy/confirm', async (req, res) => {
  await confirmPolicy(req.params.id, ConfirmSchema.parse(req.body ?? {}));
  res.json({ claim: await getClaim(req.params.id) });
});

policiesRouter.post('/claims/:id/close', async (req, res) => {
  await closeClaim(req.params.id, CloseSchema.parse(req.body));
  res.json({ claim: await getClaim(req.params.id) });
});
