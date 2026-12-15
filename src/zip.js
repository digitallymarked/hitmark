// Minimal store-only (no compression) ZIP encoder. Media is already compressed,
// so deflate would buy little. Works in browsers and Node 18+ (Blob, TextEncoder).

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d) {
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { time, date };
}

async function toBytes(data) {
  if (typeof data === 'string') return new TextEncoder().encode(data);
  if (data instanceof Uint8Array) return data;
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  return new Uint8Array(await data.arrayBuffer());
}

// files: [{ name: 'notes.md', data: string | Blob | Uint8Array }]
export async function makeZip(files, date = new Date()) {
  const enc = new TextEncoder();
  const { time, date: dd } = dosTime(date);
  const parts = [];
  const central = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    const bytes = await toBytes(f.data);
    const crc = crc32(bytes);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(8, 0, true); // store
    local.setUint16(10, time, true);
    local.setUint16(12, dd, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, bytes.length, true);
    local.setUint32(22, bytes.length, true);
    local.setUint16(26, name.length, true);
    local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, bytes);

    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true);
    cd.setUint16(6, 20, true);
    cd.setUint16(8, 0x0800, true);
    cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true);
    cd.setUint16(14, dd, true);
    cd.setUint32(16, crc, true);
    cd.setUint32(20, bytes.length, true);
    cd.setUint32(24, bytes.length, true);
    cd.setUint16(28, name.length, true);
    cd.setUint16(30, 0, true);
    cd.setUint16(32, 0, true);
    cd.setUint16(34, 0, true);
    cd.setUint16(36, 0, true);
    cd.setUint32(38, 0, true);
    cd.setUint32(42, offset, true);
    central.push(new Uint8Array(cd.buffer), name);
    offset += 30 + name.length + bytes.length;
  }
  const cdSize = central.reduce((s, p) => s + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

// Read a single-disk STORE archive. Return views into the supplied buffer.
export function readZip(bytes) {
  if (bytes instanceof ArrayBuffer) bytes = new Uint8Array(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u16 = at => view.getUint16(at, true);
  const u32 = at => view.getUint32(at, true);
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  function requireZip(ok) {
    if (!ok) throw new Error('Invalid ZIP directory or entry');
  }
  let end = bytes.length - 22;
  while (end >= 0 && bytes.length - end <= 65557) {
    if (u32(end) === 0x06054b50 && end + 22 + u16(end + 20) === bytes.length) break;
    end--;
  }
  requireZip(end >= 0 && bytes.length - end <= 65557 && u32(end + 4) === 0);
  const count = u16(end + 10);
  const start = u32(end + 16);
  requireZip(count <= 512 && count === u16(end + 8) && start + u32(end + 12) === end);
  const files = new Map();
  const ranges = [];
  let pos = start;
  for (let i = 0; i < count; i++) {
    requireZip(pos + 46 <= end && u32(pos) === 0x02014b50 && u16(pos + 34) === 0);
    const local = u32(pos + 42);
    const length = u16(pos + 28);
    const size = u32(pos + 24);
    const crc = u32(pos + 16);
    const flags = u16(pos + 8);
    requireZip((flags & ~0x800) === 0 && u16(pos + 10) === 0 && size === u32(pos + 20));
    requireZip(local + 30 <= start && u32(local) === 0x04034b50 && u16(local + 6) === flags
      && u16(local + 8) === 0 && u32(local + 14) === crc && u32(local + 18) === size
      && u32(local + 22) === size && u16(local + 26) === length);
    const data = local + 30 + length + u16(local + 28);
    requireZip(data + size <= start && pos + 46 + length <= end);
    const name = decoder.decode(bytes.subarray(pos + 46, pos + 46 + length));
    requireZip(name && !name.includes('..') && !/^(?:\/|[a-z]:)|[\\\p{Cc}]/iu.test(name)
      && !files.has(name) && name === decoder.decode(bytes.subarray(local + 30, local + 30 + length)));
    ranges.push([local, data + size]);
    files.set(name, { data: bytes.subarray(data, data + size), crc });
    pos += 46 + length + u16(pos + 30) + u16(pos + 32);
  }
  requireZip(pos === end);
  let offset = 0;
  for (const [from, to] of ranges.sort((a, b) => a[0] - b[0])) {
    requireZip(from === offset);
    offset = to;
  }
  requireZip(offset === start);
  for (const [name, { data, crc }] of files) {
    if (crc32(data) !== crc) throw new Error('ZIP CRC mismatch');
    files.set(name, data);
  }
  return files;
}
