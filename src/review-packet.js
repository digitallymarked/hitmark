import { makeZip, readZip } from './zip.js';
import { validIdentity } from './review-identity.js';

export const MAX_CONTAINER_BYTES = 250 * 1024 * 1024;
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
export const MAX_PACKET_BYTES = 20 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const IDENTIFIER = /^[A-Za-z0-9._-]{1,96}$/;
const IDENT = '[-_A-Za-z][-_A-Za-z0-9]*';
const FILTER = `(?:[.#]${IDENT}|:nth-(?:child|of-type)\\([1-9][0-9]*\\))`;
const SIMPLE = `(?:(?:${IDENT}|\\*)${FILTER}*|${FILTER}+)`;
const SELECTOR = new RegExp(`^${SIMPLE}(?:(?: *> *| +)${SIMPLE})*$`);

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function shape(value, label, required, optional = []) {
  check(value && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)), `${label} must be an object`);
  for (const key of required) check(Object.hasOwn(value, key), `${label}.${key} is required`);
  for (const key of Reflect.ownKeys(value)) {
    check((required.includes(key) || optional.includes(key))
      && Object.getOwnPropertyDescriptor(value, key).enumerable
      && Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value'), `${label} has an unexpected field`);
  }
}

function string(value, label, limit) {
  check(typeof value === 'string' && value.length <= limit, `${label} must be text of at most ${limit} characters`);
}

function validId(value, label) {
  check(typeof value === 'string' && IDENTIFIER.test(value) && !/[^A-Za-z0-9._-]/.test(value)
    && value !== '.' && value !== '..', `${label} must be a safe identifier`);
}

function geometry(value, label, dimensions) {
  shape(value, label, dimensions);
  for (const key of dimensions) {
    check(Number.isFinite(value[key]) && (key === 'x' || key === 'y' ? value[key] >= 0 : value[key] > 0), `${label}.${key} is invalid`);
  }
}

function attachmentBytes(value, label) {
  shape(value, label, ['name', 'type', 'data']);
  const png = value.type === 'image/png';
  const extension = png ? '.png' : '.jpg';
  check(png || value.type === 'image/jpeg', `${label} must be a PNG or JPEG`);
  check(typeof value.name === 'string' && value.name.length <= 96
    && /^[A-Za-z0-9][A-Za-z0-9_-]*\.(?:png|jpe?g)$/.test(value.name)
    && (value.name.endsWith(extension) || (!png && value.name.endsWith('.jpeg'))), `${label} filename is invalid`);
  const { data } = value;
  check(typeof data === 'string' && data.length > 0 && data.length <= Math.ceil(MAX_IMAGE_BYTES / 3) * 4
    && data.length % 4 === 0, `${label} must be base64 and at most 5 MiB decoded`);
  const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
  const bodyLength = data.length - padding;
  check(!/[^A-Za-z0-9+/]/.test(padding ? data.slice(0, bodyLength) : data)
    && (!padding || (BASE64.indexOf(data[bodyLength - 1]) & (padding === 2 ? 15 : 3)) === 0), `${label} must be canonical base64`);
  check(data.length * 3 / 4 - padding <= MAX_IMAGE_BYTES, `${label} must be at most 5 MiB decoded`);
  check(png ? /^iVBORw0KGg[o-pq-r]/.test(data) : data.startsWith('/9j/'), `${label} has the wrong image signature`);
  return data.length;
}

export function validatePacket(value) {
  const ids = ['projectKey', 'reviewId', 'buildId', 'guestId', 'submissionId'];
  shape(value, 'Packet', ['version', ...ids, 'name', 'notes']);
  check(value.version === 1, 'Packet version must be 1');
  for (const key of ids) validId(value[key], key);
  string(value.name, 'name', 80);
  check(Array.isArray(value.notes) && value.notes.length >= 1 && value.notes.length <= 100, 'Packet must contain 1–100 notes');
  validateNotes(value);
  check(new TextEncoder().encode(JSON.stringify(value)).length <= MAX_PACKET_BYTES, 'Packet exceeds 20 MiB');
  return value;
}

export function validateNotes(value) {
  const seen = new Set();
  let attachmentSize = 0;
  for (const [index, note] of value.notes.entries()) {
    const label = `Note ${index + 1}`;
    shape(note, label, ['id', 'kind', 'route', 'note', 'viewport', 'attachments'], ['point', 'area', 'selector', 'edit']);
    validId(note.id, `${label}.id`);
    check(!seen.has(note.id), `${label} has a duplicate ID`);
    seen.add(note.id);
    check(['point', 'area', 'element', 'text'].includes(note.kind), `${label}.kind is invalid`);
    check(typeof note.route === 'string' && note.route.startsWith('/') && !note.route.startsWith('//')
      && !/[?#%\\\s\u0000-\u001f\u007f-\u009f]/.test(note.route)
      && !/(?:^|\/)\.{1,2}(?:\/|$)/.test(note.route), `${label}.route must be a relative pathname without encoded or dot segments`);
    string(note.note, `${label}.note`, 8000);
    shape(note.viewport, `${label}.viewport`, ['width', 'height']);
    for (const key of ['width', 'height']) {
      check(Number.isInteger(note.viewport[key]) && note.viewport[key] > 0, `${label}.viewport.${key} must be a positive integer`);
    }
    for (const [field, kind] of [['point', 'point'], ['area', 'area'], ['edit', 'text']]) {
      check(Object.hasOwn(note, field) === (note.kind === kind), `${label}.${field} ${note.kind === kind ? 'is required' : 'is not allowed'}`);
    }
    if (note.kind === 'point') geometry(note.point, `${label}.point`, ['x', 'y']);
    if (note.kind === 'area') geometry(note.area, `${label}.area`, ['x', 'y', 'w', 'h']);
    if (note.kind === 'text') {
      shape(note.edit, `${label}.edit`, ['before', 'after']);
      for (const key of ['before', 'after']) string(note.edit[key], `${label}.edit.${key}`, 8000);
    }
    if (Object.hasOwn(note, 'selector')) {
      string(note.selector, `${label}.selector`, 512);
      check(!/[^A-Za-z0-9_.#*:()> -]/.test(note.selector) && SELECTOR.test(note.selector), `${label}.selector is not supported`);
    }
    check(Array.isArray(note.attachments), `${label}.attachments must be an array`);
    if (value.version === 2) {
      check(note.attachments.length <= 20, 'Too many attachments');
      for (const item of note.attachments) validateAttachment(item);
      continue;
    }
    for (const item of note.attachments) {
      attachmentSize += attachmentBytes(item, `${label} attachment`);
      check(attachmentSize <= MAX_PACKET_BYTES, 'Packet exceeds 20 MiB');
    }
  }
}

export function attachmentName(name) {
  name = name.replace(/[\\/\p{Cc}]/gu, '_').trim();
  if (!name || name === '.' || name === '..') return 'attachment';
  if (name.length <= 120) return name;
  const dot = name.lastIndexOf('.');
  const extension = dot > 0 && name.length - dot < 120 ? name.slice(dot) : '';
  return name.slice(0, 120 - extension.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd() + extension;
}

export function attachmentType(type) {
  return typeof type === 'string' && type.length <= 100
    && /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/i.test(type) ? type : 'application/octet-stream';
}

function validateAttachment(item) {
  shape(item, 'Attachment', ['name', 'type', 'size', 'sha256']);
  string(item.name, 'Attachment name', 120);
  check(item.name === attachmentName(item.name), 'Invalid attachment name');
  check(item.type === attachmentType(item.type), 'Invalid attachment type');
  check(Number.isInteger(item.size) && item.size >= 1 && item.size <= MAX_FILE_BYTES, 'Attachment must be 1 byte to 50 MiB');
  check(typeof item.sha256 === 'string' && /^[a-f0-9]{64}$/.test(item.sha256), 'Invalid attachment hash');
}

function timestamp(value) {
  check(typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(value)
    && Number.isFinite(Date.parse(value)) && new Date(value.slice(0, 10)).toISOString().startsWith(value.slice(0, 10)), 'Invalid ISO timestamp');
}

function noteRef(value) {
  check(typeof value === 'string' && /^[a-f0-9]{32}:/.test(value), 'Invalid note reference');
  validId(value.slice(33), 'note ID');
}

function reactions(items) {
  check(Array.isArray(items), 'Expected reactions');
  for (const item of items) {
    shape(item, 'Reaction', ['note', 'emoji', 'op', 'at']);
    noteRef(item.note);
    timestamp(item.at);
    check(['add', 'remove'].includes(item.op), 'Invalid reaction operation');
    const { emoji } = item;
    check(typeof emoji === 'string' && emoji.length <= 32 && [...emoji].length <= 16 && !/[a-zA-Z\s]/.test(emoji)
      && /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2}$|[0-9#*]\uFE0F?\u20E3$)/u.test(emoji), 'Invalid emoji');
  }
}

export function validateOwnerState(value) {
  shape(value, 'State', ['reactions', 'resolved']);
  reactions(value.reactions);
  check(Array.isArray(value.resolved), 'Expected resolved notes');
  for (const ref of value.resolved) noteRef(ref);
  return value;
}

export function validatePacketV2(value) {
  const ids = ['projectKey', 'reviewId', 'buildId', 'submissionId'];
  shape(value, 'Packet', ['version', ...ids, 'reviewer', 'sentAt', 'notes', 'reactions'], ['device']);
  check(value.version === 2, 'Packet version must be 2');
  for (const key of ids) validId(value[key], key);
  shape(value.reviewer, 'Reviewer', ['id', 'name', 'color', 'via']);
  const { id, name, color, via } = value.reviewer;
  check(typeof id === 'string' && /^[a-f0-9]{32}$/.test(id) && validIdentity(name, color)
    && ['typed', 'link'].includes(via), 'Invalid reviewer');
  if (Object.hasOwn(value, 'device')) string(value.device, 'device', 40);
  timestamp(value.sentAt);
  check(Array.isArray(value.notes) && value.notes.length <= 100, 'Expected up to 100 notes');
  check(Array.isArray(value.reactions) && value.reactions.length <= 500, 'Expected up to 500 reactions');
  check(value.notes.length || value.reactions.length, 'Expected a note or reaction');
  validateNotes(value);
  reactions(value.reactions);
  check(new TextEncoder().encode(JSON.stringify(value)).length <= MAX_MANIFEST_BYTES, 'packet.json exceeds 2 MiB');
  return value;
}

// Stable key order for submission IDs and comparisons after storage.
export function canonical(value) {
  return JSON.stringify(value, (key, node) => {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return node;
    return Object.fromEntries(Object.keys(node).sort().map((name) => [name, node[name]]));
  });
}

export async function sha256(bytes) {
  // Node 18 may lack global Web Crypto. Keep the fallback out of browser bundles.
  const nodeCrypto = 'node:crypto';
  const crypto = globalThis.crypto ?? (await import(nodeCrypto)).webcrypto;
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function verifyFiles(packet, files) {
  const expected = new Set();
  for (const note of packet.notes) {
    for (const { sha256: hash, size } of note.attachments) {
      check(files.get(hash)?.length === size, 'Missing attachment or incorrect size');
      expected.add(hash);
    }
  }
  check(expected.size === files.size && files.size <= 511, 'Unexpected attachment entries');
  for (const [hash, bytes] of files) check(await sha256(bytes) === hash, 'Attachment SHA-256 mismatch');
}

export async function buildHitmark(packet, files = new Map()) {
  const data = new TextEncoder().encode(JSON.stringify(validatePacketV2(packet)));
  const entries = [{ name: 'packet.json', data }];
  const contents = new Map();
  // STORE has a 22-byte end record and 30 + 46 header bytes per entry.
  const entrySize = (name, length) => 76 + 2 * name.length + length;
  let size = 22 + entrySize('packet.json', data.length);
  check(files.size <= 511, 'Too many ZIP entries');
  for (const [hash, file] of files) {
    const name = 'files/' + hash;
    const length = file.size ?? file.byteLength;
    check(length >= 1 && length <= MAX_FILE_BYTES, 'Attachment must be 1 byte to 50 MiB');
    size += entrySize(name, length);
    check(size <= MAX_CONTAINER_BYTES, 'Container exceeds 250 MiB');
    const bytes = file instanceof Uint8Array ? file : new Uint8Array(file instanceof Blob ? await file.arrayBuffer() : file);
    contents.set(hash, bytes);
    entries.push({ name, data: bytes });
  }
  await verifyFiles(packet, contents);
  return makeZip(entries);
}

export async function parseHitmark(input) {
  check((input.size ?? input.byteLength) <= MAX_CONTAINER_BYTES, 'Container exceeds 250 MiB');
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input instanceof Blob ? await input.arrayBuffer() : input);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const files = new Map();
  if (bytes[0] === 80 && bytes[1] === 75 && bytes[2] === 3 && bytes[3] === 4) {
    const entries = readZip(bytes);
    const manifest = entries.get('packet.json');
    check(manifest && manifest.length <= MAX_MANIFEST_BYTES, 'Missing packet.json or exceeds 2 MiB');
    const packet = validatePacketV2(JSON.parse(decoder.decode(manifest)));
    entries.delete('packet.json');
    for (const [name, data] of entries) {
      check(/^files\/[a-f0-9]{64}$/.test(name), 'Unexpected ZIP entry');
      files.set(name.slice(6), data);
    }
    await verifyFiles(packet, files);
    return { packet, files };
  }
  check(bytes.length <= MAX_PACKET_BYTES, 'Packet exceeds 20 MiB');
  const { guestId, name, ...packet } = validatePacket(JSON.parse(decoder.decode(bytes)));
  packet.version = 2;
  packet.reviewer = { id: guestId, name, color: null, via: 'typed' };
  packet.reactions = [];
  packet.sentAt = null;
  for (const note of packet.notes) {
    for (const item of note.attachments) {
      const data = Uint8Array.from(atob(item.data), char => char.charCodeAt(0));
      delete item.data;
      item.size = data.length;
      item.sha256 = await sha256(data);
      files.set(item.sha256, data);
    }
  }
  return { packet, files };
}
