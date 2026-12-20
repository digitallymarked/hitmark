import { historyNotes } from '../src/history.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { newDraft, migrateDraft, appendResolved, mergeDrafts } from '../src/store.js';

test('migration preserves positions and high water mark and runs only once', () => {
  const b = { ...newDraft(4, 'https://test'), nextNumber: 9, migrated: [{ map: { 1: 2 } }],
    annotations: [{ id: 'a', resolved: 20 }, { id: 'b' }, { id: 'c', resolved: 10 }] };
  const migrated = migrateDraft(b, undefined, '/');
  assert.equal(migrated.next.nextNumber, 9);
  assert.deepEqual(migrated.next.annotations.map(a => a.number), [2]);
  assert.deepEqual(migrated.archived.annotations.map(a => a.number), [1, 3]);
  assert.equal(migrated.archived.completedAt, 20);
  assert.deepEqual(migrated.next.migrated, b.migrated);
  assert.deepEqual(migrateDraft(migrated.next, migrated.archived, '/'), migrated);
});

test('appending snapshots keeps earlier versions and rolls over an empty draft on load', () => {
  const b = newDraft(5, 'https://test');
  const first = appendResolved(b, null, [{ id: 'a', number: 2, resolved: 12 }]);
  const second = appendResolved(b, first, [{ id: 'a', number: 2, resolved: 14 }]);
  assert.equal(first.annotations.length, 1);
  assert.equal(second.annotations.length, 2);
  assert.deepEqual(historyNotes([second])[0].versions.map(v => v.at), [14, 12]);
  assert.equal(second.id, 'round:draft:https://test:5');
  assert.equal(migrateDraft(b, second, '/').next.round, 6);
  assert.equal(migrateDraft(b, undefined, '/').next.round, 5);
});

test('three-way merge respects deletions, local edits, remote metadata and occupied numbers', () => {
  const note = (number, id, note = id) => ({ number, id, note });
  const base = { ...newDraft(1, 'https://test'), nextNumber: 5,
    annotations: [note(1, 'gone'), note(2, 'both'), note(3, 'remote'), note(4, 'delete')] };
  const mine = { ...base, nextNumber: 6, copiedAt: 12, fixDismissed: 'local',
    annotations: [note(1, 'gone'), note(2, 'both', 'mine'), note(3, 'remote'), note(5, 'local')] };
  const theirs = { ...base, nextNumber: 7, copiedAt: 15,
    annotations: [note(2, 'both', 'theirs'), note(3, 'remote', 'changed'), note(4, 'delete'), note(5, 'other')] };
  const { draft, renumbered } = mergeDrafts(base, mine, theirs);
  assert.deepEqual(draft.annotations, [note(2, 'both', 'mine'), note(3, 'remote', 'changed'), note(5, 'other'), note(7, 'local')]);
  assert.equal(draft.nextNumber, 8);
  assert.equal(draft.copiedAt, 15);
  assert.equal(draft.fixDismissed, 'local');
  assert.deepEqual(renumbered, [{ id: 'local', from: 5, to: 7 }]);
  assert.equal(mine.annotations.at(-1).number, 5);
});

test('stale copy marks only surviving notes that the other tab left unchanged', () => {
  const base = { ...newDraft(1, 'https://test'), nextNumber: 4,
    annotations: ['edited', 'resolved', 'unchanged'].map((id, i) => ({ id, number: i + 1, note: id })) };
  const mine = { ...base, copiedAt: 12, copies: [{ at: 12, scope: 'all', n: 3 }],
    annotations: base.annotations.map(a => ({ ...a, copiedAt: 12, fp: { text: 'old' } })) };
  const theirs = { ...base, annotations: [{ ...base.annotations[0], note: 'new version' }, base.annotations[2]] };
  const { draft } = mergeDrafts(base, mine, theirs);
  assert.deepEqual(draft.annotations, [theirs.annotations[0], mine.annotations[2]]);
  assert.deepEqual(draft.copies, mine.copies);
  assert.equal(draft.nextNumber, 4);
});

test('local additions follow a remote rollover and start at its counter', () => {
  const base = { ...newDraft(1, 'https://test'), nextNumber: 7, annotations: [{ id: 'old', number: 6 }] };
  const mine = { ...base, nextNumber: 8, annotations: [...base.annotations, { id: 'local', number: 7 }] };
  const theirs = { ...newDraft(2, 'https://test'), nextNumber: 3, annotations: [{ id: 'other', number: 1 }] };
  const { draft } = mergeDrafts(base, mine, theirs);
  assert.equal(draft.round, 2);
  assert.deepEqual(draft.annotations, [{ id: 'other', number: 1 }, { id: 'local', number: 3 }]);
  assert.equal(draft.nextNumber, 4);
});

test('an unchanged local draft leaves an empty remote rollover at number 1', () => {
  const base = { ...newDraft(1, 'https://test'), nextNumber: 7, annotations: [{ id: 'old', number: 6 }] };
  const theirs = { ...newDraft(2, 'https://test'), nextNumber: 1, annotations: [] };
  const { draft } = mergeDrafts(base, base, theirs);
  assert.deepEqual(draft.annotations, []);
  assert.equal(draft.nextNumber, 1);
});
