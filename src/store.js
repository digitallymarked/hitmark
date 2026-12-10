// Persistence. Batches (draft + history) and attachment blobs live in IndexedDB;
// small UI prefs (toolbar corner, chosen target) live in localStorage.

const DB_NAME = 'hitmark';
const DB_VERSION = 1;
const NS = 'hitmark:v2';

export const pageKey = () => `${location.origin}${location.pathname}${location.search}`;
export const draftId = () => `draft:${pageKey()}`;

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
  const base = { corner: 'br', collapsed: false, target: 'chat' };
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

// Tab capture declined or dismissed: remembered for this tab's session (survives reloads, not new tabs).
const CAPTURE_KEY = `${NS}:capture-off`;
export function captureOffThisSession() {
  try {
    return legacyGet(sessionStorage, 'capture-off') === '1';
  } catch {
    return false;
  }
}
export function setCaptureOffThisSession(off) {
  try {
    if (off) sessionStorage.setItem(CAPTURE_KEY, '1');
    else {
      sessionStorage.removeItem(CAPTURE_KEY);
      sessionStorage.removeItem(`${LEGACY_NS}:capture-off`); // or the next read copies it back
    }
  } catch {}
}
