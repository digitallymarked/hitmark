import { parseHitmark, validatePacket, validatePacketV2, validateNotes } from './review-packet.js';

function openStore(scope) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(`hitmark:inbox:${JSON.stringify([scope.projectKey, scope.reviewId])}`, 3);
    request.onupgradeneeded = ({ oldVersion }) => {
      const store = oldVersion ? request.transaction.objectStore('submissions') : request.result.createObjectStore('submissions', { keyPath: 'key' });
      if (oldVersion === 2) store.deleteIndex('buildGuest');
      store.createIndex('buildGuest', ['packet.buildId', 'packet.reviewer.id']);
      for (const name of ['files', 'receipts', 'owner']) request.result.createObjectStore(name);
      if (oldVersion === 1) migrateLegacyNotes(store, scope);
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
}

function transact(db, mode, operation) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['submissions', 'receipts', 'owner', 'files'], mode);
    let value;
    operation(tx.objectStore('submissions'), (result) => { value = result; }, tx);
    tx.oncomplete = () => resolve(value);
    tx.onabort = () => reject(tx.error);
    tx.onerror = () => reject(tx.error);
  });
}

function canonical(value) {
  return JSON.stringify(value, (key, node) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return node;
    return Object.fromEntries(Object.keys(node).sort().map((name) => [name, node[name]]));
  });
}

function packetKey(packet) {
  return JSON.stringify([packet.buildId, packet.reviewer.id, packet.submissionId]);
}

function buildGuest({ buildId, reviewer, guestId }) { return [buildId, reviewer?.id ?? guestId]; }

export function matchesScope(scope, packet) {
  return packet.projectKey === scope.projectKey && packet.reviewId === scope.reviewId;
}

function migrateLegacyNotes(store, scope) {
  const request = store.getAll();
  request.onsuccess = () => {
    const records = request.result.filter((record) => {
      try { return matchesScope(scope, validatePacket(record.packet)) && Array.isArray(record.resolved); }
      catch { return false; }
    });
    const noteKey = (packet, note) => JSON.stringify([...buildGuest(packet), note.id]);
    const owners = new Map();
    for (const record of records) {
      for (const note of record.packet.notes) {
        const key = noteKey(record.packet, note);
        const resolved = record.resolved.includes(note.id);
        if (!owners.has(key) || (resolved && !owners.get(key).resolved)) owners.set(key, { record, note, resolved });
      }
    }
    for (const record of records) {
      const noteIds = [], noteConflicts = [];
      for (const note of record.packet.notes) {
        const owner = owners.get(noteKey(record.packet, note));
        if (owner.record === record) noteIds.push(note.id);
        else if (canonical(owner.note) !== canonical(note)) noteConflicts.push(note.id);
      }
      store.put({ ...record, noteIds, noteConflicts });
    }
  };
}

export function visibleNotes(record) {
  return record.packet.notes.filter(({ id }) => record.noteIds?.includes(id));
}

function replayPacket(record, packet) {
  if (canonical(record.packet) === canonical(packet)) return { state: 'duplicate', record, write: false };
  return { state: 'conflict', record: { ...record, conflicts: 1 }, write: !record.conflicts };
}

function addPacket(records, key, packet) {
  const seen = new Map(records.flatMap((item) => visibleNotes(item).map((note) => [note.id, note])));
  const noteIds = [], noteConflicts = [];
  for (const note of packet.notes) {
    const saved = seen.get(note.id);
    if (!saved) noteIds.push(note.id);
    else if (canonical(saved) !== canonical(note)) noteConflicts.push(note.id);
  }
  const state = noteConflicts.length ? (noteIds.length ? 'partial' : 'noteConflict') : (noteIds.length ? 'added' : 'duplicate');
  return { state, record: { key, packet, noteIds, noteConflicts, resolved: [], conflicts: 0 }, write: true };
}

// Store just the manifests in submissions. Large blobs are read only on demand.
export function inboxStore(scope, unavailable) {
  const records = new Map(), receipts = new Set(), memory = new Map();
  let db, closed = false;
  const owner = { reactions: [] };

  function fallback() {
    db?.close();
    db = undefined;
    if (!closed) unavailable();
  }

  function saveFiles(files, tx) {
    for (const [hash, bytes] of files) {
      const blob = new Blob([bytes]);
      if (tx) tx.objectStore('files').put(blob, hash);
      else memory.set(hash, blob);
    }
  }

  async function restore() {
    try {
      db = await openStore(scope);
      if (closed) return db.close();
      const saved = await transact(db, 'readonly', (store, done, tx) => {
        const list = tx.objectStore('receipts').getAllKeys();
        list.onsuccess = () => list.result.forEach(key => receipts.add(key));
        const state = tx.objectStore('owner').get(scope.buildId);
        state.onsuccess = () => { if (state.result) owner.reactions = state.result; };
        const req = store.getAll();
        req.onsuccess = () => done(req.result);
      });
      for (const record of saved) {
        if (closed) return;
        let legacy;
        try {
          if (!matchesScope(scope, record.packet) || !Array.isArray(record.noteIds)) continue;
          if (record.packet.version === 1) {
            legacy = await parseHitmark(new TextEncoder().encode(JSON.stringify(record.packet)));
            record.packet = legacy.packet;
          } else if (record.packet.sentAt === null) validateNotes(record.packet);
          else validatePacketV2(record.packet);
          if (packetKey(record.packet) !== record.key) continue;
        } catch { continue; }
        records.set(record.key, record);
        if (legacy && !closed) {
          if (db) await transact(db, 'readwrite', (store, done, tx) => {
            store.put(record);
            saveFiles(legacy.files, tx);
          }).catch(fallback);
          if (!db) saveFiles(legacy.files);
        }
      }
    } catch { fallback(); }
  }

  async function importPacket({ packet, files }, receipt, alias) {
    const key = packetKey(packet);
    const finish = (result, tx) => {
      const { record, write } = result;
      if (alias) record.alias = alias;
      if (write && result.state !== 'conflict') {
        record.imported = Date.now();
        saveFiles(files, tx);
      }
      if (tx && (write || alias)) tx.objectStore('submissions').put(record);
      if (receipt && tx) tx.objectStore('receipts').put(true, receipt);
      return result;
    };
    let outcome;
    if (db) outcome = await transact(db, 'readwrite', (store, done, tx) => {
      const req = store.get(key);
      req.onsuccess = () => {
        if (req.result) return done(finish(replayPacket(req.result, packet), tx));
        const related = store.index('buildGuest').getAll(buildGuest(packet));
        related.onsuccess = () => done(finish(addPacket(related.result, key, packet), tx));
      };
    }).catch(fallback);
    if (!outcome) {
      const related = [...records.values()].filter(({ packet: saved }) =>
        saved.buildId === packet.buildId && saved.reviewer.id === packet.reviewer.id);
      outcome = finish(records.has(key) ? replayPacket(records.get(key), packet) : addPacket(related, key, packet));
    }
    records.set(key, outcome.record);
    if (receipt) receipts.add(receipt);
    return outcome;
  }

  function save(record) {
    if (!db) return;
    transact(db, 'readwrite', (store, done, tx) => {
      if (record) store.put(record);
      else tx.objectStore('owner').put(owner.reactions, scope.buildId);
      // Send the commit before navigation can interrupt an optimistic UI update.
      tx.commit?.();
    }).catch(fallback);
  }

  function file(hash) {
    if (!db) return memory.get(hash);
    return transact(db, 'readonly', (store, done, tx) => {
      const req = tx.objectStore('files').get(hash);
      req.onsuccess = () => done(req.result);
    });
  }

  return { restore, records, receipts, owner, importPacket, save, file, close() { closed = true; db?.close(); } };
}
