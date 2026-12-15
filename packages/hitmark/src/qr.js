// QR Model 2, byte mode, error correction M. Indexed by version.
// Each block gets the same number of check bytes. Longer blocks come last.
const total = [0, 26, 44, 70, 100, 134, 172, 196, 242, 292, 346, 404, 466, 532, 581, 655];
const checks = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24];
const blocks = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10];
const capacity = v => total[v] - checks[v] * blocks[v];
const bit = (value, i) => (value >>> i) & 1;

// Reed-Solomon arithmetic over GF(256), primitive polynomial x^8+x^4+x^3+x^2+1.
function multiply(a, b) {
  let result = 0;
  while (b) {
    if (b & 1) result ^= a;
    a = (a << 1) ^ (a & 128 ? 0x11d : 0);
    b >>= 1;
  }
  return result;
}

function codewords(bytes, v) {
  const data = new Uint8Array(capacity(v));
  let cursor = 0;
  function put(value, length) {
    for (let i = length - 1; i >= 0; i--, cursor++) data[cursor >> 3] |= bit(value, i) << (7 - cursor % 8);
  }
  put(4, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const byte of bytes) put(byte, 8);
  put(0, 4);
  for (let i = 0; cursor < data.length * 8; i++) put(i % 2 ? 0x11 : 0xec, 8);

  const degree = checks[v], count = blocks[v];
  const generator = [1];
  let root = 1;
  for (let i = 0; i < degree; i++) {
    generator.push(0);
    for (let j = i + 1; j > 0; j--) generator[j] ^= multiply(generator[j - 1], root);
    root = multiply(root, 2);
  }
  const parts = [], parity = [];
  let start = 0;
  for (let i = 0; i < count; i++) {
    const length = Math.floor(data.length / count) + Number(i >= count - data.length % count);
    const part = data.subarray(start, start + length);
    start += length;
    const remainder = new Uint8Array(degree);
    for (const byte of part) {
      const factor = byte ^ remainder[0];
      remainder.copyWithin(0, 1);
      remainder[degree - 1] = 0;
      for (let j = 0; j < degree; j++) remainder[j] ^= multiply(generator[j + 1], factor);
    }
    parts.push(part);
    parity.push(remainder);
  }
  const result = [];
  for (const group of [parts, parity]) {
    for (let j = 0; j < group.at(-1).length; j++) {
      for (const part of group) if (j < part.length) result.push(part[j]);
    }
  }
  return result;
}

function bch(value, bits, polynomial) {
  let remainder = value << bits;
  for (let i = 5; i >= 0; i--) if (bit(remainder, i + bits)) remainder ^= polynomial << i;
  return (value << bits) | remainder;
}

function format(rows, mask) {
  const n = rows.length;
  const bits = bch(mask, 10, 0x537) ^ 0x5412; // M has level bits 00.
  for (let i = 0; i < 15; i++) {
    const value = bit(bits, i);
    if (i < 8) rows[i < 6 ? i : i + 1][8] = rows[8][n - 1 - i] = value;
    else rows[8][i === 8 ? 7 : 14 - i] = rows[n - 15 + i][8] = value;
  }
  rows[n - 8][8] = 1;
}

function layout(v) {
  const n = 17 + 4 * v;
  const rows = Array.from({ length: n }, () => Array(n).fill(null));
  function square(x, y, radius) {
    for (let j = -radius; j <= radius; j++) {
      for (let i = -radius; i <= radius; i++) {
        const d = Math.max(Math.abs(i), Math.abs(j));
        if (rows[y + j]?.[x + i] !== undefined) rows[y + j][x + i] = Number(radius === 4 ? d <= 1 || d === 3 : d !== 1);
      }
    }
  }
  square(3, 3, 4);
  square(n - 4, 3, 4);
  square(3, n - 4, 4);
  if (v > 1) {
    const count = 2 + Math.floor(v / 7);
    const step = Math.ceil((n - 13) / (count - 1) / 2) * 2;
    const centers = [6];
    for (let i = count - 2; i >= 0; i--) centers.push(n - 7 - i * step);
    for (const y of centers) for (const x of centers) if (rows[y][x] === null) square(x, y, 2);
  }
  for (let i = 8; i < n - 8; i++) rows[6][i] = rows[i][6] = 1 - i % 2;
  if (v >= 7) {
    const version = bch(v, 12, 0x1f25);
    for (let i = 0; i < 18; i++) {
      const x = n - 11 + i % 3, y = Math.floor(i / 3);
      rows[y][x] = rows[x][y] = bit(version, i);
    }
  }
  format(rows, 0);
  return rows;
}

const masks = [
  (x, y) => (x + y) % 2, (x, y) => y % 2, x => x % 3, (x, y) => (x + y) % 3,
  (x, y) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2,
  (x, y) => x * y % 2 + x * y % 3,
  (x, y) => (x * y % 2 + x * y % 3) % 2,
  (x, y) => ((x + y) % 2 + x * y % 3) % 2,
];

function penalty(rows) {
  const n = rows.length;
  let score = 0, dark = 0;
  function line(values) {
    const runs = [0];
    for (const value of values) {
      if (value !== (runs.length - 1) % 2) runs.push(0);
      runs[runs.length - 1]++;
    }
    for (const length of runs) if (length >= 5) score += length - 2;
    // Include the quiet zone when looking for finder-like patterns.
    if (runs.length % 2 === 0) runs.push(0);
    runs[0] += n;
    runs[runs.length - 1] += n;
    for (let i = 1; i + 5 < runs.length; i += 2) {
      const u = runs[i];
      if (runs[i + 1] === u && runs[i + 2] === 3 * u && runs[i + 3] === u && runs[i + 4] === u
        && (runs[i - 1] >= 4 * u || runs[i + 5] >= 4 * u)) score += 40;
    }
  }
  for (let y = 0; y < n; y++) {
    line(rows[y]);
    line(rows.map(row => row[y]));
    for (let x = 0; x < n; x++) {
      const value = rows[y][x];
      dark += value;
      if (x && y && rows[y][x - 1] === value && rows[y - 1][x] === value && rows[y - 1][x - 1] === value) score += 3;
    }
  }
  return score + 10 * Math.floor(Math.abs(20 * dark / (n * n) - 10));
}

// Return rows of 0/1 modules, excluding the four-module quiet zone.
export function encodeQR(text) {
  const bytes = new TextEncoder().encode(text);
  const v = total.findIndex((_, i) => capacity(i) >= bytes.length + (i < 10 ? 2 : 3));
  if (v < 0) throw new RangeError('QR payload exceeds version 15-M capacity');
  const words = codewords(bytes, v);
  const base = layout(v);
  const n = base.length;
  const cells = [];
  let up = true;
  for (let right = n - 1; right > 0; right -= 2) {
    if (right === 6) right--;
    for (let j = 0; j < n; j++) {
      const y = up ? n - 1 - j : j;
      for (const x of [right, right - 1]) if (base[y][x] === null) cells.push([x, y]);
    }
    up = !up;
  }
  let best, lowest = Infinity;
  for (const [mask, predicate] of masks.entries()) {
    const rows = base.map(row => row.slice());
    format(rows, mask);
    cells.forEach(([x, y], i) => {
      rows[y][x] = bit(words[i >> 3], 7 - i % 8) ^ Number(predicate(x, y) === 0);
    });
    const score = penalty(rows);
    if (score < lowest) { best = rows; lowest = score; }
  }
  return best;
}
