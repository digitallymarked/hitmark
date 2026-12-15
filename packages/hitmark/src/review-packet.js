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
    for (const item of note.attachments) {
      attachmentSize += attachmentBytes(item, `${label} attachment`);
      check(attachmentSize <= MAX_PACKET_BYTES, 'Packet exceeds 20 MiB');
    }
  }
  check(new TextEncoder().encode(JSON.stringify(value)).length <= MAX_PACKET_BYTES, 'Packet exceeds 20 MiB');
  return value;
}
