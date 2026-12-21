import test from 'node:test';
import assert from 'node:assert/strict';
import { historyNotes, snapshotText, restoredNote, canRestore, sameOriginPath } from '../src/history.js';

test('empty notes use human labels while edits retain both sides of the diff', () => {
  const targets = [{ selector: '#usage > table > tbody > tr:nth-of-type(1)' }];
  for (const [kind, label] of Object.entries({
    point: 'Untitled point', area: 'Untitled area', element: 'Untitled element', text: 'Text edit',
  })) assert.equal(snapshotText({ kind, targets, note: '  ' }), label);
  const edit = { segment: { before: 'Old', after: 'New' } };
  assert.equal(snapshotText({ kind: 'text', edit, note: 'Check this' }), '“Old” → “New”\nCheck this');
});

test('resolution times belong to individual versions even in the same round', () => {
  const [group] = historyNotes([{ id: 'round:1', round: 1, completedAt: 300, annotations: [
    { id: 'a', number: 2, resolved: 100 }, { id: 'a', number: 2, resolved: 200 },
  ] }]);
  assert.deepEqual(group.versions.map(v => v.at), [200, 100]);
});

test('resolution timestamps take precedence across archive formats, invalid flags fall back to archive time', () => {
  for (const id of ['round:1', 'legacy']) {
    const annotations = [100, true, '150', 0, -1, NaN, Infinity, 1e20].map(resolved => ({ resolved }));
    const groups = historyNotes([{ id, completedAt: 300, annotations }]);
    assert.deepEqual(groups.map(g => g.versions[0].at), [100, 300, 300, 300, 300, 300, 300, 300]);
    assert.deepEqual(groups.map(g => g.versions[0].resolved), [true, false, false, false, false, false, false, false]);
  }
});

test('groups by durable id, keeping newest-first snapshots with their own numbers', () => {
  const batches = [
    { id: 'old', round: 1, completedAt: 10, annotations: [{ id: 'a' }, { id: 'b', note: 'before' }] },
    { id: 'new', round: 2, completedAt: 20, annotations: [{ id: 'b', note: 'after' }] },
  ];
  const before = structuredClone(batches);
  const [b, a] = historyNotes(batches);
  assert.deepEqual(b.versions.map(v => [v.batchId, v.round, v.number, v.ann.note]), [['new', 2, 1, 'after'], ['old', 1, 2, 'before']]);
  assert.equal(a.versions[0].number, 1);
  assert.deepEqual(batches, before);
});

test('legacy snapshots have stable unique keys and route fallbacks', () => {
  const batches = [
    { id: 'x', copiedAt: 3, route: '/batch', annotations: [{}, { route: '/own' }] },
    { id: 'y', copiedAt: 2, page: { route: '/page' }, annotations: [{}] },
    { id: 'z', annotations: [{}] },
  ];
  const notes = historyNotes(batches);
  assert.deepEqual(notes.map(n => n.versions[0].ann.route), ['/batch', '/own', '/page', '/']);
  const keys = notes.map(n => n.key);
  assert.equal(new Set(keys).size, 4);
  assert.deepEqual(historyNotes(batches.reverse()).map(n => n.key), keys);
});

test('restore clears draft flags, preserves identity and isolates nested content', () => {
  const ann = {
    id: 'kept', kind: 'point', point: { x: 0, y: 0 }, attachments: [{ id: 'blob' }],
    number: 7, resolved: true, changed: true, fixed: true, detached: true, _applied: true, copiedAt: 123, fp: { missing: true },
  };
  const version = { ann, number: 7, batchId: 'old', round: 2 };
  const copy = restoredNote(version, 456);
  assert.deepEqual(copy, {
    id: 'kept', kind: 'point', point: { x: 0, y: 0 }, attachments: [{ id: 'blob' }],
    restoredFrom: { batchId: 'old', round: 2, number: 7, at: 456 },
  });
  assert.ok(canRestore(copy));
  copy.attachments[0].id = 'changed';
  assert.equal(ann.attachments[0].id, 'blob');
  assert.equal(ann.resolved, true);
});

test('missing geometry is unavailable and anonymous restore ids are repeatable', () => {
  const version = { ann: { kind: 'area' }, batchId: 'old', number: 2 };
  assert.equal(canRestore(version.ann), false);
  assert.equal(restoredNote(version, 1).id, restoredNote(version, 2).id);
  assert.notEqual(restoredNote(version, 1).id, restoredNote({ ...version, number: 1 }, 1).id);
});

test('history navigation only accepts same-origin paths', () => {
  const origin = 'https://example.com';
  assert.equal(sameOriginPath('/pricing?plan=one#/details', origin), true);
  for (const route of ['//evil.com', '/\\evil.com', 'https://evil.com', 'javascript:alert(1)', 'relative'])
    assert.equal(sameOriginPath(route, origin), false);
});

test('legacy subset numbers are positive integers and never determine anonymous identity', () => {
  const annotations = [2, 0, -3, 1.5, '8', 9].map(number => ({ number }));
  const groups = historyNotes([{ id: 'subset', annotations }]);
  const snapshots = groups.map(g => g.versions[0]);
  assert.deepEqual(snapshots.map(v => v.number), [2, 2, 3, 4, 5, 9]);
  assert.equal(new Set(groups.map(g => g.key)).size, annotations.length);
  assert.equal(new Set(snapshots.map(v => restoredNote(v, 1).id)).size, annotations.length);
});

test('an anonymous snapshot and its re-archived restore share one version history', () => {
  const batch = { id: 'old/round', completedAt: 1, annotations: [{ number: 8 }] };
  const [original] = historyNotes([batch]);
  const restored = restoredNote(original.versions[0], 2);
  const groups = historyNotes([batch, { id: 'new', completedAt: 3, annotations: [restored] }]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].key, original.key);
  assert.deepEqual(groups[0].versions.map(v => v.batchId), ['new', 'old/round']);
});
