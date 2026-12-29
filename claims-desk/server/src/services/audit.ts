import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '../db.js';
import { CURRENT_USER } from '../config.js';

type Db = PrismaClient | Prisma.TransactionClient;

/** Save who did what and when. There is no login yet, so the actor is "Test staff". */
export function logAction(claimId: string | null, action: string, db: Db = prisma, actor = CURRENT_USER) {
  return db.auditLog.create({ data: { claimId, action, actor } });
}
