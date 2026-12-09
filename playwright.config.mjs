import { defineConfig } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Tests run the companion on its own port and a throwaway home, so they never touch
// ~/.dial-notes or a companion you already have running on 4999.
export const PORT = 4997;
export const TEST_HOME = process.env.DIAL_NOTES_TEST_HOME || join(tmpdir(), 'dial-notes-test-home');
process.env.DIAL_NOTES_TEST_HOME = TEST_HOME;

export default defineConfig({
  testDir: 'tests',
  testMatch: /.*\.spec\.mjs/,
  timeout: 60_000,
  workers: 1,
  reporter: [['list']],
  use: {
    headless: true,
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 800 },
    browserName: 'chromium',
    actionTimeout: 10_000,
  },
  webServer: {
    command: `node bin/dial-notes.mjs serve --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    env: { DIAL_NOTES_HOME: TEST_HOME },
    stdout: 'pipe',
  },
});
