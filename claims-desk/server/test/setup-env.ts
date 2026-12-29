// Point every test at the separate test database before any app code loads.
import { config as loadEnv } from 'dotenv';
import path from 'node:path';

loadEnv({ path: path.resolve(__dirname, '../../.env'), quiet: true });
if (!process.env.TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is not set in .env');
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
process.env.AI_MODE = 'fake';
process.env.POLICY_MODE = 'fake';
process.env.EMAIL_MODE = 'fake';
// Uploaded test papers go to a throwaway folder, never the real storage/.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
process.env.STORAGE_DIR = mkdtempSync(path.join(tmpdir(), 'claims-test-storage-'));
