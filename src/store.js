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

let dbp = null;
function db() {
  if (!dbp) {
    dbp = (async () => {
      let fresh = false;
      const d = await openReq(indexedDB.open(DB_NAME, DB_VERSION), (req, e) => {
        fresh = e.oldVersion === 0;
        const d = req.result;
        if (!d.objectStoreNames.contains('batches')) d.createObjectStore('batches', { keyPath: 'id' }).createIndex('pageKey', 'pageKey');
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
      });
      if (fresh || migrated() === false) {
        try {
          await migrateIDB(d);
          localStorage.setItem(MIGRATED_KEY, '1');
        } catch (e) {
          console.warn('[hitmark] could not copy data from dial-notes', e);
        }
      }
      return d;
    })();
  }
  return dbp;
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

async function run(store, mode, fn) {
  const d = await db();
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

export const putBatch = (batch) => run('batches', 'readwrite', (s) => s.put(strip(batch)));
export const getBatch = (id) => run('batches', 'readonly', (s) => s.get(id));
export const deleteBatch = (id) => run('batches', 'readwrite', (s) => s.delete(id));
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
  const num = new Map(merged.annotations.map((a, i) => [a, i + 1]));
  merged.round = Math.max(site?.round || 0, ...ordered.map((d) => d.round || 0)) || 1;
  const copies = [...(site?.copies || []), ...ordered.flatMap((d) => d.copies || [])].sort((a, b) => (a.at || 0) - (b.at || 0));
  if (copies.length) merged.copies = copies;
  const copiedAt = Math.max(site?.copiedAt || 0, ...ordered.map((d) => d.copiedAt || 0));
  if (copiedAt) merged.copiedAt = copiedAt;
  delete merged.fixDismissed;
  merged.migrated = [...(site?.migrated || []), ...ordered.map((d) => ({ from: d.id, route: routeOf(d), at: Date.now(), map: Object.fromEntries(d.annotations.map((a, i) => [i + 1, num.get(a)])) }))];
  return merged;
}

export async function migrateRoutes(origin = location.origin) {
  const all = (await run('batches', 'readonly', (s) => s.getAll())) || [];
  const mine = (b) => typeof b.pageKey === 'string' && b.pageKey.startsWith(origin + '/');
  const drafts = all.filter((b) => b.status === 'draft' && mine(b) && b.id !== `draft:${origin}`);
  const hist = all.filter((b) => b.status !== 'draft' && mine(b));
  if (!drafts.length && !hist.length) return false;
  const site = all.find((b) => b.id === `draft:${origin}`) || null;
  const merged = drafts.length ? mergeRouteDrafts(site, drafts, origin) : null;
  for (const b of hist) {
    const route = b.pageKey.slice(origin.length) || '/';
    for (const a of b.annotations || []) a.route ||= route;
    b.route = route;
    b.pageKey = origin;
  }
  const d = await db();
  await new Promise((resolve, reject) => {
    const tx = d.transaction('batches', 'readwrite');
    const s = tx.objectStore('batches');
    if (merged) s.put(strip(merged));
    for (const b of drafts) s.delete(b.id);
    for (const b of hist) s.put(b);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
  return true;
}

export async function listHistory() {
  const all = (await run('batches', 'readonly', (s) => s.index('pageKey').getAll(pageKey()))) || [];
  return all.filter((b) => b.status !== 'draft').sort((a, b) => (b.completedAt || b.copiedAt || 0) - (a.completedAt || a.copiedAt || 0));
}

export const putBlob = (id, blob) => run('blobs', 'readwrite', (s) => s.put(blob, id));
export const getBlob = (id) => run('blobs', 'readonly', (s) => s.get(id));
export const deleteBlobs = (ids) =>
  run('blobs', 'readwrite', (s) => {
    for (const id of ids) s.delete(id);
  });

export function loadUI() {
  const base = { corner: 'br', collapsed: false, target: 'chat', theme: 'auto', hidden: false, marksHidden: false, routeOnly: false };
  try {
    const { capturePins, ...saved } = JSON.parse(legacyGet(localStorage, 'ui') || '{}'); // drop the retired setting
    return { ...base, ...saved };
  } catch {
    return base;
  }
}
export function saveUI(ui) {
  try {
    localStorage.setItem(`${NS}:ui`, JSON.stringify(ui));
  } catch {}
}
