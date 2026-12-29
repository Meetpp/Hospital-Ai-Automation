import { config as loadEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { z } from 'zod';

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(here, '../..');
loadEnv({ path: path.join(ROOT_DIR, '.env'), quiet: true });

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
  HOST: z.literal('127.0.0.1', {
    error: 'HOST must be 127.0.0.1: there is no login yet, so the server must not be reachable from other machines.',
  }).default('127.0.0.1'),
  PORT: z.coerce.number().int().positive().default(4000),
  AI_MODE: z.enum(['fake', 'gemini']).default('fake'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  POLICY_MODE: z.enum(['fake', 'eka']).default('fake'),
  EMAIL_MODE: z.enum(['fake', 'gmail']).default('fake'),
  STORAGE_DIR: z.string().optional(),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  // Print only field names and messages, never values (keys must not reach logs).
  const problems = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Bad settings in .env:\n${problems}`);
}
if (parsed.data.AI_MODE === 'gemini' && !parsed.data.GEMINI_API_KEY) {
  throw new Error('AI_MODE is "gemini" but GEMINI_API_KEY is empty. Set the key or use AI_MODE=fake.');
}

export const config = parsed.data;
export const STORAGE_DIR = parsed.data.STORAGE_DIR ?? path.join(ROOT_DIR, 'storage');
export const CURRENT_USER = 'Test staff';
