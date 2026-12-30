import type { InsurerReply } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError } from '../errors.js';
import { getAiProvider } from '../providers/ai/index.js';
import { ReplyResultSchema, type ReplyResult } from '../providers/ai/schema.js';
import { detectFileType } from '../rules/fileType.js';
import { hasBlock } from '../rules/policyChecks.js';
import { checkReply } from '../rules/replyChecks.js';
import { logAction } from './audit.js';
import { moveClaim } from './claimStatus.js';
import { readStored, removeStored, saveFile } from './storage.js';

export const PasteSchema = z.object({ text: z.string().trim().min(10, 'Paste the whole reply').max(20000, 'The reply is too long to paste. Upload it as a file.') });

const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

/** What the browser may see: never the server file path. */
export function publicReply(r: InsurerReply) {
  const { filePath, ...rest } = r;
  return { ...rest, fileUrl: filePath ? `/api/replies/${r.id}/file` : null };
}

async function readWithAi(reply: InsurerReply, data: Buffer | null, fileName: string) {
  await prisma.insurerReply.update({ where: { id: reply.id }, data: { status: 'READING' } });
  const ai = getAiProvider();
  let problem = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const raw = await ai.readReply({
        file: data && reply.mimeType ? { data, mimeType: reply.mimeType, fileName } : undefined,
        text: reply.text ?? undefined,
      });
      const parsed = ReplyResultSchema.safeParse(raw);
      if (parsed.success) {
        const saved = await prisma.insurerReply.update({
          where: { id: reply.id },
          data: { status: 'NEEDS_CHECK', extracted: parsed.data, decision: parsed.data.decision, readError: null },
        });
        await logAction(reply.claimId, `AI read the insurer's reply: ${parsed.data.decision.toLowerCase()}`);
        return saved;
      }
      problem = 'The AI answer was not in the expected format.';
    } catch (err) {
      problem = 'The AI could not be reached.';
      console.error('AI reply reading failed:', (err as Error)?.message);
    }
  }
  const failed = await prisma.insurerReply.update({ where: { id: reply.id }, data: { status: 'FAILED', readError: problem } });
  await logAction(reply.claimId, "AI could not read the insurer's reply: staff need to fill it in");
  return failed;
}

export async function addReply(claimId: string, file: Express.Multer.File | undefined, text: string | undefined) {
  const claim = await prisma.claim.findUnique({ where: { id: claimId } });
  if (!claim) throw new AppError(404, 'NOT_FOUND', 'This claim does not exist.');
  if (claim.status !== 'PA_SENT') throw new AppError(409, 'WRONG_STEP', 'Add a reply after the PA request is sent.');
  if (!file && !text) throw new AppError(400, 'NO_REPLY', 'Upload the reply or paste its text.');
  if (file && text) throw new AppError(400, 'BAD_INPUT', 'Upload a file or paste text, not both.');

  let reply: InsurerReply;
  if (file) {
    const mime = detectFileType(file.buffer);
    if (!mime) throw new AppError(415, 'WRONG_FILE_TYPE', `"${file.originalname}" is not a JPG, PNG, WebP or PDF file. Paste the text instead, or save the reply as a PDF.`);
    const fileName = await saveFile(file.buffer, mime);
    try {
      reply = await prisma.insurerReply.create({ data: { claimId, source: 'UPLOAD', filePath: fileName, mimeType: mime } });
    } catch (err) {
      await removeStored(fileName);
      throw err;
    }
  } else {
    reply = await prisma.insurerReply.create({ data: { claimId, source: 'PASTE', text: PasteSchema.parse({ text }).text } });
  }
  await logAction(claimId, `Added the insurer's reply (${file ? 'file' : 'pasted text'})`);
  return publicReply(await readWithAi(reply, file?.buffer ?? null, file?.originalname ?? ''));
}

export const ConfirmReplySchema = z.object({
  decision: z.enum(['APPROVED', 'QUERY', 'DENIED']),
  approvedAmount: z.number().int().min(0).nullable().default(null),
  referenceNo: z.string().trim().max(100).nullable().default(null).transform((v) => v || null),
  questions: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  denialReason: z.string().trim().max(1000).nullable().default(null).transform((v) => v || null),
  matchConfirmed: z.boolean().default(false),
});

const NEXT = { APPROVED: 'PA_APPROVED', QUERY: 'PA_QUERY', DENIED: 'PA_DENIED' } as const;

/** Staff confirm the reply. Only now does the claim change status: the AI never changes it. */
export async function confirmReply(id: string, input: z.infer<typeof ConfirmReplySchema>) {
  const reply = await prisma.insurerReply.findUnique({ where: { id }, include: { claim: { include: { patient: true, policy: true } } } });
  if (!reply) throw new AppError(404, 'NOT_FOUND', 'This reply does not exist.');
  if (reply.status === 'READING') throw new AppError(409, 'STILL_READING', 'The AI is still reading this reply. Wait a moment.');
  if (reply.status === 'CONFIRMED') throw new AppError(409, 'ALREADY_CONFIRMED', 'This reply is already confirmed.');
  const c = reply.claim;
  if (c.status !== 'PA_SENT') throw new AppError(409, 'WRONG_STEP', 'This claim is not waiting for a reply.');

  const ai = reply.extracted as ReplyResult | null;
  const facts = {
    ...input,
    // Only what the decision needs is kept, so a stray amount on a denial cannot slip through.
    approvedAmount: input.decision === 'APPROVED' ? input.approvedAmount : null,
    questions: input.decision === 'QUERY' ? input.questions : [],
    denialReason: input.decision === 'DENIED' ? input.denialReason : null,
    patientName: ai?.patientName ?? null,
    memberId: ai?.memberId ?? null,
  };
  const checks = checkReply(facts, { patientName: c.patient.name, memberId: c.policy?.memberId ?? null, expectedCost: c.expectedCost });
  if (hasBlock(checks)) throw new AppError(409, 'CHECKS_BLOCK', checks.find((x) => x.level === 'BLOCK')!.message);

  const saved = await prisma.$transaction(async (tx) => {
    const r = await tx.insurerReply.update({
      where: { id },
      data: { status: 'CONFIRMED', decision: facts.decision, matchConfirmed: facts.matchConfirmed, confirmed: { decision: facts.decision, approvedAmount: facts.approvedAmount, referenceNo: facts.referenceNo, questions: facts.questions, denialReason: facts.denialReason } },
    });
    await moveClaim(c, NEXT[facts.decision], tx, {
      ...(facts.decision === 'APPROVED' ? { approvedAmount: facts.approvedAmount } : {}),
      ...(facts.referenceNo ? { insurerRef: facts.referenceNo } : {}),
    });
    const what = facts.decision === 'APPROVED' ? `approved ${rupees(facts.approvedAmount!)}` : facts.decision === 'QUERY' ? `${facts.questions.length} question(s)` : 'denied';
    await logAction(c.id, `Confirmed the insurer's reply: ${what}${facts.referenceNo ? ` (ref ${facts.referenceNo})` : ''}`, tx);
    return r;
  });
  return publicReply(saved);
}

export async function readReplyFile(id: string) {
  const r = await prisma.insurerReply.findUnique({ where: { id } });
  if (!r?.filePath || !r.mimeType) throw new AppError(404, 'NOT_FOUND', 'This reply has no file.');
  try {
    return { mimeType: r.mimeType, data: await readStored(r.filePath) };
  } catch {
    throw new AppError(404, 'FILE_MISSING', 'The file for this reply is missing from storage.');
  }
}
