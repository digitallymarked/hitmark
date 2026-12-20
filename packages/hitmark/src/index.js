import { Hitmark } from './app.js';
import { toMarkdown, toJSON } from './format.js';
import { robustSelector } from './inspect.js';

const VERSION = '0.5.0-rc.1';
const mountKey = Symbol.for('hitmark.mount');

/** Mount the overlay in a browser. Repeated calls return the active handle. */
export function mountHitmark({ companion, projectKey, targets } = {}) {
  if (typeof window === 'undefined' || !window.document.body) throw new Error('Hitmark needs a browser document with a body.');
  const active = window[mountKey];
  if (active?.instance.host.isConnected && !active.instance.destroyed) return active;
  active?.destroy();
  const companionUrl = companion === true ? 'http://127.0.0.1:4999' : typeof companion === 'string' ? companion.trim().replace(/\/+$/, '') || null : null;
  const instance = new Hitmark({ companion: companionUrl, projectKey, targets });
  const live = (fn) => (...args) => window[mountKey] === api && !instance.destroyed ? fn(...args) : undefined;
  const api = {
    version: VERSION,
    instance,
    ready: instance.ready,
    open: live(() => instance.setCollapsed(false)),
    close: live(() => instance.setCollapsed(true)),
    // The bookmarklet calls toggle(): it brings a hidden hitmark back, otherwise collapses/expands it.
    toggle: live(() => instance.ui.hidden ? instance.setHiddenAll(false) : instance.setCollapsed(!instance.ui.collapsed)),
    show: live(() => instance.setHiddenAll(false)),
    hide: live(() => instance.setHiddenAll(true)),
    setAnnotationsHidden: live((v) => instance.setMarksHidden(!!v)),
    destroy: () => {
      if (window[mountKey] !== api) return;
      instance.destroy();
      delete window[mountKey];
      if (window.__hitmark === api) delete window.__hitmark;
    },
    batch: () => instance.batch,
    history: () => instance.history,
    getMarkdown: () => toMarkdown({ ...instance.batch, page: instance.batch.page || pageMetaSafe() }),
    getJSON: () => toJSON(instance.batch),
    copy: (targetId, opts) => instance.runTarget(targetId ? instance.targets.get(targetId) : instance.defaultTarget(), undefined, opts),
    round: () => ({ round: instance.batch.round, copied: !!instance.batch.copiedAt, copies: (instance.batch.copies || []).length }),
    resolve: live((n) => instance.resolveAnn(instance.batch.annotations.find(a => a.number === n))),
    resolveAll: live(() => instance.resolveAll()),
    resolveCopied: live(signatures => instance.resolveCopied(signatures)),
    copySignature: note => instance.copySignature(note),
    completeRound: live(() => instance.resolveAll()),
    checkTargets: live(() => instance.checkTargets()),
    targets: instance.targets.list,
    registerTarget: (t) => {
      if (instance.destroyed) throw new Error('Cannot register a target on a destroyed Hitmark mount.');
      const off = instance.targets.register(t);
      instance.renderGo();
      return () => {
        if (!off() || instance.destroyed) return;
        if (!instance.defaultTarget()) instance.ui.target = 'chat';
        instance.renderGo();
      };
    },
    getBlob: instance.store.getBlob,
    selectorFor: (el) => robustSelector(el),
    get lastResult() {
      return instance.lastResult;
    },
  };
  window[mountKey] = api;
  return api;
}


function pageMetaSafe() {
  return { url: location.href, route: location.pathname, title: document.title, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio || 1 }, scroll: { x: scrollX, y: scrollY } };
}
