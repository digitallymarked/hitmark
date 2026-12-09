// Edit text: pure-ish DOM helpers for in-place text edits recorded as annotations.
// An edit only ever touches ONE text node (or one input's value/placeholder), so the page's
// markup, child elements and framework-held node references stay intact.

export const norm = (s) => String(s ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

const SKIP = /^(script|style|noscript|template|textarea|select|option)$/;
const TEXT_INPUT = /^(text|search|email|url|tel|number|)$/i;

// Inputs whose visible text can be edited: textarea, text-like inputs (never passwords).
export function fieldAttr(el) {
  if (!el || el.nodeType !== 1) return null;
  const tag = el.localName;
  if (tag !== 'textarea' && !(tag === 'input' && TEXT_INPUT.test(el.getAttribute('type') || ''))) return null;
  if (el.value) return 'value';
  if (el.getAttribute('placeholder')) return 'placeholder';
  return 'value';
}

// Direct child text nodes (all of them, whitespace included: indexes must survive a reload).
export const directTexts = (el) => [...el.childNodes].filter((n) => n.nodeType === 3);

// True when el has visible text of its own (not only inside child elements).
export function ownText(el) {
  if (!el || el.nodeType !== 1 || SKIP.test(el.localName) || el.isContentEditable) return null;
  return directTexts(el).find((n) => n.data.trim()) || null;
}

const inside = (b, x, y, pad = 0) => x >= b.left - pad && x <= b.right + pad && y >= b.top - pad && y <= b.bottom + pad;

// The direct text node of el under (x, y), else the nearest one within 12px.
export function textNodeAt(el, x, y) {
  const r = document.createRange();
  let best = null;
  let bd = 13;
  for (const n of directTexts(el)) {
    if (!n.data.trim()) continue;
    r.selectNodeContents(n);
    for (const b of r.getClientRects()) {
      if (inside(b, x, y)) return n;
      const d = Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom));
      if (d < bd) (bd = d), (best = n);
    }
  }
  return best;
}

// Character offset in a text node at a viewport point (scan; capped for very long nodes).
export function offsetAt(node, x, y) {
  const r = document.createRange();
  const n = Math.min(node.data.length, 4000);
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < n; i++) {
    r.setStart(node, i);
    r.setEnd(node, i + 1);
    const b = r.getBoundingClientRect();
    if (!b.width && !b.height) continue;
    if (inside(b, x, y)) return x < b.left + b.width / 2 ? i : i + 1;
    const d = Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom) * 4);
    if (d < bd) (bd = d), (best = x < b.left ? i : i + 1);
  }
  return best;
}

const WORD = /[\p{L}\p{N}_'’-]/u;
// [start, end) of the word at offset i (or touching it from the left); [i, i] in whitespace.
export function wordAt(text, i) {
  let s = i;
  let e = i;
  if (!WORD.test(text[i] || '') && WORD.test(text[i - 1] || '')) s = e = i - 1;
  if (!WORD.test(text[s] || '')) return [i, i];
  while (s > 0 && WORD.test(text[s - 1])) s--;
  while (e < text.length && WORD.test(text[e])) e++;
  return [s, e];
}

// The exact segment that changed. Short strings are their own segment; long ones are cut to
// the differing span, widened to whole words so the "before" is searchable in source.
export function changedSegment(before, after) {
  if (before.length <= 80 && after.length <= 80) return { before, after };
  let p = 0;
  while (p < before.length && p < after.length && before[p] === after[p]) p++;
  let s = 0;
  while (s < before.length - p && s < after.length - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
  while (p > 0 && !/\s/.test(before[p - 1])) p--;
  let eb = before.length - s;
  while (eb < before.length && !/\s/.test(before[eb])) eb++;
  const ea = after.length - (before.length - eb);
  return { before: before.slice(p, eb), after: after.slice(p, ea) };
}

// Whether Shift+Enter may insert a newline: only where the element renders newlines.
export function multiline(el) {
  if (el.localName === 'textarea') return true;
  if (el.localName === 'input') return false;
  return /^(pre|pre-wrap|pre-line|break-spaces)$/.test(getComputedStyle(el).whiteSpace);
}

export function elementText(el, attr) {
  if (attr === 'value') return el.value;
  if (attr === 'placeholder') return el.getAttribute('placeholder') || '';
  return el.textContent;
}

const escText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;

function openTag(el, maxAttr = 40) {
  let s = `<${el.localName}`;
  for (const a of el.attributes) {
    if (a.name === 'contenteditable' || a.name === 'spellcheck') continue;
    const v = a.value.length > maxAttr ? a.value.slice(0, maxAttr - 1) + '…' : a.value;
    s += a.value === '' ? ` ${a.name}` : ` ${a.name}="${escAttr(v)}"`;
  }
  return s + '>';
}

// The element's markup as it reads in source: own text kept, child elements collapsed to
// `<a href="#">…</a>`, whitespace collapsed, truncated to about `max` characters.
// `textFor(node)` may substitute a text node's data (e.g. the pre-edit text).
export function snippet(el, { max = 200, textFor = (n) => n.data } = {}) {
  const open = openTag(el);
  if (VOID.test(el.localName)) return open.length > max ? open.slice(0, max - 2) + '…>' : open;
  const close = `</${el.localName}>`;
  let inner = '';
  for (const n of el.childNodes) {
    if (n.nodeType === 3) inner += escText(textFor(n));
    else if (n.nodeType === 1 && n.localName !== 'dial-notes-edit') inner += `${openTag(n, 24)}…</${n.localName}>`;
    else if (n.nodeType === 1) inner += escText(n.textContent);
  }
  inner = inner.replace(/\s+/g, ' ').trim();
  const room = max - open.length - close.length;
  if (inner.length > room) inner = inner.slice(0, Math.max(0, room - 1)).trimEnd() + '…';
  return open + inner + close;
}

// How often `needle` occurs in the page's visible text nodes (what a source search would also hit,
// minus scripts and hidden nodes). `textFor(node)` substitutes data, e.g. pre-edit text for edited nodes.
export function countVisible(needle, { root = document.body, skip = () => false, textFor = (n) => n.data } = {}) {
  const want = norm(needle);
  if (!want) return 0;
  let count = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => {
      if (n.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
      if (skip(n) || /^(script|style|noscript|template|head|title)$/.test(n.localName)) return NodeFilter.FILTER_REJECT;
      if (n.checkVisibility && !n.checkVisibility({ visibilityProperty: true })) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_SKIP;
    },
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = norm(textFor(n));
    if (t.length >= want.length) count += t.split(want).length - 1;
  }
  return count;
}
