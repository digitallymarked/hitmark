import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, symlink, unlink } from 'node:fs/promises';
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
  // macOS tmpdir() often starts with /var, a symlink rejected by the spool guard.
  const parent = await realpath(process.env.HITMARK_REVIEW_TEST_SCRATCH ?? tmpdir());
  const root = await mkdtemp(join(parent, 'hitmark-receiver-'));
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
  const [entry] = await inbox.json();
  assert.deepEqual(Object.keys(entry).sort(), ['at', 'receipt', 'size']);
  const file = await fetch(inboxURL + '/' + entry.receipt, { headers: guard });
  assert.deepEqual(await file.json(), packet());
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
    Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'authorization,content-type,x-hitmark-link',
  } });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-headers'), /X-Hitmark-Link/i);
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

test('receiver allows a different guest but rejects a revoked capability', async t => {
  const server = await receiver(t);
  const { url, token } = JSON.parse(await readFile(server.capabilityFile, 'utf8'));
  assert.equal((await post(url, token)).status, 201);
  assert.equal((await post(url, token, { ...packet(), guestId: 'guest-2' })).status, 201);
  await unlink(server.capabilityFile);
  assert.equal((await post(url, token)).status, 401);
});

test('receiver rate-limits an authenticated guest', async t => {
  const { capabilityFile } = await receiver(t);
  const { url, token } = JSON.parse(await readFile(capabilityFile, 'utf8'));
  assert.equal((await post(url, token)).status, 201);
  for (let i = 0; i < 59; i++) assert.equal((await post(url, token)).status, 200);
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
  for (let i = 0; i <= 500; i++) {
    const group = Math.floor(i / 50);
    if (i % 50 === 0) current = server.issueGuest();
    const { url, token } = current;
    const value = { ...packet(), guestId: `guest-${group}`, submissionId: `submission-${i}` };
    assert.equal((await post(url, token, value)).status, i < 500 ? 201 : 507);
  }
  assert.equal((await readdir(server.spool)).length, 500);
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

const guard = { 'Sec-Fetch-Site': 'same-origin', 'X-Hitmark-Review': 'local' };
function api(site, path, method = 'GET', body, headers = {}) {
  return fetch(new URL('/api/review-' + path, site), {
    method, headers: { ...guard, ...headers }, body: JSON.stringify(body),
  });
}

function upload(grant, site, body, link) {
  return fetch(grant.url, { method: 'POST', body, headers: {
    Origin: new URL(site).origin, Authorization: 'Bearer ' + grant.token, 'Content-Type': 'application/zip',
    ...(link && { 'X-Hitmark-Link': link }),
  } });
}

const submission = (id, via = 'typed') => ({
  version: 2, ...scope, reviewer: { id, name: 'Edited name', color: 'violet', via },
  submissionId: 'first', sentAt: new Date().toISOString(), device: 'private device',
  notes: packet().notes, reactions: [],
});

test('standalone accepts typed ZIPs, rejects personal links, malformed archives and oversized files', async t => {
  const { buildHitmark } = await import('../src/review-packet.js');
  const { makeZip } = await import('../src/zip.js');
  const server = await receiver(t);
  const grant = JSON.parse(await readFile(server.capabilityFile));
  const value = submission('a'.repeat(32));
  const zip = await buildHitmark(value);
  assert.equal((await upload(grant, origin, zip)).status, 201);
  assert.equal((await upload(grant, origin, zip)).status, 200);
  assert.equal((await upload(grant, origin, 'bad')).status, 400);
  value.reviewer.via = 'link';
  assert.equal((await upload(grant, origin, await buildHitmark(value), 'fake')).status, 403);
  value.reviewer.via = 'typed';
  value.notes[0].attachments.push({ name: 'file.txt', type: 'text/plain', size: 52428801, sha256: 'a'.repeat(64) });
  const oversized = await makeZip([{ name: 'packet.json', data: JSON.stringify(value) }]);
  const response = await upload(grant, origin, oversized);
  assert.equal(response.status, 422);
  assert.match((await response.json()).error, /50 MiB/);
  assert.ok((await readdir(server.spool)).every(name => !name.endsWith('.pending')));
});

test('personal links across devices, private inbox bytes and published reaction counts', async t => {
  const { startDemo } = await import('../bin/review.mjs');
  const { buildHitmark, sha256 } = await import('../src/review-packet.js');
  const server = await startDemo({ guestPort: 0, ownerPort: 0, receiverPort: 0, spoolRoot: await scratch(t) });
  t.after(() => server.close());
  const { owner, guest } = server;
  assert.deepEqual(await (await api(owner, 'links')).json(), []);
  assert.equal((await api(guest, 'links')).status, 404);
  const link = await (await api(owner, 'links', 'POST', { name: 'Dana R.', color: 'blue' })).json();
  assert.equal(link.url, guest + '#r=' + link.token);
  const verify = (token, agent) => api(guest, 'identity', 'POST', { token }, { 'User-Agent': agent });
  assert.equal((await verify(link.token + 'x', 'Chrome')).status, 401);
  for (const agent of ['Chrome', 'Mobile Safari']) {
    assert.deepEqual(await (await verify(link.token, agent)).json(),
      { rid: link.rid, name: 'Dana R.', color: 'blue', exp: server.expiresAt });
  }
  const [record] = await (await api(owner, 'links')).json();
  assert.equal(record.devices.length, 2);
  assert.ok(record.lastSeenAt);
  const grant = async () => (await api(guest, 'capability', 'POST')).json();
  const first = await grant(), second = await grant();
  const value = submission(link.rid, 'link');
  const data = Buffer.from('private attachment');
  const hash = await sha256(data);
  value.notes[0].attachments.push({ name: 'private.txt', type: 'text/plain', size: data.length, sha256: hash });
  const zip = await buildHitmark(value, new Map([[hash, data]]));
  const denied = await upload(first, guest, zip);
  assert.equal(denied.status, 403);
  assert.equal((await denied.json()).error, 'Personal link revoked or invalid');
  const other = 'b'.repeat(32);
  assert.equal((await upload(first, guest, await buildHitmark(submission(other, 'link')), link.token)).status, 403);
  const sent = await upload(first, guest, zip, link.token);
  assert.equal(sent.status, 201);
  const { receipt } = await sent.json();
  const [entry] = await (await api(owner, 'inbox')).json();
  assert.deepEqual(entry, { receipt, size: zip.size, at: entry.at });
  assert.equal((await api(guest, 'inbox/' + receipt)).status, 404);
  const file = await api(owner, 'inbox/' + receipt);
  assert.equal(file.headers.get('content-type'), 'application/zip');
  assert.deepEqual(await file.arrayBuffer(), await zip.arrayBuffer());
  assert.equal((await stat(join(server.spool, receipt + '.hitmark'))).mode & 0o777, 0o600);

  const state = async rid => (await api(guest, 'state', 'GET', undefined, { 'X-Hitmark-Reviewer': rid })).json();
  const [note] = (await state(other)).notes;
  assert.equal(note.author.name, 'Edited name');
  assert.equal(note.author.initials, 'EN');
  assert.equal(note.attachmentCount, 1);
  const vote = { note: note.ref, emoji: '👍', op: 'add', at: value.sentAt };
  const again = { ...value, submissionId: 'second', notes: [], reactions: [vote, vote] };
  assert.equal((await upload(second, guest, await buildHitmark(again), link.token)).status, 201);
  const reactor = submission(other);
  reactor.reviewer.name = 'Secret voter';
  reactor.notes = [];
  reactor.reactions = [vote, { ...vote, op: 'remove', at: '2000-01-01T00:00:00Z' }];
  assert.equal((await upload(second, guest, await buildHitmark(reactor))).status, 201);
  const rawRef = link.rid + ':note-1';
  const published = { reactions: [{ ...vote, note: rawRef }], resolved: [rawRef] };
  assert.equal((await api(owner, 'state', 'PUT', published)).status, 200);
  const snapshot = await state(other);
  assert.deepEqual(snapshot.resolved, [note.ref]);
  assert.deepEqual(snapshot.reactions[note.ref], [{ emoji: '👍', count: 3, mine: true }]);
  for (const secret of [link.rid, link.token, other, 'Secret voter', 'private', hash, 'attachments']) {
    assert.ok(!JSON.stringify(snapshot).includes(secret), secret);
  }
  reactor.submissionId = 'remove';
  reactor.reactions = [{ ...vote, op: 'remove', at: '2099-01-01T00:00:00Z' }];
  assert.equal((await upload(second, guest, await buildHitmark(reactor))).status, 201);
  assert.deepEqual((await state(other)).reactions[note.ref], [{ emoji: '👍', count: 2, mine: false }]);
  assert.equal((await api(owner, 'links/' + link.lid + '/revoke', 'POST')).status, 200);
  assert.equal((await verify(link.token, 'Chrome')).status, 401);
  assert.equal((await upload(first, guest, zip, link.token)).status, 403);
});
