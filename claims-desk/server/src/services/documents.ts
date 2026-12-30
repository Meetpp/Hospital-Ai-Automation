import type { Document, DocumentType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../db.js';
import { AppError } from '../errors.js';
import { detectFileType } from '../rules/fileType.js';
import { readStored, removeStored, saveFile } from './storage.js';
import { DOC_TYPES } from '../providers/ai/schema.js';
import { logAction } from './audit.js';
import { moveClaim } from './claimStatus.js';
import { getAiProvider } from '../providers/ai/index.js';
import { emptyFields, FIELD_KEYS, FieldsSchema, ReadResultSchema, type FieldKey, type Fields } from '../providers/ai/schema.js';
import type { Claim, Prisma } from '@prisma/client';

export const UploadSchema = z.object({ type: z.enum(DOC_TYPES).optional() });

export const DOC_LABEL: Record<DocumentType, string> = {
  POLICY_CARD: 'policy card',
  PHOTO_ID: 'photo ID',
  DOCTOR_NOTE: "doctor's note",
  TEST_REPORT: 'test report',
  FINAL_BILL: 'final bill',
  DISCHARGE_SUMMARY: 'discharge summary',
  OTHER: 'paper',
};

/** What the browser may see about a paper: never the server file path. */
export function publicDocument(d: Document) {
  const { filePath: _f, ...rest } = d;
  return { ...rest, fileUrl: `/api/documents/${d.id}/file` };
}


/** A paper changed after the PA was ready: go back to preparing and mark the old draft out of date. */
/** Papers can be added before the PA request, and later to answer a question or support a request for more. */
const PAPERS_OPEN: Claim['status'][] = ['PA_PREPARING', 'PA_READY', 'PA_QUERY', 'PA_APPROVED', 'FINAL_PREPARING', 'FINAL_READY'];

async function paperChanged(claim: Pick<Claim, 'id' | 'status'>, tx: Prisma.TransactionClient) {
  if (!['PA_READY', 'PA_QUERY', 'PA_APPROVED', 'FINAL_PREPARING', 'FINAL_READY'].includes(claim.status)) return;
  // With a draft ready, a changed paper means the claim must be checked again.
  if (claim.status === 'PA_READY') await moveClaim(claim, 'PA_PREPARING', tx);
  if (claim.status === 'FINAL_READY') await moveClaim(claim, 'FINAL_PREPARING', tx);
  // A draft email lists the attached papers, so any draft is now out of date.
  await tx.message.updateMany({ where: { claimId: claim.id, status: 'DRAFT' }, data: { status: 'OUT_OF_DATE' } });
  await logAction(claim.id, 'A paper changed after the PA was ready: the draft is out of date', tx);
}

/** Ask the AI to read a paper. Its answer is checked; a bad answer is retried once, then the paper is FAILED. */
async function readPaper(doc: Document, data: Buffer, fileName: string, typeChosen: boolean) {
  await prisma.document.update({ where: { id: doc.id }, data: { status: 'READING' } });
  const ai = getAiProvider();
  let lastProblem = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const raw = await ai.readDocument({ data, mimeType: doc.mimeType, fileName, typeHint: doc.type });
      const parsed = ReadResultSchema.safeParse(raw);
      if (parsed.success) {
        const result = parsed.data;
        const updated = await prisma.document.update({
          where: { id: doc.id },
          data: {
            status: 'NEEDS_CHECK',
            type: typeChosen ? doc.type : result.type,
            extracted: result,
            unclearFields: result.unclearFields,
            readError: null,
          },
        });
        await logAction(doc.claimId, `AI read the ${DOC_LABEL[updated.type]}${result.unclearFields.length ? ` (${result.unclearFields.length} unclear)` : ''}`);
        return updated;
      }
      lastProblem = 'The AI answer was not in the expected format.';
    } catch (err) {
      lastProblem = 'The AI could not be reached.';
      console.error('AI reading failed:', (err as Error)?.message);
    }
  }
  const failed = await prisma.document.update({ where: { id: doc.id }, data: { status: 'FAILED', readError: lastProblem } });
  await logAction(doc.claimId, `AI could not read the ${DOC_LABEL[failed.type]}: staff need to type the details`);
  return failed;
}

export async function uploadDocument(claimId: string, file: Express.Multer.File | undefined, type: DocumentType | undefined) {
  if (!file) throw new AppError(400, 'NO_FILE', 'Choose a file to upload.');
  const mime = detectFileType(file.buffer);
  if (!mime) {
    throw new AppError(415, 'WRONG_FILE_TYPE', `"${file.originalname}" is not a JPG, PNG, WebP or PDF file. Take a photo or scan of the paper and try again.`);
  }

  const claim = await prisma.claim.findUnique({ where: { id: claimId } });
  if (!claim) throw new AppError(404, 'NOT_FOUND', 'This claim does not exist.');
  if (!PAPERS_OPEN.includes(claim.status)) {
    throw new AppError(409, 'WRONG_STEP', claim.status === 'POLICY_CHECK' ? 'Confirm the policy before uploading papers.' : 'Papers cannot be added to this claim any more.');
  }

  const fileName = await saveFile(file.buffer, mime);

  let doc: Document;
  try {
    doc = await prisma.$transaction(async (tx) => {
      const created = await tx.document.create({ data: { claimId, type: type ?? 'OTHER', filePath: fileName, mimeType: mime, status: 'UPLOADED' } });
      await logAction(claimId, `Uploaded a ${DOC_LABEL[created.type]} (${mime === 'application/pdf' ? 'PDF' : 'image'}, ${Math.ceil(file.size / 1024)} KB)`, tx);
      await paperChanged(claim, tx);
      return created;
    });
  } catch (err) {
    await removeStored(fileName);
    throw err;
  }
  return publicDocument(await readPaper(doc, file.buffer, file.originalname, type !== undefined));
}

export const ConfirmPaperSchema = z.object({
  type: z.enum(DOC_TYPES).optional(),
  fields: FieldsSchema.partial(),
  /** Unclear fields staff checked against the paper and found right. */
  checkedFields: z.array(z.enum(FIELD_KEYS)).default([]),
  /** Staff confirm a different name on this paper is the same person. */
  nameConfirmed: z.boolean().default(false),
});

/** Save the staff's answer next to the AI's, so AI accuracy can be measured later. */
export async function confirmPaper(id: string, input: z.infer<typeof ConfirmPaperSchema>) {
  const doc = await prisma.document.findUnique({ where: { id }, include: { claim: true } });
  if (!doc) throw new AppError(404, 'NOT_FOUND', 'This paper does not exist.');
  if (doc.status === 'READING') throw new AppError(409, 'STILL_READING', 'The AI is still reading this paper. Wait a moment.');
  if (!PAPERS_OPEN.includes(doc.claim.status)) throw new AppError(409, 'WRONG_STEP', 'Papers on this claim cannot be changed any more.');

  const confirmed: Fields = { ...emptyFields(), ...input.fields };
  const extracted = (doc.extracted as { fields?: Fields } | null)?.fields ?? null;
  // An unclear field stays unclear until staff change it or tick that they checked it.
  const stillUnclear = doc.unclearFields.filter((f) => !input.checkedFields.includes(f as FieldKey) && extracted?.[f as FieldKey] === confirmed[f as FieldKey]);
  const corrections = extracted ? FIELD_KEYS.filter((k) => extracted[k] !== confirmed[k]).length : null;
  const type = input.type ?? doc.type;

  const updated = await prisma.$transaction(async (tx) => {
    const saved = await tx.document.update({
      where: { id },
      data: { type, confirmed, unclearFields: stillUnclear, nameConfirmed: input.nameConfirmed, status: 'CONFIRMED' },
    });
    const parts = [corrections === null ? 'typed by staff' : `${corrections} correction${corrections === 1 ? '' : 's'}`];
    if (stillUnclear.length) parts.push(`${stillUnclear.length} still unclear`);
    if (input.nameConfirmed) parts.push('name difference confirmed');
    await logAction(doc.claimId, `Confirmed the ${DOC_LABEL[type]} (${parts.join(', ')})`, tx);
    await paperChanged(doc.claim, tx);
    return saved;
  });
  return publicDocument(updated);
}

export async function readDocumentFile(id: string) {
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) throw new AppError(404, 'NOT_FOUND', 'This paper does not exist.');
  try {
    return { doc, data: await readStored(doc.filePath) };
  } catch {
    throw new AppError(404, 'FILE_MISSING', 'The file for this paper is missing from storage.');
  }
}
