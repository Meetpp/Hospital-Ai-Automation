import { Router } from 'express';
import { createClaim, getClaim, listClaims, NewClaimSchema } from '../services/claims.js';

export const claimsRouter = Router();

claimsRouter.post('/claims', async (req, res) => {
  const input = NewClaimSchema.parse(req.body);
  const claim = await createClaim(input);
  res.status(201).json({ claim });
});

claimsRouter.get('/claims', async (_req, res) => {
  res.json({ claims: await listClaims() });
});

claimsRouter.get('/claims/:id', async (req, res) => {
  res.json({ claim: await getClaim(req.params.id) });
});
