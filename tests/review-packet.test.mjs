import assert from 'node:assert/strict';
import test from 'node:test';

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
