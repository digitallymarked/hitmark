// Persistence. Batches (draft + history) and attachment blobs live in IndexedDB;
// small UI prefs (toolbar corner, chosen target) live in localStorage.

const DB_NAME = 'hitmark';
const DB_VERSION = 1;
const NS = 'hitmark:v2';

// One round per site: the draft and History are keyed by origin; every note carries its route.
export const pageKey = () => location.origin;
export const draftId = () => `draft:${pageKey()}`;
// A note's route: path + query, plus the hash for hash routers (#/... or #!/...).
export const routeKey = (loc = location) => loc.pathname + loc.search + (/^#!?\//.test(loc.hash) ? loc.hash : '');

// Earlier builds shipped as "dial-notes". Their data is copied (never moved or deleted) into the
// hitmark stores once, the first time this origin opens hitmark.
const LEGACY_DB = 'dial-notes';
const LEGACY_NS = 'dial-notes:v2';
const MIGRATED_KEY = `${NS}:migrated`;

function openReq(req, upgrade) {
  return new Promise((resolve, reject) => {
    req.onupgradeneeded = (e) => upgrade(req, e);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => {};
  });
}

// Opens the legacy database only if it already exists (an upgrade from version 0 means it didn't: abort it).
function openLegacy() {
  return openReq(indexedDB.open(LEGACY_DB), (req, e) => {
    if (e.oldVersion === 0) req.transaction.abort();
  }).catch(() => null);
}

function readAll(d, name) {
  return new Promise((resolve, reject) => {
    if (!d.objectStoreNames.contains(name)) return resolve([]);
    const out = [];
    const tx = d.transaction(name, 'readonly');
    const c = tx.objectStore(name).openCursor();
    c.onsuccess = () => {
      const cur = c.result;
      if (!cur) return;
      out.push([cur.primaryKey, cur.value]);
      cur.continue();
    };
    tx.oncomplete = () => resolve(out);
    tx.onerror = () => reject(tx.error);
  });
}

// Copies rounds, history and attachment blobs. Keys already present in hitmark are left alone,
// so a repeat run can never overwrite newer data.
async function migrateIDB(d) {
  const old = await openLegacy();
  if (!old) return 0;
  try {
    const batches = await readAll(old, 'batches');
    const blobs = await readAll(old, 'blobs');
    if (!batches.length && !blobs.length) return 0;
    await new Promise((resolve, reject) => {
      const tx = d.transaction(['batches', 'blobs'], 'readwrite');
      const copy = (store, rows, inline) => {
        const s = tx.objectStore(store);
        for (const [k, v] of rows) {
          const g = s.getKey(k);
          g.onsuccess = () => {
            if (g.result === undefined) inline ? s.put(v) : s.put(v, k);
          };
        }
      };
      copy('batches', batches, true);
      copy('blobs', blobs, false);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    return batches.length + blobs.length;
  } finally {
    old.close();
  }
}

function migrated() {
  try {
    return localStorage.getItem(MIGRATED_KEY) === '1';
  } catch {
    return null; // storage blocked: only migrate when the hitmark database is brand new
  }
}

const connections = new Map();
function openDatabase(name) {
  if (!connections.has(name)) {
    const opening = (async () => {
      let fresh = false;
      const d = await openReq(indexedDB.open(name, DB_VERSION), (req, e) => {
        fresh = e.oldVersion === 0;
        const d = req.result;
        if (!d.objectStoreNames.contains('batches')) d.createObjectStore('batches', { keyPath: 'id' }).createIndex('pageKey', 'pageKey');
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
      });
      if (name === DB_NAME && (fresh || migrated() === false)) {
        try {
          await migrateIDB(d);
          localStorage.setItem(MIGRATED_KEY, '1');
        } catch (e) {
          console.warn('[hitmark] could not copy data from dial-notes', e);
        }
      }
      d.onversionchange = () => {
        d.close();
        connections.delete(name);
      };
      return d;
    })();
    connections.set(name, opening);
    opening.catch(() => connections.delete(name));
  }
  return connections.get(name);
}

// localStorage / sessionStorage: copy a legacy key once if the hitmark key is missing.
function legacyGet(storage, suffix) {
  try {
    const v = storage.getItem(`${NS}:${suffix}`);
    if (v !== null) return v;
    const old = storage.getItem(`${LEGACY_NS}:${suffix}`);
    if (old !== null) storage.setItem(`${NS}:${suffix}`, old);
    return old;
  } catch {
    return null;
  }
}

async function run(name, store, mode, fn) {
  const d = await openDatabase(name);
  return new Promise((resolve, reject) => {
    const tx = d.transaction(store, mode);
    const s = tx.objectStore(store);
    let result;
    const req = fn(s);
    if (req) req.onsuccess = () => (result = req.result);
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

const strip = (batch) =>
  JSON.parse(
    JSON.stringify(batch, (k, v) => (k.startsWith('_') ? undefined : v)),
  );

export const roundId = (draft) => `round:${draft.id}:${draft.round}`;
export const newDraft = (round = 1, origin = pageKey()) => ({
  id: `draft:${origin}`, pageKey: origin, status: 'draft', round, nextNumber: 1, created: Date.now(), annotations: [],
});

export const copySignature = (a) => JSON.stringify(a, (k, v) =>
  k.startsWith('_') || ['copiedAt', 'fp', 'changed', 'fixed'].includes(k) ? undefined : v);

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Copy backfills older notes and target checks can run during the write.
// Ignore those DOM observations in conflicts, keeping moves and edits.
function mergeSignature(a) {
  if (!a) return;
  const { v, legacy, detached, nearest, insertion, overlaps, common, contained, targets, ...note } = a;
  // Points and areas keep their own anchor and coordinates.
  if (a.kind === 'element' || a.kind === 'text') note.targets = targets?.map(t => t.selector);
  if (a.edit) {
    const { html, parent, occurrences, landed, ...edit } = a.edit;
    note.edit = edit;
  }
  return copySignature(note);
}

// Only local differences override the stored notes. Absence is a change too.
export function mergeDrafts(base, mine, theirs) {
  const draft = { ...theirs };
  for (const key of new Set([...Object.keys(base), ...Object.keys(mine)])) {
    if (['annotations', 'nextNumber'].includes(key) || !same(theirs[key], base[key])) continue;
    if (key in mine) draft[key] = mine[key];
    else delete draft[key];
  }
  const byId = b => new Map(b.annotations.map(a => [a.id, a]));
  const before = byId(base), local = byId(mine), stored = byId(theirs);
  const merged = new Map(stored);
  const renumbered = [];
  const rolled = draft.round !== mine.round;
  const taken = new Set(theirs.annotations.map(a => a.number));
  let next = Math.max(theirs.nextNumber || 1, ...theirs.annotations.map(a => a.number + 1));
  if (!rolled) next = Math.max(next, mine.nextNumber || 1, ...mine.annotations.map(a => a.number + 1));
  for (const id of new Set([...before.keys(), ...local.keys()])) {
    const a = local.get(id);
    if (same(a, before.get(id))) continue;
    // A stale copy changes only bookkeeping. Never let it replace a newer
    // version of the note or bring back a note another tab resolved.
    if (!same(stored.get(id), before.get(id)) && mergeSignature(a) === mergeSignature(before.get(id))) continue;
    if (!a) {
      merged.delete(id);
      continue;
    }
    // A previous queued save may already have allocated this identity a new number.
    let number = stored.get(id)?.number ?? a.number;
    if (!stored.has(id) && (rolled || taken.has(number) || (!before.has(id) && number < theirs.nextNumber))) {
      number = next++;
    }
    if (number !== a.number) renumbered.push({ id, from: a.number, to: number });
    merged.set(id, { ...a, number });
  }
  draft.annotations = [...merged.values()].sort((a, b) => a.number - b.number);
  draft.nextNumber = next;
  return { draft, renumbered };
}

function mergeSnapshot(base, mine, stored) {
  const empty = { ...newDraft(mine.round, mine.pageKey), created: mine.created };
  return mergeDrafts(base ? JSON.parse(base) : empty, mine, stored || empty);
}

export function appendResolved(draft, previous, notes) {
  return {
    id: roundId(draft), pageKey: draft.pageKey, status: 'round', round: draft.round,
    created: previous?.created ?? draft.created,
    ...(draft.migrated && { migrated: draft.migrated }),
    ...(draft.page && { page: draft.page }),
    completedAt: Math.max(previous?.completedAt || 0, ...notes.map(a => a.resolved)),
    copies: draft.copies || previous?.copies || [], copiedAt: draft.copiedAt || previous?.copiedAt || null,
    annotations: [...(previous?.annotations || []), ...notes],
  };
}

// Preserve the positions users saw in mixed legacy drafts, including gaps left by resolved notes.
export function migrateDraft(draft, previous, route, now = Date.now()) {
  const valid = n => Number.isInteger(n) && n > 0;
  const reserved = new Map();
  const original = new Map();
  let nextNumber = draft.nextNumber || 1;
  for (const a of previous?.annotations || []) {
    if (!valid(a.number)) continue;
    reserved.set(a.number, a.id);
    original.set(a.id, a.number);
  }
  for (const a of draft.annotations) {
    if (valid(a.number) && !reserved.has(a.number)) reserved.set(a.number, a.id);
  }
  for (const n of reserved.keys()) nextNumber = Math.max(nextNumber, n + 1);
  const annotations = [], resolved = [];
  const assigned = new Set();
  draft.annotations.forEach((note, i) => {
    let number = original.get(note.id) ?? (valid(note.number) ? note.number : i + 1);
    if (assigned.has(number) || (reserved.has(number) && reserved.get(number) !== note.id)) number = nextNumber;
    assigned.add(number);
    nextNumber = Math.max(nextNumber, number + 1);
    const a = { ...note, number, route: note.route || route };
    if (a.resolved) resolved.push({ ...a, resolved: typeof a.resolved === 'number' ? a.resolved : now });
    else annotations.push(a);
  });
  const archived = resolved.length ? appendResolved(draft, previous, resolved) : previous;
  const next = !annotations.length && archived?.annotations.length
    ? newDraft(draft.round + 1, draft.pageKey) : { ...draft, annotations, nextNumber };
  if (draft.migrated) next.migrated = draft.migrated;
  return { next, archived };
}

function readPending(key) {
  try { return localStorage.getItem(key); } catch {}
}

function clearPending(key, value) {
  try {
    if (value && readPending(key) === value) localStorage.removeItem(key);
  } catch {}
}

// Earlier builds kept one round per route (id draft:<origin><path><query>) and History per route.
// Merge those drafts into the site round once: notes in creation order (the site round's own notes
// first), numbering recorded per old draft ({old: new}); History is re-keyed to the origin with each
// note's route filled in. Old drafts are deleted in the same transaction, so this runs once.
export function mergeRouteDrafts(site, drafts, origin = location.origin) {
  const routeOf = (b) => (b.pageKey || '').slice(origin.length) || '/';
  const ordered = drafts.slice().sort((a, b) => (a.created || 0) - (b.created || 0));
  const items = [];
  ordered.forEach((d, k) =>
    d.annotations.forEach((a, i) => {
      a.route ||= routeOf(d);
      items.push({ a, d, i, t: a.created || 0, k });
    }),
  );
  items.sort((x, y) => x.t - y.t || x.k - y.k || x.i - y.i);
  const base = site ? site.annotations.slice() : [];
  const merged = site ? { ...site } : { id: `draft:${origin}`, pageKey: origin, status: 'draft', created: Math.min(...ordered.map((d) => d.created || Date.now())), annotations: [] };
  merged.annotations = base.concat(items.map((x) => x.a));
  let next = Math.max(site?.nextNumber || 1, base.length + 1);
  for (const { a } of items) a.number = next++;
  merged.round = Math.max(site?.round || 0, ...ordered.map((d) => d.round || 0)) || 1;
  const copies = [...(site?.copies || []), ...ordered.flatMap((d) => d.copies || [])].sort((a, b) => (a.at || 0) - (b.at || 0));
  if (copies.length) merged.copies = copies;
  const copiedAt = Math.max(site?.copiedAt || 0, ...ordered.map((d) => d.copiedAt || 0));
  if (copiedAt) merged.copiedAt = copiedAt;
  delete merged.fixDismissed;
  merged.migrated = [...(site?.migrated || []), ...ordered.map((d) => ({ from: d.id, route: routeOf(d), at: Date.now(), map: Object.fromEntries(d.annotations.map((a, i) => [i + 1, a.number])) }))];
  return merged;
}

async function migrateRoutes(origin = location.origin) {
  await run(DB_NAME, 'batches', 'readwrite', s => {
    const rows = s.getAll();
    rows.onsuccess = () => {
      const all = rows.result;
      const mine = (b) => typeof b.pageKey === 'string' && b.pageKey.startsWith(origin + '/');
      const drafts = all.filter((b) => b.status === 'draft' && mine(b) && b.id !== `draft:${origin}`);
      const hist = all.filter((b) => b.status !== 'draft' && mine(b));
      if (!drafts.length && !hist.length) return;
      const site = all.find((b) => b.id === `draft:${origin}`) || null;
      const merged = drafts.length ? mergeRouteDrafts(site, drafts, origin) : null;
      for (const b of hist) {
        const route = b.pageKey.slice(origin.length) || '/';
        for (const a of b.annotations || []) a.route ||= route;
        b.route = route;
        b.pageKey = origin;
      }
      if (merged) s.put(strip(merged));
      for (const b of drafts) s.delete(b.id);
      for (const b of hist) s.put(b);
    };
  });
}

function loadUI(ns) {
  const base = { corner: 'br', collapsed: false, target: 'chat', theme: 'auto', hidden: false, marksHidden: false };
  try {
    const json = ns === NS ? legacyGet(localStorage, 'ui') : localStorage.getItem(`${ns}:ui`);
    const { capturePins, routeOnly, ...saved } = JSON.parse(json || '{}');
    return { ...base, ...saved };
  } catch {
    return base;
  }
}
function saveUI(ns, ui) {
  try {
    localStorage.setItem(`${ns}:ui`, JSON.stringify(ui));
  } catch {}
}

let routeMigration;
const archiving = new Map();
export function createStore(projectKey, guestScope) {
  const scoped = projectKey !== undefined;
  if (scoped && (typeof projectKey !== 'string' || !projectKey.trim())) throw new TypeError('Hitmark projectKey must be a non-empty string.');
  const suffix = guestScope ? `:guest-review:${JSON.stringify(guestScope)}` : scoped ? `:project:${JSON.stringify(projectKey)}` : '';
  const ns = NS + suffix;
  const dbRun = (store, mode, fn) => run(DB_NAME + suffix, store, mode, fn);
  const pending = (id) => `${ns}:pending:${id}`;
  // Last committed values, independent of the mutable objects handed to the app.
  const expected = new Map();
  let channel;
  try {
    if (typeof BroadcastChannel !== 'undefined') channel = new BroadcastChannel(ns);
  } catch {} // Some embedded contexts block cross-document channels.
  const notify = () => channel?.postMessage(null); // The sending channel never receives its own message.
  let revision = 0;
  function remember(draft, history) {
    expected.clear();
    expected.set(draft.id, JSON.stringify(draft));
    for (const b of history) expected.set(b.id, JSON.stringify(b));
    history.sort((a, b) => (b.completedAt || b.copiedAt || 0) - (a.completedAt || a.copiedAt || 0));
    revision++;
  }

  async function refresh(clean) {
    const rows = await dbRun('batches', 'readonly', s => s.index('pageKey').getAll(pageKey()));
    const draft = rows.find(b => b.id === draftId());
    if (!draft || !clean()) return;
    if (rows.length === expected.size && rows.every(b => JSON.stringify(b) === expected.get(b.id))) return;
    const history = rows.filter(b => b.status !== 'draft');
    remember(draft, history);
    return { draft, history };
  }

  async function loadDraft() {
    const id = draftId(), key = pending(id);
    await archiving.get(key)?.catch(() => {});
    let next, history, raw, changed = false;
    await dbRun('batches', 'readwrite', s => {
      const request = s.index('pageKey').getAll(pageKey());
      request.onsuccess = () => {
        const rows = request.result;
        for (const b of rows) expected.set(b.id, JSON.stringify(b));
        history = rows.filter(b => b.status !== 'draft');
        let draft = rows.find(b => b.id === id);
        raw = readPending(key);
        let recovery;
        try { recovery = JSON.parse(raw); } catch {}
        const candidate = recovery?.batch;
        // A failed transaction can leave a snapshot whose base is now stale.
        // Legacy snapshots without a base cannot safely override migrated drafts.
        if (candidate?.id === id && Array.isArray(candidate.annotations)) {
          const bases = recovery.bases;
          if (Array.isArray(bases) && bases.length) {
            if (bases.includes(expected.get(id) ?? null)) draft = candidate;
            else if (draft) {
              try { draft = mergeSnapshot(bases[0], candidate, draft).draft; } catch {} // malformed recovery
            }
          } else if (!draft?.nextNumber && (candidate.round || 1) >= (draft?.round || 1)) draft = candidate;
        }
        if (!draft) return;
        draft.round ||= 1 + Math.max(0, ...history.map(b => b.round || 0));
        const prior = history.find(b => b.id === roundId(draft));
        const result = migrateDraft(draft, prior, routeKey());
        next = result.next;
        if (result.archived !== prior) {
          history = history.filter(b => b !== prior).concat(result.archived);
          changed = true;
          s.put(result.archived);
          expected.set(result.archived.id, JSON.stringify(result.archived));
        }
        if (JSON.stringify(next) !== expected.get(id)) {
          changed = true;
          s.put(next);
        }
        expected.set(id, JSON.stringify(next));
      };
    });
    clearPending(key, raw);
    if (changed) notify();
    history.sort((a, b) => (b.completedAt || b.copiedAt || 0) - (a.completedAt || a.copiedAt || 0));
    return { draft: next || newDraft(1 + Math.max(0, ...history.map(b => b.round || 0))), history };
  }

  // Plain saves merge under the write lock. History actions must still match both
  // records and the revision on which the action was planned, even across a flush.
  const queued = new Set();
  function writeDraft(batch, change, reload = false) {
    const mine = strip(batch), key = pending(mine.id);
    const json = JSON.stringify(mine), base = expected.get(mine.id), start = revision;
    let raw;
    if (!change) {
      raw = JSON.stringify({ token: Math.random(), bases: [base ?? null, ...queued], batch: mine });
      queued.add(json);
      try { localStorage.setItem(key, raw); } catch {}
    }
    let saved = false, merged, changed = false;
    const previous = change && archiving.get(key);
    const write = Promise.resolve(previous).then(() => dbRun('batches', 'readwrite', s => {
      const current = s.get(mine.id);
      const source = change?.sourceId && s.get(change.sourceId);
      const history = change && s.get(change.id);
      (history || current).onsuccess = () => {
        const stored = current.result;
        const stale = start !== revision || JSON.stringify(stored) !== expected.get(mine.id);
        if (change && stale) return;
        if (history && JSON.stringify(history.result) !== expected.get(change.id)) return;
        if (source && JSON.stringify(source.result) !== expected.get(change.sourceId)) return;
        try {
          if (stale || reload) {
            merged = stale ? mergeSnapshot(base, mine, stored)
              : { draft: mine, renumbered: [] };
            const rows = s.index('pageKey').getAll(pageKey());
            rows.onsuccess = () => { merged.history = rows.result.filter(b => b.status !== 'draft'); };
          }
          if (change?.batch) s.put(change.batch);
          else if (change?.remove) s.delete(change.id);
          const draft = merged?.draft || mine;
          const edited = !same(draft, stored);
          changed = edited || !!change?.batch || !!change?.remove;
          if (edited) s.put(draft);
          saved = true;
        } catch {
          // A synchronous put failure must also roll back requests already issued.
          try { s.transaction.abort(); } catch {} // it may already be aborting
        }
      };
    })).then(() => {
      if (!saved) return false;
      clearPending(key, raw);
      if (merged) remember(merged.draft, merged.history);
      else expected.set(mine.id, json);
      if (change?.batch) expected.set(change.id, JSON.stringify(change.batch));
      else if (change?.remove) expected.delete(change.id);
      if (changed) notify();
      return merged ? { ...merged, mine } : true;
    }).finally(() => {
      queued.delete(json);
      if (archiving.get(key) === write) archiving.delete(key);
    });
    archiving.set(key, write);
    return write;
  }
  return {
    openKey: `${ns}:open`,
    loadUI: () => loadUI(ns),
    saveUI: (ui) => saveUI(ns, ui),
    migrateRoutes: () => suffix ? Promise.resolve() : (routeMigration ||= migrateRoutes().finally(() => { routeMigration = undefined; })),
    loadDraft,
    refresh,
    watch(fn) {
      if (channel) channel.onmessage = fn;
      return () => { channel?.close(); channel = null; };
    },
    saveDraft: (batch, reload) => writeDraft(batch, null, reload),
    commitDraft: (batch, change) => writeDraft(batch, change),
    putBlob: (id, blob) => dbRun('blobs', 'readwrite', (s) => s.put(blob, id)),
    getBlob: (id) => dbRun('blobs', 'readonly', (s) => s.get(id)),
    deleteBlobs: (ids) => dbRun('blobs', 'readwrite', (s) => {
      for (const id of ids) s.delete(id);
    }),
  };
}
