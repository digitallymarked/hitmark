// Rename to hitmark: data written under the old "dial-notes" names must carry over once.
//  - overlay: IndexedDB 'dial-notes' (rounds, history, attachment blobs) + localStorage 'dial-notes:v2:*'
//  - companion: ~/.dial-notes copied to ~/.hitmark on first run, old folder untouched
//  - back-compat: window.__dialNotes getter, /dial-notes.js alias
import { test, expect } from '@playwright/test';
import { once } from 'node:events';
import { createConnection, createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ui, ready, pasteImage, waitThumbs, writeNote, save } from './helpers.mjs';

// Copies every store of database `from` into a fresh database `to` (same schema as store.js),
// then deletes `from`. Runs on a page where the overlay script is blocked, so no connection is open.
const moveDB = (page, from, to) =>
  page.evaluate(
    ([from, to]) =>
      new Promise((resolve, reject) => {
        const open = (name, upgrade) =>
          new Promise((res, rej) => {
            const r = indexedDB.open(name, 1);
            r.onupgradeneeded = () => upgrade && upgrade(r.result);
            r.onsuccess = () => res(r.result);
            r.onerror = () => rej(r.error);
          });
        const readAll = (d, s) =>
          new Promise((res) => {
            const out = [];
            const c = d.transaction(s).objectStore(s).openCursor();
            c.onsuccess = () => (c.result ? (out.push([c.result.primaryKey, c.result.value]), c.result.continue()) : res(out));
          });
        (async () => {
          const src = await open(from);
          const batches = await readAll(src, 'batches');
          const blobs = await readAll(src, 'blobs');
          src.close();
          const dst = await open(to, (d) => {
            d.createObjectStore('batches', { keyPath: 'id' }).createIndex('pageKey', 'pageKey');
            d.createObjectStore('blobs');
          });
          await new Promise((res, rej) => {
            const tx = dst.transaction(['batches', 'blobs'], 'readwrite');
            for (const [, v] of batches) tx.objectStore('batches').put(v);
            for (const [k, v] of blobs) tx.objectStore('blobs').put(v, k);
            tx.oncomplete = res;
            tx.onerror = () => rej(tx.error);
          });
          dst.close();
          await new Promise((res, rej) => {
            const r = indexedDB.deleteDatabase(from);
            r.onsuccess = res;
            r.onerror = () => rej(r.error);
          });
          resolve({ batches: batches.length, blobs: blobs.length });
        })().catch(reject);
      }),
    [from, to],
  );

const dbNames = (page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name).sort());

const summary = (page) =>
  page.evaluate(async () => {
    const h = window.__hitmark;
    const b = h.batch();
    const blobs = [];
    for (const a of b.annotations) for (const att of a.attachments) blobs.push((await h.getBlob(att.blobId || att.id))?.size ?? null);
    return {
      round: b.round,
      notes: b.annotations.map((a) => a.note),
      history: h.history().map((x) => [x.round, x.annotations.map((a) => a.note)]),
      blobs,
      ui: { corner: h.instance.ui.corner, collapsed: !!h.instance.ui.collapsed },
    };
  });

test('overlay: IndexedDB + localStorage from dial-notes are copied to hitmark once', async ({ page }) => {
  // 1. Real data written by the current build: one completed round in History, a draft with an image.
  await page.goto('/demo/');
  await ready(page);
  const pt = async (x, y, text, image) => {
    const tool = ui(page, '.tb[data-action=point]');
    if ((await tool.getAttribute('aria-pressed')) !== 'true') await page.keyboard.press('c');
    await expect(tool).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.click(x, y);
    await writeNote(page, text);
    if (image) {
      await pasteImage(page);
      await waitThumbs(page, 1);
    }
    await save(page);
  };
  await pt(400, 220, 'History note');
  await page.evaluate(() => window.__hitmark.resolveAll()); // archive without the confirm dialog
  await expect.poll(() => page.evaluate(() => window.__hitmark.history().length)).toBe(1);
  await page.waitForTimeout(500); // round exit fade
  await pt(420, 300, 'Draft note with image', true);
  await page.evaluate(() => (window.__hitmark.instance.setCorner('tl'), window.__hitmark.instance.setCollapsed(true)));
  await page.evaluate(() => window.__hitmark.instance.flush());
  const before = await summary(page);
  expect(before.notes).toEqual(['Draft note with image']);
  expect(before.history).toEqual([[1, ['History note']]]);
  expect(before.blobs.length).toBe(1);
  expect(before.blobs[0]).toBeGreaterThan(100);
  expect(before.ui).toEqual({ corner: 'tl', collapsed: true });

  // 2. Turn it into what a pre-rename install left behind: only 'dial-notes' names exist.
  await page.route('**/hitmark.js', (r) => r.abort());
  await page.reload();
  const moved = await moveDB(page, 'hitmark', 'dial-notes');
  expect(moved.batches).toBe(2);
  expect(moved.blobs).toBeGreaterThanOrEqual(1);
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (!k.startsWith('hitmark:')) continue;
      if (k !== 'hitmark:v2:migrated') localStorage.setItem(k.replace(/^hitmark:/, 'dial-notes:'), localStorage.getItem(k));
      localStorage.removeItem(k);
    }
  });
  expect(await dbNames(page)).toEqual(['dial-notes']);
  expect(await page.evaluate(() => Object.keys(localStorage).sort())).toEqual(['dial-notes:v2:ui']);

  // 3. Load hitmark: everything is back, the old database is still there.
  await page.unroute('**/hitmark.js');
  await page.reload();
  await ready(page);
  const after = await summary(page);
  console.log('[migrate] overlay before/after:', JSON.stringify(before), JSON.stringify(after));
  expect(after).toEqual(before);
  await expect(ui(page, '.dot')).toHaveAttribute('data-tip', 'Open hitmark · drag to move');
  expect(await dbNames(page)).toEqual(['dial-notes', 'hitmark']);
  expect(await page.evaluate(() => [localStorage.getItem('hitmark:v2:migrated'), !!localStorage.getItem('dial-notes:v2:ui')])).toEqual(['1', true]);

  // 4. Once only: a note deleted in hitmark does not come back from the old database on reload.
  await page.evaluate(async () => {
    const i = window.__hitmark.instance;
    i.batch.annotations = [];
    await i.flush();
  });
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.__hitmark.batch().annotations.length)).toBe(0);
  expect(await page.evaluate(() => window.__hitmark.history().length)).toBe(1);
});

test('back-compat: window.__dialNotes aliases window.__hitmark; /dial-notes.js serves hitmark.js', async ({ page, request }) => {
  await page.goto('/demo/');
  await ready(page);
  expect(await page.evaluate(() => window.__dialNotes === window.__hitmark && typeof window.__dialNotes.toggle === 'function')).toBe(true);
  const [a, b, c, d] = await Promise.all(['/hitmark.js', '/dial-notes.js', '/hitmark.min.js', '/dial-notes.min.js'].map((p) => request.get(p)));
  for (const r of [a, b, c, d]) expect(r.status()).toBe(200);
  expect(await b.body()).toEqual(await a.body());
  expect(await d.body()).toEqual(await c.body());
  expect((await a.text()).length).toBeGreaterThan((await c.text()).length);
});

// Runs the real CLI with HOME pointed at a temp dir, so homedir() resolves there.
async function runCompanion(home, check) {
  const probe = createServer();
  probe.listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address();
  await new Promise((resolve) => probe.close(resolve));
  const occupied = await new Promise((resolve) => {
    const socket = createConnection(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });
  expect(occupied, `Companion port ${port} already has a listener`).toBe(false);
  const env = { ...process.env, HOME: home };
  delete env.HITMARK_HOME;
  delete env.DIAL_NOTES_HOME;
  const child = spawn(process.execPath, ['bin/hitmark.mjs', 'serve', '--port', String(port)], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (out += d));
  const deadline = Date.now() + 10_000;
  let health = null;
  while (Date.now() < deadline) {
    try {
      health = await (await fetch(`http://127.0.0.1:${port}/api/health`)).json();
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 100));
    }
  }
  try {
    expect(health?.ok, out).toBe(true);
    await check?.(`http://127.0.0.1:${port}`);
    return { health, out };
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill();
      await once(child, 'exit');
    }
  }
}

test('companion: opaque origins require an explicit boolean file opt-in', async () => {
  const home = mkdtempSync(join(tmpdir(), 'hitmark-origin-'));
  const config = join(home, '.hitmark', 'config.json');
  const headers = { Origin: 'null' };
  const denied = async origin => {
    for (const [method, path] of [['GET', 'health'], ['OPTIONS', 'save'], ['POST', 'save']]) {
      const res = await fetch(`${origin}/api/${path}`, { method, headers });
      expect(res.status).toBe(403);
      expect(res.headers.has('access-control-allow-origin')).toBe(false);
    }
  };
  try {
    await runCompanion(home, denied);
    expect(JSON.parse(readFileSync(config, 'utf8')).allowFileOrigin).toBe(false);
    writeFileSync(config, JSON.stringify({ allowFileOrigin: 'true' }));
    await runCompanion(home, denied);
    writeFileSync(config, JSON.stringify({ allowFileOrigin: true }));
    await runCompanion(home, async origin => {
      const res = await fetch(`${origin}/api/health`, { headers });
      expect(res.status).toBe(200);
      expect(res.headers.get('access-control-allow-origin')).toBe('null');
    });
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test('companion: ~/.dial-notes is copied to ~/.hitmark on first run, never deleted, once', async () => {
  const home = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'hitmark-home-migrate-'));
  try {
    const legacy = join(home, '.dial-notes');
    const batch = join(legacy, 'inbox', '20261209-171739-acme-billing');
    mkdirSync(join(batch, 'attachments'), { recursive: true });
    writeFileSync(join(batch, 'notes.md'), '# UI feedback (old)\n');
    writeFileSync(join(batch, 'attachments', '01-a.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const cfg = { port: 4999, host: '127.0.0.1', inboxDir: join(legacy, 'inbox'), allowOrigins: ['http://example.test'], allowFileOrigin: true, maxUploadMB: 123 };
    writeFileSync(join(legacy, 'config.json'), JSON.stringify(cfg, null, 2));

    const first = await runCompanion(home);
    console.log('[migrate] companion first run:', first.out.trim().split('\n')[0]);
    const nu = join(home, '.hitmark');
    expect(first.out).toContain('copied');
    expect(first.health.inboxDir).toBe(join(nu, 'inbox'));
    expect(readFileSync(join(nu, 'inbox', '20261209-171739-acme-billing', 'notes.md'), 'utf8')).toBe('# UI feedback (old)\n');
    expect(existsSync(join(nu, 'inbox', '20261209-171739-acme-billing', 'attachments', '01-a.png'))).toBe(true);
    const newCfg = JSON.parse(readFileSync(join(nu, 'config.json'), 'utf8'));
    expect(newCfg).toEqual({ ...cfg, inboxDir: join(nu, 'inbox') });
    // the old folder is untouched
    expect(JSON.parse(readFileSync(join(legacy, 'config.json'), 'utf8'))).toEqual(cfg);
    expect(existsSync(join(batch, 'notes.md'))).toBe(true);

    // second run: ~/.hitmark exists, nothing is copied again
    writeFileSync(join(legacy, 'inbox', 'late.txt'), 'x');
    const second = await runCompanion(home);
    expect(second.out).not.toContain('copied');
    expect(second.health.inboxDir).toBe(join(nu, 'inbox'));
    expect(existsSync(join(nu, 'inbox', 'late.txt'))).toBe(false);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
