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

function anchorFor(el, doc) {
  if (el.id && !GENERATED_ID.test(el.id) && isUnique(doc, '#' + esc(el.id), el)) return '#' + esc(el.id);
  for (const a of ['data-testid', 'data-test-id', 'data-test', 'data-cy', 'data-qa', 'data-component']) {
    const v = el.getAttribute(a);
    if (v && v.length <= 60) {
      const s = `${el.localName}[${a}="${attrStr(v)}"]`;
      if (isUnique(doc, s, el)) return s;
    }
  }
  return null;
}

export function robustSelector(el) {
  if (!el || el.nodeType !== 1) return '';
  const doc = el.ownerDocument;
  if (el === doc.documentElement) return 'html';
  if (el === doc.body) return 'body';
  if (el.id && !GENERATED_ID.test(el.id) && isUnique(doc, '#' + esc(el.id), el)) return '#' + esc(el.id);
  for (const a of TEST_ATTRS) {
    const v = el.getAttribute(a);
    if (v && v.length <= 60) {
      const s = `${el.localName}[${a}="${attrStr(v)}"]`;
      if (isUnique(doc, s, el)) return s;
    }
  }
  // Climb until the path is unique AND carries at least one stable hook (class, id, attribute),
  // anchoring on an ancestor id / test attribute when one is found. `li:nth-of-type(1) > a`
  // is unique but useless for finding source; `nav[data-testid="top-nav"] > ul > li:nth-of-type(1) > a` is not.
  const meaningful = (s) => /[#.[]/.test(s);
  const parts = [];
  let cur = el;
  let firstUnique = null;
  for (let depth = 0; cur && cur.nodeType === 1 && cur !== doc.documentElement; depth++) {
    if (cur !== el) {
      const anchor = anchorFor(cur, doc);
      if (anchor) {
        const s = [anchor, ...parts].join(' > ');
        if (isUnique(doc, s, el)) return s;
      }
    }
    parts.unshift(cur === doc.body ? 'body' : segment(cur));
    const s = parts.join(' > ');
    if (isUnique(doc, s, el)) {
      firstUnique ||= s;
      if (meaningful(s) || depth >= 4) return s;
    }
    cur = cur.parentElement;
  }
  return firstUnique || parts.join(' > ');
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

export function describe(el) {
  const attrs = {};
  for (const a of ['data-testid', 'data-test', 'data-cy', 'role', 'aria-label', 'href', 'type', 'name']) {
    const v = el.getAttribute(a);
    if (v) attrs[a] = v.length > 80 ? v.slice(0, 79) + '…' : v;
  }
  return {
    selector: robustSelector(el),
    tag: el.localName,
    id: el.id || '',
    classes: [...el.classList],
    attrs,
    text: visibleText(el),
    component: componentInfo(el),
    box: boxOf(el),
  };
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
