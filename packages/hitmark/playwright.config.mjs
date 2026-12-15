import { defineConfig } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Tests run the companion on its own port and a throwaway home, so they never touch
// ~/.hitmark or a companion you already have running on 4999.
export const PORT = Number(process.env.HITMARK_TEST_PORT || 4997);
export const TEST_HOME = process.env.HITMARK_TEST_HOME || join(tmpdir(), 'hitmark-test-home');
process.env.HITMARK_TEST_HOME = TEST_HOME;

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
    command: `node bin/hitmark.mjs serve --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/api/health`,
    reuseExistingServer: false,
    env: { HITMARK_HOME: TEST_HOME, HITMARK_DEMO_DIR: 'tests/fixtures/demo' }, // frozen demo, see tests/fixtures/demo/README.md
    stdout: 'pipe',
  },
});
