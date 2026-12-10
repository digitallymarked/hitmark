// Starts the companion with /demo/ served from the frozen fixture (tests/fixtures/demo), so the
// repro and motion scripts keep their coordinates when demo/index.html changes.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export async function startFixtureCompanion(port, env = {}) {
  const child = spawn(process.execPath, ['bin/hitmark.mjs', 'serve', '--port', String(port)], {
    cwd: ROOT,
    env: { ...process.env, HITMARK_DEMO_DIR: 'tests/fixtures/demo', ...env },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(`${origin}/api/health`)).ok) return { origin, url: `${origin}/demo/`, stop: () => child.kill() };
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  child.kill();
  throw new Error(`fixture companion did not start on ${origin}`);
}
