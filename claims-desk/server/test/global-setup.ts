import { execSync } from 'node:child_process';
import { config as loadEnv } from 'dotenv';
import path from 'node:path';

// Apply all migrations to the test database once before the tests run.
export default function setup() {
  loadEnv({ path: path.resolve(__dirname, '../../.env'), quiet: true });
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: process.env.TEST_DATABASE_URL },
    stdio: 'pipe',
  });
}
