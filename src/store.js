// Persistence. Batches (draft + history) and attachment blobs live in IndexedDB;
// small UI prefs (toolbar corner, chosen target) live in localStorage.

const DB_NAME = 'dial-notes';
const DB_VERSION = 1;
const NS = 'dial-notes:v2';

export const pageKey = () => `${location.origin}${location.pathname}${location.search}`;
export const draftId = () => `draft:${pageKey()}`;

let dbp = null;
function db() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const d = req.result;
        if (!d.objectStoreNames.contains('batches')) d.createObjectStore('batches', { keyPath: 'id' }).createIndex('pageKey', 'pageKey');
        if (!d.objectStoreNames.contains('blobs')) d.createObjectStore('blobs');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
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
    const { capturePins, ...saved } = JSON.parse(localStorage.getItem(`${NS}:ui`) || '{}'); // drop the retired setting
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
    return sessionStorage.getItem(CAPTURE_KEY) === '1';
  } catch {
    return false;
  }
}
export function setCaptureOffThisSession(off) {
  try {
    off ? sessionStorage.setItem(CAPTURE_KEY, '1') : sessionStorage.removeItem(CAPTURE_KEY);
  } catch {}
}
