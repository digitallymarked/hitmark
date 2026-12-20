// A number belongs to a snapshot. Only the durable id follows a note across rounds.
export function historyNotes(batches, currentRound) {
  const groups = new Map();
  const time = b => b.completedAt || b.copiedAt || 0;
  for (const batch of [...batches].sort((a, b) => time(b) - time(a))) {
    batch.annotations.forEach((a, index) => {
      const key = 'note:' + restoreId({ ann: a, batchId: batch.id, index });
      if (!groups.has(key)) groups.set(key, { key, versions: [] });
      const ann = {
        ...a,
        route: a.route || batch.route || batch.page?.route || '/',
        targets: a.targets?.length ? a.targets : a.selector ? [{ selector: a.selector }] : [],
        attachments: a.attachments || [],
        note: a.note || '',
      };
      // Some old archives used a boolean flag instead of a resolution timestamp.
      const resolved = Number.isFinite(a.resolved) && a.resolved > 0 && Number.isFinite(new Date(a.resolved).getTime());
      groups.get(key).versions.push({
        batchId: batch.id, round: batch.round ?? null, earlier: !!batch.round && batch.round < currentRound, index,
        number: Number.isInteger(a.number) && a.number > 0 ? a.number : index + 1,
        at: resolved ? a.resolved : time(batch), resolved, ann,
      });
    });
  }
  // The same identity can be restored and resolved again within a round.
  for (const { versions } of groups.values()) {
    versions.sort((a, b) => b.at - a.at || (a.batchId === b.batchId ? b.index - a.index : 0));
  }
  return [...groups.values()];
}

export const snapshotLabel = v => v.earlier ? 'Round ' + v.round + ' · #' + v.number
  : '#' + v.number + (v.round ? '' : ' · Legacy');

export function snapshotText({ note, edit, kind }) {
  const s = edit?.segment;
  const diff = s && '“' + (s.before ?? '') + '” → “' + (s.after ?? '') + '”';
  const fallback = { point: 'Untitled point', area: 'Untitled area', element: 'Untitled element', text: 'Text edit' };
  return [diff, note?.trim() && note].filter(Boolean).join('\n') || fallback[kind] || 'Untitled note';
}

// Incomplete legacy snapshots can be read even when they cannot form a live pin.
export function canRestore(a) {
  const p = a[a.kind];
  if (a.kind === 'point' || a.kind === 'area')
    return Number.isFinite(p?.x) && Number.isFinite(p?.y) &&
      (a.kind === 'point' || (Number.isFinite(p.w) && p.w > 0 && Number.isFinite(p.h) && p.h > 0));
  return !!a.targets[0]?.selector && (a.kind === 'element' || (a.kind === 'text' && !!a.edit?.segment));
}

export function sameOriginPath(route, origin) {
  if (typeof route !== 'string' || !/^\/(?![\/\\])/.test(route)) return false;
  try {
    return new URL(route, origin).origin === origin;
  } catch {
    return false;
  }
}

export function restoredNote(version, at) {
  const { batchId, round, ann } = version;
  const copy = JSON.parse(JSON.stringify(ann, (k, v) => k.startsWith('_') ? undefined : v));
  for (const k of ['number', 'draft', 'copiedAt', 'changed', 'detached', 'resolved', 'fixed', 'fp']) delete copy[k];
  return { ...copy, id: restoreId(version), restoredFrom: { batchId, round, number: version.number, at } };
}

// Give repeat restores of the same anonymous snapshot the same live id.
export const restoreId = ({ ann, batchId, index, number }) => ann.id || 'legacy_' + encodeURIComponent(batchId) + '_' + (index == null ? number : index + 1);
