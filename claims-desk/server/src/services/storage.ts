import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { STORAGE_DIR } from '../config.js';
import { ALLOWED, type AllowedMime } from '../rules/fileType.js';

/** Only the file name we created is stored, so a path can never point outside storage. */
const fullPath = (fileName: string) => path.join(STORAGE_DIR, path.basename(fileName));

/** Save under a random name, readable only by the server. Returns the stored name. */
export async function saveFile(data: Buffer, mime: AllowedMime) {
  await mkdir(STORAGE_DIR, { recursive: true, mode: 0o700 });
  const fileName = `${randomUUID()}${ALLOWED[mime]}`;
  await writeFile(fullPath(fileName), data, { mode: 0o600, flag: 'wx' });
  return fileName;
}

export const readStored = (fileName: string) => readFile(fullPath(fileName));
export const removeStored = (fileName: string) => unlink(fullPath(fileName)).catch(() => {});
