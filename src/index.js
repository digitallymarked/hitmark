// hitmark: point at UI, describe it, attach images, copy one batch for an LLM.
// Single-file IIFE build; mounts once per page and exposes window.__hitmark.
import { Hitmark } from './app.js';
import { registerTarget, getTargets } from './targets/index.js';
import { getBlob } from './store.js';
import { toMarkdown, toJSON } from './format.js';
import { robustSelector } from './inspect.js';

const VERSION = '0.2.0';
const DEFAULT_COMPANION = 'http://127.0.0.1:4999';

// Companion origin: explicit config > the origin this script was served from (bookmarklet) > default.
// `data-companion="off"` (or HITMARK_COMPANION = 'off' / false) turns the companion off for hosted
// pages that can never reach it: hitmark then makes no requests to it at all (null).
const OFF = /^(off|none|false|0)$/i;
function companionUrl() {
  const script = document.currentScript;
  if (window.HITMARK_COMPANION === false) return null;
  const cfg = window.HITMARK_COMPANION || window.DIAL_NOTES_COMPANION /* legacy name */ || (script && script.dataset.companion);
  if (cfg && OFF.test(String(cfg).trim())) return null;
  if (cfg) return String(cfg).replace(/\/$/, '');
  try {
    // Loaded from the companion (bookmarklet / script tag pointing at it): talk back to that origin.
    if (script && script.src) {
      const u = new URL(script.src);
      if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) return u.origin;
    }
  } catch {}
  return DEFAULT_COMPANION;
}

// document.currentScript is only set while this file first executes, so resolve it now.
const COMPANION = typeof document !== 'undefined' ? companionUrl() : DEFAULT_COMPANION;


function mount() {
  if (window.__hitmark && window.__hitmark.instance && window.__hitmark.instance.host.isConnected) return window.__hitmark;
  const instance = new Hitmark({ companion: COMPANION });
  const api = {
    version: VERSION,
    instance,
    ready: instance.ready,
    open: () => instance.setCollapsed(false),
    close: () => instance.setCollapsed(true),
    // The bookmarklet calls toggle(): it brings a hidden hitmark back, otherwise collapses/expands it.
    toggle: () => (instance.ui.hidden ? instance.setHiddenAll(false) : instance.setCollapsed(!instance.ui.collapsed)),
    show: () => instance.setHiddenAll(false),
    hide: () => instance.setHiddenAll(true),
    setAnnotationsHidden: (v) => instance.setMarksHidden(!!v),
    destroy: () => {
      instance.destroy();
      delete window.__hitmark;
    },
    batch: () => instance.batch,
    history: () => instance.history,
    getMarkdown: () => toMarkdown({ ...instance.batch, page: instance.batch.page || pageMetaSafe() }),
    getJSON: () => toJSON(instance.batch),
    copy: (targetId, opts) => instance.runTarget(getTargets().find((t) => t.id === (targetId || instance.ui.target)), undefined, opts),
    round: () => ({ round: instance.batch.round, copied: !!instance.batch.copiedAt, copies: (instance.batch.copies || []).length }),
    resolve: (n) => instance.resolveAnn(instance.batch.annotations[n - 1]),
    completeRound: () => instance.completeRound(),
    checkTargets: () => instance.checkTargets(),
    targets: getTargets,
    registerTarget: (t) => {
      const off = registerTarget(t);
      instance.renderGo();
      return off;
    },
    getBlob,
    selectorFor: (el) => robustSelector(el),
    get lastResult() {
      return instance.lastResult;
    },
  };
  window.__hitmark = api;
  return api;
}

// Back-compat: bookmarklets and scripts written for the old name ("dial-notes") use window.__dialNotes.
function legacyAlias() {
  try {
    Object.defineProperty(window, '__dialNotes', { get: () => window.__hitmark, configurable: true });
  } catch {}
}

function pageMetaSafe() {
  return { url: location.href, route: location.pathname, title: document.title, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio || 1 }, scroll: { x: scrollX, y: scrollY } };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  legacyAlias();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
}
