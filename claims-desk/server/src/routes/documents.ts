import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { AppError } from '../errors.js';
import { MAX_FILE_BYTES } from '../rules/fileType.js';
import { confirmPaper, ConfirmPaperSchema, readDocumentFile, uploadDocument, UploadSchema } from '../services/documents.js';

export const documentsRouter = Router();

// Kept in memory (10 MB at most) so the real type is checked before anything is written to disk.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5 } }).single('file');

const oneFile: RequestHandler = (req, res, next) =>
  upload(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'FILE_TOO_LARGE', 'The file is bigger than 10 MB. Take a smaller photo or scan and try again.'));
      return next(new AppError(400, 'BAD_UPLOAD', 'Upload one file at a time, in the "file" field.'));
    }
    next(err);
  });

documentsRouter.post('/claims/:id/documents', oneFile, async (req, res) => {
  const { type } = UploadSchema.parse(req.body ?? {});
  const document = await uploadDocument(req.params.id as string, req.file, type);
  res.status(201).json({ document });
});

documentsRouter.get('/documents/:id/file', async (req, res) => {
  const { doc, data } = await readDocumentFile(req.params.id);
  res.set({
    'Content-Type': doc.mimeType,
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
  });
  res.send(data);
});

documentsRouter.patch('/documents/:id/confirm', async (req, res) => {
  const document = await confirmPaper(req.params.id, ConfirmPaperSchema.parse(req.body));
  res.json({ document });
});
