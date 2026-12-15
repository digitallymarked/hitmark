import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, unlink } from 'node:fs/promises';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const scope = { projectKey: 'acme', reviewId: 'billing', buildId: 'demo-1' };
const maxBytes = 20 * 1024 * 1024;
const origin = 'http://127.0.0.1:8081';
const packet = () => ({ version: 1, ...scope, guestId: 'guest-1', submissionId: 'submission-1', name: '', notes: [{
  id: 'note-1', kind: 'point', route: '/', note: 'Check the title', viewport: { width: 900, height: 600 },
  point: { x: 0, y: 1.5 }, attachments: [],
}] });

async function scratch(t) {
  const root = await mkdtemp(join(process.env.HITMARK_REVIEW_TEST_SCRATCH ?? tmpdir(), 'hitmark-receiver-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  return root;
}

async function receiver(t, options = {}) {
  const { startReceiver } = await import('../bin/review-receiver.mjs');
  const server = await startReceiver({ port: 0, allowedOrigin: origin, scope, spoolRoot: await scratch(t), ...options });
  t.after(() => server.close());
  return server;
}

function post(url, token, value = packet(), headers = {}) {
  return fetch(url, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...headers },
    body: typeof value === 'string' ? value : JSON.stringify(value),
  });
}

function raw(url, options, chunks = []) {
  return new Promise((resolve, reject) => {
    const req = request(url, options, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    for (const chunk of chunks) req.write(chunk);
    req.end();
  });
}

test('demo uses distinct origins with a guarded owner inbox and no token in static pages', async t => {
  const { startDemo } = await import('../bin/review.mjs');
  const server = await startDemo({ guestPort: 0, ownerPort: 0, receiverPort: 0, spoolRoot: await scratch(t) });
  t.after(() => server.close());
  const guest = new URL(server.guest);
  const owner = new URL(server.owner);
  assert.notEqual(guest.origin, owner.origin);
  for (const [site, role] of [[guest, 'guest'], [owner, 'owner']]) {
    const html = await (await fetch(site)).text();
    assert.match(html, /Acme · Billing/);
    assert.match(html, new RegExp(`data-role="${role}"`));
    assert.doesNotMatch(html, /(?:src="\/hitmark\.js"|"token"|authorization)/i);
    for (const [path, status] of [['/assets/avatar.jpg', 200], ['/src/review-packet.js', 200], ['/package.json', 404], ['/src/review.d.ts', 404], ['/demo/stress.html', 404]]) {
      assert.equal((await fetch(new URL(path, site))).status, status, path);
    }
  }
  const grantURL = new URL('/api/review-capability', guest);
  const inboxURL = new URL('/api/review-inbox', owner);
  const guard = { 'Sec-Fetch-Site': 'same-origin', 'X-Hitmark-Review': 'local' };
  assert.equal((await fetch(grantURL, { method: 'POST' })).status, 403);
  assert.equal((await fetch(grantURL, { method: 'POST', headers: { ...guard, Origin: owner.origin } })).status, 403);
  const grant = await fetch(grantURL, { method: 'POST', headers: { ...guard, Origin: guest.origin } });
  assert.equal(grant.status, 200);
  const { token, url } = await grant.json();
  assert.equal((await post(url, token, packet(), { Origin: guest.origin })).status, 201);
  assert.equal((await fetch(new URL(inboxURL.pathname, guest), { headers: guard })).status, 404);
  assert.equal((await fetch(new URL(inboxURL.pathname, url), { headers: guard })).status, 404);
  assert.equal((await fetch(inboxURL)).status, 403);
  assert.equal((await fetch(inboxURL, { headers: { ...guard, Origin: guest.origin } })).status, 403);
  assert.equal(await raw(inboxURL, { headers: { ...guard, Host: 'example.invalid' } }), 403);
  const inbox = await fetch(inboxURL, { headers: guard });
  assert.equal(inbox.status, 200);
  assert.equal(inbox.headers.get('access-control-allow-origin'), null);
  assert.deepEqual(await inbox.json(), [packet()]);
});

test('receiver accepts the exact browser origin and a private standalone capability, with a durable idempotent receipt', async t => {
  const server = await receiver(t);
  const { token, url } = JSON.parse(await readFile(server.capabilityFile, 'utf8'));
  assert.equal(url, server.url);
  assert.equal((await stat(server.capabilityFile)).mode & 0o777, 0o600);
  assert.equal((await stat(server.spool)).mode & 0o777, 0o700);
  const [first, retry] = await Promise.all([post(url, token), post(url, token, Object.fromEntries(Object.entries(packet()).reverse()))]);
  assert.deepEqual([first.status, retry.status].sort(), [200, 201]);
  const result = await first.json();
  assert.equal(result.ok, true);
  assert.match(result.receipt, /^[a-f0-9]{64}$/);
  assert.deepEqual(await retry.json(), result);
  const files = await readdir(server.spool);
  assert.ok(files.includes(`${result.receipt}.hitmark`));
  const acceptedFile = join(server.spool, `${result.receipt}.hitmark`);
  assert.equal((await stat(acceptedFile)).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(await readFile(acceptedFile, 'utf8')), packet());
  assert.equal((await post(url, token, { ...packet(), name: 'changed' })).status, 409);
});

test('receiver rejects wrong Host and Origin; CORS preflight alone does not grant authorization', async t => {
  const server = await receiver(t);
  const { url, token } = JSON.parse(await readFile(server.capabilityFile, 'utf8'));
  assert.equal(await raw(url, { headers: { Host: 'wrong.invalid' } }), 403);
  assert.equal((await fetch(url)).status, 405);
  assert.equal((await post(url, token, packet(), { Origin: 'http://localhost:8081' })).status, 403);
  const preflight = await fetch(url, { method: 'OPTIONS', headers: {
    Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type',
  } });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), origin);
  assert.equal(preflight.headers.get('access-control-allow-credentials'), null);
  assert.equal((await post(url, 'wrong')).status, 401);
  assert.deepEqual(await readdir(server.spool), ['capability.json']);
});

test('receiver rejects mismatched scope, malformed and oversized application/json bodies', async t => {
  const server = await receiver(t);
  const { url, token } = JSON.parse(await readFile(server.capabilityFile, 'utf8'));
  const headers = { Origin: origin, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  assert.equal((await post(url, token, { ...packet(), buildId: 'stale' })).status, 403);
  assert.equal((await post(url, token, 'not json')).status, 400);
  assert.equal((await post(url, token, { ...packet(), unknown: 1 })).status, 422);
  assert.equal((await post(url, token, packet(), { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal(await raw(url, { method: 'POST', headers: { ...headers, 'Content-Length': maxBytes + 1 } }), 413);
  assert.equal(await raw(url, { method: 'POST', headers: { ...headers, 'Transfer-Encoding': 'chunked' } }, [Buffer.alloc(maxBytes + 1)]), 413);
  assert.deepEqual(await readdir(server.spool), ['capability.json']);
});

test('receiver rejects requests from a different guest or a revoked capability', async t => {
  const server = await receiver(t);
  const { url, token } = JSON.parse(await readFile(server.capabilityFile, 'utf8'));
  assert.equal((await post(url, token)).status, 201);
  assert.equal((await post(url, token, { ...packet(), guestId: 'guest-2' })).status, 403);
  await unlink(server.capabilityFile);
  assert.equal((await post(url, token)).status, 401);
});

test('receiver rate-limits an authenticated guest', async t => {
  const { capabilityFile } = await receiver(t);
  const { url, token } = JSON.parse(await readFile(capabilityFile, 'utf8'));
  assert.equal((await post(url, token)).status, 201);
  for (let i = 0; i < 11; i++) assert.equal((await post(url, token)).status, 200);
  assert.equal((await post(url, token)).status, 429);
});

test('expired receiver stops accepting feedback and removes the capability file', async t => {
  const { capabilityFile, expiresAt } = await receiver(t, { ttlMs: 250 });
  const { url, token } = JSON.parse(await readFile(capabilityFile, 'utf8'));
  await new Promise(resolve => setTimeout(resolve, new Date(expiresAt).getTime() - Date.now() + 50));
  assert.equal((await post(url, token)).status, 410);
  await assert.rejects(stat(capabilityFile), { code: 'ENOENT' });
});

test('receiver enforces a session count quota independently of guest capabilities', async t => {
  const server = await receiver(t, { demo: true });
  let current;
  for (let i = 0; i <= 100; i++) {
    const group = Math.floor(i / 10);
    if (i % 10 === 0) current = server.issueGuest();
    const { url, token } = current;
    const value = { ...packet(), guestId: `guest-${group}`, submissionId: `submission-${i}` };
    assert.equal((await post(url, token, value)).status, i < 100 ? 201 : 507);
  }
  assert.equal((await readdir(server.spool)).length, 100);
});

test('receiver rejects a symlinked spool parent before writing through it', async t => {
  const { startReceiver } = await import('../bin/review-receiver.mjs');
  const scratchDir = await scratch(t);
  const target = join(scratchDir, 'target');
  const alias = join(scratchDir, 'alias');
  await mkdir(target, { mode: 0o700 });
  await symlink(target, alias);
  await assert.rejects(startReceiver({ allowedOrigin: origin, scope, spoolRoot: join(alias, 'nested'), port: 0 }), /real spool path/);
  assert.deepEqual(await readdir(target), []);
});
