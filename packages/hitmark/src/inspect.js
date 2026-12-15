// Element description: robust selector, visible text, framework component hints, box.

const esc = (s) => (typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(s) : String(s).replace(/[^\w-]/g, '\\$&'));
const attrStr = (s) => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');

// Ids/classes that look machine-generated and will not survive a rebuild.
const GENERATED_ID = /^(:r[\w:]*:?|«r\w+»|radix-|headlessui-|react-aria|mui-|rc-|ember\d)|\d{4,}|[a-f0-9]{8,}|[A-Za-z0-9]{6,}_\d/;
// css-in-js prefixes, CSS-modules `Name_local__h4sh`, and hex-ish hashes (must contain a digit, so BEM `card__title` survives).
const GENERATED_CLASS = /^(css|sc|jsx|emotion|styled|svelte|astro|tw)-[\w-]*\d|^[A-Za-z0-9]+_[\w-]+__(?=[\w-]*[A-Z0-9])[\w-]{5}$|^_[\w-]{5,}$|(?=[a-f]*\d)[a-f0-9]{6,}/;
const SIMPLE_CLASS = /^-?[a-zA-Z_][\w-]*$/;
const TEST_ATTRS = ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa', 'data-component', 'data-slot', 'aria-label', 'name', 'role'];

function isUnique(doc, sel, el) {
  try {
    const all = doc.querySelectorAll(sel);
    return all.length === 1 && all[0] === el;
  } catch {
    return false;
  }
}

function stableClasses(el) {
  return [...el.classList].filter((c) => SIMPLE_CLASS.test(c) && c.length <= 32 && !GENERATED_CLASS.test(c));
}

function segment(el) {
  const tag = el.localName;
  let seg = tag;
  const cls = stableClasses(el).slice(0, 2);
  if (cls.length) seg += cls.map((c) => '.' + esc(c)).join('');
  const parent = el.parentElement;
  if (parent) {
    const same = [...parent.children].filter((s) => s.localName === tag);
    if (same.length > 1) {
      const matching = cls.length ? same.filter((s) => cls.every((c) => s.classList.contains(c))) : same;
      if (matching.length > 1) seg += `:nth-of-type(${same.indexOf(el) + 1})`;
    }
  }
  return seg;
}

const LANDMARKS = new Set(['header', 'nav', 'main', 'footer', 'aside', 'form', 'dialog', 'section', 'article']);
const LANDMARK_ROLES = new Set(['banner', 'navigation', 'main', 'contentinfo', 'complementary', 'form', 'dialog', 'region', 'search', 'toolbar', 'tablist', 'menu', 'menubar', 'listbox', 'grid', 'table']);

// A stable hook on this element alone: id, test attribute, or a landmark tag/role that is unique on the page.
function anchorFor(el, doc) {
  if (el.id && !GENERATED_ID.test(el.id) && isUnique(doc, '#' + esc(el.id), el)) return '#' + esc(el.id);
  for (const a of ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa', 'data-component']) {
    const v = el.getAttribute(a);
    if (v && v.length <= 60) {
      const s = `${el.localName}[${a}="${attrStr(v)}"]`;
      if (isUnique(doc, s, el)) return s;
    }
  }
  const tag = el.localName;
  const role = el.getAttribute('role');
  if (LANDMARKS.has(tag) || (role && LANDMARK_ROLES.has(role))) {
    const cands = [tag];
    const cls = stableClasses(el).slice(0, 2);
    if (cls.length) cands.push(tag + cls.map((c) => '.' + esc(c)).join(''));
    if (role) cands.push(`${tag}[role="${attrStr(role)}"]`);
    const label = el.getAttribute('aria-label');
    if (label && label.length <= 60) cands.push(`${tag}[aria-label="${attrStr(label)}"]`);
    for (const s of cands) if (isUnique(doc, s, el)) return s;
  }
  return null;
}

// Every selector is anchored: either the element's own stable hook, or
// `<nearest stable ancestor> > child > ... > el`, with nth-of-type on every step that has
// same-tag siblings, so sibling elements always get parallel paths (`footer > a:nth-of-type(1)`,
// `footer > a:nth-of-type(2)`). Falls back to `body > ...`. Verified with querySelectorAll === 1.
export function robustSelector(el) {
  if (!el || el.nodeType !== 1) return '';
  const doc = el.ownerDocument;
  if (el === doc.documentElement) return 'html';
  if (el === doc.body) return 'body';
  const own = anchorFor(el, doc);
  if (own) return own;
  for (const a of TEST_ATTRS) {
    if (a === 'role' && LANDMARK_ROLES.has(el.getAttribute('role'))) continue;
    const v = el.getAttribute(a);
    if (v && v.length <= 60) {
      const s = `${el.localName}[${a}="${attrStr(v)}"]`;
      if (isUnique(doc, s, el)) return s;
    }
  }
  const parts = [segment(el)];
  for (let cur = el.parentElement; cur && cur !== doc.documentElement; cur = cur.parentElement) {
    const anchor = cur === doc.body ? 'body' : anchorFor(cur, doc);
    if (anchor) {
      const s = [anchor, ...parts].join(' > ');
      if (isUnique(doc, s, el)) return s;
    }
    parts.unshift(cur === doc.body ? 'body' : segment(cur));
  }
  // Fully positional path from <html>; unique by construction.
  const full = ['html', ...parts].join(' > ');
  return full;
}

// ------------------------------------------------------------------ computed style
const hex2 = (n) => Math.round(n).toString(16).padStart(2, '0');
function parseColor(c) {
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(c || '');
  if (!m) return null;
  let a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
  return { r: +m[1], g: +m[2], b: +m[3], a };
}
export function colorStr(c) {
  const p = parseColor(c);
  if (!p) return c || '';
  if (p.a >= 1) return `#${hex2(p.r)}${hex2(p.g)}${hex2(p.b)}`;
  return `rgba(${p.r}, ${p.g}, ${p.b}, ${+p.a.toFixed(2)})`;
}
const firstFamily = (f) => (String(f || '').split(',')[0] || '').trim().replace(/^["']|["']$/g, '');

// Compact computed style of one element. Transparent backgrounds are resolved by walking up
// to the first ancestor with an opaque (alpha > 0) background colour; `bgFrom` names it.
export function styleOf(el) {
  if (!el || el.nodeType !== 1) return null;
  const cs = getComputedStyle(el);
  const out = {
    color: colorStr(cs.color),
    background: null,
    bgFrom: null,
    fontFamily: firstFamily(cs.fontFamily),
    fontSize: cs.fontSize,
    lineHeight: cs.lineHeight,
    fontWeight: cs.fontWeight,
    letterSpacing: cs.letterSpacing,
  };
  for (let n = el; n; n = n.parentElement) {
    const ns = n === el ? cs : getComputedStyle(n);
    const p = parseColor(ns.backgroundColor);
    const img = ns.backgroundImage && ns.backgroundImage !== 'none';
    if ((p && p.a > 0) || img) {
      out.background = p && p.a > 0 ? colorStr(ns.backgroundColor) : 'none';
      if (img) out.backgroundImage = /gradient/.test(ns.backgroundImage) ? 'gradient' : 'image';
      if (n !== el) out.bgFrom = robustSelector(n);
      break;
    }
  }
  if (!out.background) (out.background = 'transparent'), (out.bgFrom = 'canvas (no ancestor sets a background; browser default)');
  return out;
}

// ------------------------------------------------------------------ nearest meaningful element
const vpArea = () => innerWidth * innerHeight;
export function isContainer(el) {
  if (!el || el.nodeType !== 1) return false;
  const doc = el.ownerDocument;
  if (el === doc.body || el === doc.documentElement) return true;
  const r = el.getBoundingClientRect();
  return r.width * r.height > 0.5 * vpArea();
}

const distTo = (r, x, y) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
const LEAF = /^(img|svg|video|canvas|input|textarea|select|button|picture|iframe|hr|progress|meter)$/;

// When a point lands on body/html or a big container, look for what the user probably meant:
// the nearest visible text run or leaf element. Prefers anything within `near` px; otherwise the
// closest one within `far` px. `skip(el)` excludes overlay nodes. Returns { el, distance } or null.
// Distance is the true edge distance to the element that gets reported: its own box (each line box
// for inline elements), not the glyph run inside it. A run is inset by padding, line-height and
// ::before markers, so measuring it let a farther button beat the list item the point sat under.
// Ties (same rounded px) go to text-bearing leaves, then to the smaller exact distance.
const textLeaf = (el) =>
  [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && ![...el.children].some((c) => c.localName !== 'br' && c.localName !== 'wbr');
export function nearestMeaningful(x, y, { near = 24, far = 160, skip = () => false, root = document.body } = {}) {
  let best = null;
  const seen = new Set();
  const consider = (el, rects, once = true) => {
    if (once) {
      if (seen.has(el)) return;
      seen.add(el);
    }
    if (skip(el) || isContainer(el)) return;
    let d = Infinity;
    for (const r of rects) if (r.width && r.height) d = Math.min(d, distTo(r, x, y));
    if (!(d <= far)) return;
    const c = { el, d, distance: Math.round(d), leaf: textLeaf(el) };
    const better = !best || c.distance < best.distance || (c.distance === best.distance && (c.leaf !== best.leaf ? c.leaf : c.d < best.d));
    if (better) best = c;
  };
  const boxes = (el) => [...el.getClientRects()];
  const box = { left: x - far, right: x + far, top: y - far, bottom: y + far };
  const hits = (r) => r.right >= box.left && r.left <= box.right && r.bottom >= box.top && r.top <= box.bottom;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.nodeType === 1 && (skip(node) || /^(script|style|template|noscript|head)$/.test(node.localName)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  const range = document.createRange();
  let n = 0;
  for (let node = walker.nextNode(); node && n < 8000; node = walker.nextNode(), n++) {
    if (node.nodeType === 3) {
      if (!node.data.trim() || !node.parentElement) continue;
      const p = node.parentElement;
      if (seen.has(p)) continue;
      range.selectNodeContents(node);
      const runs = [...range.getClientRects()];
      if (!runs.some(hits)) continue;
      // An element whose box holds the point (the hit container itself) is measured by its runs.
      const own = boxes(p);
      const holds = own.some((r) => within(r, x, y));
      consider(p, holds ? runs : own, !holds);
    } else if (LEAF.test(node.localName)) {
      const own = boxes(node);
      if (own.some(hits)) consider(node, own);
    }
  }
  if (!best) return null;
  return { el: best.el, distance: best.distance, within: best.distance <= near };
}

const within = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
const blockish = (el) => !/^inline/.test(getComputedStyle(el).display);
const layoutKids = (el, skip) =>
  [...el.children].filter((c) => !skip(c) && !/^(script|style|template|noscript|link|meta|br|wbr)$/.test(c.localName));

// The hit element is a layout container and the point sits in its padding or the gap between its
// children: not over any child box and not over a text run of its own.
export function isHollowHit(el, x, y, { skip = () => false } = {}) {
  if (!el || el.nodeType !== 1 || LEAF.test(el.localName)) return false;
  const kids = layoutKids(el, skip);
  if (!kids.length || !kids.some(blockish)) return false;
  if (kids.some((c) => within(c.getBoundingClientRect(), x, y))) return false;
  const range = document.createRange();
  for (const n of el.childNodes) {
    if (n.nodeType !== 3 || !n.data.trim()) continue;
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) if (within(r, x, y)) return false;
  }
  return true;
}

// Where something would be inserted at this point: the sibling blocks before and after it inside
// `el`. Stacked children use the vertical axis; children side by side at the point's height use x.
export function insertionAt(el, x, y, { skip = () => false } = {}) {
  const kids = layoutKids(el, skip)
    .map((c) => ({ el: c, r: c.getBoundingClientRect() }))
    .filter((k) => k.r.width || k.r.height);
  if (!kids.length) return null;
  const row = kids.filter((k) => k.r.top < y && k.r.bottom > y);
  let axis = 'y';
  let prev;
  let next;
  if (row.length) {
    axis = 'x';
    prev = row.filter((k) => k.r.right <= x).sort((a, b) => b.r.right - a.r.right)[0];
    next = row.filter((k) => k.r.left >= x).sort((a, b) => a.r.left - b.r.left)[0];
  } else {
    prev = kids.filter((k) => k.r.bottom <= y).sort((a, b) => b.r.bottom - a.r.bottom)[0];
    next = kids.filter((k) => k.r.top >= y).sort((a, b) => a.r.top - b.r.top)[0];
  }
  if (!prev && !next) return null;
  const side = (k, gap) => k && { selector: robustSelector(k.el), tag: k.el.localName, text: visibleText(k.el, 40), gap: Math.round(gap) };
  return {
    container: robustSelector(el),
    axis,
    prev: side(prev, prev && (axis === 'x' ? x - prev.r.right : y - prev.r.bottom)),
    next: side(next, next && (axis === 'x' ? next.r.left - x : next.r.top - y)),
  };
}

export function visibleText(el, max = 80) {
  let t = '';
  if (el.localName === 'input' || el.localName === 'textarea') t = el.value || el.placeholder || '';
  else if (el.localName === 'img') t = el.alt || '';
  else t = el.innerText || el.textContent || '';
  t = t.replace(/\s+/g, ' ').trim();
  if (!t) t = el.getAttribute('aria-label') || el.getAttribute('title') || '';
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
}

function shortPath(file) {
  if (!file) return file;
  const f = String(file).replace(/^webpack-internal:\/\/\/(\(\w+\)\/)?/, '').replace(/^file:\/\//, '').replace(/\?.*$/, '');
  const i = f.search(/\/(src|app|pages|components|lib)\//);
  return i >= 0 ? f.slice(i + 1) : f.split('/').slice(-3).join('/');
}

const SKIP_NAMES = /^(Fragment|Suspense|StrictMode|Profiler|Provider|Consumer|Context|ForwardRef|Memo|Anonymous|InnerLayoutRouter|OuterLayoutRouter|RenderFromTemplateContext|ScrollAndFocusHandler|RedirectBoundary|NotFoundBoundary|ErrorBoundary|LoadingBoundary|HotReload|Router|AppRouter|ServerRoot)$/;

function fiberName(t) {
  if (!t || typeof t === 'string') return null;
  return t.displayName || t.name || (t.render && (t.render.displayName || t.render.name)) || (t.type && (t.type.displayName || t.type.name)) || null;
}

// Best effort. React exposes the fiber on DOM nodes in all builds; names are minified in prod.
export function componentInfo(el) {
  const out = {};
  // Explicit hints first: these are put there by people or build plugins on purpose.
  const sentry = el.closest && el.closest('[data-sentry-component]');
  if (sentry) {
    out.name = sentry.getAttribute('data-sentry-component');
    const f = sentry.getAttribute('data-sentry-source-file');
    if (f) out.source = f;
  }
  const dc = el.closest && el.closest('[data-component]');
  if (dc && !out.name) out.name = dc.getAttribute('data-component');

  let node = el;
  let key = null;
  for (let i = 0; node && i < 6 && !key; i++) {
    key = Object.keys(node).find((k) => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
    if (!key) node = node.parentElement;
  }
  if (key) {
    let f = node[key];
    const names = [];
    let source = null;
    for (let guard = 0; f && guard < 400 && names.length < 4; guard++) {
      const n = fiberName(f.type);
      if (n && !SKIP_NAMES.test(n) && names[names.length - 1] !== n) names.push(n);
      if (!source && f._debugSource && f._debugSource.fileName) source = `${shortPath(f._debugSource.fileName)}:${f._debugSource.lineNumber}`;
      f = f.return;
    }
    if (names.length) {
      out.framework = 'React';
      if (!out.name) out.name = names[0];
      out.stack = names.slice().reverse().join(' › ');
    }
    if (source && !out.source) out.source = source;
  }
  // Vue 3
  if (!out.framework) {
    let n = el;
    for (let i = 0; n && i < 6; i++, n = n.parentElement) {
      const inst = n.__vueParentComponent;
      if (inst && inst.type) {
        out.framework = 'Vue';
        const name = inst.type.__name || inst.type.name;
        if (name && !out.name) out.name = name;
        if (inst.type.__file && !out.source) out.source = shortPath(inst.type.__file);
        break;
      }
    }
  }
  // Svelte (dev)
  if (!out.framework && el.__svelte_meta && el.__svelte_meta.loc) {
    const loc = el.__svelte_meta.loc;
    out.framework = 'Svelte';
    if (!out.source) out.source = `${shortPath(loc.file)}:${loc.line}`;
  }
  return Object.keys(out).length ? out : null;
}

export function boxOf(el) {
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.x), y: Math.round(r.y + window.scrollY), w: Math.round(r.width), h: Math.round(r.height) };
}

export function describe(el, { style = false, container: hollow = false } = {}) {
  const attrs = {};
  for (const a of ['data-testid', 'data-test', 'data-cy', 'role', 'aria-label', 'href', 'type', 'name']) {
    const v = el.getAttribute(a);
    if (v) attrs[a] = v.length > 80 ? v.slice(0, 79) + '…' : v;
  }
  const container = hollow || isContainer(el);
  const out = {
    selector: robustSelector(el),
    tag: el.localName,
    id: el.id || '',
    classes: [...el.classList],
    attrs,
    // Containers (body/html, or more than half the viewport) get a short text sample only.
    text: visibleText(el, container ? 60 : 80),
    component: componentInfo(el),
    box: boxOf(el),
  };
  if (container) out.container = true;
  if (style) out.style = styleOf(el);
  return out;
}

// ------------------------------------------------------------------ area overlap fallback
// An area that fully contains nothing meaningful (a narrow box over a table column, the bullets of a
// list) is described by the most specific elements it overlaps significantly. Same-shaped siblings
// (li, li, li) and cousins (td:nth-child(3) in every row) collapse into one selector pattern.
export const isMeaningful = (el) => LEAF.test(el.localName) || !!visibleText(el, 8);

const interArea = (a, r) => Math.max(0, Math.min(a.right, r.right) - Math.max(a.left, r.left)) * Math.max(0, Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top));
const sigClasses = (el) => stableClasses(el).slice(0, 2).map((c) => '.' + esc(c)).join('');
const indexIn = (el) => [...el.parentElement.children].indexOf(el) + 1;

function commonAncestor(els) {
  if (!els.length) return null;
  let a = els[0].parentElement;
  while (a && !els.every((e) => a.contains(e))) a = a.parentElement;
  return a;
}

// Where the box sits on each overlapped element, when it covers only a strip of it.
function edgeHint(els, r) {
  const fx = [];
  const fy = [];
  const sides = new Set();
  for (const el of els) {
    const b = el.getBoundingClientRect();
    fx.push(Math.max(0, Math.min(b.right, r.right) - Math.max(b.left, r.left)) / b.width);
    fy.push(Math.max(0, Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top)) / b.height);
    const rtl = getComputedStyle(el).direction === 'rtl';
    const startEdge = rtl ? r.right >= b.right - 4 : r.left <= b.left + 4;
    const endEdge = rtl ? r.left <= b.left + 4 : r.right >= b.right - 4;
    sides.add(startEdge && !endEdge ? 'leading' : endEdge && !startEdge ? 'trailing' : 'middle');
  }
  const x = Math.max(...fx);
  const y = Math.max(...fy);
  const each = els.length > 1 ? ' of each' : '';
  if (x < 0.5 && sides.size === 1) {
    const side = [...sides][0];
    const el = els[0];
    const b = el.getBoundingClientRect();
    const px = Math.round(Math.max(...els.map((e) => { const q = e.getBoundingClientRect(); return Math.min(q.right, r.right) - Math.max(q.left, r.left); })));
    let hint = side === 'middle' ? `covers only a vertical strip (${px}px wide) through the middle${each}` : `${side} edge only: the first ${px}px${each} (${Math.round(b.width)}px wide)`;
    if (side === 'leading') {
      const before = getComputedStyle(el, '::before');
      const marker = el.localName === 'li' && getComputedStyle(el).listStyleType !== 'none';
      if (before.content && before.content !== 'none' && before.content !== 'normal') hint += ', where the ::before bullet / icon sits';
      else if (marker) hint += ', where the list bullets sit';
      else hint += ', the leading icon / bullet area';
    }
    return hint;
  }
  if (y < 0.5) return `covers only a horizontal strip (${Math.round(y * 100)}% of the height${each})`;
  if (x < 0.95) return `covers ${Math.round(x * 100)}% of the width${each}`;
  return '';
}

// rect: viewport {left, top, w, h}. Returns { items, els, common } or null when nothing qualifies.
// items: [{ selector, count, matches, tag, samples, hint, coverage }] (count = elements under the box).
export function overlapsIn(container, rect, { skip = () => false, limit = 3000 } = {}) {
  const r = { left: rect.left, top: rect.top, right: rect.left + rect.w, bottom: rect.top + rect.h };
  const rArea = Math.max(1, rect.w * rect.h);
  const cands = [];
  const all = container.querySelectorAll('*');
  for (let i = 0; i < all.length && i < limit; i++) {
    const el = all[i];
    if (skip(el) || /^(script|style|template|noscript|br|wbr)$/.test(el.localName)) continue;
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) continue;
    const inter = interArea(b, r);
    if (inter < 16) continue;
    cands.push({ el, inter, elFrac: inter / (b.width * b.height), areaFrac: inter / rArea });
  }
  const byEl = new Map(cands.map((c) => [c.el, c]));
  // Groups: same-tag siblings (li, li, li) and same-position cousins (td:nth-child(3) of every row).
  const groups = new Map();
  const add = (key, kind, c) => {
    if (!groups.has(key)) groups.set(key, { key, kind, members: [] });
    groups.get(key).members.push(c);
  };
  for (const c of cands) {
    const p = c.el.parentElement;
    if (!p) continue;
    const sig = c.el.localName + sigClasses(c.el);
    add(`s|${robustKey(p)}|${sig}`, 'siblings', c);
    if (p.parentElement && container.contains(p.parentElement)) add(`c|${robustKey(p.parentElement)}|${p.localName}|${sig}|${indexIn(c.el)}`, 'cousins', c);
  }
  const items = [];
  for (const c of cands) if (c.elFrac >= 0.4 || c.areaFrac >= 0.5) items.push({ members: [c], kind: 'single' });
  for (const g of groups.values()) {
    if (g.members.length < 2) continue;
    const sum = g.members.reduce((s, m) => s + m.inter, 0) / rArea;
    if (sum >= 0.3 || g.members.every((m) => m.elFrac >= 0.4)) items.push({ members: g.members, kind: g.kind, sum });
  }
  // Collapse singles into the groups that hold them; prefer the larger group for an element.
  const best = new Map();
  for (const it of items) {
    if (it.kind === 'single') continue;
    for (const m of it.members) {
      const cur = best.get(m.el);
      if (!cur || it.members.length > cur.members.length || (it.members.length === cur.members.length && it.kind === 'cousins')) best.set(m.el, it);
    }
  }
  let kept = items.filter((it) => (it.kind === 'single' ? !best.has(it.members[0].el) : it.members.every((m) => best.get(m.el) === it)));
  // Most specific: drop anything that is an ancestor of another kept item's element.
  const els = (it) => it.members.map((m) => m.el);
  kept = kept.filter((it) => !kept.some((o) => o !== it && els(it).some((a) => els(o).some((d) => a !== d && a.contains(d)))));
  if (!kept.length) return null;
  const doc = container.ownerDocument;
  const out = kept.map((it) => {
    const ms = els(it);
    let selector = robustSelector(ms[0]);
    if (it.kind !== 'single') {
      const sig = ms[0].localName + sigClasses(ms[0]);
      const p = ms[0].parentElement;
      selector = it.kind === 'siblings' ? `${robustSelector(p)} > ${sig}` : `${robustSelector(p.parentElement)} > ${p.localName} > ${sig}:nth-child(${indexIn(ms[0])})`;
    }
    let matches = ms.length;
    try {
      matches = doc.querySelectorAll(selector).length;
    } catch {}
    const coverage = Math.round((ms.reduce((s, e) => s + byEl.get(e).inter, 0) / rArea) * 100) / 100;
    return { selector, count: ms.length, matches, tag: ms[0].localName, samples: ms.slice(0, 3).map((e) => visibleText(e, 48)), hint: edgeHint(ms, r), coverage };
  });
  // Reading order: top-to-bottom, then left-to-right, by each item's first element.
  const pos = (it) => it.members[0].el.getBoundingClientRect();
  const order = kept.map((it, i) => [i, pos(it)]).sort((a, b) => a[1].top - b[1].top || a[1].left - b[1].left).map(([i]) => i);
  const flat = order.flatMap((i) => els(kept[i]));
  return { items: order.map((i) => out[i]), itemEls: order.map((i) => els(kept[i])), els: flat, common: commonAncestor(flat) || container };
}

// Identity key for grouping (not a selector users see).
const keys = new WeakMap();
let keyN = 0;
function robustKey(el) {
  if (!keys.has(el)) keys.set(el, ++keyN);
  return keys.get(el);
}

export function resolve(selector) {
  if (!selector) return null;
  try {
    return document.querySelector(selector);
  } catch {
    return null;
  }
}

export function shortLabel(el) {
  let s = el.localName;
  if (el.id && !GENERATED_ID.test(el.id)) s += '#' + el.id;
  const cls = stableClasses(el).slice(0, 2);
  if (cls.length) s += '.' + cls.join('.');
  return s;
}
