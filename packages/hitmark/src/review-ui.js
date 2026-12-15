import { h } from './dom.js';
import { detectPageTheme } from './theme.js';

const css = `
:host { all: initial !important; color-scheme: dark; --surface:#171717; --ink:#ededed; --muted:#b3b3b3; --line:#474747; --row:#252525; --hover:#363636; --shadow:#0005;
  position:fixed !important; z-index:2147483647 !important; inset:0 !important; pointer-events:none !important; }
:host([data-theme="light"]) { color-scheme:light; --surface:#fff; --ink:#171717; --muted:#525252; --line:#bcbcbc; --row:#f5f5f5; --hover:#e8e8e8; --shadow:#0003; }
*, *::before, *::after { box-sizing:border-box; }
.shell { font:400 14px/1.5 Geist, system-ui, sans-serif; color:var(--ink); }
[hidden] { display:none !important; }
button, input { font:inherit; }
button { min-height:36px; border:1px solid var(--line); border-radius:8px; padding:6px 12px; background:var(--row); color:var(--ink); font-weight:550; cursor:pointer; }
button:hover:not(:disabled) { background:var(--hover); }
button:disabled { opacity:.65; cursor:default; }
button.primary { background:var(--ink); color:var(--surface); border-color:var(--ink); }
button.primary:hover:not(:disabled) { background:var(--ink); opacity:.87; }
:focus-visible { outline:2px solid var(--ink); outline-offset:3px; }
.launch, .panel, dialog { pointer-events:auto; background:var(--surface); color:var(--ink); border:1px solid var(--line); border-radius:14px; box-shadow:0 12px 40px var(--shadow); }
.launch, .panel { position:absolute; inset-inline-end:max(16px, env(safe-area-inset-right)); inset-block-end:max(16px, env(safe-area-inset-bottom)); }
.launch { min-height:44px; padding-inline:16px; }
.panel, dialog { width:min(440px, calc(100vw - 32px)); max-height:calc(100dvh - 32px); padding:16px; overflow:auto; overscroll-behavior:contain; }
.panel { width:min(385px, calc(100vw - 32px)); max-height:min(65dvh, 590px); }
dialog { width:min(510px, calc(100vw - 32px)); padding:20px; }
dialog::backdrop { background:#0005; }
.header, .actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; }
.header { justify-content:space-between; margin-block-end:8px; }
.header > :first-child { flex:1; min-width:0; }
.actions { margin-block:12px 0; }
h2, h3, p, ol, dl, dd { margin:0; }
h2 { font-size:17px; line-height:1.35; letter-spacing:-.02em; }
h3 { font-size:13px; }
p, dd, summary, .meta { overflow-wrap:anywhere; }
.eyebrow, .meta, .status, dt { color:var(--muted); font-size:12px; }
.eyebrow { font-weight:600; }
.meta code { font:inherit; font-family:'Geist Mono', monospace; }
.status { margin-block-start:8px; }
.status:empty { margin:0; }
.field { display:grid; gap:4px; margin-block:14px; }
input[type="text"] { width:100%; min-height:36px; padding:6px 8px; border:1px solid var(--line); border-radius:8px; color:var(--ink); background:var(--row); }
input[type="checkbox"] { width:17px; height:17px; margin:0; accent-color:var(--ink); }
.card { margin-block:8px; padding:10px 12px; border:1px solid var(--line); border-radius:9px; background:var(--row); }
.card > * + * { margin-block-start:5px; }
.card .actions { margin-block-start:8px; }
.note, dd { white-space:pre-wrap; }
.list { list-style:none; padding:0; margin:12px 0; }
.opt-in { display:flex; align-items:center; gap:9px; min-height:36px; }
img { display:block; max-width:100%; max-height:140px; object-fit:contain; border-radius:6px; }
summary { cursor:pointer; }
.group { margin-block-start:14px; }
.mark { position:absolute; display:block; border:2px solid #ef4444; outline:1px solid #fff; background:#ef444419; border-radius:5px; }
.mark[data-point] { width:20px; height:20px; border-radius:50%; transform:translate(-50%, -50%); }
`;

export const button = (label, action, attrs) => h('button', { type: 'button', onclick: action, ...attrs }, label);
export const status = () => h('p', { class: 'status', role: 'status' });

export function surface() {
  const host = h('hitmark-review');
  const root = host.attachShadow({ mode: 'open' });
  const shell = h('div', { class: 'shell' });
  root.append(h('style', null, css), shell);
  document.body.append(host);
  const theme = () => { host.dataset.theme = detectPageTheme().theme === 'dark' ? 'light' : 'dark'; };
  theme();
  const observer = new MutationObserver(theme);
  observer.observe(document.documentElement, { attributes: true });
  observer.observe(document.body, { attributes: true });
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  scheme.addEventListener('change', theme);
  return { host, shell, destroy() { observer.disconnect(); scheme.removeEventListener('change', theme); host.remove(); } };
}

const kindNames = { point: 'Point', area: 'Area', element: 'Element', text: 'Text suggestion' };

export function noteContext(note) {
  return [
    h('p', { class: 'meta' }, `${kindNames[note.kind]} · ${note.route} · ${note.viewport.width} × ${note.viewport.height}`),
    h('p', { class: 'note', dir: 'auto' }, note.note),
    note.point ? h('p', { class: 'meta' }, `Page point: ${note.point.x}, ${note.point.y}`) : null,
    note.area ? h('p', { class: 'meta' }, `Page area: ${note.area.x}, ${note.area.y} · ${note.area.w} × ${note.area.h}`) : null,
    note.selector ? h('p', { class: 'meta' }, h('code', null, note.selector)) : null,
    note.edit ? h('dl', null, h('dt', null, 'Before'), h('dd', { dir: 'auto' }, note.edit.before || '—'), h('dt', null, 'Suggested'), h('dd', { dir: 'auto' }, note.edit.after || '—')) : null,
  ];
}
