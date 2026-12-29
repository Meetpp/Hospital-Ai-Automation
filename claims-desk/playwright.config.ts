import { defineConfig, devices } from '@playwright/test';
import { config as loadEnv } from 'dotenv';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

// The journey test runs its own server (port 4010) and screens (port 5190) on the separate
// claims_test database, in fake mode, so it never touches the dev app or its data.
loadEnv({ path: path.join(__dirname, '.env'), quiet: true });
const API_PORT = '4010';
const WEB_PORT = '5190';
const serverEnv = {
  ...(process.env as Record<string, string>),
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? '',
  PORT: API_PORT,
  AI_MODE: 'fake',
  POLICY_MODE: 'fake',
  EMAIL_MODE: 'fake',
  STORAGE_DIR: mkdtempSync(path.join(tmpdir(), 'claims-e2e-storage-')),
};

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${WEB_PORT}`,
    channel: 'chrome', // the Chrome already installed on this computer
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], channel: 'chrome' } },
    { name: 'phone-360', use: { viewport: { width: 360, height: 760 }, isMobile: true, hasTouch: true, channel: 'chrome' } },
  ],
  webServer: [
    {
      command: 'npx prisma migrate deploy && npx tsx prisma/seed.ts && npx tsx src/index.ts',
      cwd: path.join(__dirname, 'server'),
      env: serverEnv,
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      command: 'npx vite',
      cwd: path.join(__dirname, 'web'),
      env: { ...(process.env as Record<string, string>), WEB_PORT, API_PORT },
      url: `http://127.0.0.1:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
