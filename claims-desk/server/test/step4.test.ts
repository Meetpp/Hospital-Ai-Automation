import { describe, it, expect, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { readdirSync } from 'node:fs';
import { createApp } from '../src/app';
import { prisma } from '../src/db';
import { STORAGE_DIR } from '../src/config';
import { claimReadyForPapers, FILES, resetClaims } from './helpers';

const app = createApp();
beforeEach(resetClaims);
afterAll(() => prisma.$disconnect());

const upload = (id: string, data: Buffer, filename: string, type?: string) => {
  const r = request(app).post(`/api/claims/${id}/documents`);
  if (type) r.field('type', type);
  return r.attach('file', data, filename);
};

describe('Step 4: paper upload and private storage', () => {
  it.each([
    ['jpg', 'image/jpeg', 'card.jpg'],
    ['png', 'image/png', 'id.png'],
    ['webp', 'image/webp', 'note.webp'],
    ['pdf', 'application/pdf', 'report.pdf'],
  ] as const)('accepts a real %s file and saves it under a random name', async (kind, mime, name) => {
    const id = await claimReadyForPapers(app);
    const res = await upload(id, FILES[kind], name, 'POLICY_CARD');
    expect(res.status).toBe(201);
    expect(res.body.document).toMatchObject({ mimeType: mime, status: 'NEEDS_CHECK', type: 'POLICY_CARD' });
    expect(res.body.document.filePath).toBeUndefined(); // server path is never sent to the browser
    const saved = await prisma.document.findUniqueOrThrow({ where: { id: res.body.document.id } });
    expect(saved.filePath).toMatch(/^[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/);
    expect(saved.filePath).not.toContain(name.split('.')[0]);
    expect(readdirSync(STORAGE_DIR)).toContain(saved.filePath);
  });

  it('refuses a file that only pretends to be a JPG, with a clear message', async () => {
    const id = await claimReadyForPapers(app);
    const res = await upload(id, Buffer.from('<script>alert(1)</script>'), 'photo.jpg');
    expect(res.status).toBe(415);
    expect(res.body.error).toMatchObject({ code: 'WRONG_FILE_TYPE' });
    expect(res.body.error.message).toContain('is not a JPG, PNG, WebP or PDF');
    expect(await prisma.document.count()).toBe(0);
  });

  it('refuses a file over 10 MB, with a clear message', async () => {
    const id = await claimReadyForPapers(app);
    const big = Buffer.concat([FILES.pdf, Buffer.alloc(10 * 1024 * 1024)]);
    const res = await upload(id, big, 'huge.pdf');
    expect(res.status).toBe(413);
    expect(res.body.error).toMatchObject({ code: 'FILE_TOO_LARGE' });
    expect(res.body.error.message).toContain('bigger than 10 MB');
  });

  it('asks for a file when none is sent, and refuses an unknown paper type', async () => {
    const id = await claimReadyForPapers(app);
    const none = await request(app).post(`/api/claims/${id}/documents`).field('type', 'PHOTO_ID');
    expect(none.status).toBe(400);
    expect(none.body.error.message).toBe('Choose a file to upload.');
    const badType = await upload(id, FILES.jpg, 'a.jpg', 'PASSPORT');
    expect(badType.status).toBe(400);
  });

  it('refuses papers before the policy is confirmed', async () => {
    const c = await request(app).post('/api/claims').send({ patientName: 'Neha Kapoor', mobile: '9000000001' });
    const res = await upload(c.body.claim.id, FILES.jpg, 'a.jpg');
    expect(res.status).toBe(409);
    expect(res.body.error.message).toBe('Confirm the policy before uploading papers.');
  });

  it('shows the paper back with safe headers, and it appears on the claim and in history', async () => {
    const id = await claimReadyForPapers(app);
    const up = await upload(id, FILES.png, 'id.png', 'PHOTO_ID');
    const file = await request(app).get(up.body.document.fileUrl).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(file.status).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
    expect(file.headers['cache-control']).toContain('no-store');
    expect(Buffer.compare(file.body, FILES.png)).toBe(0);

    const claim = (await request(app).get(`/api/claims/${id}`)).body.claim;
    expect(claim.documents).toHaveLength(1);
    expect(claim.documents[0].filePath).toBeUndefined();
    expect(claim.history.map((h: { action: string }) => h.action)).toContain('Uploaded a photo ID (image, 1 KB)');
  });

  it('unknown paper gives a clear 404', async () => {
    const res = await request(app).get('/api/documents/nope/file');
    expect(res.status).toBe(404);
    expect(res.body.error.message).toBe('This paper does not exist.');
  });

  it('a new paper after PA_READY moves the claim back and marks the draft out of date', async () => {
    const id = await claimReadyForPapers(app);
    await prisma.claim.update({ where: { id }, data: { status: 'PA_READY' } });
    const draft = await prisma.message.create({ data: { claimId: id, kind: 'PA_REQUEST', subject: 's', body: 'b', status: 'DRAFT' } });
    expect((await upload(id, FILES.pdf, 'extra.pdf')).status).toBe(201);
    expect((await prisma.claim.findUniqueOrThrow({ where: { id } })).status).toBe('PA_PREPARING');
    expect((await prisma.message.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe('OUT_OF_DATE');
  });
});
