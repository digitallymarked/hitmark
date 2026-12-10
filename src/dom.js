// Tiny DOM helpers. No framework: everything is created imperatively inside the shadow root.

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'html') el.innerHTML = v;
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

const platform = typeof navigator === 'undefined' ? '' : (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || '';
export const isMac = /mac|iphone|ipad|ios/i.test(platform);
export const modKey = isMac ? '⌘' : 'Ctrl';
export const altKey = isMac ? '⌥' : 'Alt';
export const undoKeys = isMac ? '⌘Z' : 'Ctrl+Z';
export const redoKeys = isMac ? '⇧⌘Z' : 'Ctrl+Y';

// 'undo' / 'redo' / null for the platform's shortcut. macOS: ⌘Z, ⇧⌘Z (Ctrl+Z is not undo there).
// Windows / Linux: Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z.
export function isUndoKey(e) {
  if (e.altKey) return null;
  const k = (e.key || '').toLowerCase();
  if (isMac) {
    if (!e.metaKey || e.ctrlKey || k !== 'z') return null;
    return e.shiftKey ? 'redo' : 'undo';
  }
  if (!e.ctrlKey || e.metaKey) return null;
  if (k === 'z') return e.shiftKey ? 'redo' : 'undo';
  if (k === 'y' && !e.shiftKey) return 'redo';
  return null;
}

export function prefersReducedMotion() {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// True when a keyboard event originates in a text-entry control, in the host page or our shadow tree.
export function isEditableEvent(e) {
  const t = (e.composedPath && e.composedPath()[0]) || e.target;
  if (!t || t.nodeType !== 1) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !/^(checkbox|radio|button|submit|reset|range|color|file)$/i.test(t.type);
  return false;
}
