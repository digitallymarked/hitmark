import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_CONTAINER_BYTES, MAX_PACKET_BYTES, parseHitmark, validatePacket } from '../src/review-packet.js';

export const LOOPBACK = '127.0.0.1';
const PROJECT_ROOT = fileURLToPath(new URL('../', import.meta.url));
const SCOPE_KEYS = ['projectKey', 'reviewId', 'buildId'];
const DEFAULT_TTL = 60 * 60 * 1000;
const MAX_SPOOL_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_PACKETS = 500;
const MAX_GRANTS = 32;
const MAX_ACTIVE = 2;
const REQUESTS_PER_MINUTE = 60;
const MAX_TIMEOUT = 600_000;

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'Cache-Control': 'no-store', 'Content-Type': type, 'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}

export function validHost(req) {
  return req.socket.remoteAddress === LOOPBACK && req.headers.host === `${LOOPBACK}:${req.socket.localPort}`;
}

export async function listen(port, handle, requestTimeout = 20_000) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid loopback port');
  const server = createServer({ maxHeaderSize: 8192, headersTimeout: 10_000, requestTimeout }, (req, res) => {
    if (!validHost(req)) return send(res, 403, '{"error":"Wrong local host"}');
    Promise.resolve().then(() => handle(req, res)).catch(error => {
      if (res.destroyed || res.writableEnded) return;
      if (res.headersSent) return res.destroy();
      res.setHeader('Connection', 'close');
      send(res, error.status ?? 500, JSON.stringify({ error: error.status ? error.message : 'Local review failed' }));
    });
  });
  server.on('checkContinue', (req, res) => {
    res.setHeader('Connection', 'close');
    send(res, 417, '{"error":"Expect is not supported"}');
  });
  const sockets = new Set();
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  server.maxConnections = 32;
  server.setTimeout(20_000, socket => socket.destroy());
  await new Promise((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(port, LOOPBACK, resolveListen);
  });
  return {
    origin: `http://${LOOPBACK}:${server.address().port}`,
    close: () => new Promise(resolveClose => {
      server.close(resolveClose);
      for (const socket of sockets) socket.destroy();
    }),
  };
}

function within(root, target) {
  const path = relative(root, target);
  return path === '' || (path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path));
}

async function createSpool(root) {
  const desired = resolve(root);
  const project = await realpath(PROJECT_ROOT);
  if (within(project, desired)) throw new Error('Review spool must be outside the package directory');
  for (let ancestor = desired; ; ancestor = dirname(ancestor)) {
    const canonical = await realpath(ancestor).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (canonical === null) continue;
    if (canonical !== ancestor) throw new Error('Use a real spool path outside the package directory');
    break;
  }
  await mkdir(desired, { recursive: true, mode: 0o700 });
  const canonical = await realpath(desired);
  if (canonical !== desired || within(project, canonical)) throw new Error('Use a real spool path outside the package directory');
  const info = await lstat(canonical);
  if (!info.isDirectory() || (process.getuid && info.uid !== process.getuid()) || (info.mode & 0o077)) {
    throw new Error('Review spool root must be a private directory owned by this user (mode 0700)');
  }
  return mkdtemp(join(canonical, 'review-'));
}

async function privateWrite(path, data) {
  const handle = await open(path, 'wx', 0o600);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function syncDirectory(path) {
  const handle = await open(path, 'r');
  try { await handle.sync(); } finally { await handle.close(); }
}

export async function readBody(req, limit, handle) {
  const chunks = [];
  let size = 0;
  // Leave the socket open on early return so the caller can send a 413.
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) throw new RequestError(413, 'Request body too large');
    if (handle) await handle.writeFile(chunk);
    else chunks.push(chunk);
  }
  return handle ? size : Buffer.concat(chunks, size);
}

async function stage(req, temporary, zip, limit) {
  const handle = await open(temporary, 'wx', 0o600);
  try {
    let value, size;
    if (zip) {
      size = await readBody(req, limit, handle);
      const data = await readFile(temporary);
      if (data.length < 4 || data.readUInt32LE(0) !== 0x04034b50) throw new RequestError(400, 'Expected ZIP');
      try { value = (await parseHitmark(data)).packet; }
      catch (error) { throw new RequestError(422, error.message); }
    } else {
      const data = await readBody(req, limit);
      value = parsePacket(data);
      size = data.length;
      await handle.writeFile(data);
    }
    await handle.sync();
    return { value, size };
  } finally {
    await handle.close();
  }
}

function parsePacket(body) {
  let value;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    throw new RequestError(400, 'Packet must be valid UTF-8 JSON');
  }
  try { return validatePacket(value); } catch (error) { throw new RequestError(422, error.message); }
}

function exactLocalOrigin(value) {
  let parsed;
  try { parsed = new URL(value); } catch { parsed = null; }
  if (!parsed || parsed.origin !== value || !['http:', 'https:'].includes(parsed.protocol)
    || ![LOOPBACK, 'localhost', '[::1]'].includes(parsed.hostname)) {
    throw new Error('Allowed origin must be an exact loopback HTTP(S) origin with no trailing slash');
  }
  return value;
}

function scopeFrom(value) {
  const scope = {};
  for (const key of SCOPE_KEYS) {
    const id = value?.[key];
    if (typeof id !== 'string' || id.length < 1 || id.length > 96 || /[^A-Za-z0-9._-]/.test(id) || id === '.' || id === '..') {
      throw new Error(`Invalid ${key}`);
    }
    scope[key] = id;
  }
  return scope;
}

const digest = value => createHash('sha256').update(value).digest('hex');
const expired = expiresAt => Date.now() >= expiresAt;

export async function startReceiver({
  port = 4995, allowedOrigin, scope: reviewScope, spoolRoot = process.env.HITMARK_REVIEW_SPOOL ?? join(homedir(), '.local/share/hitmark/review'),
  ttlMs = DEFAULT_TTL, demo = false, verifyLink, onPacket,
} = {}) {
  const origin = exactLocalOrigin(allowedOrigin);
  const scope = scopeFrom(reviewScope);
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 24 * DEFAULT_TTL) throw new Error('Upload lifetime must be between 1 ms and 24 hours');
  const spool = await createSpool(spoolRoot);
  const expiresAt = Date.now() + ttlMs;
  const capabilityFile = demo ? undefined : join(spool, 'capability.json');
  const grants = new Map();
  const stored = new Map();
  let bytes = 0;
  let active = 0;
  let closePromise;
  let uploads;
  let pending = Promise.resolve();
  let closed = false;

  function issueGuest() {
    if (closed || expired(expiresAt)) throw new RequestError(410, 'Uploads expired; use a feedback file or relaunch');
    if (grants.size >= MAX_GRANTS) throw new RequestError(429, 'Too many guest sessions; use a feedback file or relaunch');
    const token = randomBytes(32).toString('base64url');
    grants.set(digest(token), { requests: [] });
    return { url: `${uploads.origin}/upload`, token, expiresAt: new Date(expiresAt).toISOString() };
  }

  function checkWindow() {
    if (closed || expired(expiresAt)) throw new RequestError(410, 'Uploads expired; use a feedback file or relaunch');
  }

  async function capability(req) {
    checkWindow();
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(req.headers.authorization ?? '');
    const key = match && digest(match[1]);
    const grant = grants.get(key);
    if (!grant) throw new RequestError(401, 'Upload capability missing or invalid');
    if (capabilityFile) {
      try { await lstat(capabilityFile); } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        grants.delete(key);
        throw new RequestError(401, 'Upload capability revoked');
      }
    }
    const now = Date.now();
    grant.requests = grant.requests.filter(time => now - time < 60_000);
    if (grant.requests.length >= REQUESTS_PER_MINUTE) throw new RequestError(429, 'Too many uploads; try again in a minute');
    grant.requests.push(now);
  }

  async function commit({ value, size }, temporary, link) {
    checkWindow();
    if (value.reviewer?.via === 'link' && (!demo || !verifyLink?.(link, value.reviewer.id))) {
      throw new RequestError(403, 'Personal link revoked or invalid');
    }
    if (capabilityFile) {
      try { await lstat(capabilityFile); } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw new RequestError(401, 'Upload capability revoked');
      }
      checkWindow();
    }
    const receipt = digest(JSON.stringify([...SCOPE_KEYS.map(key => value[key]), value.guestId ?? value.reviewer.id, value.submissionId]));
    const data = JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
    const fingerprint = digest(data);
    const prior = stored.get(receipt);
    if (prior) {
      if (prior.fingerprint !== fingerprint) throw new RequestError(409, 'Submission ID already exists with different feedback');
      return { status: 200, receipt };
    }
    if (stored.size >= MAX_PACKETS || bytes + size > MAX_SPOOL_BYTES) throw new RequestError(507, 'Review inbox full; use a feedback file');
    const path = join(spool, `${receipt}.hitmark`);
    let renamed = false;
    try {
      checkWindow();
      await rename(temporary, path);
      renamed = true;
      await syncDirectory(spool);
    } catch (error) {
      if (renamed) await rm(path, { force: true });
      throw error;
    }
    const at = new Date().toISOString();
    stored.set(receipt, { fingerprint, size, at, path, type: value.version === 2 ? 'application/zip' : 'application/json' });
    bytes += size;
    if (demo) stored.get(receipt).alias = onPacket?.(value, at);
    return { status: 201, receipt };
  }

  async function handleUpload(req, res) {
    if (req.url !== '/upload') throw new RequestError(404, 'Not found');
    if (req.method !== 'POST' && req.method !== 'OPTIONS') {
      res.setHeader('Allow', 'POST, OPTIONS');
      throw new RequestError(405, 'Receiver accepts uploads only');
    }
    res.setHeader('Vary', 'Origin');
    if (req.headers.origin !== origin) throw new RequestError(403, 'Origin not allowed');
    res.setHeader('Access-Control-Allow-Origin', origin);
    if (req.method === 'OPTIONS') {
      const headers = (req.headers['access-control-request-headers'] ?? '').toLowerCase().split(',').map(header => header.trim());
      if (req.headers['access-control-request-method'] !== 'POST'
        || headers.some(header => !['authorization', 'content-type', 'x-hitmark-link'].includes(header))) throw new RequestError(403, 'Preflight not allowed');
      res.setHeader('Access-Control-Allow-Methods', 'POST');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Hitmark-Link');
      return send(res, 204, '');
    }
    const type = req.headers['content-type'] ?? '';
    const zip = /^application\/zip$/i.test(type);
    if ((!zip && !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type)) || req.headers['content-encoding']) {
      throw new RequestError(415, 'Use application/json or application/zip');
    }
    const limit = zip ? MAX_CONTAINER_BYTES : MAX_PACKET_BYTES;
    const length = Number(req.headers['content-length'] ?? limit);
    if (length > limit) throw new RequestError(413, 'Packet too large');
    await capability(req);
    if (active >= MAX_ACTIVE) throw new RequestError(429, 'Receiver busy; try again or use a feedback file');
    active++;
    let result;
    const temporary = join(spool, randomBytes(16).toString('hex') + '.pending');
    const timeout = Math.min(MAX_TIMEOUT, 30_000 + length / (2 * 1024 * 1024) * 1000);
    req.setTimeout(timeout);
    const timer = setTimeout(() => {
      if (res.destroyed || res.writableEnded) return;
      res.setHeader('Connection', 'close');
      send(res, 408, '{"error":"Upload timed out"}');
    }, timeout);
    req.once('end', () => clearTimeout(timer));
    try {
      const staged = await stage(req, temporary, zip, limit);
      if (res.writableEnded) return;
      const { value } = staged;
      if (SCOPE_KEYS.some(key => value[key] !== scope[key])) throw new RequestError(403, 'Packet project, review or build does not match');
      const accepted = pending.then(() => commit(staged, temporary, req.headers['x-hitmark-link']));
      pending = accepted.catch(() => {});
      result = await accepted;
    } finally {
      clearTimeout(timer);
      active--;
      if (result?.status !== 201) await rm(temporary, { force: true });
    }
    send(res, result.status, JSON.stringify({ ok: true, receipt: result.receipt }));
  }

  try {
    uploads = await listen(port, handleUpload, MAX_TIMEOUT);
    if (capabilityFile) await privateWrite(capabilityFile, JSON.stringify(issueGuest()));
  } catch (error) {
    await uploads?.close();
    await rm(spool, { recursive: true, force: true });
    throw error;
  }
  const removeCapability = () => capabilityFile && rm(capabilityFile, { force: true });
  const timer = setTimeout(() => {
    grants.clear();
    Promise.resolve(removeCapability()).catch(() => {});
  }, Math.max(0, expiresAt - Date.now()));
  timer.unref();
  return {
    url: `${uploads.origin}/upload`, expiresAt: new Date(expiresAt).toISOString(), spool, capabilityFile,
    ...(demo && {
      issueGuest,
      index: () => Array.from(stored, ([receipt, { size, at }]) => ({ receipt, size, at })),
      packet: receipt => stored.get(receipt),
    }),
    close() {
      if (!closePromise) {
        closed = true;
        grants.clear();
        clearTimeout(timer);
        closePromise = Promise.all([uploads.close(), pending, removeCapability()]);
      }
      return closePromise;
    },
  };
}
