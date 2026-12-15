import assert from 'node:assert/strict';
import test from 'node:test';

import { buildHitmark, parseHitmark, sha256, validatePacketV2, attachmentName, attachmentType } from '../src/review-packet.js';
import { makeZip, readZip } from '../src/zip.js';

const load = () => import('../src/review-packet.js');
const packet = () => ({
  version: 1, projectKey: 'acme', reviewId: 'billing', buildId: 'demo-1',
  guestId: 'guest-1', submissionId: 'submission-1', name: '', notes: [{
    id: 'note-1', kind: 'point', route: '/billing/settings', note: 'Check the title',
    viewport: { width: 900, height: 600 }, point: { x: 0, y: 1.5 }, attachments: [],
  }],
});

test('validates plain v1 review notes without changing them', async () => {
  const { validatePacket, MAX_PACKET_BYTES } = await load();
  const valid = packet();
  valid.notes.push(
    { ...valid.notes[0], id: 'n2', kind: 'area', point: undefined, area: { x: 4, y: 0, w: 1, h: 2 } },
    { ...valid.notes[0], id: 'n3', kind: 'element', point: undefined, selector: 'main > div.card:nth-child(2)' },
    { ...valid.notes[0], id: 'n4', kind: 'text', point: undefined, edit: { before: 'old', after: '' } },
  );
  for (const note of valid.notes.slice(1)) delete note.point;
  assert.deepEqual(validatePacket(valid), valid);
  assert.equal(MAX_PACKET_BYTES, 20 * 1024 * 1024);
});

test('rejects unsafe routes, selectors, metadata, anchors and duplicate note IDs', async () => {
  const { validatePacket } = await load();
  for (const [change, error] of [
    [p => p.extra = 'secret', /unexpected/i],
    [p => p.version = 2, /version/i],
    [p => p.guestId = '..', /guestId/i],
    [p => p.notes[0].route = '/a?query#secret', /route/i],
    [p => p.notes[0].route = '/a/%2e%2e/b', /route/i],
    [p => p.notes[0].route = '//example.invalid', /route/i],
    [p => p.notes[0].route = '/a/../b', /route/i],
    [p => p.notes[0].route = '/a\\b', /route/i],
    [p => p.notes[0].selector = '[value="secret"]', /selector/i],
    [p => p.notes[0].selector = 'main >> div', /selector/i],
    [p => p.notes[0].viewport.height = 0, /height/i],
    [p => p.notes[0].point.x = Infinity, /point/i],
    [p => p.notes[0].point.y = -1, /point/i],
    [p => p.notes[0].kind = 'text', /edit|point/i],
    [p => p.notes[0].area = { x: 0, y: 0, w: 1, h: 1 }, /area/i],
    [p => p.notes.push(structuredClone(p.notes[0])), /duplicate/i],
  ]) {
    const value = packet();
    change(value);
    assert.throws(() => validatePacket(value), error);
  }
});

test('checks attachment name, canonical encoding, image signature and data bounds', async () => {
  const { validatePacket } = await load();
  const value = packet();
  const attachment = { name: 'reference-1.png', type: 'image/png', data: 'iVBORw0KGgo=' };
  value.notes[0].attachments.push(attachment);
  assert.deepEqual(validatePacket(value), value);
  for (const change of [
    { name: '../image.png' }, { type: 'image/svg+xml' }, { data: 'iVBORw0KGgp=' },
    { data: 'iVBORw0KGgo' }, { data: 'data:image/png;base64,iVBORw0KGgo=' }, { data: '/9j/' },
    { data: `iVBORw0KGgo${'A'.repeat(7 * 1024 * 1024)}=` },
  ]) {
    value.notes[0].attachments[0] = { ...attachment, ...change };
    assert.throws(() => validatePacket(value), /attachment/i);
  }
  const image = Buffer.alloc(5 * 1024 * 1024);
  Buffer.from(attachment.data, 'base64').copy(image);
  value.notes[0].attachments = Array(3).fill({ ...attachment, data: image.toString('base64') });
  assert.throws(() => validatePacket(value), /20 MiB/i);
});

const v2 = () => {
  const { guestId, name, ...value } = packet();
  return { ...value, version: 2, reviewer: { id: 'a'.repeat(32), name: 'Dana R.', color: 'blue', via: 'typed' },
    sentAt: new Date().toISOString(), reactions: [] };
};

test('legacy JSON normalizes to reviewer metadata and decoded files', async () => {
  const value = packet();
  value.notes[0].attachments.push({ name: 'ref.png', type: 'image/png', data: 'iVBORw0KGgo=' });
  const result = await parseHitmark(Buffer.from(JSON.stringify(value)));
  assert.deepEqual(result.packet.reviewer, { id: value.guestId, name: '', via: 'typed', color: null });
  assert.deepEqual(result.packet.reactions, []);
  const [file] = result.packet.notes[0].attachments;
  assert.equal(file.size, 8);
  assert.equal(file.data, undefined);
  assert.equal(Buffer.from(result.files.get(file.sha256)).toString('base64'), 'iVBORw0KGgo=');
});

test('v2 verifies raw bytes, file references, sizes and the 50 MiB boundary', async () => {
  const value = v2();
  const data = new Uint8Array([0, 255, 3]);
  const hash = await sha256(data);
  const file = { name: 'demo.webm', type: 'video/webm', size: data.length, sha256: hash };
  value.notes[0].attachments = [file, file];
  const blob = await buildHitmark(value, new Map([[hash, data]]));
  const result = await parseHitmark(blob);
  assert.deepEqual(result.packet, value);
  assert.deepEqual(result.files, new Map([[hash, data]]));
  await assert.rejects(buildHitmark(value), /Missing/);
  const corrupt = await makeZip([{ name: 'packet.json', data: JSON.stringify(value) },
    { name: 'files/' + hash, data: new Uint8Array(3) }]);
  await assert.rejects(parseHitmark(corrupt), /SHA-256/);
  file.size = 50 * 1024 * 1024;
  validatePacketV2(value);
  file.size++;
  assert.throws(() => validatePacketV2(value), /50 MiB/);
  assert.equal(attachmentName('x'.repeat(150) + '.pdf'), 'x'.repeat(116) + '.pdf');
  assert.equal(attachmentType('invalid'), 'application/octet-stream');
});

test('v2 validates reaction-only submissions and rejects invalid metadata', () => {
  const value = v2();
  value.notes = [];
  assert.throws(() => validatePacketV2(value));
  const reaction = { note: 'b'.repeat(32) + ':n1', emoji: '👍', op: 'add', at: value.sentAt };
  for (const emoji of ['👍', '❤️', '🇧🇬', '1️⃣', '👩‍💻']) {
    value.reactions = [{ ...reaction, emoji }];
    validatePacketV2(value);
  }
  for (const emoji of ['A', '🍿 a', '🇧', '👍'.repeat(17), '']) {
    assert.throws(() => validatePacketV2({ ...value, reactions: [{ ...reaction, emoji }] }));
  }
  for (const change of [{ color: 'red' }, { name: ' ' }, { id: 'alice' }, { token: 'secret' }, { via: 'other' }]) {
    assert.throws(() => validatePacketV2({ ...value, reviewer: { ...value.reviewer, ...change } }));
  }
  for (const change of [{ device: 'a'.repeat(41) }, { sentAt: '2026-02-30T12:00:00Z' }, { reactions: Array(501).fill(reaction) },
    { guestId: 'old' }, { reactions: [{ ...reaction, note: 'bad' }] }]) {
    assert.throws(() => validatePacketV2({ ...value, ...change }));
  }
});

test('STORE reader rejects unsafe paths, duplicates, compression, corrupt headers and CRCs', async () => {
  const zip = async names => new Uint8Array(await (await makeZip(names.map(name => ({ name, data: 'a' })))).arrayBuffer());
  for (const names of [['/root'], ['../x'], ['a\\b'], ['C:/x'], ['a\n'], ['a', 'a'], Array.from({ length: 513 }, (_, i) => String(i))]) {
    const bytes = await zip(names);
    assert.throws(() => readZip(bytes));
  }
  for (const offset of [8, 31, 32, -6]) {
    const bytes = await zip(['x']);
    bytes[offset < 0 ? bytes.length + offset : offset] ^= 1;
    assert.throws(() => readZip(bytes));
  }
});
