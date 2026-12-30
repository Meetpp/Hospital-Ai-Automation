import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { AppError } from '../errors.js';
import { MAX_FILE_BYTES } from '../rules/fileType.js';
import { getClaim } from '../services/claims.js';
import { addReply, confirmReply, ConfirmReplySchema, readReplyFile } from '../services/replies.js';

export const repliesRouter = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5, fieldSize: 25_000 } }).single('file');
const optionalFile: RequestHandler = (req, res, next) =>
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'FILE_TOO_LARGE', 'The file is bigger than 10 MB. Paste the text instead.'));
      return next(new AppError(400, 'BAD_UPLOAD', 'Upload one file at a time, in the "file" field.'));
    }
    next(err);
  });

repliesRouter.post('/claims/:id/replies', optionalFile, async (req, res) => {
  const text = typeof req.body?.text === 'string' && req.body.text.trim() ? req.body.text : undefined;
  const reply = await addReply(req.params.id as string, req.file, text);
  res.status(201).json({ reply, claim: await getClaim(req.params.id as string) });
});

repliesRouter.patch('/replies/:id/confirm', async (req, res) => {
  const reply = await confirmReply(req.params.id, ConfirmReplySchema.parse(req.body));
  res.json({ reply, claim: await getClaim(reply.claimId) });
});

repliesRouter.get('/replies/:id/file', async (req, res) => {
  const { mimeType, data } = await readReplyFile(req.params.id);
  res.set({
    'Content-Type': mimeType,
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
  });
  res.send(data);
});
