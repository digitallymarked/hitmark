import { historyNotes, snapshotLabel, snapshotText, canRestore, sameOriginPath, restoreId, restoredNote } from './history.js';
import { css } from './css.js';
import { icon } from './icons.js';
import { h, clamp, isMac, modKey, altKey, undoKeys, redoKeys, isUndoKey, isEditableEvent, prefersReducedMotion } from './dom.js';
import { describe, resolve, shortLabel, isContainer, nearestMeaningful, visibleText, isMeaningful, overlapsIn, robustSelector, isHollowHit, insertionAt } from './inspect.js';
import { assignNames, toMarkdown, toHTML, toJSON, slugFor, extFor, fmtSize, isMedia } from './format.js';
import { createStore, newDraft, roundId, appendResolved, copySignature, mergeDrafts, routeKey } from './store.js';
import { createTargets } from './targets/index.js';
import { detectPageTheme } from './theme.js';
import { measureObstacles, neighbourhood, choose, GAP } from './pinplace.js';
import { norm, fieldAttr, directTexts, ownText, textNodeAt, offsetAt, wordAt, changedSegment, multiline, elementText, snippet, countVisible } from './textedit.js';

const modEnter = isMac ? '⌘↩' : 'Ctrl+Enter';
const chatResolve = {
  id: 'chat-resolve',
  label: 'Copy & Resolve',
  description: 'Copy, then move unchanged notes to History',
  icon: 'check',
};
const inMenu = (t) => t.id !== 'paths' && t.id !== 'files';
const MARGIN = 16;
const EDGE = 8; // compact toolbar: margin to the viewport (plus safe area)
// Collapsed circle: DOT_SIZE px, inset DOT_INSET px inside the 44px toolbar box, concentric with the 32px glyph button.
const DOT_INSET = 4;
const DOT_SIZE = 36;
const uid = () => Math.random().toString(36).slice(2, 10);
const NOTE_VERSION = 2;
const MOVE_HINT_LIMIT = 3;
const AREA_MIN = 12;
const AREA_HANDLES = [
  ['nw', 0, 0, 'nwse'], ['n', 50, 0, 'ns'], ['ne', 100, 0, 'nesw'], ['e', 100, 50, 'ew'],
  ['se', 100, 100, 'nwse'], ['s', 50, 100, 'ns'], ['sw', 0, 100, 'nesw'], ['w', 0, 50, 'ew'],
];

const MAX_FILE = 50 * 1024 * 1024;
// Small text files travel inline in the copy (first TEXT_INLINE bytes).
const TEXT_INLINE = 16 * 1024;
const TEXT_EXT = /^(md|markdown|txt|json|css|html?|csv)$/;
const TYPE_BY_EXT = { md: 'text/markdown', markdown: 'text/markdown', txt: 'text/plain', csv: 'text/csv', json: 'application/json', css: 'text/css', html: 'text/html', htm: 'text/html', pdf: 'application/pdf' };
const extOf = (name) => (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1]?.toLowerCase() || '';
const MODES = { point: 'Point', text: 'Edit text' };
const KIND_LABEL = { point: 'Point', area: 'Area', element: 'Element', text: 'Text edit' };
// Kinds anchored to one element (pin at its top-right, resolved by selector).
const needsElementDescription = (a) => a.kind === 'element' && (!a.targets[0]?.tag || !a.targets[0]?.classes);
const ON_ELEMENT = (a) => a.kind === 'element' || a.kind === 'text';

export function pageMeta() {
  const dark = detectPageTheme().theme === 'dark';
  return {
    url: location.href,
    route: location.pathname + location.search + location.hash,
    title: document.title || '',
    viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio || 1 },
    scroll: { x: Math.round(scrollX), y: Math.round(scrollY) },
    colorScheme: dark ? 'dark' : 'light',
    capturedAt: new Date().toISOString(),
  };
}

// Round helpers. A round is the draft batch; copying marks it, it never clears it.
const isNewSinceCopy = (b, a) => !!b.copiedAt && !a.copiedAt;
const allAtts = (batch) => batch.annotations.flatMap((a) => a.attachments || []);
// Blob ids to free with a batch. Older builds also stored a batch-level `screenshot` attachment.
const blobIds = (batch) => [...allAtts(batch), ...(batch.screenshot ? [batch.screenshot] : [])].map((a) => a.id);
const stamp = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
const fmtTime = (t) => new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// Undo history: in memory only, one stack per mount, capped.
const UNDO_CAP = 50;
const cloneAnn = (a) => JSON.parse(JSON.stringify(a, (k, v) => (k.startsWith('_') || k === 'draft' ? undefined : v)));
const attIds = (a) => (a?.attachments || []).map((x) => x.id);
// Round-level fields a Clear resets (and its undo puts back).
const ROUND_META = ['created', 'copiedAt', 'copies', 'fixDismissed'];


export class Hitmark {
  constructor({ companion, projectKey, targets, guest } = {}) {
    this.companionUrl = companion;
    this.guest = guest;
    this.store = createStore(projectKey, guest?.scope);
    this.targets = createTargets(targets);
    this.ui = this.store.loadUI();
    const target = this.defaultTarget();
    if (!target || !inMenu(target) || (!companion && target.requires)) this.ui.target = 'chat';
    this.batch = newDraft();
    this.route = routeKey();
    this.history = [];
    this.mode = null;
    this.hoverEl = null;
    this.active = null; // { ann }
    this.panel = null; // 'list' | 'menu' | null
    this.tab = 'batch';
    this.urls = new Map();
    this.timers = new Set();
    this.frames = new Set();
    this.lifetime = new AbortController();
    this.raf = 0;
    this.lastTipAt = 0;
    this.undoStack = [];
    this.redoStack = [];
    this.orphans = new Set(); // blob ids no longer in the round; freed once no undo entry needs them
    this.build();
    this.host.inert = true;
    this.bind();
    this.placeToolbar();
    this.ready = this.load();
  }

  async load() {
    try {
      await this.store.migrateRoutes().catch((e) => console.warn('[hitmark] could not merge notes across routes', e));
      const { draft, history } = await this.store.loadDraft();
      if (this.destroyed) return;
      this.history = history;
      this.batch = draft;
    } catch (e) {
      console.warn('[hitmark] IndexedDB unavailable; notes will not persist.', e);
    }
    if (this.destroyed) return;
    this.loaded = true;
    this.host.inert = false;
    this.retryRefresh();
    this.persist(false);
    this.applyEdits();
    this.schedule();
    // A reload is a likely "code changed" moment: compare every anchor with its fingerprint.
    this.frame(() => this.checkTargets());
    // A note picked from the list on another page of a multi-page site: open it after the load.
    let pending = null;
    try {
      pending = sessionStorage.getItem(this.store.openKey);
      sessionStorage.removeItem(this.store.openKey);
    } catch {}
    const ann = pending && this.batch.annotations.find((a) => a.id === pending);
    if (ann && this.isHere(ann)) this.after(() => this.focusAnn(ann), 0);
  }

  // ================================================================ Routes
  // One round per site; each note belongs to the route it was made on (path + query). Only this
  // route's notes are drawn, flagged and checked; the count and Copy cover the whole site.
  isHere(a) {
    return (a.route || this.route) === this.route;
  }

  // Client-side navigation: wrap pushState/replaceState (call through, never change arguments or
  // return values) and listen to popstate/hashchange. Restored on destroy if nobody re-wrapped them.
  watchRoutes(on) {
    const self = this;
    for (const m of ['pushState', 'replaceState']) {
      const orig = history[m];
      if (typeof orig !== 'function') continue;
      const wrapped = function (...args) {
        const r = orig.apply(this, args);
        if (!self.destroyed) {
          if (!self.navigating) self.historyUsed = true; // the app itself drives the History API
          self.onRouteMaybe();
        }
        return r;
      };
      history[m] = wrapped;
      this.offs.push(() => history[m] === wrapped && (history[m] = orig));
    }
    on(window, 'popstate', () => this.onRouteMaybe());
    on(window, 'hashchange', () => this.onRouteMaybe());
  }

  onRouteMaybe() {
    queueMicrotask(() => !this.destroyed && routeKey() !== this.route && this.routeChanged());
  }

  routeChanged() {
    this.cancelMove();
    this.selectedArea = null;
    this.setHoverArea(null);
    const from = this.route;
    if (this.editing) this.commitEdit();
    this.closeActive(true, true);
    this.togglePanel(null);
    if (this.review) this.endReview?.();
    this.hideTip();
    for (const a of this.batch.annotations) {
      if (a.kind === 'text' && a._applied && (a.route || from) === from) this.unapplyEdit(a);
      delete a._els;
      delete a._anchor;
    }
    this.hoverEl = null;
    this.route = routeKey();
    this.settling = true;
    this.schedule();
    this.stopSettling?.();
    // Wait for the new view: DOM quiet for 120ms, or 1s at most.
    let quiet;
    const done = () => {
      this.stopSettling();
      this.settling = false;
      this.applyEdits();
      this.checkTargets();
      this.persist(false);
      this.schedule();
      const id = this.pendingOpen;
      this.pendingOpen = null;
      const ann = id && this.batch.annotations.find((a) => a.id === id);
      if (ann && this.isHere(ann)) this.focusAnn(ann);
    };
    const mo = new MutationObserver(() => (this.clearAfter(quiet), (quiet = this.after(done, 120))));
    mo.observe(document.body || document.documentElement, { subtree: true, childList: true, characterData: true });
    quiet = this.after(done, 120);
    const cap = this.after(done, 1000);
    this.stopSettling = () => {
      mo.disconnect();
      this.clearAfter(quiet);
      this.clearAfter(cap);
      this.stopSettling = null;
    };
  }

  // Open a note from the list. Another route: History API apps get pushState + popstate (no reload);
  // other sites a full load, after which the note opens.
  goToNote(ann) {
    if (this.isHere(ann)) return this.focusAnn(ann);
    if (!sameOriginPath(ann.route, location.origin)) return;
    const url = location.origin + ann.route;
    this.togglePanel(null);
    if (this.historyUsed) {
      this.pendingOpen = ann.id;
      this.navigating = true;
      try {
        history.pushState(null, '', url);
      } finally {
        this.navigating = false;
      }
      dispatchEvent(new PopStateEvent('popstate', { state: null }));
      return;
    }
    try {
      if (ann.id) sessionStorage.setItem(this.store.openKey, ann.id);
    } catch {}
    this.flush();
    location.assign(url);
  }

  dotTip() {
    if (!this.ui.collapsed) return 'Collapse · drag to move';
    const open = this.batch.annotations;
    const here = open.filter((a) => this.isHere(a)).length;
    return here === open.length ? 'Open hitmark · drag to move' : `${here} here · ${open.length - here} on other routes · drag to move`;
  }

  // ================================================================ DOM
  build() {
    const host = (this.host = document.createElement('hitmark-overlay'));
    host.setAttribute('data-hitmark', '');
    const shadow = (this.shadow = host.attachShadow({ mode: 'open' }));
    shadow.append(h('style', null, css));

    this.catcher = h('div', { class: 'catcher', 'aria-hidden': 'true' });
    this.drawing = h('div', { class: 'drawing' });
    this.marks = h('div', { class: 'marks' });
    this.areaHandles = h('div', { class: 'area-handles', hidden: true, 'aria-hidden': 'true' },
      AREA_HANDLES.map(([side, x, y, cursor]) => h('div', {
        class: 'area-handle', 'data-handle': side, style: { left: x + '%', top: y + '%', cursor: cursor + '-resize' },
      })));
    this.outlines = h('div');
    this.emarks = h('div', { class: 'emarks' });
    this.ehl = h('div', { class: 'ehl' });
    this.ering = h('div', { class: 'ering' });
    this.chip = h('div', { class: 'chip' }, h('span', { class: 'sel' }), h('span', { class: 'dim' }));
    this.edges = ['above', 'below'].map((dir) => {
      const button = h('button', { type: 'button', class: 'edge', 'data-dir': dir, hidden: '' });
      button.addEventListener('click', () => this.scrollToPin(button));
      return button;
    });
    this.pins = h('div', { class: 'pins', role: 'group', 'aria-label': 'Annotation pins' });
    this.fileInput = h('input', { type: 'file', multiple: true, hidden: true, tabindex: '-1', accept: this.guest ? 'image/png,image/jpeg' : null });

    // ---- Note popover
    this.popNum = h('span', { class: 'num' });
    this.popTitle = h('b');
    this.popSub = h('span');
    this.popNote = h('textarea', { class: 'note', rows: '2', placeholder: this.guest ? 'What should change? You can attach a PNG or JPEG.' : 'What should change? Paste or drop images, videos or files here.', maxlength: this.guest ? 8000 : null, spellcheck: 'true', 'aria-label': 'Note' });
    this.popThumbs = h('div', { class: 'thumbs', 'aria-label': 'Attachments' });
    this.actAttach = h('button', { class: 'act attach', type: 'button', title: this.guest ? 'Attach PNG or JPEG (up to 5 MiB)' : 'Attach images, videos or files (max 50 MB each)' }, icon('clip'), h('span', { class: 'sr' }, 'Attach'));
    this.popDrop = h(
      'div',
      { class: 'drop composer' },
      this.popNote,
      this.popThumbs,
      h('div', { class: 'composer-bar' }, this.actAttach),
    );
    this.popDelete = h('button', { class: 'btn danger', type: 'button', title: `Delete note (undo: ${undoKeys})` }, icon('trash'), 'Delete');
    this.popRevert = h('button', { class: 'btn', type: 'button', title: `Put the original text back and drop this edit (undo: ${undoKeys})` }, icon('undo'), 'Revert');
    this.popDiff = h('div', { class: 'pdiff', 'aria-label': 'Text change' });
    this.revLabel = h('span', { class: 'rev-l' });
    this.revNot = h('button', { class: 'btn', type: 'button', title: 'Keep this note open; clear the flag' }, 'Not fixed');
    this.popReview = h('div', { class: 'rev', role: 'group', 'aria-label': 'Review fixed notes' }, h('i', { class: 'rev-dot', 'aria-hidden': 'true' }), this.revLabel, h('span', { class: 'grow' }), this.revNot);
    this.popResolve = h('button', { class: 'btn', type: 'button', title: `Mark as done (R on a focused pin; undo: ${undoKeys})` }, icon('check'), 'Resolve');

    this.popSave = h('button', { class: 'btn primary', type: 'button' }, 'Save', h('kbd', null, modEnter));
    this.pop = h(
      'div',
      { class: 'surface float pop', role: 'dialog', 'aria-label': 'Note' },
      h(
        'div',
        { class: 'pop-head' },
        this.popNum,
        h('div', { class: 'target' }, this.popTitle, this.popSub),
        h('button', { class: 'ib', type: 'button', 'aria-label': 'Close', 'data-close': '' }, icon('close')),
      ),
      this.popReview,
      this.popDiff,
      this.popDrop,
      h('div', { class: 'pop-foot' }, this.popDelete, this.popRevert, this.popResolve, this.popSave),
    );

    // ---- List panel (batch + history)
    this.lCount = h('span');
    this.tabBatch = h('button', { type: 'button', role: 'tab', 'aria-selected': 'true' }, 'Batch');
    this.tabHist = h('button', { type: 'button', role: 'tab', 'aria-selected': 'false' }, icon('history'), 'History');
    this.lBody = h('div', { class: 'panel-body' });
    this.lClear = h('button', { class: 'ib danger', type: 'button', 'aria-label': 'Clear open notes', title: `Clear open notes (undo: ${undoKeys})` }, icon('trash'));
    this.lResolve = this.guest ? null : h('button', { class: 'btn resolve-all', type: 'button' }, icon('check'), 'Resolve all');
    this.lFoot = h('div', { class: 'panel-foot' }, this.lClear, this.lResolve);
    this.list = h(
      'div',
      { class: 'surface float panel', role: 'dialog', 'aria-label': 'Annotations' },
      h(
        'div',
        { class: 'panel-head' },
        h('div', { class: 'panel-title' }, h('b', null, 'hitmark'), this.lCount),
        h('button', { class: 'ib', type: 'button', 'aria-label': 'Close', 'data-close': '' }, icon('close')),
      ),
      h('div', { style: { padding: '0 8px' } }, h('div', { class: 'tabs', role: 'tablist' }, this.tabBatch, this.tabHist)),
      this.lBody,
      this.lFoot,
    );

    // ---- Target menu
    this.menuList = h('div', { role: 'menu', 'aria-label': 'Copy targets' });
    this.themeBtns = [
      ['auto', 'Auto (inverse)', 'Opposite of the page: dark on light pages, light on dark pages'],
      ['light', 'Light', 'Always light'],
      ['dark', 'Dark', 'Always dark'],
    ].map(([v, label, title]) => h('button', { type: 'button', role: 'radio', 'aria-checked': 'false', 'data-theme': v, title }, label));
    this.themeSwitch = h('div', { class: 'theme-row' }, h('span', { class: 'theme-l', id: 'hm-theme-l' }, 'Theme'), h('div', { class: 'seg', role: 'radiogroup', 'aria-labelledby': 'hm-theme-l' }, this.themeBtns));
    this.menu = h('div', { class: 'surface float menu' }, h('div', { class: 'menu-label' }, 'Copy or export'), this.menuList, this.themeSwitch);

    // ---- Toolbar
    const tb = (name, ic, label, keys) => h('button', { class: 'tb', type: 'button', 'aria-label': label, 'data-tip': label, 'data-keys': keys || '', 'data-action': name }, ic);
    this.listBadge = h('span', { class: 'badge' });
    this.dotBadge = h('span', { class: 'badge' });
    this.btn = {
      point: tb('point', icon('point'), `Point or drag an area · ${altKey}-click to pin, ${altKey}-drag to nest`, 'C'),
      text: tb('text', icon('text'), 'Edit text', 'T'),
      history: tb('history', [icon('history'), this.listBadge], 'Batch and History', 'L'),
      eye: tb('eye', [icon('eye'), icon('eyeOff')], 'Hide annotations', 'H'),
    };
    this.btn.history.setAttribute('aria-expanded', 'false');
    for (const k of ['point', 'text', 'history', 'eye']) this.btn[k].setAttribute('aria-pressed', 'false');
    this.goIcon = h('span', { class: 'swap' }, icon('copy'), icon('check'));
    this.goLabel = h('span', { class: 'tname' });
    this.go = h('button', { class: 'go', type: 'button', 'data-tip': 'Copy', 'data-keys': modEnter }, this.goIcon, this.goLabel);
    this.more = h('button', { class: 'more', type: 'button', 'aria-label': 'Choose copy target', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, icon('chevron'));
    this.send = h('div', { class: 'send', 'data-guest': this.guest ? '' : null }, this.go, this.guest ? null : this.more);
    // Narrow screens (compact toolbar): the secondary controls move into this '⋯ More' menu.
    this.moreBadge = h('span', { class: 'badge' });
    this.btn.overflow = h('button', { class: 'tb tb-more', type: 'button', 'aria-label': 'More', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'data-tip': 'More', 'data-action': 'overflow' }, icon('dots'), this.moreBadge);
    this.omenuList = h('div', { class: 'menu-list', role: 'menu', 'aria-label': 'More' });
    this.omenu = h('div', { class: 'surface float omenu' }, this.omenuList);
    // Collapse/expand (after the Next.js dev-tools badge): the glyph circle stays put at the snapped
    // corner; .shell (the surface) and .clip (clip-path over the controls) animate the same inset from
    // the circle to the full pill, so controls are revealed by the moving edge, never scaled or faded.
    this.dot = h('button', { class: 'dot', type: 'button', 'aria-keyshortcuts': 'Alt+D', 'data-keys': '⌥ D' }, icon('logo'), icon('logoOpen'));
    this.tools = h(
      'div',
      { class: 'tbar-tools' },
      this.btn.point,
      this.btn.text,
      h('span', { class: 'sep', role: 'separator' }),
      this.btn.eye,
      this.btn.history,
      this.send,
      this.btn.overflow,
    );
    this.shell = h('div', { class: 'surface tbar-shell' });
    this.clipEl = h('div', { class: 'tbar-clip' }, this.dot, this.tools);
    this.ind = h('span', { class: 'tbar-ind', 'aria-hidden': 'true' }, this.dotBadge);
    this.toolbar = h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': 'hitmark' }, this.shell, this.clipEl, this.ind);
    this.tip = h('div', { class: 'tip', role: 'tooltip' });
    this.toast = h('div', { class: 'surface float toast', role: 'status', 'aria-live': 'polite' });
    // "Clear fixed items" prompt: one calm, non-modal surface near the toolbar after a fix lands.
    this.fixp = h('div', { class: 'surface float fixp', role: 'region', 'aria-label': 'Notes that look fixed' });
    this.live = h('div', { class: 'sr', 'aria-live': 'polite' });

    this.root = h(
      'div',
      { class: 'root' },
      this.catcher, this.ehl, this.emarks, this.ering, this.marks, this.outlines, this.drawing, this.chip, this.areaHandles, this.pins, ...this.edges,
      this.pop, this.list, this.menu, this.omenu, this.toolbar, this.fixp, this.toast, this.tip, this.live, this.fileInput,
    );
    // Safe-area probe: env() insets are only readable through a computed style.
    this.safeEl = h('div', { class: 'hm-safe', 'aria-hidden': 'true' });
    this.root.append(this.safeEl);
    shadow.append(this.root);
    this.setSide((this.ui.corner || 'br')[1]);
    this.applyCollapsed(!!this.ui.collapsed, true);
    this.renderGo();
    this.renderThemeSwitch();
    this.applyVisibility();
    (document.documentElement || document.body).appendChild(host);
    this.applyTheme();
  }

  // ================================================================ Theme
  // The chrome is the inverse of the page's theme (or the user's override); marks drawn on the page
  // follow the page itself. See src/theme.js for the detection order.
  applyTheme() {
    const page = detectPageTheme();
    this.pageTheme = page;
    const pref = this.ui.theme || 'auto';
    const chrome = pref === 'light' || pref === 'dark' ? pref : page.theme === 'dark' ? 'light' : 'dark';
    const r = this.root;
    if (r.dataset.chrome === chrome && r.dataset.page === page.theme) return;
    r.setAttribute('data-theme-switch', '');
    r.dataset.chrome = chrome;
    r.dataset.page = page.theme;
    void getComputedStyle(r).color; // flush with transitions off, so nothing animates the swap
    r.removeAttribute('data-theme-switch');
  }

  // Debounced: a quick check, then a confirming one after page background transitions (~300ms) settle.
  scheduleTheme() {
    this.clearAfter(this.themeT1);
    this.clearAfter(this.themeT2);
    this.themeT1 = this.after(() => this.applyTheme(), 80);
    this.themeT2 = this.after(() => this.applyTheme(), 420);
  }

  setThemePref(v) {
    this.ui.theme = v;
    this.store.saveUI(this.ui);
    this.applyTheme();
    this.renderThemeSwitch();
  }

  renderThemeSwitch() {
    const v = this.ui.theme || 'auto';
    for (const b of this.themeBtns) {
      const on = b.dataset.theme === v;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
  }

  watchTheme(on) {
    const relevant = (m) => m.type === 'childList' || m.attributeName === 'class' || m.attributeName === 'style' || m.attributeName.startsWith('data-');
    let body = null;
    const observeBody = () => {
      if (document.body && document.body !== body) (body = document.body), this.themeMo.observe(body, { attributes: true });
    };
    this.themeMo = new MutationObserver((recs) => {
      observeBody();
      if (recs.some((m) => m.target !== this.host && relevant(m))) this.scheduleTheme();
    });
    this.themeMo.observe(document.documentElement, { attributes: true, childList: true });
    if (document.head) this.themeMo.observe(document.head, { childList: true });
    observeBody();
    if (typeof matchMedia === 'function') on(matchMedia('(prefers-color-scheme: dark)'), 'change', () => this.scheduleTheme());
    on(document, 'visibilitychange', () => document.visibilityState === 'visible' && this.applyTheme());
    on(window, 'pageshow', () => this.applyTheme());
  }

  // ================================================================ Events
  bind() {
    const on = (t, ev, fn, opt) => {
      t.addEventListener(ev, fn, opt);
      (this.offs ||= []).push(() => t.removeEventListener(ev, fn, opt));
    };
    on(document, 'visibilitychange', () => {
      if (document.visibilityState === 'visible') this.refreshNotes();
    });
    this.offs.push(this.store.watch(() => this.refreshNotes()));
    on(window, 'keydown', (e) => this.onKey(e), true);
    on(window, 'scroll', () => {
      if (this.tipHandle) this.hideTip();
      this.schedule();
    }, { capture: true, passive: true });
    // Resize / rotation: refit the toolbar (compact or full) at most once a frame, then once more after it settles.
    const refit = () => {
      if (!this.fitRaf) this.fitRaf = this.frame(() => ((this.fitRaf = 0), this.placeToolbar(), this.schedule()));
      this.clearAfter(this.fitT);
      this.fitT = this.after(() => (this.placeToolbar(), this.schedule()), 150);
    };
    on(window, 'resize', refit);
    on(window, 'orientationchange', refit);
    if (typeof matchMedia === 'function') on(matchMedia('(pointer: coarse)'), 'change', refit);
    // While a text edit is open, page pointer events are fenced: inside the edited text they only move the
    // caret (no link navigation, no button handlers); outside they commit the edit and are swallowed.
    for (const ev of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'auxclick', 'dblclick']) on(window, ev, (e) => this.fenceEdit(e), true);
    for (const ev of ['keyup', 'keypress', 'beforeinput', 'input']) on(window, ev, (e) => this.editing && e.composedPath().includes(this.editing.target) && e.stopPropagation(), true);
    on(window, 'pointerdown', (e) => this.onOutside(e), true);
    this.watchRoutes(on);
    on(window, 'keyup', (e) => this.peek && e.key === '.' && this.setPeek(false), true);
    on(window, 'blur', () => (this.cancelMove(), this.setPeek(false)));
    for (const ev of ['pointermove', 'pointerup', 'pointercancel']) on(window, ev, (e) => this.trackPin(e), true);
    // The undo history dies with the page: free the blobs only it was keeping.
    on(window, 'pagehide', () => this.gcBlobs(true));
    this.mo = new MutationObserver((recs) => {
      // Text / structure changes invalidate the measured obstacles around pins (style churn doesn't).
      if (recs.some((m) => m.type !== 'attributes')) this.domVersion = (this.domVersion || 0) + 1;
      this.schedule();
      // DOM edits (HMR, re-render, live reload) may have changed an annotated target. Debounced.
      this.clearAfter(this.checkT);
      this.checkT = this.after(() => this.checkTargets(), 250);
    });
    this.mo.observe(document.body || document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
    this.watchTheme(on);

    this.toolbar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-action]');
      if (!b) return;
      const a = b.dataset.action;
      if (a === 'point' || a === 'text') this.toggleMode(a);
      else if (a === 'history') this.toggleNotes();
      else if (a === 'eye') this.setMarksHidden(!this.ui.marksHidden);
      else if (a === 'overflow') this.togglePanel('overflow');
    });
    this.go.addEventListener('click', (e) => this.primaryAction(e.detail === 0 ? 'keyboard' : 'pointer'));
    this.more.addEventListener('click', () => this.togglePanel('menu'));
    this.dot.addEventListener('click', (e) => {
      // A touch click can arrive after pointerup in a later task. Consume it once.
      // A fresh pointerdown resets the flag if no click followed the drag.
      const dragged = this.dragMoved && e.detail !== 0;
      this.dragMoved = false;
      if (!dragged) this.setCollapsed(!this.ui.collapsed, { from: this.dot });
    });
    this.toolbar.addEventListener('keydown', (e) => {
      if ((e.target === this.dot && e.shiftKey) || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      const items = [...this.toolbar.querySelectorAll('button:enabled')].filter((b) => b.offsetParent !== null && !b.closest('[inert]'));
      const i = items.indexOf(this.shadow.activeElement);
      if (i < 0) return;
      e.preventDefault();
      items[(i + (e.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length].focus();
    });
    this.dot.addEventListener('keydown', (e) => {
      if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const m = { ArrowLeft: [null, 'l'], ArrowRight: [null, 'r'], ArrowUp: ['t', null], ArrowDown: ['b', null] }[e.key];
      if (!m) return;
      e.preventDefault();
      const c = this.ui.corner;
      this.setCorner((m[0] || c[0]) + (m[1] || c[1]));
    });
    this.bindDrag(this.dot);

    // A click means the user already knows the control: no tooltip until the pointer leaves.
    const tipFor = (e) => {
      if (this.tipMuted) return;
      const b = e.target.closest && e.target.closest('[data-tip]');
      if (b && this.toolbar.contains(b)) this.showTip(b, e.type === 'focusin');
    };
    this.toolbar.addEventListener('pointerover', tipFor);
    this.toolbar.addEventListener('focusin', (e) => e.target.matches(':focus-visible') && tipFor(e));
    for (const ev of ['pointerleave', 'focusout', 'pointerdown']) this.toolbar.addEventListener(ev, () => this.hideTip());
    this.toolbar.addEventListener('pointerdown', () => (this.tipMuted = true));
    this.toolbar.addEventListener('pointerleave', () => (this.tipMuted = false));

    // ---- Catcher: point / area / text
    this.catcher.addEventListener('pointermove', (e) => this.onCatcherMove(e));
    this.catcher.addEventListener('pointerdown', (e) => this.onCatcherDown(e));
    this.areaHandles.addEventListener('pointerdown', (e) => this.onCatcherDown(e));
    this.catcher.addEventListener('pointerup', (e) => this.onCatcherUp(e));
    this.catcher.addEventListener('pointerleave', () => {
      if (this.drag) return;
      this.setHoverArea(null);
      this.hoverEl = null;
      this.schedule();
    });
    for (const type of ['pointercancel', 'lostpointercapture']) this.catcher.addEventListener(type, (e) => {
      if (this.drag?.pointerId === e.pointerId) this.cancelDrag();
    });
    this.catcher.addEventListener('wheel', (e) => this.onCatcherWheel(e), { passive: false });

    // ---- Popover
    this.pop.querySelector('[data-close]').addEventListener('click', () => this.closeActive(true));
    this.popSave.addEventListener('click', () => this.closeActive(true));
    this.popDelete.addEventListener('click', () => this.active && this.confirmDelete(this.popDelete, this.active.ann));
    this.popResolve.addEventListener('click', () => this.active && this.resolveAnn(this.active.ann));

    this.popRevert.addEventListener('click', () => this.active && this.revertEdit(this.active.ann));
    this.revNot.addEventListener('click', () => this.active && this.notFixed(this.active.ann));
    this.popNote.addEventListener('keydown', (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        this.closeActive(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeActive(false);
      }
    });
    this.popNote.addEventListener('input', () => {
      this.autosize();
      if (this.active) {
        this.active.ann.note = this.popNote.value;
        this.changed(this.active.ann);
      }
    });
    this.pop.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData?.files || [])];
      if (!files.length || !this.active) return;
      e.preventDefault();
      this.addFiles(this.active.ann, files, 'paste');
    });
    this.pop.addEventListener('dragover', (e) => {
      if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
      e.preventDefault();
      this.popDrop.setAttribute('data-over', '');
    });
    this.pop.addEventListener('dragleave', (e) => {
      if (!this.pop.contains(e.relatedTarget)) this.popDrop.removeAttribute('data-over');
    });
    this.pop.addEventListener('drop', (e) => {
      this.popDrop.removeAttribute('data-over');
      const files = [...(e.dataTransfer?.files || [])];
      if (!files.length || !this.active) return;
      e.preventDefault();
      this.addFiles(this.active.ann, files, 'drop');
    });
    this.popDrop.addEventListener('click', (e) => {
      if (e.target.matches('.composer, .composer-bar, .thumbs')) this.popNote.focus({ preventScroll: true });
    });
    let restoreNoteFocus = false;
    this.actAttach.addEventListener('pointerdown', (e) => e.preventDefault());
    this.actAttach.addEventListener('click', () => {
      restoreNoteFocus = this.shadow.activeElement === this.popNote;
      this.fileInput.click();
    });
    this.fileInput.addEventListener('change', () => {
      if (this.active && this.fileInput.files.length) {
        this.addFiles(this.active.ann, [...this.fileInput.files], 'file');
        if (restoreNoteFocus) this.popNote.focus({ preventScroll: true });
      }
      this.fileInput.value = '';
    });

    // ---- List
    this.list.querySelector('[data-close]').addEventListener('click', () => this.togglePanel(null));
    this.tabBatch.addEventListener('click', () => this.setTab('batch'));
    this.tabHist.addEventListener('click', () => this.setTab('history'));
    this.lClear.addEventListener('click', () => this.confirmDelete(this.lClear));
    this.lResolve?.addEventListener('click', () => this.resolveAll({ fromBatch: true }));
    this.lBody.addEventListener('keydown', (e) => {
      const items = [...this.lBody.querySelectorAll('.history-note, .item')]
        .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
      const i = items.indexOf(this.shadow.activeElement);
      if (i < 0) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        items[clamp(i + (e.key === 'ArrowDown' ? 1 : -1), 0, items.length - 1)].focus();
      } else if (this.tab === 'batch' && ((e.key === 'Backspace' && (e.metaKey || e.ctrlKey)) || e.key === 'Delete')) {
        e.preventDefault();
        const ann = this.batch.annotations.find((a) => a.id === items[i].dataset.id);
        if (ann) this.confirmDelete(items[i], ann, i);
      }
    });

    // ---- More (overflow) menu
    this.omenu.addEventListener('keydown', (e) => {
      const items = [...this.omenuList.querySelectorAll('.mi:not([disabled])')];
      const i = items.indexOf(this.shadow.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      } else if (e.key === 'Tab' && !e.shiftKey && i >= 0 && this.omenu.contains(this.themeSwitch)) {
        e.preventDefault();
        this.themeBtns.find((b) => b.tabIndex === 0)?.focus({ preventScroll: true });
      } else if (e.key === 'Tab' && e.shiftKey && this.themeSwitch.contains(this.shadow.activeElement)) {
        e.preventDefault();
        items[0]?.focus({ preventScroll: true });
      } else if (e.key === 'Tab') this.togglePanel(null);
    });

    // ---- Menu
    this.themeSwitch.addEventListener('click', (e) => {
      const b = e.target.closest('[data-theme]');
      if (b) this.setThemePref(b.dataset.theme);
    });
    this.themeSwitch.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      const i = this.themeBtns.findIndex((b) => b.dataset.theme === (this.ui.theme || 'auto'));
      const next = this.themeBtns[(i + d + this.themeBtns.length) % this.themeBtns.length];
      this.setThemePref(next.dataset.theme);
      next.focus({ preventScroll: true });
    });
    this.menu.addEventListener('keydown', (e) => {
      if (e.key === 'Tab' && !e.shiftKey && this.menuList.contains(this.shadow.activeElement) && this.menu.contains(this.themeSwitch)) {
        e.preventDefault();
        return this.themeBtns.find((b) => b.tabIndex === 0)?.focus({ preventScroll: true });
      }
      if (e.key === 'Tab' && e.shiftKey && this.themeSwitch.contains(this.shadow.activeElement)) {
        e.preventDefault();
        return this.focusChoice();
      }
      const items = [...this.menuList.querySelectorAll('.mi:not([disabled]), .capoff button')];
      const i = items.indexOf(this.shadow.activeElement);
      if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        items[e.key === 'Home' ? 0 : items.length - 1]?.focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
      } else if (e.key === 'Tab') this.togglePanel(null);
    });
  }

  bindDrag(handle) {
    handle.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      this.endDrag?.();
      // Drag the visible shape (the circle when collapsed, the pill when open), not the layout box.
      const v = this.visRect();
      const start = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y };
      let last = null;
      this.dragMoved = false;
      handle.setPointerCapture(e.pointerId);
      const move = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        const dx = ev.clientX - start.x;
        const dy = ev.clientY - start.y;
        if (!this.dragMoved && Math.hypot(dx, dy) < 4) return;
        if (!this.dragMoved) {
          this.dragMoved = true;
          this.hideTip();
          this.toolbar.removeAttribute('data-snapping');
          this.toolbar.setAttribute('data-dragging', '');
          this.togglePanel(null);
        }
        const vx = clamp(start.vx + dx, 4, innerWidth - v.w - 4);
        const vy = clamp(start.vy + dy, 4, innerHeight - v.h - 4);
        // The collapsed circle flips its anchor side live, so the pill always grows toward the interior.
        if (this.ui.collapsed) this.setSide(vx + v.w / 2 < innerWidth / 2 ? 'l' : 'r');
        const o = this.visOffset();
        this.setXY(this.toolbar, vx - o.x, vy - o.y);
        last = { x: vx, y: vy };
      };
      // Chrome can start a native drag of a page link/image under the toolbar, which cancels the pointer.
      const noDrag = (ev) => ev.preventDefault();
      this.endDrag = () => {
        removeEventListener('dragstart', noDrag, true);
        removeEventListener('pointermove', move, true);
        removeEventListener('pointerup', up, true);
        removeEventListener('pointercancel', up, true);
        if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
        this.endDrag = null;
      };
      const up = (ev) => {
        if (ev.pointerId !== e.pointerId) return;
        this.endDrag();
        if (!this.dragMoved) return;
        this.toolbar.removeAttribute('data-dragging');
        const p = last || { x: start.vx, y: start.vy };
        this.setCorner((p.y + v.h / 2 < innerHeight / 2 ? 't' : 'b') + (p.x + v.w / 2 < innerWidth / 2 ? 'l' : 'r'));
      };
      // On window, not the handle: flipping sides re-parents the glyph, which drops pointer capture.
      addEventListener('dragstart', noDrag, true);
      addEventListener('pointermove', move, true);
      addEventListener('pointerup', up, true);
      addEventListener('pointercancel', up, true);
    });
  }

  setXY(el, x, y) {
    el.style.setProperty('--x', `${Math.round(x)}px`);
    el.style.setProperty('--y', `${Math.round(y)}px`);
  }

  setCorner(corner) {
    this.ui.corner = corner;
    this.store.saveUI(this.ui);
    if (!prefersReducedMotion()) {
      this.toolbar.setAttribute('data-snapping', '');
      this.clearAfter(this.snapT);
      this.snapT = this.after(() => this.toolbar.removeAttribute('data-snapping'), 320);
    }
    this.setSide(corner[1]);
    this.placeToolbar();
  }

  // The glyph sits at the corner end.
  // DOM order follows, so Tab and arrow keys match what you see.
  setSide(side) {
    if (this.side === side) return;
    this.side = side;
    this.toolbar.dataset.side = side;
    const focused = this.shadow.activeElement === this.dot;
    if (side === 'l') this.clipEl.prepend(this.dot);
    else this.clipEl.append(this.dot);
    if (focused) this.dot.focus({ preventScroll: true });
    this.instant();
  }

  // Apply the current state with transitions off (first paint, side flips), then re-enable them.
  instant() {
    this.toolbar.setAttribute('data-instant', '');
    getComputedStyle(this.shell).left; // flush styles while transitions are off
    getComputedStyle(this.clipEl).clipPath;
    this.toolbar.removeAttribute('data-instant');
  }

  // Offset of the visible shape inside the toolbar's (constant, fully expanded) layout box.
  visOffset() {
    if (!this.ui.collapsed) return { x: 0, y: 0, w: this.toolbar.offsetWidth, h: this.toolbar.offsetHeight };
    const w = this.toolbar.offsetWidth;
    return { x: this.side === 'l' ? DOT_INSET : w - DOT_INSET - DOT_SIZE, y: DOT_INSET, w: DOT_SIZE, h: DOT_SIZE };
  }

  visRect() {
    const r = this.toolbar.getBoundingClientRect();
    const o = this.visOffset();
    return { x: r.left + o.x, y: r.top + o.y, w: o.w, h: o.h };
  }

  // Safe-area insets (env()) in px, read from a probe inside the shadow root.
  safeArea() {
    const cs = getComputedStyle(this.safeEl);
    const n = (v) => parseFloat(v) || 0;
    return { t: n(cs.paddingTop), r: n(cs.paddingRight), b: n(cs.paddingBottom), l: n(cs.paddingLeft) };
  }

  // Full toolbar when it fits with the normal 16px margins; otherwise compact: secondary controls move into
  // '⋯ More', Copy becomes an icon. On coarse pointers controls get 44px hit areas; if even those
  // don't fit, the spacing between them shrinks (CSS var --hm-gap) so the toolbar never overflows.
  // No transitions: the toggled properties (display, gap, padding) aren't transitioned and the shell/clip insets
  // are relative (calc(100% - 40px)), so a running collapse keeps going and nothing travels.
  fitToolbar(sa) {
    const tb = this.toolbar;
    const avail = innerWidth - sa.l - sa.r;
    const wasCompact = !!this.compact;
    tb.removeAttribute('data-compact');
    tb.style.removeProperty('--hm-gap');
    // Measure with touch spacing before deciding whether the full toolbar fits.
    tb.toggleAttribute('data-coarse', typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);
    const full = tb.offsetWidth;
    const compact = full + 2 * MARGIN > avail;
    if (compact) {
      tb.setAttribute('data-compact', '');
      const room = avail - 2 * EDGE;
      if (tb.offsetWidth > room) {
        // Shrink the per-control pitch (gap) until the bar fits; 32px visuals never shrink.
        const n = [...this.clipEl.querySelectorAll('.dot, .tbar-tools > *')].filter((el) => el.offsetWidth > 0).length;
        const over = tb.offsetWidth - room;
        const gap = parseFloat(getComputedStyle(this.tools).columnGap) || 0;
        tb.style.setProperty('--hm-gap', `${Math.max(0, gap - over / Math.max(1, n - 1))}px`);
      }
    }
    this.compact = compact;
    if (compact !== wasCompact) {
      // The theme override follows the menu that is reachable: More (compact) or the Copy menu (full).
      (compact ? this.omenu : this.menu).append(this.themeSwitch);
      if (!compact && this.panel === 'overflow') this.togglePanel(null);
    }
    return compact ? EDGE : MARGIN;
  }

  placeToolbar() {
    const sa = this.safeArea();
    const m = this.fitToolbar(sa);
    const w = this.toolbar.offsetWidth;
    const th = this.toolbar.offsetHeight;
    const c = this.ui.corner || 'br';
    // The layout box is anchored, never the visible shape, so the glyph does not move on collapse/expand.
    const x = c[1] === 'l' ? sa.l + m : innerWidth - sa.r - w - m;
    const y = c[0] === 't' ? sa.t + m : innerHeight - sa.b - th - m;
    this.setXY(this.toolbar, x, y);
    const o = this.visOffset();
    this.tb = { x: x + o.x, y: y + o.y, w: o.w, h: o.h, corner: c };
    // Reserve 96px around the centre for the chip and its focus ring.
    const overlaps = x < innerWidth / 2 + 48 && x + w > innerWidth / 2 - 48;
    this.edges[0].style.top = `${overlaps && c[0] === 't' ? y + th + 8 : sa.t + 8}px`;
    this.edges[1].style.bottom = `${overlaps && c[0] === 'b' ? innerHeight - y + 8 : sa.b + 8}px`;
    if (this.panel === 'list') this.placeNear(this.list);
    if (this.panel === 'menu') this.placeNear(this.menu, this.send);
    if (this.panel === 'overflow') this.placeNear(this.omenu, this.btn.overflow);
    if (this.fixp?.hasAttribute('data-open')) this.placeFixPrompt();
  }

  // Panels open from the toolbar edge that faces the viewport centre.
  placeNear(panel, anchorEl) {
    const { corner } = this.tb;
    const ar = (anchorEl || this.toolbar).getBoundingClientRect();
    const pw = panel.offsetWidth;
    const ph = panel.offsetHeight;
    const px = corner[1] === 'r' ? ar.right - pw : ar.left;
    const py = corner[0] === 'b' ? this.tb.y - ph - 8 : this.tb.y + this.tb.h + 8;
    this.setXY(panel, clamp(px, 8, innerWidth - pw - 8), clamp(py, 8, innerHeight - ph - 8));
    panel.style.setProperty('--origin', `${corner[0] === 'b' ? 'bottom' : 'top'} ${corner[1] === 'r' ? 'right' : 'left'}`);
  }

  showTip(b, immediate, pin) {
    this.clearAfter(this.tipT);
    const show = () => {
      this.tipHandle = pin ? b : null;
      this.tip.toggleAttribute('data-hint', !!pin);
      this.tip.replaceChildren(pin ? 'Drag to move' : b.dataset.tip, ...(b.dataset.keys ? [h('kbd', null, b.dataset.keys)] : []));
      const r = b.getBoundingClientRect();
      const tw = this.tip.offsetWidth;
      const above = pin ? r.top >= 44 && (pin.dataset.q[0] === 'd' || r.bottom + 44 > innerHeight) : this.tb.corner[0] === 'b';
      this.setXY(this.tip, clamp(r.left + r.width / 2 - tw / 2, 8, innerWidth - tw - 8), above ? r.top - 36 : r.bottom + 10);
      this.tip.setAttribute('data-open', '');
      if (!pin) this.lastTipAt = Date.now();
    };
    // After the first tooltip, neighbours open instantly.
    if (immediate || Date.now() - this.lastTipAt < 400) show();
    else this.tipT = this.after(show, 450);
  }
  hideTip() {
    this.clearAfter(this.tipT);
    if (!this.tipHandle && this.tip.hasAttribute('data-open')) this.lastTipAt = Date.now();
    this.tipHandle = null;
    this.tip.removeAttribute('data-open');
  }

  // ================================================================ Modes
  toggleMode(mode) {
    this.togglePanel(null);
    this.setMode(this.mode === mode ? null : mode);
  }

  setMode(mode) {
    this.cancelMove();
    this.selectedArea = null;
    if (this.editing && mode !== 'text') this.commitEdit();
    this.mode = mode;
    this.root.toggleAttribute('data-mode', !!mode); // areas take clicks themselves only outside modes
    this.setHoverArea(null);
    for (const k of Object.keys(MODES)) this.btn[k].setAttribute('aria-pressed', String(k === mode));
    this.syncCatcher();
    if (mode) this.catcher.setAttribute('data-mode', mode);
    this.hoverEl = null;
    if (mode === 'point') this.announce(`Point mode. Click to drop a pin, drag to mark an area. Drag an area to move it or its handles to resize. Inside, ${altKey}-click to pin or ${altKey}-drag to nest. Esc to stop.`);
    if (mode === 'text') this.announce('Edit text mode. Click text to edit it in place, or use arrow keys and Enter. Enter saves, Esc cancels.');
    this.schedule();
  }

  // The catcher blocks the page while a mode is on; it steps aside while a text edit is open.
  syncCatcher() {
    this.catcher.toggleAttribute('data-on', !!this.mode && !this.editing);
  }

  elementAt(x, y) {
    for (const el of document.elementsFromPoint(x, y)) {
      if (el === this.host || el === document.documentElement) continue;
      return el;
    }
    return null;
  }

  onCatcherMove(e) {
    if (this.drag && this.drag.pointerId !== e.pointerId) return;
    if (this.drag?.ann) return this.trackArea(e);
    const x = e.clientX;
    const y = e.clientY;
    if (this.drag && !this.drag.text) {
      const dx = x - this.drag.x;
      const dy = y - this.drag.y;
      if (!this.drag.area && Math.hypot(dx, dy) > 5) this.drag.area = true;
      if (this.drag.area) {
        const r = { left: Math.min(x, this.drag.x), top: Math.min(y, this.drag.y), w: Math.abs(dx), h: Math.abs(dy) };
        Object.assign(this.drawing.style, { width: `${r.w}px`, height: `${r.h}px`, transform: `translate(${r.left}px, ${r.top}px)` });
        this.drawing.setAttribute('data-on', '');
        this.setChip(`${Math.round(r.w)} × ${Math.round(r.h)}`, '', r.left, r.top, r.top + r.h);
      }
      return;
    }
    this.setHoverArea(e.altKey ? null : this.areaAt(x, y));
    const el = this.elementAt(x, y);
    this.pointer = { x, y };
    if (el !== this.hoverEl || this.mode === 'point') {
      this.hoverEl = el;
      this.schedule();
    }
  }

  onCatcherDown(e) {
    e.preventDefault();
    if (e.button !== 0 || !this.mode || this.drag || this.pinDown) return;
    const { clientX: x, clientY: y, pointerId, altKey } = e;
    this.setHoverArea(null);
    this.hoverEl = null;
    const d = { x, y, pointerId, altKey, text: this.mode === 'text' };
    if (!d.text) {
      const handle = e.target.dataset.handle;
      const ann = !altKey && (handle ? this.batch.annotations.find(a => a.id === this.selectedArea) : this.areaAt(x, y));
      this.selectedArea = null;
      if (this.movable(ann) && !ann.detached) {
        this.selectedArea = ann.id;
        d.ann = ann;
        d.origin = this.geom(ann);
        if (handle) {
          // Hit boxes overlap on small areas. The nearest dot owns the gesture.
          const distance = ([, u, v]) => Math.hypot(x - d.origin.x - d.origin.w * u / 100, y - d.origin.y - d.origin.h * v / 100);
          const nearest = AREA_HANDLES.reduce((a, b) => distance(a) <= distance(b) ? a : b);
          d.side = nearest[0];
          this.catcher.style.cursor = nearest[3] + '-resize';
        } else this.catcher.style.cursor = 'grabbing';
      }
    }
    if (!d.ann && this.active) this.closeActive(true, true);
    this.drag = d;
    this.catcher.setPointerCapture(pointerId);
    this.schedule();
  }

  cancelDrag() {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (this.catcher.hasPointerCapture(d.pointerId)) this.catcher.releasePointerCapture(d.pointerId);
    this.catcher.style.removeProperty('cursor');
    this.drawing.removeAttribute('data-on');
    this.retryRefresh();
    this.schedule();
  }

  adjustArea({ x, y, w, h }, side, dx, dy) {
    // Shared guest packets require non-negative page coordinates.
    if (this.guest) {
      if (!side || side.includes('w')) dx = Math.max(dx, -scrollX - x);
      if (!side || side.includes('n')) dy = Math.max(dy, -scrollY - y);
    }
    if (!side) return { x: x + dx, y: y + dy, w, h };
    if (side.includes('w')) {
      const right = x + w;
      x = Math.min(x + dx, right - AREA_MIN);
      w = right - x;
    } else if (side.includes('e')) w = Math.max(AREA_MIN, w + dx);
    if (side.includes('n')) {
      const bottom = y + h;
      y = Math.min(y + dy, bottom - AREA_MIN);
      h = bottom - y;
    } else if (side.includes('s')) h = Math.max(AREA_MIN, h + dy);
    return { x, y, w, h };
  }

  // Preview only. The saved note and its undo history stay untouched until pointerup.
  trackArea(e) {
    const d = this.drag;
    const { ann } = d;
    if (!this.batch.annotations.includes(ann) || !this.movable(ann) || ann.detached) return this.cancelDrag();
    d.dx = e.clientX - d.x;
    d.dy = e.clientY - d.y;
    if (Math.hypot(d.dx, d.dy) >= 4) d.moved = true;
    if (e.type !== 'pointerup') return this.schedule();
    const g = this.geom(ann);
    this.cancelDrag();
    if (!d.moved) {
      if (!d.side && this.active?.ann !== ann) this.openPop(ann);
      return;
    }
    const original = this.geom(ann);
    if (g.x === original.x && g.y === original.y && g.w === original.w && g.h === original.h) return;
    if (this.active) this.closeActive(true, true);
    this.moveAnn(ann, g.x, g.y, g);
    this.focusArea(ann);
    this.setHoverArea(this.areaAt(e.clientX, e.clientY));
  }

  onCatcherUp(e) {
    const d = this.drag;
    if (!d || d.pointerId !== e.pointerId) return;
    if (d.ann) return this.trackArea(e);
    this.drag = null;
    this.drawing.removeAttribute('data-on');
    const travel = Math.hypot(e.clientX - d.x, e.clientY - d.y);
    // Text mode and taps on a pin grip still open an area on a plain click.
    if (!d.area && travel < 4 && !d.altKey && !e.altKey) {
      const hit = this.areaAt(d.x, d.y);
      if (hit) return this.openPop(hit);
    }
    if (this.mode === 'text' && d.text) {
      this.startEditAt(d.x, d.y, travel > 4 ? { x: e.clientX, y: e.clientY } : null);
      return;
    }
    if (this.mode === 'point') {
      if (d.area) {
        const r = { left: Math.min(e.clientX, d.x), top: Math.min(e.clientY, d.y), w: Math.abs(e.clientX - d.x), h: Math.abs(e.clientY - d.y) };
        this.openPop(this.draft('area', { rect: r }));
      } else this.openPop(this.draft('point', { x: d.x, y: d.y }));
    }
  }

  // Prefer the selected area in Point mode, then the smallest visible area.
  areaAt(x, y) {
    if (this.ui.marksHidden || this.peek || this.settling) return null;
    let best = null;
    let size = Infinity;
    for (const a of this.batch.annotations) {
      if (a.kind !== 'area' || a.detached || !this.isHere(a)) continue;
      const g = this.geom(a);
      if (!g || x < g.x - 1 || x > g.x + g.w + 1 || y < g.y - 1 || y > g.y + g.h + 1) continue;
      if (this.mode === 'point' && a.id === this.selectedArea) return a;
      if (g.w * g.h <= size) (best = a), (size = g.w * g.h);
    }
    return best;
  }

  setHoverArea(a) {
    const id = a ? a.id : null;
    if (id === (this.hoverArea || null)) return;
    this.hoverArea = id;
    this.catcher.toggleAttribute('data-area', !!id);
    this.schedule();
  }

  // Outside modes the area rectangle is its own hit target (see css.js): click opens, drag does nothing.
  bindMark(m) {
    m.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      this.markDown = { x: e.clientX, y: e.clientY };
    });
    m.addEventListener('pointerup', (e) => {
      const d = this.markDown;
      this.markDown = null;
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 4) return;
      const a = this.areaAt(d.x, d.y) || this.batch.annotations.find((x) => x.id === m.dataset.id);
      if (!a) return;
      this.active?.ann === a ? this.closeActive(true) : this.openPop(a);
    });
  }

  onCatcherWheel(e) {
    // Let nested scroll containers in the page scroll while the catcher is on top.
    let el = this.elementAt(e.clientX, e.clientY);
    while (el && el !== document.body && el !== document.documentElement) {
      const cs = getComputedStyle(el);
      if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)) {
        el.scrollBy(e.deltaX, e.deltaY);
        e.preventDefault();
        return;
      }
      el = el.parentElement;
    }
  }

  // Build a draft annotation. Coordinates are viewport (clientX/Y) on input.
  draft(kind, o) {
    if (this.ui.marksHidden) this.setMarksHidden(false); // a new note shows the annotations again
    // v: shape version. Notes without it were made by an older build (see backfill()).
    const ann = { id: uid(), v: NOTE_VERSION, kind, route: this.route, draft: true, note: '', created: Date.now(), attachments: [], targets: [] };
    this.setAnchor(ann, o);
    return ann;
  }

  setAnchor(ann, o) {
    const { kind } = ann;
    delete ann._els;
    delete ann._anchor;
    delete ann.anchor;
    delete ann.container;
    if (this.guest) ann.reviewViewport = { width: innerWidth, height: innerHeight };
    if (kind === 'point') {
      const el = o.el || this.elementAt(o.x, o.y);
      ann.point = { x: Math.round(o.x + scrollX), y: Math.round(o.y + scrollY), vx: Math.round(o.x), vy: Math.round(o.y) };
      if (el) {
        this.pointDetails(ann, el, o.x, o.y);
        const r = el.getBoundingClientRect();
        ann.anchor = { selector: ann.targets[0].selector, dx: Math.round(o.x - r.left), dy: Math.round(o.y - r.top) };
        ann._anchor = el;
      }
    } else if (kind === 'area') {
      const r = o.rect;
      ann.area = { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.w), h: Math.round(r.h), vx: Math.round(r.left), vy: Math.round(r.top) };
      const container = this.areaContainer(r);
      if (container) {
        ann.container = describe(container);
        const cr = container.getBoundingClientRect();
        ann.anchor = { selector: ann.container.selector, dx: Math.round(r.left - cr.left), dy: Math.round(r.top - cr.top) };
        ann._anchor = container;
      }
      this.areaDetails(ann, container, r);
    } else {
      ann.targets = o.elements.map((el) => describe(el, { style: true }));
      ann._els = o.elements;
      if (this.guest) ann.reviewSelectors = o.elements.map(this.guest.selector);
    }
  }

  tapGrip({ ann, x, y }, e) {
    if (!this.mode) return this.active?.ann === ann ? this.closeActive(true) : this.openPop(ann);
    this.setHoverArea(null);
    if (this.active) this.closeActive(true, true);
    if (this.mode === 'point') this.drag = { x, y, area: false };
    if (this.mode === 'text') this.drag = { x, y, text: true };
    this.onCatcherUp({ clientX: x, clientY: y, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey });
  }

  trackPin(e) {
    const d = this.pinDown;
    if (!d || d.pointerId !== e.pointerId) return;
    if (e.type === 'pointercancel') return this.cancelMove(true);
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    const up = e.type === 'pointerup';
    const moved = Math.hypot(dx, dy) >= 4;
    if (!this.moving) {
      if (!moved) {
        if (up) {
          this.pinDown = null;
          if (d.handle !== d.pin) this.tapGrip(d, e);
        }
        return;
      }
      if (!this.movable(d.ann) || !d.pin.isConnected) return this.cancelMove();
      this.draggedPin = d.pin;
      if (d.ann.kind === 'point' && d.handle === d.pin) {
        this.pinDown = null;
        return;
      }
      if (!up && d.handle === d.pin) d.pin.setPointerCapture(e.pointerId);
      if (this.active?.ann === d.ann) this.closeActive(true, true);
      this.hoverEl = null;
      this.setHoverArea(null);
      this.root.setAttribute('data-dragging', '');
      d.pin.setAttribute('data-dragging', '');
      this.moving = { ann: d.ann, pin: d.pin };
      this.animatePin(d.pin, d.box);
    }
    const x = d.origin.x + dx;
    const y = d.origin.y + dy;
    if (up) {
      this.cancelMove(true);
      if (moved) this.moveAnn(d.ann, x, y);
      return;
    }
    this.moving.x = x;
    this.moving.y = y;
    this.pinMotion.move(d.box.ax + dx, d.box.ay + dy);
    this.schedule();
  }

  animatePin(pin, box) {
    if (this.pinMotion?.pin === pin) return this.pinMotion.resume(box);
    this.pinMotion?.stop();
    // Unit mass: k in s⁻², c in s⁻¹.
    const PIN_SPRING = {
      track: { k: 700, c: 37, lift: 1.08 },
      release: { k: 520, c: 27, lift: 1, squashPerSec: -3, maxPxPerSec: 300 },
      leanDeg: 6, restPx: 0.3, restPxPerSec: 10, restScale: 0.002, settleMs: 900,
    };
    const dot = h('span', { class: 'drag-dot', 'aria-hidden': 'true' });
    const line = h('span', { class: 'drag-line', 'aria-hidden': 'true' });
    this.root.append(line, dot);
    const rigid = prefersReducedMotion();
    let x = box.x, y = box.y, vx = 0, vy = 0;
    let ax = box.ax, ay = box.ay, lift = 1, vl = 0;
    let raf, previous, releasedAt = null, resumed = false;
    const origin = () => (pin.style.transformOrigin = `${box.cx}px ${box.cy}px`);
    const draw = () => {
      const dx = x + box.cx - ax;
      const dy = y + box.cy - ay;
      const lean = -clamp(vx * 0.014, -PIN_SPRING.leanDeg, PIN_SPRING.leanDeg);
      pin.style.transform = `translate(${x - box.x}px, ${y - box.y}px) rotate(${lean}deg) scale(${lift})`;
      line.style.transform = `translate(${ax}px, ${ay}px) rotate(${Math.atan2(dy, dx)}rad) scaleX(${Math.hypot(dx, dy)})`;
      dot.style.transform = `translate(${ax}px, ${ay}px) scale(${rigid ? 1 : releasedAt !== null ? 1 + (lift - 1) * 5 : 1.5})`;
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      dot.remove();
      line.remove();
      pin.style.transform = '';
      pin.style.transformOrigin = '';
      pin.removeAttribute('data-settling');
      this.pinMotion = null;
    };
    const wake = () => {
      if (!rigid && raf == null) raf = requestAnimationFrame(tick);
    };
    const tick = (now) => {
      if (resumed) {
        previous = now;
        resumed = false;
      }
      const ms = previous == null ? 1000 / 60 : clamp(now - previous, 0, 50);
      previous = now;
      const released = releasedAt !== null;
      if (released && now - releasedAt >= PIN_SPRING.settleMs) return stop();
      const { k, c, lift: targetLift } = released ? PIN_SPRING.release : PIN_SPRING.track;
      const tx = ax + box.x - box.ax;
      const ty = ay + box.y - box.ay;
      const steps = Math.ceil(ms / (1000 / 120));
      for (let i = 0; i < steps; i++) {
        const dt = ms / steps / 1000;
        vx += (k * (tx - x) - c * vx) * dt;
        vy += (k * (ty - y) - c * vy) * dt;
        vl += (k * (targetLift - lift) - c * vl) * dt;
        x += vx * dt;
        y += vy * dt;
        lift += vl * dt;
      }
      if (released && Math.hypot(tx - x, ty - y) < PIN_SPRING.restPx &&
          Math.hypot(vx, vy) < PIN_SPRING.restPxPerSec && Math.abs(lift - 1) < PIN_SPRING.restScale) return stop();
      draw();
      if (!released && Math.hypot(tx - x, ty - y, vx, vy, vl, targetLift - lift) < 0.01) {
        raf = previous = null;
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    this.pinMotion = {
      pin,
      stop,
      resume(rest) {
        releasedAt = null;
        resumed = true;
        pin.removeAttribute('data-settling');
        this.place(rest);
        wake();
      },
      move(px, py) {
        ax = px;
        ay = py;
        if (rigid) {
          x = ax + box.x - box.ax;
          y = ay + box.y - box.ay;
        }
        draw();
        wake();
      },
      release() {
        if (rigid) return stop();
        const speed = Math.hypot(vx, vy);
        if (speed > PIN_SPRING.release.maxPxPerSec) {
          const scale = PIN_SPRING.release.maxPxPerSec / speed;
          vx *= scale;
          vy *= scale;
        }
        releasedAt = performance.now();
        vl = PIN_SPRING.release.squashPerSec;
        pin.setAttribute('data-settling', '');
        wake();
      },
      place(rest) {
        box = rest;
        ax = box.ax;
        ay = box.ay;
        origin();
        draw();
      },
    };
    origin();
    draw();
    wake();
  }

  cancelMove(settle = false) {
    this.cancelDrag();
    if (this.tipHandle) this.hideTip();
    const d = this.pinDown;
    this.pinDown = null;
    if (settle && this.moving) this.pinMotion?.release();
    else this.pinMotion?.stop();
    if (d?.handle.hasPointerCapture(d.pointerId)) d.handle.releasePointerCapture(d.pointerId);
    if (!this.moving) return;
    this.moving.pin.removeAttribute('data-dragging');
    this.root.removeAttribute('data-dragging');
    this.moving = null;
    this.retryRefresh();
    this.schedule();
  }

  movable(ann) {
    return ann && !ann.draft && ann.kind !== 'text' && !this.archiving && this.isHere(ann);
  }

  moveAnn(ann, x, y, directArea) {
    if (!this.batch.annotations.includes(ann) || !this.movable(ann)) return;
    const size = directArea || ann.area;
    const rect = ann.kind === 'area' && { left: x, top: y, w: size.w, h: size.h };
    if (rect && (x >= innerWidth || y >= innerHeight || x + rect.w <= 0 || y + rect.h <= 0)) return;
    const el = !rect && this.elementAt(x, y);
    const next = { ...ann };
    if ((!rect && !el) || (ann.kind === 'element' && ann.targets.length === 1 && this.elementsOf(next)[0] === el)) return;
    this.setAnchor(next, { x, y, el, rect, elements: [el] });
    const placement = (a) => {
      const p = a.point || a.area;
      return JSON.stringify([
        a.anchor?.selector, a.anchor?.dx, a.anchor?.dy,
        p?.x, p?.y, p?.vx, p?.vy, p?.w, p?.h,
        a.container?.selector, a.targets.map((t) => t.selector),
      ]);
    };
    if (placement(next) === placement(ann)) return;
    const resized = rect && (rect.w !== ann.area.w || rect.h !== ann.area.h);
    const entry = this.record(`${resized ? 'Resize' : 'Move'} note ${ann.number}`, [this.stateOf(ann)]);
    for (const key of Object.keys(ann)) if (!(key in next)) delete ann[key];
    Object.assign(ann, next);
    delete ann.detached;
    if (!directArea) delete ann.changed;
    ann.fp = this.fingerprint(ann);
    const moves = this.ui.moves ?? 0;
    if (!directArea && moves < MOVE_HINT_LIMIT) {
      this.ui.moves = moves + 1;
      this.store.saveUI(this.ui);
    }
    this.persist();
    this.flush();
    this.schedule();
    this.showToast({ msg: resized ? 'Area resized' : 'Note moved', undo: () => this.undoEntry(entry) });
  }

  // Target of a point (viewport x, y). On a background, a big container or a container's padding /
  // gap: the container (short text), the nearest element, and the siblings the point sits between.
  pointDetails(ann, el, x, y) {
    const skip = (n) => n === this.host || n.localName === 'hitmark-overlay';
    const hollow = isContainer(el) || isHollowHit(el, x, y, { skip });
    ann.targets = [describe(el, { style: true, container: hollow })];
    delete ann.nearest;
    delete ann.insertion;
    if (!hollow) return;
    const near = nearestMeaningful(x, y, { skip });
    if (near) ann.nearest = { ...describe(near.el, { style: true }), distance: near.distance, within: near.within };
    if (el === document.body || el === document.documentElement) return; // page background: the nearest element says enough
    const ins = insertionAt(el, x, y, { skip });
    if (ins) ann.insertion = ins;
  }

  // Elements fully inside the area; with fewer than two meaningful ones, what the box overlaps.
  areaDetails(ann, container, r) {
    const covered = this.coveredIn(container || document.body, r);
    ann.targets = covered.map((el, i) => describe(el, { style: i < 3 }));
    for (const k of ['overlaps', 'common', 'contained']) delete ann[k];
    const meaningful = covered.filter(isMeaningful);
    if (meaningful.length >= 2) return;
    const ov = overlapsIn(container || document.body, r, { skip: (n) => n === this.host || n.localName === 'hitmark-overlay' });
    if (!ov) return;
    // Parts of an element that is itself fully inside the box are not partial overlaps.
    const outside = ov.items.filter((_, i) => !ov.itemEls[i].every((el) => meaningful.some((c) => c === el || c.contains(el))));
    if (!outside.length) return;
    const extra = ov.els.filter((el) => !covered.some((c) => c === el || c.contains(el) || el.contains(c)));
    ann.overlaps = outside;
    ann.common = describe(ov.common);
    ann.contained = meaningful.length;
    ann.targets = [...meaningful, ...extra].slice(0, 12).map((el, i) => describe(el, { style: i < 3 }));
  }

  // The smallest element containing the rectangle (null = body).
  areaContainer(r) {
    let container = this.elementAt(r.left + r.w / 2, r.top + r.h / 2);
    while (container && container !== document.body) {
      const b = container.getBoundingClientRect();
      if (b.left <= r.left && b.top <= r.top && b.right >= r.left + r.w && b.bottom >= r.top + r.h) break;
      container = container.parentElement;
    }
    return container && container !== document.body ? container : null;
  }

  // The top-most elements fully inside the rectangle.
  coveredIn(container, r) {
    const inside = (b) => b.left >= r.left - 1 && b.top >= r.top - 1 && b.right <= r.left + r.w + 1 && b.bottom <= r.top + r.h + 1;
    const kept = new Set();
    const all = container.querySelectorAll('*');
    for (let i = 0; i < all.length && i < 4000; i++) {
      const el = all[i];
      if (el === this.host || el.closest('hitmark-overlay')) continue;
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height || !inside(b)) continue;
      let p = el.parentElement;
      let nested = false;
      while (p && p !== container) {
        if (kept.has(p)) {
          nested = true;
          break;
        }
        p = p.parentElement;
      }
      if (!nested) kept.add(el);
      if (kept.size >= 8) break;
    }
    return [...kept];
  }

  elementsOf(ann) {
    if (!ON_ELEMENT(ann)) return ann.targets.length ? [this.anchorOf(ann)].filter(Boolean) : [];
    if (!ann._els || ann._els.some((e) => !e.isConnected)) ann._els = ann.targets.map((t) => resolve(t.selector)).filter(Boolean);
    return ann._els;
  }

  anchorOf(ann) {
    if (!ann.anchor) return null;
    if (!ann._anchor || !ann._anchor.isConnected) ann._anchor = resolve(ann.anchor.selector);
    return ann._anchor;
  }

  // Current viewport geometry of an annotation: {x, y, w, h}.
  geom(ann) {
    if (ann.kind === 'text') {
      const r = this.editRect(ann);
      if (r) return r;
    }
    if (ON_ELEMENT(ann)) {
      const el = this.elementsOf(ann)[0];
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return null;
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    const a = this.anchorOf(ann);
    let x;
    let y;
    if (a) {
      const r = a.getBoundingClientRect();
      x = r.left + ann.anchor.dx;
      y = r.top + ann.anchor.dy;
    } else {
      const p = ann.point || ann.area;
      x = p.x - scrollX;
      y = p.y - scrollY;
    }
    if (ann.kind !== 'area') return { x, y, w: 0, h: 0 };
    const g = { x, y, w: ann.area.w, h: ann.area.h };
    const d = this.drag;
    if (d?.ann !== ann || !d.moved) return g;
    // Keep the grab under the pointer even if the page or anchor scrolls beneath it.
    return this.adjustArea(g, d.side, d.dx + (d.origin.x - x), d.dy + (d.origin.y - y));
  }

  // ================================================================ Keyboard
  focusArea(ann) {
    if (ann.id === this.selectedArea) this.pins.querySelector(`.pin[data-id="${ann.id}"]`)?.focus({ preventScroll: true });
  }

  adjustFocusedArea(e, id) {
    if (this.active || this.drag || this.pinDown || this.peek || this.ui.marksHidden) return;
    const ann = this.batch.annotations.find(a => a.id === id);
    if (!this.movable(ann) || ann.detached || ann.kind !== 'area') return;
    const step = e.shiftKey ? 10 : 1;
    const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
    const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    e.stopPropagation();
    this.selectedArea = id;
    const g = this.adjustArea(this.geom(ann), e.altKey ? (dx ? 'e' : 's') : null, dx, dy);
    this.moveAnn(ann, g.x, g.y, g);
  }

  onKey(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (!this.loaded || this.archiving || this.guest?.isIdle() || this.guest?.isDialogOpen()) return;
    if (this.cancelDelete) {
      // Only the dialog owns the keyboard, including while Edit text mode is on.
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        this.escape();
      }
      return;
    }
    if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyD') {
      e.preventDefault();
      e.stopPropagation();
      this.setHiddenAll(!this.ui.hidden);
      return;
    }
    if (this.ui.hidden) return; // hidden: every other key belongs to the page
    const path = e.composedPath();
    if (e.key === ' ' || e.key === 'Enter') {
      if (e.repeat && path.includes(this.toast)) return e.preventDefault();
      if (path.includes(this.host) && (path[0] === this.lResolve || path[0]?.matches?.('[data-fx="resolve"]'))) {
        if (e.repeat || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) e.preventDefault();
        if (!e.metaKey && !e.ctrlKey) return;
      }
    }
    if (path.includes(this.toolbar) && (e.key.startsWith('Arrow') || (e.key === 'Enter' && !e.metaKey && !e.ctrlKey))) return;
    if (this.editing) return this.onEditKey(e);
    if (e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === 'KeyD') {
      e.preventDefault();
      this.setCollapsed(!this.ui.collapsed);
      return;
    }
    if (this.ui.collapsed) return;
    if ((this.pinDown || this.drag?.ann) && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return this.cancelMove(true);
    }
    if (isEditableEvent(e)) return; // text fields own their keys (native undo included)
    if (this.mode === 'point' && !e.metaKey && !e.ctrlKey && e.key.startsWith('Arrow') && path.includes(this.pins)) {
      return this.adjustFocusedArea(e, this.focusPin);
    }
    const stop = () => (e.preventDefault(), e.stopPropagation());
    const ur = isUndoKey(e);
    if (ur) {
      // Only from the page body or our own chrome: a focused page control keeps its own behaviour.
      const f = document.activeElement;
      if (f && f !== document.body && f !== document.documentElement && f !== this.host) return;
      stop();
      if (ur === 'undo') this.undo();
      else this.redo();
      return;
    }
    const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    const blocked = this.active || this.panel === 'menu';
    if (blocked && mod && e.key === 'Enter' && path.includes(this.host)) return void stop();
    if (!blocked && mod && !e.shiftKey && !e.altKey && !e.repeat && !path.includes(this.pop)) {
      if (e.key === 'Enter') return void (stop(), this.primaryAction());
      if (isMac && e.code === 'KeyE' && !this.guest) return void (stop(), this.runTarget(this.targets.get('zip')));
    }
    if (e.key === 'Escape') {
      if (this.escape()) stop();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (path.includes(this.menu)) return;
    if (this.mode === 'text' && e.key === 'Enter' && this.editSelection()) return void stop();
    if (this.mode === 'text' && this.navigatePick(e)) return;
    if (path.includes(this.pop)) return;
    if (e.key === '.') return void (stop(), e.repeat || this.setPeek(true));
    const k = e.code;
    if (blocked && (k === 'KeyE' || (k === 'KeyC' && e.shiftKey))) return;
    if (k === 'KeyC' && e.shiftKey && !e.repeat) (stop(), this.primaryAction());
    else if (e.shiftKey) return;
    else if (k === 'KeyC' || k === 'KeyP') (stop(), this.toggleMode('point'));
    else if (k === 'KeyT') (stop(), this.toggleMode('text'));
    else if (k === 'KeyL') (stop(), this.togglePanel('list', 'batch'));
    else if (k === 'KeyH') (stop(), this.setMarksHidden(!this.ui.marksHidden));
    else if (k === 'KeyE' && !e.repeat && !this.guest) (stop(), this.runTarget(this.targets.get('zip')));
  }

  navigatePick(e) {
    const k = e.key;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(k)) return false;
    let el = this.hoverEl;
    if (k === 'Enter') {
      if (!el) return false;
      this.startEditEl(el);
    } else if (!el) el = document.querySelector('main') || document.body.firstElementChild;
    else if (k === 'ArrowUp') el = el.parentElement && el.parentElement !== document.documentElement ? el.parentElement : el;
    else if (k === 'ArrowDown') el = el.firstElementChild || el;
    else if (k === 'ArrowLeft') el = el.previousElementSibling || el;
    else if (k === 'ArrowRight') el = el.nextElementSibling || el;
    if (k !== 'Enter' && el) {
      this.hoverEl = el;
      el.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      this.announce(shortLabel(el));
      this.schedule();
    }
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  escape() {
    if (this.cancelDelete) return this.cancelDelete(), true;
    if (this.panel) return this.togglePanel(null), true;
    if (this.active) return this.closeActive(false), true;
    if (this.mode) return this.setMode(null), true;
    return false;
  }

  onOutside(e) {
    if (this.ui.hidden) return;
    const path = e.composedPath();
    if (path.includes(this.host)) {
      if (this.panel === 'menu' && !path.includes(this.menu) && !path.includes(this.more)) this.togglePanel(null);
      if (this.panel === 'overflow' && !path.includes(this.omenu) && !path.includes(this.btn.overflow)) this.togglePanel(null);
      return;
    }
    if (this.panel) this.togglePanel(null);
    if (this.active && !this.mode) this.closeActive(true); // clicking the page keeps the note: the safer guess
  }

  setCollapsed(c, { from } = {}) {
    if (c === !!this.ui.collapsed) return;
    this.ui.collapsed = c;
    this.store.saveUI(this.ui);
    if (c) {
      this.closeActive(true, true);
      this.togglePanel(null);
      this.setMode(null);
      this.hideTip();
    }
    this.applyCollapsed(c);
    this.placeToolbar();
    this.schedule();
    (c || from === this.dot ? this.dot : this.btn.point).focus({ preventScroll: true });
  }

  // ================================================================ Visibility
  // ⌥⇧D: hide everything (persisted per origin; while hidden only ⌥⇧D is ours).
  setHiddenAll(v) {
    if (v === !!this.ui.hidden) return;
    if (v) {
      if (this.editing) this.commitEdit();
      this.closeActive(true, true);
      this.togglePanel(null);
      this.setMode(null);
      this.hideTip();
      this.hideToast?.();
      this.setPeek(false);
      if (this.shadow.activeElement) this.shadow.activeElement.blur();
    }
    this.ui.hidden = v;
    this.store.saveUI(this.ui);
    this.applyVisibility();
    this.placeToolbar();
    this.schedule();
  }

  // H / eye button: hide the annotations drawn on the page (pins, areas, edit markers), keep the toolbar.
  setMarksHidden(v) {
    if (v === !!this.ui.marksHidden) return;
    if (v) this.cancelMove();
    this.ui.marksHidden = v;
    this.store.saveUI(this.ui);
    if (v && this.hoverArea) this.setHoverArea(null);
    this.applyVisibility();
    this.announce(v ? 'Annotations hidden' : 'Annotations shown');
  }

  // Hold '.': a temporary hide, back on release.
  setPeek(v) {
    if (!!this.peek === v) return;
    if (v) this.cancelMove();
    this.peek = v;
    if (v) this.setHoverArea(null);
    this.root.toggleAttribute('data-peek', v);
  }

  applyVisibility() {
    const hide = !!this.ui.marksHidden;
    this.root.toggleAttribute('data-hidden-all', !!this.ui.hidden);
    this.root.toggleAttribute('data-marks-hidden', hide);
    this.ind.toggleAttribute('data-muted', hide);
    const label = hide ? 'Show annotations' : 'Hide annotations';
    this.btn.eye.setAttribute('aria-label', label);
    this.btn.eye.setAttribute('aria-pressed', String(hide));
    this.btn.eye.dataset.tip = label;
  }

  applyCollapsed(c, instant) {
    this.toolbar.toggleAttribute('data-collapsed', c);
    this.root?.toggleAttribute('data-collapsed', c);
    this.tools.inert = c;
    this.dot.setAttribute('aria-expanded', String(!c));
    this.dot.setAttribute('aria-label', `${c ? 'Open' : 'Collapse'} hitmark · drag or Shift+arrow keys to move`);
    this.dot.dataset.tip = this.dotTip();
    if (instant) this.instant();
  }

  // Counts roll vertically with a blur: the old value leaves upward, the new one rises from below
  // (reversed when the count goes down). The badge width follows.
  setCount(el, n) {
    const next = n ? String(n) : '';
    const prev = el.dataset.n || '';
    if (prev === next) return;
    el.dataset.n = next;
    if (!next) return el.replaceChildren();
    const num = h('span', { class: 'digit' }, next);
    const old = el.querySelector('.digit:not([data-out])');
    const visible = el.isConnected && el.offsetParent !== null && getComputedStyle(el).visibility === 'visible';
    if (!prev || !old || !visible || prefersReducedMotion()) return el.replaceChildren(num);
    const w0 = el.offsetWidth;
    el.querySelectorAll('.digit[data-out]').forEach((x) => x.remove());
    el.style.setProperty('--dir', n > Number(prev) ? '1' : '-1');
    old.removeAttribute('data-in');
    old.setAttribute('data-out', '');
    num.setAttribute('data-in', '');
    num.addEventListener('animationend', () => num.removeAttribute('data-in'), { once: true });
    el.append(num);
    const w1 = el.offsetWidth;
    if (w0 !== w1) el.animate([{ width: `${w0}px` }, { width: `${w1}px` }], { duration: 220, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
    old.addEventListener('animationend', () => old.remove(), { once: true });
  }

  // ================================================================ Batch & annotations
  creationDraft() {
    const b = this.batch;
    return !b.annotations.length && this.history.some(h => h.id === roundId(b))
      ? newDraft(b.round + 1) : b;
  }

  addNote(ann) {
    this.batch = this.creationDraft();
    ann.number = this.batch.nextNumber++;
    this.batch.annotations.push(ann);
  }

  changed(ann) {
    if (ann.draft && (ann.note.trim() || ann.attachments.length)) {
      delete ann.draft;
      ann.fp = this.fingerprint(ann);
      this.addNote(ann);
      this.record(`Add note ${ann.number}`, [{ id: ann.id, index: this.batch.annotations.length - 1, state: null }]);
    }
    this.persist();
    this.schedule();
  }

  persist(save = true) {
    if (save) {
      this.clearAfter(this.saveT);
      this.saveT = this.after(() => this.flush(), 150);
    }
    const n = this.batch.annotations.length;
    this.setCount(this.listBadge, n);
    this.setCount(this.dotBadge, n);
    this.setCount(this.moreBadge, n);
    this.toolbar.toggleAttribute('data-has-open', n > 0);
    this.flagFixed();
    this.updateFixPrompt();
    this.updateBatchActions(n);
    this.dot.dataset.tip = this.dotTip();
    if (this.panel === 'list') {
      const hadHistoryRows = this.list.hasAttribute('data-history');
      this.renderList();
      if (this.tab === 'batch' || hadHistoryRows !== this.list.hasAttribute('data-history')) this.placeNear(this.list);
    }
  }

  retryRefresh() {
    // Finishing a copy, edit or move can start a save in the same turn.
    if (this.refreshPending) queueMicrotask(() => this.refreshNotes());
  }

  async refreshNotes() {
    // The store checks again after reading IndexedDB. Defer at either guard.
    const clean = () => {
      if (this.loaded && !this.destroyed && !this.saving && !this.saveFailed && !this.saveT &&
          !this.archiving && !this.active && !this.editing && !this.moving && !this.drag?.ann && !this.busy) return true;
      this.refreshPending = true;
      return false;
    };
    if (!clean()) return;
    this.refreshPending = false;
    try {
      const latest = await this.store.refresh(clean);
      if (latest) this.adoptNotes(latest);
    } catch (e) {
      console.warn('[hitmark] refresh failed', e);
    }
  }

  adoptNotes({ draft, history, mine, renumbered = [] }) {
    // Typing can continue while a debounced save is in flight.
    if (mine && this.saveT) {
      const newer = mergeDrafts(mine, this.snapshot(), draft);
      draft = newer.draft;
      renumbered = [...renumbered, ...newer.renumbered];
    }
    const live = new Map(this.batch.annotations.map(a => [a.id, a]));
    const changed = new Set(live.keys());
    draft.annotations = draft.annotations.map(a => {
      const old = live.get(a.id);
      if (!old) {
        changed.add(a.id);
        return a;
      }
      if (JSON.stringify({ ...cloneAnn(old), number: a.number }) !== JSON.stringify(a)) return a;
      changed.delete(a.id);
      old.number = a.number;
      return old;
    });
    for (const id of changed) if (live.has(id)) this.unapplyEdit(live.get(id));
    // A stale inverse must never replace somebody else's history or edited note.
    for (const entry of [...this.undoStack, ...this.redoStack]) {
      const historyId = entry.change?.id;
      const snapshotChanged = historyId && JSON.stringify(this.history.find(b => b.id === historyId)) !==
        JSON.stringify(history.find(b => b.id === historyId));
      if (snapshotChanged || entry.boundary || entry.meta || entry.items.some(it => changed.has(it.id))) entry.stale = true;
      for (const item of entry.items) {
        const move = renumbered.find(r => r.id === item.id);
        if (move && item.state) item.state.number = move.to;
      }
    }
    this.batch = draft;
    this.history = history;
    if (this.active) {
      const { ann } = this.active;
      if (changed.has(ann.id)) {
        this.pop.removeAttribute('data-open');
        this.active = null;
      } else {
        if (this.active.before) {
          this.active.before.index = draft.annotations.indexOf(ann);
          this.active.before.state.number = ann.number;
        }
        this.popNum.textContent = String(ann.number ?? this.creationDraft().nextNumber);
        this.popDelete.setAttribute('aria-label', 'Delete note ' + this.popNum.textContent);
      }
    }
    this.applyEdits();
    this.persist(false);
    // A confirmation must never apply to a different set of notes after a merge.
    this.cancelDelete?.();
    this.layout();
    if (renumbered.length) this.showToast({
      msg: 'Notes changed in another tab — merged',
      detail: renumbered.map(r => `Your note #${r.from} is now #${r.to}`).join('. '),
    });
  }

  flush() {
    this.clearAfter(this.saveT);
    this.saveT = 0;
    if (!this.loaded || this.destroyed || this.archiving) return this.lastSave;
    const save = this.store.saveDraft(this.batch).then(result => {
      this.saveFailed = false;
      if (result?.draft && !this.destroyed && this.saving === save) this.adoptNotes(result);
    }).catch(e => {
      this.saveFailed = true;
      console.warn('[hitmark] save failed', e);
      if (!this.destroyed) this.showToast({ msg: 'Could not save notes — your changes are still open', error: true });
    }).finally(() => {
      if (this.saving === save) this.saving = null;
      this.retryRefresh();
    });
    this.saving = this.lastSave = save;
    return save;
  }

  confirmDelete(trigger, ann, rowIndex) {
    if (this.cancelDelete || this.archiving || ann?.draft) return;
    const surface = trigger.closest('.panel, .pop');
    const count = this.batch.annotations.length;
    const files = ann ? attIds(ann).length : allAtts(this.batch).length;
    const withFiles = files ? ' and ' + plural(files, 'file') : '';
    const title = ann ? `Delete note ${ann.number}?` : `Delete ${plural(count, 'open note')}${withFiles}?`;
    const detail = ann ? `This removes the note${withFiles} from this batch.` : 'This removes all open notes from this batch.';
    const cancel = h('button', { type: 'button', class: 'btn ghost', autofocus: true }, 'Cancel');
    const remove = h('button', { type: 'button', class: 'btn danger' }, ann ? 'Delete note' : 'Delete ' + plural(count, 'note'));
    const dialog = h('dialog', {
      class: 'surface delete-confirm', role: 'alertdialog', 'aria-modal': 'true',
      'aria-labelledby': 'hm-delete-title', 'aria-describedby': 'hm-delete-detail',
    },
      h('b', { id: 'hm-delete-title' }, title),
      h('p', { id: 'hm-delete-detail' }, detail + ' You can undo right away.'),
      h('div', { class: 'actions' }, cancel, remove),
    );

    const dismiss = () => {
      this.cancelDelete = null;
      dialog.close();
      dialog.remove();
      // A target change can rebuild and reorder the rows while the dialog is open.
      if (rowIndex == null) trigger.focus({ preventScroll: true });
      else {
        const row = [...this.lBody.querySelectorAll('.item')].find(el => el.dataset.id === ann.id);
        (row || this.tabBatch).focus();
      }
    };
    this.cancelDelete = dismiss;
    cancel.addEventListener('click', dismiss);
    dialog.addEventListener('cancel', dismiss);
    // Native modal backdrops receive the outside click instead of the page or panel.
    dialog.addEventListener('click', (e) => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismiss();
    });
    remove.addEventListener('click', () => {
      dismiss();
      if (!ann) return this.clearBatch();
      this.deleteAnn(ann);
      if (rowIndex == null) return this.focusNotes();
      const rows = this.lBody.querySelectorAll('.item');
      (rows[Math.min(rowIndex, rows.length - 1)] || this.tabBatch).focus();
    });
    // The top layer inherits the surface's --x and --y as it moves.
    dialog.style.width = surface.offsetWidth - 16 + 'px';
    dialog.style.setProperty('--anchor-height', surface.offsetHeight + 'px');
    surface.append(dialog);
    dialog.showModal();
  }

  deleteAnn(ann) {
    if (this.active?.ann === ann) this.closeActive(false, true);
    const wasDraft = ann.draft;
    const ids = attIds(ann);
    if (wasDraft) return void this.store.deleteBlobs(ids);
    if (!this.batch.annotations.includes(ann)) return;
    const entry = this.record(`Delete note ${ann.number}`, [this.stateOf(ann)]);
    this.batch.annotations = this.batch.annotations.filter((a) => a !== ann);
    this.persist();
    this.flush();
    this.schedule();
    this.unapplyEdit(ann);
    this.releaseBlobs(ids);
    this.showToast({ msg: 'Note deleted', undo: () => this.undoEntry(entry) });
  }

  clearBatch() {
    const b = this.batch;
    if (!b.annotations.length) return this.showToast({ msg: 'Nothing to clear' });
    this.closeActive(true, true);
    const entry = this.record('Clear open notes', b.annotations.map((a) => this.stateOf(a)), { meta: true });
    const ids = blobIds(b);
    const n = b.annotations.length;
    this.togglePanel(null);
    if (this.editing) this.cancelEdit();
    for (const a of b.annotations) this.unapplyEdit(a);
    this.batch = { ...newDraft(b.round), nextNumber: b.nextNumber };
    this.persist();
    this.flush();
    this.schedule();
    this.releaseBlobs(ids);
    this.showToast({ msg: `Cleared ${plural(n, 'note')}`, undo: () => this.undoEntry(entry) });
  }

  snapshot() {
    return JSON.parse(JSON.stringify(this.batch, (k, v) => (k.startsWith('_') || k === 'draft' ? undefined : v)));
  }

  // ================================================================ Undo / redo
  // An entry lists the annotations an action touched as they were before it: { id, index, state }
  // (state null = the note did not exist). Undo swaps those states back in and keeps the current
  // ones for redo, so other notes (and later copies) are left alone.
  stateOf(ann) {
    return { id: ann.id, index: this.batch.annotations.indexOf(ann), state: cloneAnn(ann) };
  }

  roundMeta() {
    return Object.fromEntries(ROUND_META.map((k) => [k, this.batch[k] === undefined ? null : JSON.parse(JSON.stringify(this.batch[k]))]));
  }

  record(label, items, { meta } = {}) {
    const entry = { label, items, round: this.batch.round, meta: meta ? this.roundMeta() : null };
    this.undoStack.push(entry);
    if (this.undoStack.length > UNDO_CAP) this.undoStack.shift();
    this.redoStack = [];
    this.gcBlobs();
    return entry;
  }

  // Construct the inverse without changing live notes or the page before IDB commits.
  async applyStates(entry) {
    if (entry.stale) {
      this.showToast({ msg: 'Notes changed in another tab — this action can no longer be undone' });
      return;
    }
    if (entry.round !== this.batch.round || (entry.boundary && entry.boundary.round < entry.round &&
        (this.batch.annotations.length || this.batch.nextNumber !== 1 || this.batch.copiedAt))) {
      this.showToast({ msg: 'Can’t undo — notes changed since', detail: 'Your newer work was kept. Restore from History instead.' });
      return;
    }
    const anns = this.batch.annotations;
    const inverse = {
      label: entry.label, round: entry.boundary?.round ?? entry.round,
      items: entry.items.map((it) => {
        const cur = anns.find((a) => a.id === it.id);
        return cur ? { id: it.id, index: anns.indexOf(cur), state: cloneAnn(cur) } : { id: it.id, index: it.index, state: null };
      }),
      meta: entry.meta ? this.roundMeta() : null,
    };
    const ids = new Set(entry.items.map((it) => it.id));
    const next = anns.filter((a) => !ids.has(a.id));
    for (const it of entry.items.filter((x) => x.state).sort((a, b) => a.index - b.index)) {
      const a = JSON.parse(JSON.stringify(it.state));
      next.splice(clamp(it.index, 0, next.length), 0, a);
      a.fp ||= this.fingerprint(a);
    }
    const draft = { ...(entry.boundary || this.batch), annotations: next };
    if (entry.boundary) inverse.boundary = this.draftFields();
    if (entry.meta) for (const k of ROUND_META) entry.meta[k] == null ? delete draft[k] : (draft[k] = entry.meta[k]);
    const change = entry.change || { id: roundId(this.batch) };
    if (entry.change) inverse.change = this.inverseChange(change);
    if (!await this.commit(draft, change, 'Could not update notes')) return;
    for (const a of anns) if (ids.has(a.id)) {
      this.unapplyEdit(a);
      if (change.batch) this.fadeNote(a.id);
    }
    this.batch = draft;
    this.applyEdits();
    this.persist(false);
    this.layout();
    return inverse;
  }

  // Leave a text edit, and the popover when its note is about to be swapped. Closing may itself
  // record a step (an edited note); that step is then the one undone.
  settleForHistory(entry) {
    this.cancelMove();
    if (this.editing) this.cancelEdit();
    if (entry && this.active && entry.items.some((it) => it.id === this.active.ann.id)) this.closeActive(true, true);
  }

  undo() { return this.swapHistory(this.undoStack, this.redoStack, 'Undid', redoKeys); }
  redo() { return this.swapHistory(this.redoStack, this.undoStack, 'Redid', undoKeys); }

  async swapHistory(from, to, verb, shortcut) {
    if (this.archiving) return;
    this.settleForHistory(from.at(-1));
    const entry = from.at(-1);
    if (!entry) return this.showToast({ msg: 'Nothing to ' + (verb === 'Undid' ? 'undo' : 'redo') });
    const inverse = await this.applyStates(entry);
    if (!inverse) return;
    from.pop();
    to.push(inverse);
    this.showToast({ msg: `${verb}: ${entry.label}`, detail: `${shortcut} to ${verb === 'Undid' ? 'redo' : 'undo'}` });
    this.announce(`${verb}: ${entry.label}`);
  }

  // A toast's Undo button undoes its own action, and only while it is still the latest one.
  undoEntry(entry) {
    if (this.undoStack.at(-1) === entry) return this.undo();
    this.showToast({ msg: 'Can’t undo — notes changed since', detail: 'Your newer work was kept. Restore from History instead.' });
  }

  // Blobs leave IndexedDB only when nothing can bring their note back: not the round, not History,
  // not an undo/redo entry (on pagehide the history is gone, so only the round and History count).
  releaseBlobs(ids) {
    for (const id of ids) this.orphans.add(id);
    this.gcBlobs();
  }

  gcBlobs(final = false) {
    if (!this.orphans.size) return;
    const keep = new Set([...blobIds(this.batch), ...this.history.flatMap(blobIds), ...attIds(this.active?.ann)]);
    if (!final) for (const e of [...this.undoStack, ...this.redoStack]) for (const it of e.items) for (const id of attIds(it.state)) keep.add(id);
    const free = [...this.orphans].filter((id) => !keep.has(id));
    for (const id of free) this.orphans.delete(id);
    if (free.length) this.store.deleteBlobs(free);
  }

  // ================================================================ Fingerprints and resolution
  // The element an annotation is anchored to (point target, area container, picked element).
  targetEl(ann) {
    if (ON_ELEMENT(ann)) return this.elementsOf(ann)[0] || null;
    return this.anchorOf(ann) || (ann.kind === 'area' && ann.targets[0] ? resolve(ann.targets[0].selector) : null);
  }

  // Anchor fingerprint: selector + visible text + size. Position is left out on purpose:
  // sticky headers and scroll-linked layouts move without the code changing.
  fingerprint(ann) {
    const el = this.targetEl(ann);
    const sel = ann.anchor?.selector || ann.targets[0]?.selector;
    if (!el || !sel) return sel ? { sel, missing: true } : null;
    // Areas: the container only anchors (present / detached); what changed is judged by the
    // covered elements, so an edit elsewhere in the same card does not flag the area.
    if (ann.kind === 'area') return { sel, text: this.areaText(ann), w: null, h: null, vw: innerWidth };
    const r = el.getBoundingClientRect();
    return { sel, text: isContainer(el) ? null : visibleText(el, 80), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth };
  }

  areaText(ann) {
    return ann.targets.map((t) => {
      const el = resolve(t.selector);
      return el ? visibleText(el, 80) : '∅';
    }).join(' | ');
  }

  // Selector-only snapshots need their first live description and fingerprint together.
  restoreElementTarget(a, el) {
    delete a._els;
    a.targets[0] = describe(el, { style: true });
    a.fp = this.fingerprint(a);
  }

  // Never clears anything: flags `changed` (sticky until the note is opened or resolved) and
  // `detached` (target gone; the note moves to the list's Detached section until it comes back).
  checkTargets() {
    if (!this.batch || this.settling || this.archiving) return;
    let dirty = false;
    for (const a of this.batch.annotations) {
      if (!a.fp || !this.isHere(a)) continue;
      if (a.fp.missing && !a.anchor && !needsElementDescription(a)) continue;
      if (a.kind === 'text' && this.editing) continue;
      const el = resolve(a.fp.sel);
      const detached = !el;
      if (el && a.fp.missing) {
        if (a.anchor) a.fp = this.fingerprint(a);
        else this.restoreElementTarget(a, el);
        dirty = true;
      }
      if (!!a.detached !== detached) {
        a.detached = detached || undefined;
        dirty = true;
      }
      if (a.kind === 'text') {
        // Live edits compare the edited node itself, not the element fingerprint.
        if (el && this.syncEdit(a)) dirty = true;
        continue;
      }
      if (!el || a.changed) continue;
      const r = el.getBoundingClientRect();
      const text = a.fp.text == null ? null : a.kind === 'area' ? this.areaText(a) : visibleText(el, 80);
      const sized = a.fp.w != null && a.fp.vw === innerWidth && (Math.abs(Math.round(r.width) - a.fp.w) > 1 || Math.abs(Math.round(r.height) - a.fp.h) > 1);
      if (text !== a.fp.text || sized) {
        a.changed = Date.now();
        dirty = true;
      }
    }
    if (dirty) {
      this.persist();
      this.schedule();
    }
  }

  draftFields() {
    const { annotations, ...fields } = this.snapshot();
    return fields;
  }

  inverseChange(change) {
    if (!change.batch && !change.remove) return change;
    const batch = this.history.find(b => b.id === change.id);
    return { id: change.id, batch, remove: !batch };
  }

  updateBatchActions(n = this.batch.annotations.length) {
    this.lClear.disabled = !n || !!this.archiving;
    if (!this.lResolve) return;
    this.lResolve.disabled = this.lClear.disabled;
    this.lResolve.setAttribute('aria-label', 'Resolve all ' + plural(n, 'note'));
  }

  async commit(draft, change, failure) {
    this.cancelDelete?.();
    if (this.saveT) this.flush();
    this.archiving = true;
    const focused = this.shadow.activeElement;
    this.updateBatchActions();
    this.host.inert = true;
    try {
      const saved = await this.store.commitDraft(draft, change);
      if (this.destroyed) return false;
      if (!saved) {
        this.showToast({ msg: 'Notes changed in another tab — refreshing notes', error: true });
        const latest = await this.store.saveDraft(this.batch, true);
        if (!this.destroyed) this.adoptNotes(latest);
        return false;
      }
      if (change.batch || change.remove) {
        this.history = this.history.filter(b => b.id !== change.id);
        if (change.batch) this.history.unshift(change.batch);
        this.history.sort((a, b) => (b.completedAt || b.copiedAt || 0) - (a.completedAt || a.copiedAt || 0));
      }
      return true;
    } catch {
      if (!this.destroyed) this.showToast({ msg: failure, error: true });
      return false;
    } finally {
      this.archiving = false;
      this.retryRefresh();
      this.updateBatchActions();
      this.host.inert = false;
      focused?.focus({ preventScroll: true });
    }
  }

  copySignature(note) { return copySignature(note); }

  async resolveAnn(ann, opts = {}) {
    if (!ann || ann.draft || this.archiving || !this.batch.annotations.includes(ann)) return 0;
    return this.archiveNotes([ann], { ...opts, single: true });
  }

  async resolveAll({ fromBatch = false } = {}) {
    if (this.archiving || !this.loaded || this.destroyed) return 0;
    this.endReview();
    this.closeActive(true, true);
    if (!this.batch.annotations.length) {
      this.showToast({ msg: 'No open notes' });
      return 0;
    }
    // The footer will be disabled after rollover. Keep focus on a stable, visible tab.
    if (fromBatch) this.tabBatch.focus({ preventScroll: true });
    else this.togglePanel(null);
    this.setMode(null);
    return this.archiveNotes(this.batch.annotations);
  }

  async resolveCopied(signatures) {
    if (!signatures.size || this.archiving || this.destroyed) return 0;
    const notes = this.batch.annotations.filter(a => signatures.get(a.id) === copySignature(a));
    return notes.length ? this.archiveNotes(notes, { copied: true }) : 0;
  }

  async archiveNotes(notes, { single, fixed, copied, input } = {}) {
    if (this.archiving || !notes.length || this.destroyed) return 0;
    const focus = this.shadow.activeElement;
    const row = focus?.closest('.irow');
    const moveFocus = row || focus?.closest('.pin') || this.pop.contains(focus);
    if (notes.includes(this.active?.ann)) {
      this.reviewing = true;
      this.closeActive(true, true);
      this.reviewing = false;
    }
    const b = this.batch;
    const selected = new Set(notes);
    notes = b.annotations.filter(a => selected.has(a));
    if (!notes.length) return 0;
    const states = notes.map(a => this.stateOf(a));
    const at = Date.now();
    const archived = appendResolved(this.snapshot(), this.history.find(h => h.id === roundId(b)),
      states.map(({ state }) => ({ ...state, route: state.route || this.route, resolved: at })));
    const remaining = b.annotations.filter(a => !selected.has(a));
    const rolled = !remaining.length;
    const next = rolled ? newDraft(b.round + 1) : { ...b, annotations: remaining };
    const change = { id: archived.id, batch: archived };
    const inverse = this.inverseChange(change);
    const boundary = rolled && this.draftFields();
    if (!await this.commit(next, change, 'Could not resolve note — it is still open')) return 0;

    const n = notes[0].number;
    const label = single ? 'note ' + n : plural(notes.length, fixed ? 'fixed note' : 'note');
    const entry = this.record('Resolve ' + label, states);
    Object.assign(entry, { change: inverse, boundary, round: next.round });
    for (const a of notes) {
      this.unapplyEdit(a);
      this.fadeNote(a.id);
    }
    this.batch = next;
    this.persist(false);
    this.layout();
    const kept = remaining.length;
    const msg = (copied ? 'Copied and resolved ' : 'Resolved ') + label;
    const detail = copied && kept ? `${plural(kept, 'note')} changed while copying and ${kept === 1 ? 'was' : 'were'} kept open`
      : 'Moved to History';
    this.showToast({ msg, detail, actions: [{ label: 'Undo', fn: () => this.undoEntry(entry) }] });
    this.announce((single ? `Note ${n} resolved` : msg) + (rolled ? '. All notes resolved' : ''));
    if (input === 'keyboard') this.toast.querySelector('.btn').focus({ preventScroll: true });
    else if (moveFocus || input) {
      const candidates = [...(row ? this.lBody.querySelectorAll('.item') : this.pins.querySelectorAll('.pin:not([data-hidden])'))];
      const neighbour = remaining.filter(a => a.number > n).sort((a, b) => a.number - b.number)
        .map(a => candidates.find(el => el.dataset.id === a.id)).find(Boolean);
      if (neighbour) neighbour.focus({ preventScroll: true });
      else this.focusNotes();
    }
    if (notes.some(a => this.review?.current === a.id)) this.reviewNext();
    return notes.length;
  }

  // Only decorative copies animate. Layout removes the interactive originals immediately.
  fadeNote(id) {
    if (this.hoverPin?.id === id) this.hoverPin = null;
    if (this.hoverArea === id) this.setHoverArea(null);
    if (prefersReducedMotion()) return;
    for (const layer of [this.pins, this.marks]) {
      const el = [...layer.children].find(node => node.dataset.id === id);
      if (!el || el.hasAttribute('data-hidden')) continue;
      const ghost = el.cloneNode(true);
      ghost.inert = true;
      ghost.dataset.exitId = id;
      ghost.removeAttribute('data-id');
      ghost.removeAttribute('data-mark');
      ghost.className = layer === this.pins ? 'exit-pin' : 'exit-area';
      ghost.style.pointerEvents = 'none';
      this.root.append(ghost);
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).onfinish = () => ghost.remove();
    }
  }

  // ================================================================ Clear fixed items
  // Copied notes whose target changed after a reload / HMR / DOM edit are flagged once:
  // 'fixed' (a text edit whose 'after' text is now on the page) or 'changed' (check it).
  // The flag outlives opening the popover; it clears on Resolve (kept for Undo), Not fixed, or a new copy.
  flagFixed() {
    for (const a of this.batch.annotations) {
      if (!a.copiedAt || !a.changed || a.fixed) continue;
      a.fixed = { level: a.kind === 'text' && a.edit?.landed ? 'fixed' : 'changed', at: a.changed };
    }
  }

  fixState() {
    const b = this.batch;
    const pending = b.annotations.filter((a) => a.fixed && this.isHere(a)); // other routes: flagged when visited
    if (pending.length) {
      const fixed = pending.filter((a) => a.fixed.level === 'fixed');
      return { kind: 'fixed', pending, fixed, changed: pending.length - fixed.length, sig: 'f:' + pending.map((a) => `${a.id}.${a.fixed.level}`).sort().join(',') };
    }
    return null;
  }

  updateFixPrompt() {
    if (!this.fixp) return;
    const st = this.fixState();
    const show = st && this.batch.fixDismissed !== st.sig && !this.panel;
    if (!show) {
      if (this.fixp.contains(this.shadow.activeElement)) this.focusNotes();
      this.fixp.removeAttribute('data-open');
      if (!st || this.batch.fixDismissed === st.sig) this.fixSig = null;
      return;
    }
    if (this.fixSig !== st.sig || !this.fixp.hasAttribute('data-open')) this.renderFixPrompt(st);
    this.fixSig = st.sig;
  }

  renderFixPrompt(st) {
    const focusedAction = this.fixp.contains(this.shadow.activeElement) ? this.shadow.activeElement.dataset.fx : null;
    const btn = (fx, label, { primary, aria, title } = {}) => {
      const b = h('button', { class: `btn${primary ? ' primary' : ''}`, type: 'button', 'data-fx': fx, 'aria-label': aria || null, title: title || null }, label);
      b.addEventListener('click', e => this.onFixAction(fx, e.detail === 0 ? 'keyboard' : 'pointer'));
      return b;
    };
    const close = h('button', { class: 'ib sm', type: 'button', 'aria-label': 'Dismiss', title: 'Dismiss until something else changes', 'data-fx': 'dismiss' }, icon('close'));
    close.addEventListener('click', () => this.onFixAction('dismiss'));
    const n = st.pending.length;
    const f = st.fixed.length;
    const title = f ? `${n} ${n === 1 ? 'note looks' : 'notes look'} fixed` : `${n} ${n === 1 ? 'note' : 'notes'} changed`;
    const sub = [f && `${f} fixed`, st.changed && `${st.changed} changed`].filter(Boolean).join(' · ') + (f ? '' : ', check it');
    const actions = [btn('review', 'Review')];
    if (f) actions.push(btn('resolve', 'Resolve all', { primary: true, aria: `Resolve all ${plural(f, 'fixed note')}${st.changed ? `; ${st.changed} changed stays for review` : ''}` }));
    this.fixp.dataset.kind = st.kind;
    this.fixp.replaceChildren(
      h('span', { class: 'fx-ic', 'aria-hidden': 'true' }, icon('check')),
      h('span', { class: 'fx-tx' }, h('b', null, title), h('span', null, sub)),
      ...actions,
      close,
    );
    const opening = !this.fixp.hasAttribute('data-open');
    this.placeFixPrompt();
    if (opening) {
      // Position first with the entry offset in place, then open: it rises from the toolbar, never travels.
      this.fixp.style.transition = 'none';
      getComputedStyle(this.fixp).opacity;
      this.fixp.style.transition = '';
      this.fixp.setAttribute('data-open', '');
      this.announce(`${title}. ${sub}. Review from the prompt above the toolbar.`);
    }
    if (focusedAction) this.fixp.querySelector(`[data-fx="${focusedAction}"]`)?.focus({ preventScroll: true });
  }

  placeFixPrompt() {
    if (!this.tb) return;
    const pw = this.fixp.offsetWidth;
    const ph = this.fixp.offsetHeight;
    const { x, y, w, h: th, corner } = this.tb;
    const px = corner[1] === 'r' ? x + w - pw : x;
    const below = corner[0] === 't';
    const py = below ? y + th + 8 : y - ph - 8;
    this.setXY(this.fixp, clamp(px, 8, innerWidth - pw - 8), clamp(py, 8, innerHeight - ph - 8));
    this.fixp.style.setProperty('--dy', below ? '-6px' : '6px');
  }

  onFixAction(fx, input) {
    const st = this.fixState();
    if (fx === 'dismiss') {
      this.endReview();
      if (st) this.batch.fixDismissed = st.sig;
      this.persist();
      this.flush();
      return;
    }
    if (!st || st.kind !== 'fixed') return;
    if (fx === 'review') return this.startReview(st.pending);
    if (fx === 'resolve') {
      return this.archiveNotes(st.fixed, { fixed: true, input });
    }
  }

  // Review: step through the flagged notes by number; each opens at its pin with Resolve / Not fixed.
  startReview(pending) {
    this.review = { ids: pending.slice().sort((a, b) => a.number - b.number).map(a => a.id), current: null };
    this.reviewNext();
  }

  reviewNext() {
    const rv = this.review;
    if (!rv) return;
    const live = (a) => a && a.fixed && !a.detached && a.id !== rv.current;
    const anns = rv.ids.map((id) => this.batch.annotations.find((a) => a.id === id));
    const at = rv.ids.indexOf(rv.current);
    const next = anns.find((a, i) => i > at && live(a)) || anns.find(live);
    if (!next) return this.endReview();
    rv.current = next.id;
    this.togglePanel(null);
    const g = this.geom(next);
    const el = ON_ELEMENT(next) ? this.elementsOf(next)[0] : null;
    const smooth = !prefersReducedMotion();
    const offscreen = !g || g.y < 0 || g.y + g.h > innerHeight;
    if (offscreen && el) el.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    else if (offscreen) scrollTo({ top: (next.point || next.area).y - innerHeight / 3, behavior: smooth ? 'smooth' : 'auto' });
    const openIt = () => {
      if (this.review?.current !== next.id || !this.batch.annotations.includes(next)) return;
      this.reviewing = true;
      this.openPop(next);
      this.reviewing = false;
    };
    if (offscreen && smooth) this.after(openIt, 300);
    else openIt();
  }

  endReview() {
    if (!this.review) return;
    const cur = this.review.current;
    this.review = null;
    if (this.active && this.active.ann.id === cur) this.closeActive(true, true);
  }

  renderReview(ann) {
    const rv = this.review;
    const on = !!rv && rv.current === ann.id && !!ann.fixed;
    this.popReview.style.display = on ? '' : 'none';
    // One Resolve button: it moves into the review bar while reviewing, back to the footer after.
    this.popResolve.classList.toggle('primary', on);
    if (on) this.popReview.append(this.popResolve);
    else this.popRevert.after(this.popResolve);
    if (!on) return;
    const k = rv.ids.indexOf(ann.id) + 1;
    this.popReview.dataset.level = ann.fixed.level;
    this.revLabel.textContent = `${ann.fixed.level === 'fixed' ? 'Fixed' : 'Changed, check it'} · ${k} of ${rv.ids.length}`;
  }

  // The user checked it and it isn't fixed: drop the flags, re-baseline, keep the note open.
  notFixed(ann) {
    delete ann.fixed;
    delete ann.changed;
    if (ann.edit) delete ann.edit.landed;
    ann.fp = this.fingerprint(ann);
    const reviewing = this.review?.current === ann.id;
    if (reviewing) {
      this.reviewing = true;
      this.closeActive(true, true);
      this.reviewing = false;
    }
    this.persist();
    this.flush();
    this.schedule();
    this.announce(`Note ${ann.number} kept open`);
    if (reviewing) this.reviewNext();
  }

  // ================================================================ Attachments
  async addFiles(ann, files, source) {
    let added = 0;
    const problems = [];
    for (const f of files) {
      if (this.destroyed) return;
      const name = f.name || 'file';
      if (this.guest && (!['image/png', 'image/jpeg'].includes(f.type) || f.size > 5 * 1024 * 1024)) {
        problems.push('Attach a PNG or JPEG up to 5 MiB.');
        continue;
      }
      if (f.size > MAX_FILE) {
        problems.push(`${name} is over 50 MB (${fmtSize(f.size)}) · not attached`);
        continue;
      }
      const att = { id: uid(), type: f.type || TYPE_BY_EXT[extOf(name)] || 'application/octet-stream', size: f.size, name, source };
      try {
        await f.slice(0, 1).arrayBuffer(); // folders and unreadable files fail here, not later in a copy
        await this.readDocument(att, f);
        await this.measure(att, f);
        if (this.destroyed) return;
        await this.store.putBlob(att.id, f);
        if (this.destroyed) {
          await this.store.deleteBlobs([att.id]);
          return;
        }
      } catch (e) {
        problems.push(`Could not read ${name} · not attached${e?.message ? ` (${e.message})` : ''}`);
        continue;
      }
      this.urls.set(att.id, URL.createObjectURL(f));
      ann.attachments.push(att);
      added++;
    }
    if (added) {
      this.changed(ann);
      if (this.active?.ann === ann) this.renderThumbs(ann);
      this.announce(`${plural(added, 'attachment')} added`);
    }
    if (problems.length) this.showToast({ msg: problems[0], detail: problems.slice(1).join(' · ') || null, error: true });
  }

  // Text files: the first TEXT_INLINE bytes go inline in the copy. PDFs: page count when it is cheap.
  async readDocument(att, file) {
    const ext = extOf(att.name);
    if (TEXT_EXT.test(ext) || /^text\//.test(att.type) || att.type === 'application/json') {
      let text = await file.slice(0, TEXT_INLINE).text();
      if (file.size > TEXT_INLINE) {
        const cut = text.lastIndexOf('\n');
        if (cut > TEXT_INLINE / 2) text = text.slice(0, cut);
        att.textTruncated = true;
        att.textBytes = new Blob([text]).size;
      }
      att.text = text.replace(/\uFFFD$/, '');
    } else if ((ext === 'pdf' || att.type === 'application/pdf') && file.size <= 20 * 1024 * 1024) {
      const raw = new TextDecoder('latin1').decode(await file.arrayBuffer());
      const pages = (raw.match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
      if (pages) att.pages = pages;
    }
  }

  async measure(att, blob) {
    try {
      if (att.type.startsWith('image/')) {
        const bmp = await createImageBitmap(blob);
        att.width = bmp.width;
        att.height = bmp.height;
        bmp.close?.();
      } else if (att.type.startsWith('video/')) {
        const v = document.createElement('video');
        v.preload = 'metadata';
        v.muted = true;
        const url = URL.createObjectURL(blob);
        v.src = url;
        await new Promise((r) => {
          const signal = this.lifetime.signal;
          const done = () => {
            this.clearAfter(timeout);
            signal.removeEventListener('abort', done);
            v.onloadedmetadata = v.onerror = null;
            r();
          };
          const timeout = this.after(done, 1500);
          if (signal.aborted) return done();
          v.onloadedmetadata = v.onerror = done;
          signal.addEventListener('abort', done, { once: true });
        });
        if (v.videoWidth) {
          att.width = v.videoWidth;
          att.height = v.videoHeight;
        }
        if (Number.isFinite(v.duration) && !att.duration) att.duration = Math.round(v.duration * 10) / 10;
        URL.revokeObjectURL(url);
      }
    } catch {
      /* dimensions are optional */
    }
  }

  async urlFor(att) {
    if (this.urls.has(att.id)) return this.urls.get(att.id);
    const blob = await this.store.getBlob(att.id);
    if (!blob || this.destroyed) return null;
    if (this.urls.has(att.id)) return this.urls.get(att.id);
    const u = URL.createObjectURL(blob);
    this.urls.set(att.id, u);
    return u;
  }

  thumb(att, { onRemove, onCopy, small } = {}) {
    const isVideo = att.type.startsWith('video/');
    const isImage = att.type.startsWith('image/');
    const doc = !isMedia(att);
    const media = doc ? null : isVideo ? h('video', { muted: true, preload: 'metadata', playsinline: true }) : h('img', { alt: '' });
    if (media) this.urlFor(att).then((u) => u && (media.src = u));
    const tools = h('span', { class: 'tools' });
    if (onCopy && isImage) {
      const b = h('button', { type: 'button', 'aria-label': 'Copy image', title: 'Copy image' }, icon('copy', 12));
      b.addEventListener('click', onCopy);
      tools.append(b);
    }
    if (onRemove) {
      const b = h('button', { type: 'button', 'aria-label': 'Remove attachment', title: 'Remove' }, icon('close', 12));
      b.addEventListener('click', onRemove);
      tools.append(b);
    }
    const label = isVideo ? (att.duration ? `${att.duration.toFixed(0)}s` : 'VID') : (att.type.split('/')[1] || 'IMG').toUpperCase().slice(0, 4);
    if (doc) {
      // Documents: a compact card (icon, name, extension · size) instead of a preview.
      const ext = (extOf(att.name) || extFor(att.type, att.name)).toUpperCase();
      const sub = `${ext} · ${fmtSize(att.size)}`;
      return h(
        'span',
        { class: 'thumb', 'data-file': '', title: `${att.name || 'file'} · ${att.type} · ${fmtSize(att.size)}${att.pages ? ` · ${plural(att.pages, 'page')}` : ''}` },
        icon('file'),
        h('span', { class: 'fmeta' }, h('span', { class: 'fname' }, att.name || 'file'), small ? null : h('span', { class: 'fsub' }, sub)),
        tools,
      );
    }
    return h('span', { class: 'thumb', title: `${att.type} ${att.width ? `${att.width}×${att.height}` : ''}`.trim() }, media, small ? null : h('span', { class: 'kind' }, label), tools);
  }

  renderThumbs(ann) {
    this.popThumbs.replaceChildren(
      ...ann.attachments.map((att) =>
        this.thumb(att, {
          onCopy: this.guest ? null : () => this.copyAttachment(att),
          onRemove: () => {
            ann.attachments = ann.attachments.filter((a) => a !== att);
            this.releaseBlobs([att.id]);
            this.renderThumbs(ann);
            this.changed(ann);
            this.placePop();
          },
        }),
      ),
    );
    this.placePop();
  }

  copyAttachment(att) {
    const p = this.clipboardWrite({ 'image/png': toPNG(this.store.getBlob(att.id)) });
    p.then(() => this.showToast({ msg: 'Copied image', ok: true })).catch((e) => this.showToast({ msg: `Could not copy image: ${e.message}`, error: true }));
  }

  // ================================================================ Edit text
  // The editable thing under a hovered element: an input/textarea, or the element's own text.
  editTarget(el) {
    if (!el || el === document.body || el.closest?.('hitmark-overlay')) return null;
    if (this.guest && el.closest('input, textarea, select, [contenteditable], [role="textbox"]')) return null;
    if (fieldAttr(el)) return el;
    return ownText(el) ? el : null;
  }

  caretAt(x, y) {
    const prev = this.catcher.style.display;
    this.catcher.style.display = 'none';
    let node = null;
    let offset = 0;
    try {
      if (document.caretPositionFromPoint) {
        const p = document.caretPositionFromPoint(x, y);
        if (p) (node = p.offsetNode), (offset = p.offset);
      } else if (document.caretRangeFromPoint) {
        const r = document.caretRangeFromPoint(x, y);
        if (r) (node = r.startContainer), (offset = r.startOffset);
      }
    } finally {
      this.catcher.style.display = prev;
    }
    return node && node.nodeType === 3 && node.getRootNode() === document ? { node, offset } : null;
  }

  // Click (or drag from (x, y) to `to`) in Edit text mode.
  startEditAt(x, y, to) {
    const el = this.elementAt(x, y);
    const target = this.editTarget(el);
    if (!target) return this.announce('No text here to edit. Point at a heading, label, link or field.');
    if (fieldAttr(target)) return this.beginFieldEdit(target);
    let node = null;
    let a = 0;
    const c = this.caretAt(x, y);
    if (c && c.node.parentElement === target && c.node.data.trim()) (node = c.node), (a = c.offset);
    else if ((node = textNodeAt(target, x, y))) a = offsetAt(node, x, y);
    if (!node) return;
    let b = a;
    if (to) {
      const c2 = this.caretAt(to.x, to.y);
      b = c2 && c2.node === node ? c2.offset : offsetAt(node, to.x, to.y);
    } else [a, b] = wordAt(node.data, a);
    this.beginTextEdit(node, Math.min(a, b), Math.max(a, b));
  }

  // Keyboard path: Enter on the element chosen with the arrow keys edits its first text (all selected).
  startEditEl(el) {
    const target = this.editTarget(el);
    if (!target) return this.announce(`${shortLabel(el)} has no text of its own. Use the arrow keys to move to one that does.`);
    if (fieldAttr(target)) return this.beginFieldEdit(target);
    const node = ownText(target);
    this.beginTextEdit(node, 0, node.data.length);
  }

  // Enter with a text selection on the page edits that selection (clamped to its first text node).
  editSelection() {
    const sel = document.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
    const r = sel.getRangeAt(0);
    const node = r.startContainer;
    if (node.nodeType !== 3 || !node.data.trim() || !this.editTarget(node.parentElement)) return false;
    const end = r.endContainer === node ? r.endOffset : node.data.length;
    this.beginTextEdit(node, r.startOffset, end);
    return true;
  }

  // Wrap the trimmed core of ONE text node in a plaintext-only editing host. Leading/trailing
  // whitespace stays outside, so the raw text (and the original node object) round-trips exactly.
  beginTextEdit(node, a, b) {
    if (this.editing) this.commitEdit();
    this.closeActive(true, true);
    const el = node.parentElement;
    const D = node.data;
    const lead = D.match(/^\s*/)[0];
    const trail = D.slice(lead.length).match(/\s*$/)[0];
    const core = D.slice(lead.length, D.length - trail.length);
    if (!core) return;
    const existing = this.textAnnFor(el, node, null);
    const desc = existing ? null : describe(el, { style: true });
    const source = existing ? null : this.sourceOf(el);
    const textIndex = directTexts(el).indexOf(node);
    const wrap = document.createElement('hitmark-edit');
    wrap.style.cssText = 'outline:none;cursor:text;white-space:inherit';
    wrap.contentEditable = 'plaintext-only';
    if (wrap.contentEditable !== 'plaintext-only') wrap.contentEditable = 'true';
    wrap.spellcheck = false;
    wrap.textContent = core;
    const leadN = lead ? document.createTextNode(lead) : null;
    const trailN = trail ? document.createTextNode(trail) : null;
    node.replaceWith(...[leadN, wrap, trailN].filter(Boolean));
    // While wrapped, el.textContent still equals the original element text.
    this.editing = { el, node, wrap, leadN, trailN, lead, trail, core, target: wrap, textIndex, desc, source, ann: existing, elBefore: el.textContent, multiline: multiline(el) };
    this.afterBegin();
    wrap.focus({ preventScroll: true });
    const t = wrap.firstChild;
    const s = clamp(a - lead.length, 0, core.length);
    const e = clamp(b - lead.length, 0, core.length);
    const sel = document.getSelection();
    sel.removeAllRanges();
    const r = document.createRange();
    r.setStart(t, s);
    r.setEnd(t, e);
    sel.addRange(r);
  }

  // Inputs: edit the value in place; a placeholder is edited as a temporary value, then written back.
  beginFieldEdit(field) {
    if (this.editing) this.commitEdit();
    this.closeActive(true, true);
    const attr = fieldAttr(field);
    const existing = this.textAnnFor(field, null, attr);
    const desc = existing ? null : describe(field, { style: true });
    const source = existing ? null : this.sourceOf(field);
    const origValue = field.value;
    const before = elementText(field, attr);
    if (attr === 'placeholder') field.value = before;
    this.editing = { el: field, field, attr, origValue, core: before, target: field, desc, source, ann: existing, elBefore: before, multiline: multiline(field) };
    this.afterBegin();
    field.focus({ preventScroll: true });
    field.select?.();
  }

  afterBegin() {
    this.root.setAttribute('data-editing', '');
    this.syncCatcher();
    this.hoverEl = null;
    this.announce('Editing. Enter saves, Escape cancels.');
    this.schedule();
  }

  onEditKey(e) {
    const ed = this.editing;
    if (e.isComposing) return;
    const own = e.composedPath().includes(ed.target);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      return this.cancelEdit();
    }
    if (e.key === 'Enter') {
      e.stopImmediatePropagation();
      if (e.shiftKey && !e.metaKey && !e.ctrlKey) {
        if (!ed.multiline) e.preventDefault();
        else if (!ed.field) (e.preventDefault(), document.execCommand('insertText', false, '\n'));
        return;
      }
      e.preventDefault();
      return this.commitEdit();
    }
    if (own) e.stopPropagation(); // the page's own shortcuts must not fire while typing here
  }

  fenceEdit(e) {
    const path = e.composedPath();
    if (this.swallow && !path.includes(this.host)) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.type === 'click') this.swallow = false;
      return;
    }
    const ed = this.editing;
    if (!ed) return;
    if (path.includes(ed.target)) {
      // Caret placement and selection only: no navigation, no click handlers on links/buttons.
      e.stopImmediatePropagation();
      if (e.type === 'click' || e.type === 'auxclick') e.preventDefault();
      return;
    }
    if (path.includes(ed.el)) {
      // Padding or a sibling child of the edited element: keep editing, keep focus, do nothing else.
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    if (e.type !== 'pointerdown') return;
    if (path.includes(this.host)) return void this.commitEdit();
    // Click outside: commit and swallow the rest of this gesture so the page does not act on it.
    e.preventDefault();
    e.stopImmediatePropagation();
    this.swallow = true;
    this.clearAfter(this.swallowT);
    this.swallowT = this.after(() => (this.swallow = false), 800);
    this.commitEdit();
  }

  // Put the page back together (one original text node) and return the edited raw text.
  endEditDom(ed, keep) {
    this.editing = null;
    this.retryRefresh();
    this.root.removeAttribute('data-editing');
    this.syncCatcher();
    if (ed.field) {
      const now = ed.field.value;
      if (ed.attr === 'placeholder') ed.field.value = ed.origValue;
      if (!keep) {
        if (ed.attr === 'value') ed.field.value = ed.origValue;
      } else if (ed.attr === 'placeholder') ed.field.setAttribute('placeholder', now);
      ed.field.blur();
      return now;
    }
    let core = ed.wrap.textContent;
    if (!ed.core.includes('\u00a0')) core = core.replace(/\u00a0/g, ' '); // contenteditable types nbsp for spaces
    const raw = ed.lead + (keep ? core : ed.core) + ed.trail;
    if (document.activeElement === ed.wrap) ed.wrap.blur();
    document.getSelection()?.removeAllRanges();
    ed.node.data = raw;
    if (ed.wrap.isConnected) ed.wrap.replaceWith(ed.node);
    ed.leadN?.remove();
    ed.trailN?.remove();
    return raw;
  }

  cancelEdit() {
    const ed = this.editing;
    if (!ed) return;
    this.endEditDom(ed, false);
    this.announce('Edit cancelled');
    this.schedule();
  }

  // Commit never opens the popover: the edit is recorded (pin + red marker) and the user stays in
  // Edit text mode with focus on the page, ready for the next piece of text. The note, diff and
  // Revert live behind the pin / list entry.
  commitEdit() {
    const ed = this.editing;
    if (!ed) return;
    const raw = this.endEditDom(ed, true);
    const field = !!ed.field;
    const before = field ? ed.core : ed.lead + ed.core + ed.trail;
    const coreAfter = field ? raw : raw.slice(ed.lead.length, raw.length - ed.trail.length);
    const same = field ? raw === before : norm(coreAfter) === norm(ed.core) && coreAfter.trim() === ed.core.trim();
    if (same) {
      this.announce('No change');
      this.schedule();
      return;
    }
    let ann = ed.ann;
    const prior = ann && this.batch.annotations.includes(ann) ? this.stateOf(ann) : null;
    if (ann) {
      // Same element again: update the one annotation; editing back to the original drops it.
      const e = ann.edit;
      if (raw === e.nodeBefore || norm(raw) === norm(e.nodeBefore)) {
        if (!field) ed.node.data = e.nodeBefore;
        ann._applied = true;
        ann._node = field ? ed.field : ed.node;
        return this.revertEdit(ann, { msg: 'Back to the original text · edit removed', before: prior });
      }
      e.nodeAfter = raw;
      e.after = norm(field ? raw : ed.el.textContent);
      const segBefore = field ? e.nodeBefore : e.nodeBefore.trim();
      e.segment = changedSegment(segBefore, field ? raw : coreAfter.trim());
      e.edited = Date.now();
      delete ann.changed;
      if (e.landed) delete e.landed;
    } else {
      const segBefore = field ? before : ed.core.trim();
      ann = {
        id: uid(),
        v: NOTE_VERSION,
        kind: 'text',
        route: this.route,
        note: '',
        created: Date.now(),
        attachments: [],
        targets: [ed.desc],
        edit: {
          attr: field ? ed.attr : null,
          textIndex: field ? null : ed.textIndex,
          before: norm(ed.elBefore),
          after: norm(field ? raw : ed.el.textContent),
          nodeBefore: before,
          nodeAfter: raw,
          segment: changedSegment(segBefore, field ? raw : coreAfter.trim()),
          ...ed.source,
        },
      };
      if (this.guest) {
        ann.reviewViewport = { width: innerWidth, height: innerHeight };
        ann.reviewSelectors = [this.guest.selector(ed.el)];
      }
      if (this.ui.marksHidden) this.setMarksHidden(false);
      this.addNote(ann);
    }
    this.record(prior ? `Edit text ${ann.number}` : `Add text edit ${ann.number}`, [prior || { id: ann.id, index: this.batch.annotations.indexOf(ann), state: null }]);
    if (!field) ann.edit.occurrences = this.occurrencesOf(ann, ed.node);
    ann._applied = true;
    ann._node = field ? ed.field : ed.node;
    delete ann._lost;
    ann.fp = this.fingerprint(ann);
    this.persist();
    this.flush();
    this.schedule();
    this.announce(`Text edit saved as note ${ann.number}`);
  }

  // Where an edit lives in source: the element's markup before the edit and its parent.
  sourceOf(el) {
    const p = el.parentElement;
    return { html: snippet(el), parent: p ? { tag: p.localName, selector: robustSelector(p) } : null };
  }

  // How often the edit's 'before' string shows in the page's visible text, counted against the
  // pre-edit page: live edits (this one and any others applied) are read as their 'before' text.
  occurrencesOf(ann, node) {
    const before = new Map([[node, ann.edit.nodeBefore]]);
    for (const a of this.batch.annotations) if (a.kind === 'text' && a._applied && a._node && !a.edit.attr && a !== ann) before.set(a._node, a.edit.nodeBefore);
    const needle = ann.edit.segment.before;
    const visible = countVisible(needle, { skip: (n) => n === this.host || n.localName === 'hitmark-overlay', textFor: (n) => (before.has(n) ? before.get(n) : n.data) });
    return { visible, title: !!needle.trim() && norm(document.title).includes(norm(needle)) };
  }

  // The unresolved text annotation already recorded for this text node / field, if any.
  textAnnFor(el, node, attr) {
    return this.batch.annotations.find((a) => {
      if (a.kind !== 'text' || !this.isHere(a)) return false;
      if (attr) return a.edit.attr === attr && this.elementsOf(a)[0] === el;
      if (a.edit.attr) return false;
      const loc = this.locateEdit(a);
      return loc && loc.node === node;
    });
  }

  // Find what an edit points at now: { el, node?, value } (value = raw current text).
  locateEdit(a) {
    if (a._applied && a._node?.isConnected) {
      const v = a.edit.attr ? elementText(a._node, a.edit.attr) : a._node.data;
      return { el: a.edit.attr ? a._node : a._node.parentElement, node: a.edit.attr ? null : a._node, value: v };
    }
    const el = this.elementsOf(a)[0];
    if (!el) return null;
    if (a.edit.attr) return { el, node: null, value: elementText(el, a.edit.attr) };
    const texts = directTexts(el);
    const e = a.edit;
    const at = texts[e.textIndex];
    const node = (at && (at.data === e.nodeBefore || at.data === e.nodeAfter) && at) || texts.find((t) => t.data === e.nodeAfter) || texts.find((t) => t.data === e.nodeBefore) || at || null;
    return { el, node, value: node ? node.data : el.textContent };
  }

  writeEdit(a, loc, raw) {
    if (a.edit.attr === 'value') loc.el.value = raw;
    else if (a.edit.attr === 'placeholder') loc.el.setAttribute('placeholder', raw);
    else if (loc.node) loc.node.data = raw;
    else return false;
    return true;
  }

  // On load / undo / late render: apply edits whose target shows the 'before' text. If the page shows
  // the 'after' text instead, the source was likely fixed: flag it through the changed flow.
  applyEdits() {
    let dirty = false;
    for (const a of this.batch.annotations) if (this.isHere(a) && this.syncEdit(a)) dirty = true;
    if (dirty) this.persist();
    this.schedule();
  }

  // Returns true when a flag changed. A live edit whose node was replaced or reset (framework
  // re-render, HMR) is flagged, never re-applied over the framework and never dropped.
  syncEdit(a) {
    if (a.kind !== 'text' || this.editing || this.guest?.isIdle()) return false;
    const e = a.edit;
    if (a._applied) {
      const n = a._node;
      const v = n && n.isConnected ? (e.attr ? elementText(n, e.attr) : n.data) : null;
      if (v === e.nodeAfter) return false;
      a._applied = false;
      a._node = null;
      a._lost = true; // until the next page load: don't fight the framework that reset it
      const loc = this.locateEdit(a);
      if (loc && norm(loc.value) === norm(e.nodeAfter)) e.landed ||= Date.now();
      a.changed = Date.now();
      return true;
    }
    const loc = this.locateEdit(a);
    if (!loc) return false;
    if (!a._lost && loc.value === e.nodeBefore && this.writeEdit(a, loc, e.nodeAfter)) {
      a._applied = true;
      a._node = e.attr ? loc.el : loc.node;
      if (!a.fp || a.fp.missing) a.fp = this.fingerprint(a);
      return false;
    }
    if (a.changed) return false;
    if (norm(loc.value) === norm(e.nodeAfter)) e.landed ||= Date.now();
    a.changed = Date.now();
    return true;
  }

  // Only text we wrote ourselves is put back: when the page shows the 'after' text because the source
  // was fixed (landed), that text belongs to the page and must survive archive / delete / revert.
  unapplyEdit(a) {
    if (a.kind !== 'text') return;
    const loc = a._applied ? this.locateEdit(a) : null;
    if (loc && loc.value === a.edit.nodeAfter) this.writeEdit(a, loc, a.edit.nodeBefore);
    a._applied = false;
    a._node = null;
  }

  revertEdit(ann, { msg, before } = {}) {
    if (this.active?.ann === ann) this.closeActive(false, true);
    const n = ann.number;
    const entry = this.record(`Revert text edit ${n}`, [before || this.stateOf(ann)]);
    this.unapplyEdit(ann);
    this.batch.annotations = this.batch.annotations.filter((a) => a !== ann);
    this.persist();
    this.flush();
    this.schedule();
    this.showToast({ msg: msg || 'Text reverted · edit removed', undo: () => this.undoEntry(entry) });
  }

  // Viewport rect of the edited text (its line boxes), falling back to the element.
  editRect(ann) {
    const rects = this.editRects(ann);
    if (!rects.length) return null;
    const l = Math.min(...rects.map((r) => r.left));
    const t = Math.min(...rects.map((r) => r.top));
    const r = Math.max(...rects.map((r) => r.right));
    const b = Math.max(...rects.map((r) => r.bottom));
    return { x: l, y: t, w: r - l, h: b - t, last: rects[rects.length - 1] };
  }

  editRects(ann) {
    if (ann.kind !== 'text') return [];
    const loc = this.locateEdit(ann);
    if (!loc) return [];
    if (ann.edit.attr || !loc.node || !loc.node.data.trim()) {
      const r = loc.el.getBoundingClientRect();
      return r.width || r.height ? [r] : [];
    }
    const range = document.createRange();
    const d = loc.node.data;
    range.setStart(loc.node, d.length - d.trimStart().length);
    range.setEnd(loc.node, d.trimEnd().length);
    return [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5).slice(0, 60);
  }

  renderDiff(ann) {
    if (ann.kind !== 'text') return this.popDiff.replaceChildren();
    const s = ann.edit.segment;
    const line = (sign, text, cls) => h('div', { class: `dl ${cls}` }, h('span', { class: 'sg', 'aria-hidden': 'true' }, sign), h('span', { class: 'tx' }, text || '∅'));
    this.popDiff.replaceChildren(
      h('span', { class: 'sr' }, 'Before:'),
      line('−', norm(s.before), 'del'),
      h('span', { class: 'sr' }, 'After:'),
      line('+', norm(s.after), 'ins'),
      ...(ann.edit.attr ? [h('div', { class: 'dattr' }, `${ann.edit.attr} attribute`)] : []),
    );
  }

  // Red marks under every live edit; a neutral ring around the text being edited; the hover outline.
  drawEdits() {
    const boxes = [];
    for (const a of this.batch.annotations) {
      if (a.kind !== 'text' || a.detached || !a._applied || this.ui.collapsed || this.settling || !this.isHere(a)) continue;
      for (const r of this.editRects(a)) {
        if (r.bottom < 0 || r.top > innerHeight) continue;
        boxes.push([r, this.active?.ann === a]);
      }
    }
    sync(this.emarks, boxes.length, () => h('div', { class: 'emark' }));
    boxes.forEach(([r, on], i) => place(this.emarks.children[i], { x: r.left, y: r.top, w: r.width, h: r.height }, on));
    const ed = this.editing;
    if (ed && ed.target.isConnected) {
      const r = ed.target.getBoundingClientRect();
      place(this.ering, { x: r.left - 5, y: r.top - 2, w: r.width + 10, h: r.height + 4 }); // room for the caret
      this.ering.setAttribute('data-on', '');
    } else this.ering.removeAttribute('data-on');
  }

  // ================================================================ Popover
  syncPopStatus(ann) {
    this.popRevert.style.display = ann.kind === 'text' ? '' : 'none';
    this.popResolve.style.display = ann.draft ? 'none' : '';
    this.pop.setAttribute('aria-label', 'Note');
    this.renderReview(ann);
  }

  openPop(ann) {
    this.cancelMove();
    if (this.active && this.active.ann !== ann) this.closeActive(true, true);
    this.selectedArea = this.mode === 'point' && ann.kind === 'area' && !ann.draft ? ann.id : null;
    this.togglePanel(null);
    // Saved notes: remember how they looked, so a change made in the popover is one undo step.
    this.active = { ann, before: ann.draft || !this.batch.annotations.includes(ann) ? null : this.stateOf(ann) };
    this.popNum.textContent = String(ann.number ?? this.creationDraft().nextNumber);
    this.popDelete.setAttribute('aria-label', 'Delete note ' + this.popNum.textContent);
    const t = ann.targets[0];
    let titleText = KIND_LABEL[ann.kind];
    let sub = '';
    if (ann.kind === 'point') {
      titleText += t ? ` on ${t.component?.name || t.tag}${t.text ? ` “${t.text.slice(0, 28)}”` : ''}` : '';
      sub = `${ann.point.x}, ${ann.point.y}${t ? ` · ${t.selector}` : ''}`;
    } else if (ann.kind === 'area') {
      titleText += ` · ${plural(ann.targets.length, 'element')}`;
      sub = `${ann.area.w} × ${ann.area.h} at ${ann.area.x}, ${ann.area.y}${ann.container ? ` · ${ann.container.selector}` : ''}`;
    } else if (ann.kind === 'text') {
      const ed = ann.edit;
      titleText = `${ed.attr === 'placeholder' ? 'Placeholder edit' : 'Text edit'} on ${t.tag} “${norm(ed.segment.before).slice(0, 28) || '∅'}”`;
      sub = t.selector;
    } else {
      titleText = `${t.component?.name ? t.component.name + ' · ' : ''}${shortLabel(this.elementsOf(ann)[0] || { localName: t.tag || KIND_LABEL.element, id: '', classList: t.classes || [] })}`;
      sub = t.selector + (ann.targets.length > 1 ? `  +${ann.targets.length - 1}` : '');
    }
    this.popTitle.textContent = titleText;
    this.popSub.textContent = sub;
    this.popSub.title = sub;
    this.popNote.value = ann.note || '';
    const isText = ann.kind === 'text';
    this.popDelete.style.visibility = ann.draft ? 'hidden' : 'visible';
    this.popDelete.style.display = isText ? 'none' : '';
    this.renderDiff(ann);
    this.syncPopStatus(ann);
    this.popNote.placeholder = isText ? 'Optional note: why this wording? Paste or drop images or files here.' : 'What should change? Paste or drop images, videos or files here.';
    // Opening a flagged note counts as "checked it": clear the flag and re-fingerprint.
    if (ann.changed) {
      delete ann.changed;
      ann.fp = this.fingerprint(ann);
      this.popSub.textContent = ann.edit?.landed ? `Page already shows the new text: likely fixed · ${sub}` : `Target changed, check it · ${sub}`;
      this.persist();
    }
    this.renderThumbs(ann);
    this.autosize();
    this.pop.setAttribute('data-open', '');
    this.placePop();
    this.schedule();
    this.popNote.focus({ preventScroll: true });
  }

  placePop() {
    const ann = this.active?.ann;
    if (!ann) return;
    const g = this.geom(ann);
    const pw = this.pop.offsetWidth;
    const ph = this.pop.offsetHeight;
    let x = innerWidth / 2 - pw / 2;
    let y = innerHeight / 2 - ph / 2;
    // The point the popover grows from: the edge of the target it hangs off.
    let ax = x + pw / 2;
    let ay = y + ph / 2;
    if (g) {
      // A point pin's body may sit below or above the point: hang the popover clear of it.
      const pb = ann.kind === 'point' && this.pinBoxes?.get(ann.id);
      const bottom = Math.max(g.y + g.h, pb ? pb.b - 14 + 6 : -Infinity);
      const gap = ann.id === this.selectedArea ? 24 : 8;
      x = ann.kind === 'point' ? g.x - 12 : g.x;
      ax = g.x;
      if (innerHeight - bottom >= ph + gap + 12) (y = bottom + (ann.kind === 'point' ? 14 : gap)), (ay = bottom);
      else if (g.y >= ph + 32) (y = g.y - ph - (ann.kind === 'point' ? 32 : gap)), (ay = g.y);
      else {
        y = clamp(g.y, 8, innerHeight - ph - 8);
        ay = g.y + g.h / 2;
        const sideGap = Math.max(gap, 16);
        const right = g.x + g.w + sideGap + pw < innerWidth;
        x = right ? g.x + g.w + sideGap : g.x - pw - sideGap;
        ax = right ? g.x + g.w : g.x;
        // A viewport-filling selection has no outside. Leave its corners and edge centres clear.
        if (ann.id === this.selectedArea && x < 8) {
          x = g.x + gap;
          y = g.y + gap;
        }
      }
    }
    x = clamp(x, 8, innerWidth - pw - 8);
    y = clamp(y, 8, innerHeight - ph - 8);
    this.setXY(this.pop, x, y);
    this.pop.style.setProperty('--origin', `${Math.round(clamp(ax - x, 0, pw))}px ${Math.round(clamp(ay - y, 0, ph))}px`);
  }

  autosize() {
    const ta = this.popNote;
    ta.style.height = 'auto';
    ta.style.height = `${Math.min(180, Math.max(48, ta.scrollHeight))}px`;
  }

  // save=true keeps edits; drafts with nothing in them vanish either way.
  closeActive(save, silent) {
    const a = this.active;
    if (!a) return;
    this.cancelDelete?.();
    const ann = a.ann;
    if (save) ann.note = this.popNote.value;
    if (this.review && !this.reviewing && this.review.current === ann.id) this.review = null;
    this.pop.removeAttribute('data-open');
    // Hand keys back to the page: a hidden-but-focused textarea would swallow Esc and shortcuts.
    if (this.pop.contains(this.shadow.activeElement)) this.shadow.activeElement.blur();
    this.active = null;
    if (!silent) this.focusArea(ann);
    const empty = !ann.note.trim() && !ann.attachments.length && ann.kind !== 'text';
    const b = a.before;
    const edited = b && this.batch.annotations.includes(ann) && (b.state.note !== ann.note || JSON.stringify(attIds(b.state)) !== JSON.stringify(attIds(ann)));
    if (edited) this.record(`${!ann.draft && empty && save ? 'Delete' : 'Edit'} note ${ann.number}`, [b]);
    if (ann.draft && !empty && save) this.changed(ann);
    else if (!ann.draft && empty && save) this.batch.annotations = this.batch.annotations.filter((x) => x !== ann);
    this.persist();
    this.flush();
    this.schedule();
    if (!silent && this.mode) this.announce('Saved. Keep pointing, or Esc to stop.');
  }

  // ================================================================ Panels: list + menu
  toggleNotes() {
    if (this.panel === 'list') return this.togglePanel(null);
    this.togglePanel('list', this.batch.annotations.length ? 'batch' : 'history');
  }

  togglePanel(name, tab = 'batch') {
    this.cancelDelete?.();
    if (name === 'list' && this.panel === 'list' && this.tab !== tab) {
      this.setTab(tab);
      return (tab === 'history' ? this.tabHist : this.tabBatch).focus({ preventScroll: true });
    }
    if (this.guest && name === 'menu') return;
    const next = name && this.panel === name ? null : name;
    if (this.panel === next) return;
    // Return focus to the trigger so a hidden panel never keeps (and swallows) keyboard focus.
    // In the compact toolbar the list and copy-target triggers live in the More menu: focus goes back to More.
    const focus = this.shadow.activeElement;
    const back = (el) => ((this.compact ? this.btn.overflow : el).focus({ preventScroll: true }));
    if (focus && this.panel === 'menu' && this.menu.contains(focus)) back(this.more);
    if (focus && this.panel === 'list' && this.list.contains(focus)) back(this.btn.history);
    if (focus && this.panel === 'overflow' && this.omenu.contains(focus)) this.btn.overflow.focus({ preventScroll: true });
    this.previewHistory();
    this.historySelection = null;
    this.list.removeAttribute('data-open');
    this.menu.removeAttribute('data-open');
    this.omenu.removeAttribute('data-open');
    this.btn.history.setAttribute('aria-pressed', String(next === 'list'));
    this.btn.history.setAttribute('aria-expanded', String(next === 'list'));
    this.more.setAttribute('aria-expanded', 'false');
    this.btn.overflow.setAttribute('aria-expanded', 'false');
    this.panel = next;
    if (next === 'list') {
      this.closeActive(true, true);
      this.setMode(null);
      this.list.setAttribute('data-open', '');
      this.setTab(tab);
      if (this.toast.hasAttribute('data-open')) this.placeToast();
      (this.lBody.querySelector('.history-note, .item, .btn') || (tab === 'history' ? this.tabHist : this.tabBatch)).focus({ preventScroll: true });
    } else if (next === 'menu') {
      this.renderMenu();
      this.more.setAttribute('aria-expanded', 'true');
      this.menu.setAttribute('data-open', '');
      this.placeNear(this.menu, this.send);
      this.focusChoice();
    } else if (next === 'overflow') {
      this.renderOverflow();
      this.btn.overflow.setAttribute('aria-expanded', 'true');
      this.omenu.setAttribute('data-open', '');
      this.placeNear(this.omenu, this.btn.overflow);
      this.omenuList.querySelector('.mi:not([disabled])')?.focus({ preventScroll: true });
    }
    this.updateFixPrompt();
  }

  setTab(tab) {
    this.previewHistory();
    this.historySelection = null;
    this.tab = tab;
    this.tabBatch.setAttribute('aria-selected', String(tab === 'batch'));
    this.tabHist.setAttribute('aria-selected', String(tab === 'history'));
    this.renderList();
    this.placeNear(this.list);
  }

  renderList() {
    const b = this.batch;
    const open = b.annotations;
    const n = open.length;
    const nAtt = allAtts(b).length;
    const nNew = open.filter((a) => isNewSinceCopy(b, a)).length;
    this.lCount.textContent = `${plural(n, 'note')}${nNew ? ` · ${nNew} new since copy` : ''} · ${plural(nAtt, 'file')}`;
    this.lFoot.style.display = this.tab === 'batch' ? '' : 'none';
    this.list.toggleAttribute('data-history', this.tab === 'history' && !!this.history.length);
    if (this.tab === 'history') return this.renderHistory();
    const nodes = [];
    if (!b.annotations.length) {
      nodes.push(
        h(
          'div',
          { class: 'empty' },
          h('b', null, this.guest ? 'Point, describe, share' : 'Point, describe, copy'),
          this.guest ? 'Notes stay here until you choose to share them.' : 'Open notes appear here. Resolved notes move to History.',
          h(
            'div',
            { class: 'steps' },
            h('div', { class: 'row' }, h('span', { class: 'n' }, '1'), 'Point at a spot or drag an area', h('kbd', null, 'C')),
            h('div', { class: 'row' }, h('span', { class: 'n' }, '2'), this.guest ? 'Describe it, optionally attach an image' : 'Describe it, paste or drop files', h('kbd', null, `${modKey}V`)),
            h('div', { class: 'row' }, h('span', { class: 'n' }, '3'), this.guest ? 'Preview and share feedback' : this.defaultChoice().label, h('kbd', null, modEnter)),
          ),
        ),
      );
    } else {
      const row = (a) => {
        const t = a.targets[0];
        const where =
          a.kind === 'point'
            ? `Point ${a.point.x},${a.point.y}${t ? ' · ' + t.selector : ''}`
            : a.kind === 'area'
              ? `Area ${a.area.w}×${a.area.h} · ${plural(a.targets.length, 'element')}`
              : a.kind === 'text'
                ? `Text edit · ${t.selector}`
                : (t.component?.name ? t.component.name + ' · ' : '') + t.selector;
        const edited = a.kind === 'text' ? `“${norm(a.edit.segment.before)}” → “${norm(a.edit.segment.after)}”` : null;
        const tags = [];
        if (a.changed) tags.push(h('span', { class: 'tag', 'data-tone': 'changed' }, a.edit?.landed ? 'Likely fixed, check it' : 'Changed, check it'));
        if (isNewSinceCopy(b, a)) tags.push(h('span', { class: 'tag' }, 'New since copy'));
        else if (a.copiedAt) tags.push(h('span', { class: 'tag' }, 'Copied'));
        const item = h(
          'button',
          { class: 'item', type: 'button', 'data-id': a.id, 'data-detached': a.detached ? '' : null },
          h('span', { class: 'num' }, String(a.number)),
          h(
            'span',
            { class: 'meta' },
            edited ? h('span', { class: 'n edit' }, edited) : null,
            edited && !a.note ? null : h('span', { class: a.note ? 'n' : 'n muted' }, a.note || 'No note'),
            h('span', { class: 's' }, where),
            tags.length ? h('span', { class: 'tags' }, tags) : null,
            a.attachments.length ? h('span', { class: 'thumbs sm' }, a.attachments.slice(0, 6).map((att) => this.thumb(att, { small: true }))) : null,
          ),
        );
        if (!a.detached) item.addEventListener('click', () => this.goToNote(a));
        else item.addEventListener('click', () => this.openPopDetached(a));
        const act = h('button', { class: 'ib sm', type: 'button', 'aria-label': `Resolve note ${a.number}`, title: 'Resolve', 'data-resolve': a.id }, icon('check'));
        act.addEventListener('click', (e) => {
          e.stopPropagation();
          this.resolveAnn(a);
        });
        return h('div', { class: 'irow' }, item, act);
      };
      const active = b.annotations.filter((a) => !a.detached);
      const detached = b.annotations.filter((a) => a.detached);
      // Notes on other routes: a section per route (current route first, highlighted), else a flat list.
      const routeOf = (a) => a.route || this.route;
      const groups = new Map([[this.route, []]]);
      for (const a of active) (groups.get(routeOf(a)) || groups.set(routeOf(a), []).get(routeOf(a))).push(a);
      if (groups.size > 1 || b.annotations.some((a) => routeOf(a) !== this.route)) {
        for (const [route, list] of groups) {
          if (!list.length && route !== this.route) continue;
          const here = route === this.route;
          nodes.push(
            h('div', { class: 'sec route', 'data-route': route, 'data-current': here ? '' : null, title: here ? 'This page' : `On ${route}: click a note to go there` }, h('span', { class: 'rt' }, route), h('span', { class: 'rc' }, String(list.length)), here ? h('span', { class: 'rh' }, 'here') : null),
            ...list.map(row),
          );
        }
      } else nodes.push(...active.map(row));
      if (detached.length) nodes.push(h('div', { class: 'sec', 'data-sec': 'detached' }, `Detached · target not found (${detached.length})`), ...detached.map(row));
    }
    this.lBody.replaceChildren(...nodes);
  }

  // Detached notes have no pin: open the popover centred so the note stays editable.
  openPopDetached(ann) {
    this.togglePanel(null);
    this.openPop(ann);
  }

  historyGeometry(a) {
    if (!this.isHere(a)) return null;
    const element = ON_ELEMENT(a);
    if (!element && !canRestore(a)) return null;
    if (!element && !a.anchor) return this.geom(a);
    if (!element && (!Number.isFinite(a.anchor.dx) || !Number.isFinite(a.anchor.dy))) return null;

    // Legacy selections can have multiple targets. Prefer the first visible one, retaining
    // an offscreen candidate for an explicit reveal. Never use a lost anchor's old coordinates.
    let fallback;
    for (const target of element ? a.targets : [a.anchor]) {
      const el = resolve(target?.selector);
      if (!el || getComputedStyle(el).visibility !== 'visible' || el.checkVisibility?.({ opacityProperty: true }) === false) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const g = element ? { x: r.left, y: r.top, w: r.width, h: r.height, target }
        : { x: r.left + target.dx, y: r.top + target.dy, w: a.area?.w || 0, h: a.area?.h || 0 };
      g.clip = this.historyClip(el, g);
      if (!g.clip && this.historyInView(g)) return g;
      if (!fallback || (fallback.clip && !g.clip)) fallback = g;
    }
    return fallback || null;
  }

  historyInView({ x, y, w, h }) {
    return (w ? x + w > 0 : x >= 0) && x < innerWidth && (h ? y + h > 0 : y >= 0) && y < innerHeight;
  }

  // Measure from the inside out. The spot may be far from the edge of a large anchor,
  // so reveal the actual point or rectangle, not just its containing element.
  historyClip(el, { x, y, w, h }) {
    const steps = [];
    const delta = (pos, size, start, span, overflow) => {
      if (overflow === 'visible') return 0;
      const end = start + span;
      if (pos >= start && pos + size <= end && pos < end) return 0;
      if (!['auto', 'scroll'].includes(overflow) || size > span) return null;
      const pad = Math.min(10, (span - size) / 2);
      return pos - clamp(pos, start + pad, end - size - pad);
    };
    for (let p = el.parentElement; p && p !== document.scrollingElement; p = p.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(p);
      if (overflowX === 'visible' && overflowY === 'visible') continue;
      const r = p.getBoundingClientRect();
      const dx = delta(x, w, r.left + p.clientLeft, p.clientWidth, overflowX);
      const dy = delta(y, h, r.top + p.clientTop, p.clientHeight, overflowY);
      if (dx === null || dy === null) return { blocked: true };
      if (!dx && !dy) continue;
      const left = clamp(dx, -p.scrollLeft, p.scrollWidth - p.clientWidth - p.scrollLeft);
      const top = clamp(dy, -p.scrollTop, p.scrollHeight - p.clientHeight - p.scrollTop);
      steps.push({ el: p, left, top });
      x -= left;
      y -= top;
    }
    return steps.length ? { steps, x, y } : null;
  }

  historyStatus(a, g) {
    if (!this.isHere(a)) return 'On ' + a.route;
    if (!g) return 'Target not found';
    return g.clip ? 'Target is outside the visible area' : '';
  }

  historyIdentity(v, full = false) {
    return v.round ? (full ? 'Round ' : 'R') + v.round + ' · #' + v.number : snapshotLabel(v);
  }

  previewHistory(v, status, g) {
    this.historyPreview?.remove();
    this.historyPreview = null;
    // Keep the request alive across temporary DOM removal or clipping. The existing
    // layout loop retries it on page mutations, nested scrolling and resize.
    this.previewAnn = v ? { v, status } : null;
    if (v) this.positionHistoryPreview(g);
  }

  revealHistorySpot({ x, y, w, h, clip }) {
    if (clip?.blocked) return;
    const behavior = prefersReducedMotion() ? 'instant' : 'smooth';
    if (clip) {
      for (const { el, left, top } of clip.steps) el.scrollBy({ left, top, behavior });
      x = clip.x;
      y = clip.y;
    }

    const obstacles = [this.list, this.toolbar].map(el => el.getBoundingClientRect());
    if (this.historyInView({ x, y, w, h }) && !obstacles.some(r =>
      Math.max(0, x) >= r.left && Math.min(innerWidth, x + w) <= r.right &&
      Math.max(0, y) >= r.top && Math.min(innerHeight, y + h) <= r.bottom)) return;

    // Try the viewport centre and the free strips beside both overlays. Account for
    // the page's actual scroll limits, keeping an already visible axis still when possible.
    const doc = document.scrollingElement;
    const distances = (centre, span, start, end, scroll, extent) =>
      [centre, span / 2, ...obstacles.flatMap(r => [r[start] / 2, (span + r[end]) / 2])]
        .map(pos => clamp(centre - pos, -scroll, extent - span - scroll));
    const xs = distances(x + w / 2, innerWidth, 'left', 'right', scrollX, doc.scrollWidth);
    const ys = distances(y + h / 2, innerHeight, 'top', 'bottom', scrollY, doc.scrollHeight);
    const halfW = Math.max(8, w / 2), halfH = Math.max(8, h / 2);
    let best = 0, move;
    for (const left of xs) for (const top of ys) {
      const cx = x + w / 2 - left, cy = y + h / 2 - top;
      const l = Math.max(0, cx - halfW), r = Math.min(innerWidth, cx + halfW);
      const t = Math.max(0, cy - halfH), b = Math.min(innerHeight, cy + halfH);
      if (r <= l || b <= t) continue;
      let visible = (r - l) * (b - t);
      for (const box of obstacles) visible -= Math.max(0, Math.min(r, box.right) - Math.max(l, box.left)) *
        Math.max(0, Math.min(b, box.bottom) - Math.max(t, box.top));
      if (visible > best) {
        best = visible;
        move = { left, top, behavior };
      }
    }
    if (move && (move.left || move.top)) scrollBy(move);
  }

  positionHistoryPreview(g = this.historyGeometry(this.previewAnn.v.ann)) {
    const { v, status } = this.previewAnn;
    const a = v.ann;
    if (status) {
      const message = this.historyStatus(a, g);
      if (status.textContent !== message) status.textContent = message;
    }
    if (!g || g.clip) {
      this.historyPreview?.remove();
      this.historyPreview = null;
      return;
    }
    if (!this.historyPreview) {
      this.historyPreview = h('div', { class: 'history-preview', 'aria-hidden': 'true', 'data-kind': a.kind },
        h('span', { class: 'num' }, this.historyIdentity(v)));
      this.root.insertBefore(this.historyPreview, this.list);
    }
    const label = this.historyPreview.firstChild;
    const r = a.kind === 'point' ? 8 : 0;
    const x = g.x - r, y = g.y - r;
    Object.assign(this.historyPreview.style, {
      left: x + 'px', top: y + 'px', width: (2 * r || g.w) + 'px', height: (2 * r || g.h) + 'px',
    });
    // Clamp only the badge. A partly visible rectangle keeps its original bounds,
    // and a wholly offscreen mark should never leave a floating badge at the edge.
    label.hidden = !this.historyInView(g);
    if (label.hidden) return;
    const width = label.offsetWidth, height = label.offsetHeight;
    const panel = this.list.getBoundingClientRect();
    const right = g.x + r + width + 6;
    const left = right > innerWidth || (right > panel.left && g.x < panel.left && g.y >= panel.top && g.y <= panel.bottom);
    const lx = left ? x - width - 2 : x + 2 * r;
    const ly = y < height + 10 ? y + 2 * r + 5 : y - height - 5;
    Object.assign(label.style, {
      left: clamp(lx, 4, innerWidth - width - 4) - x + 'px',
      top: clamp(ly, 4, innerHeight - height - 4) - y + 'px',
    });
  }

  historyContent(a, row = false) {
    const note = a.note.trim();
    const muted = !note && !a.edit?.segment;
    return h(row ? 'span' : 'div', { class: (row ? 'n' : 'history-content') + (muted ? ' muted' : '') },
      row && note ? note : snapshotText(a));
  }

  historyRow(group) {
    const v = group.versions[0];
    const a = v.ann;
    const clear = () => { if (this.previewAnn?.v === v) this.previewHistory(); };
    return h('button', {
      class: 'history-note', type: 'button', 'data-history-key': group.key,
      // A stationary pointer over a newly rendered list (e.g. Back) isn't a new preview request.
      onpointermove: e => {
        if (e.pointerType !== 'touch' && this.previewAnn?.v !== v && matchMedia('(hover: hover) and (pointer: fine)').matches)
          this.previewHistory(v);
      },
      onpointerleave: clear, onblur: clear,
      onfocus: e => {
        if (e.target.matches(':focus-visible') || matchMedia('(pointer: fine)').matches) this.previewHistory(v);
      },
      onclick: () => {
        this.historySelection = { key: group.key, version: v, scroll: this.lBody.scrollTop };
        this.renderHistory('open');
      },
    },
      this.historyContent(a, true),
      h('span', { class: 'when' }, h('b', null, this.historyIdentity(v)),
        v.at ? ' · ' + fmtTime(v.at) : '', a.attachments.length ? ' · ' + plural(a.attachments.length, 'file') : ''),
      icon('chevron'),
    );
  }

  keepHistoryFocusVisible(control) {
    const panel = this.lBody.getBoundingClientRect();
    const r = control.getBoundingClientRect();
    // The opening animation scales viewport bounds, while scrollTop uses layout pixels.
    const scale = panel.height / this.lBody.offsetHeight;
    const top = (r.top - panel.top) / scale - 4;
    const bottom = (r.bottom - panel.bottom) / scale + 4;
    if (top < 0) this.lBody.scrollTop += top;
    else if (bottom > 0) this.lBody.scrollTop += bottom;
  }

  renderHistoryDetail(group, index, v, reveal) {
    const selection = this.historySelection;
    const a = v.ann;
    const focused = this.shadow.activeElement;
    const action = (label, onclick, attrs) => h('button', { type: 'button', class: 'btn', onclick, ...attrs }, label);
    const back = action(icon('chevron'), () => {
      this.historySelection = null;
      this.renderHistory();
      this.lBody.scrollTop = selection.scroll;
      this.lBody.querySelectorAll('.history-note')[index]?.focus({ preventScroll: true });
      this.previewHistory();
    }, { class: 'ib', 'aria-label': 'Back', title: 'Back' });
    const existing = this.batch.annotations.find(n => n.id === restoreId(v));
    let geometry = this.historyGeometry(a);
    if (reveal && !existing && geometry) {
      this.revealHistorySpot(geometry);
      geometry = this.historyGeometry(a);
    }
    const message = this.historyStatus(a, geometry);
    // Populate passive refreshes before mounting the live region so they stay quiet.
    const status = h('div', { class: 'history-status', role: 'status', 'aria-live': 'polite' }, reveal ? null : message);
    const go = !this.isHere(a) && sameOriginPath(a.route, location.origin)
      ? action(h('span', null, 'Go to ' + a.route), () => this.goToNote({ route: a.route }), { title: a.route }) : null;
    let primary;
    if (existing) primary = action('Focus note', () => this.focusHistoryNote(existing), { class: 'btn primary' });
    else if (canRestore(a)) primary = action('Restore as #' + this.restoreNumber(v), () => this.restoreHistory(v), { class: 'btn primary' });
    const labels = group.versions.map(snapshotLabel);
    const repeated = new Set(labels).size < labels.length;
    const versions = group.versions.map((version, i) => {
      const label = labels[i] + (repeated ? ' · v' + (labels.length - i) : '');
      return action(label, () => {
        selection.version = version;
        this.renderHistory('version');
      }, {
        'data-version': version.batchId + ':' + version.index,
        'aria-pressed': String(version === v), title: version.at ? fmtTime(version.at) : null,
      });
    });
    const detail = h('div', { class: 'history-detail' },
      h('div', { class: 'history-heading' }, back, h('h3', null, this.historyIdentity(v, true))),
      this.historyContent(a),
      a.attachments.length ? h('ul', { class: 'history-files', 'aria-label': 'Attachments' },
        a.attachments.map(file => h('li', null, icon('clip'), file.name || file.id || 'Attachment'))) : null,
      h('div', { class: 'history-dates' },
        a.created ? h('div', null, 'Created ', fmtTime(a.created)) : null,
        v.at ? h('div', null, v.resolved ? 'Resolved ' : 'Archived ', fmtTime(v.at)) : null),
      status,
      versions.length > 1 ? h('div', { class: 'history-actions', role: 'group', 'aria-label': 'Versions' },
        h('b', null, 'Versions'), versions) : null,
      h('div', { class: 'history-actions' }, go,
        existing ? h('small', null, 'Open as #' + existing.number) : null,
        primary || h('small', null, 'This snapshot is incomplete and can’t be restored.')),
    );
    // Refreshes from undo or another tab must not take focus from outside the detail.
    let focus;
    if (reveal === 'open') focus = back;
    else if (reveal === 'version') focus = versions[group.versions.indexOf(v)];
    else if (this.lBody.contains(focused)) {
      if (focused.matches('.primary')) focus = primary || back;
      else if (focused.dataset.version && versions.length > 1) focus = versions.find(b => b.dataset.version === focused.dataset.version) || back;
      else focus = focused.matches('.btn') && go ? go : back;
    }
    this.lBody.replaceChildren(detail);
    if (reveal === 'open') this.lBody.scrollTop = 0;
    focus?.focus({ preventScroll: true });
    if (reveal && message) status.textContent = message;
    if (reveal === 'version') this.keepHistoryFocusVisible(focus);
    if (!existing && this.isHere(a)) this.previewHistory(v, status, geometry);
  }

  focusHistoryNote(a) {
    if (a.detached || (!this.isHere(a) && !sameOriginPath(a.route, location.origin))) return this.openPopDetached(a);
    this.goToNote(a);
  }

  restoreNumber(v, b = this.creationDraft()) {
    const original = this.history.find(h => h.id === roundId(b))?.annotations.find(a => a.id === restoreId(v));
    return original?.number ?? b.nextNumber;
  }

  async restoreHistory(v) {
    if (this.archiving || !canRestore(v.ann)) return;
    const existing = this.batch.annotations.find(a => a.id === restoreId(v));
    if (existing) return this.showToast({ msg: 'Open as #' + existing.number,
      action: { label: 'Focus note', fn: () => this.focusHistoryNote(existing) } });
    const b = this.creationDraft();
    const a = restoredNote(v, Date.now());
    // Live notes use the first target for their fingerprint. Keep the archived order intact.
    if (ON_ELEMENT(a) && a.targets.length > 1) {
      const i = a.targets.indexOf(this.historyGeometry(a)?.target);
      if (i > 0) a.targets.unshift(...a.targets.splice(i, 1));
    }
    if (a.anchor && !ON_ELEMENT(a) && this.isHere(a) && !this.anchorOf(a)) {
      a.detached = true;
      a.fp = { sel: a.anchor.selector, missing: true };
    } else if (needsElementDescription(a)) {
      const sel = a.targets[0].selector;
      const el = this.isHere(a) && resolve(sel);
      if (el) this.restoreElementTarget(a, el);
      else {
        if (this.isHere(a)) a.detached = true;
        a.fp = { sel, missing: true };
      }
    } else a.fp = this.fingerprint(a);
    a.number = this.restoreNumber(v, b);
    const annotations = [...b.annotations, a].sort((a, b) => a.number - b.number);
    const next = { ...b, annotations, nextNumber: Math.max(b.nextNumber, a.number + 1) };
    const change = { id: roundId(b), sourceId: v.batchId };
    if (!await this.commit(next, change, 'Could not restore note')) return;
    this.batch = next;
    const entry = this.record('Restore note ' + a.number, [{ id: a.id, index: annotations.indexOf(a), state: null }]);
    entry.change = change;
    if (a.kind === 'text' && this.isHere(a)) this.syncEdit(a);
    this.persist(false);
    this.layout();
    this.showToast({ msg: 'Restored as #' + a.number, detail: v.earlier ? 'Was #' + v.number : 'Was ' + snapshotLabel(v), undo: () => this.undoEntry(entry) });
  }

  renderHistory(reveal) {
    const focusKey = this.shadow.activeElement?.dataset.historyKey;
    const hadPreview = !!this.previewAnn;
    this.previewHistory();
    if (!this.history.length) {
      this.historySelection = null;
      this.lBody.replaceChildren(h('div', { class: 'empty' }, h('b', null, 'No notes in History yet'), 'Resolved notes appear here.'));
      return;
    }
    const groups = historyNotes(this.history, this.batch.round);
    const selected = this.historySelection;
    const index = selected ? groups.findIndex(g => g.key === selected.key) : -1;
    // A sync can prepend versions while this detail is open. Keep the chosen snapshot.
    const version = groups[index]?.versions.find(v => v.batchId === selected.version.batchId && v.index === selected.version.index);
    if (version) return this.renderHistoryDetail(groups[index], index, version, reveal);
    this.historySelection = null;
    this.lBody.replaceChildren(...groups.map(group => this.historyRow(group)));
    if (focusKey) {
      const i = groups.findIndex(g => g.key === focusKey);
      const row = this.lBody.children[i];
      if (!row) return this.tabHist.focus({ preventScroll: true });
      row.focus({ preventScroll: true });
      this.keepHistoryFocusVisible(row);
      if (!hadPreview) this.previewHistory();
      else if (!this.previewAnn) this.previewHistory(groups[i].versions[0]);
    }
  }

  focusAnn(ann) {
    this.togglePanel(null);
    const g = this.geom(ann);
    const pageY = ann.kind === 'point' ? ann.point.y : ann.kind === 'area' ? ann.area.y : null;
    const el = ON_ELEMENT(ann) ? this.elementsOf(ann)[0] : null;
    const smooth = !prefersReducedMotion();
    if (el) el.scrollIntoView({ block: 'center', behavior: smooth ? 'smooth' : 'auto' });
    else if (pageY != null && (!g || g.y < 0 || g.y > innerHeight)) scrollTo({ top: pageY - innerHeight / 3, behavior: smooth ? 'smooth' : 'auto' });
    this.after(() => {
      if (this.batch.annotations.includes(ann) && this.isHere(ann)) this.openPop(ann);
    }, smooth ? 300 : 0);
  }

  async checkCompanion() {
    // Companion turned off for this page: answer without any request.
    if (!this.companionUrl) return (this.companion = { ok: false, disabled: true, at: Date.now() });
    if (this.companion && Date.now() - this.companion.at < 5000) return this.companion;
    let info = { ok: false, at: Date.now() };
    const lifetime = this.lifetime.signal;
    if (lifetime.aborted) return info;
    const ac = new AbortController();
    const abort = () => ac.abort();
    lifetime.addEventListener('abort', abort, { once: true });
    const t = this.after(abort, 1500);
    try {
      const r = await fetch(`${this.companionUrl}/api/health`, { signal: ac.signal });
      info = { ...(await r.json()), ok: r.ok, at: Date.now() };
    } catch {
      /* offline */
    } finally {
      this.clearAfter(t);
      lifetime.removeEventListener('abort', abort);
    }
    return (this.companion = info);
  }

  defaultTarget() {
    return this.targets.get(!this.guest && this.ui.target === chatResolve.id ? 'chat' : this.ui.target);
  }

  defaultChoice() {
    return this.ui.target === chatResolve.id ? chatResolve : this.defaultTarget() || this.targets.get('chat');
  }

  focusChoice() {
    const selected = this.menuList.querySelector('[aria-checked="true"]:enabled');
    (selected || this.menuList.querySelector('.mi:enabled'))?.focus({ preventScroll: true });
  }

  renderMenu(checked) {
    const comp = this.companion;
    const targets = this.targets.list().filter(inMenu);
    if (!checked && targets.some((t) => t.requires)) {
      this.checkCompanion().then(() => !this.destroyed && this.panel === 'menu' && this.renderMenu(true));
    }
    const choice = (t) => {
      let note = t.description;
      let disabled = !!t.requires;
      if (checked && t.requires) {
        if (comp?.disabled) note = 'Needs the local companion · not on this page';
        else if (!comp?.ok) note = 'Companion offline · npm run serve';
        else if (t.requires === 'companion-mac' && comp.platform !== 'darwin') note = 'macOS companion only';
        else disabled = false;
      }
      const sel = t.id === this.ui.target;
      const b = h(
        'button',
        { class: 'mi', type: 'button', role: 'menuitemradio', 'aria-label': t.label, 'aria-checked': String(sel), disabled, 'data-target': t.id, title: note },
        icon(t.icon),
        h('span', { class: 'tx' }, h('span', { class: 't' }, t.label), h('span', { class: 'd' }, note)),
        h('span', { class: 'ck' }, sel ? icon('check') : null),
      );
      if (t === chatResolve) b.dataset.action = 'copy-resolve';
      b.addEventListener('click', () => {
        if (b.disabled) return;
        this.ui.target = t.id;
        this.store.saveUI(this.ui);
        this.renderGo();
        this.togglePanel(null);
      });
      return b;
    };
    const items = targets.map(choice);
    if (!this.guest) items.push(h('div', { class: 'menu-sep', role: 'separator' }), choice(chatResolve));
    const focused = this.shadow.activeElement;
    // A companion check may enable the selected choice after focus fell back to the first item.
    const fallback = focused === this.menuList.querySelector('.mi:enabled') && this.menuList.querySelector('[aria-checked="true"]:disabled');
    this.menuList.replaceChildren(...items);
    if (fallback) this.focusChoice();
    else if (focused?.dataset?.target) items.find(b => b.dataset.target === focused.dataset.target)?.focus({ preventScroll: true });
  }

  // '⋯ More' (compact toolbar): the secondary toolbar actions as menu items, plus the theme row.
  renderOverflow() {
    const n = this.batch.annotations.length;
    const hidden = !!this.ui.marksHidden;
    const item = (attrs, ic, t, d, ck) =>
      h('button', { class: 'mi', type: 'button', role: 'menuitem', ...attrs }, icon(ic), h('span', { class: 'tx' }, h('span', { class: 't' }, t), h('span', { class: 'd' }, d)), h('span', { class: 'ck' }, ck ? icon('check') : null));
    const go = this.defaultChoice();
    const items = [
      [item({ 'data-more': 'eye', role: 'menuitemcheckbox', 'aria-checked': String(hidden) }, hidden ? 'eyeOff' : 'eye', hidden ? 'Show annotations' : 'Hide annotations', hidden ? 'Pins and areas are hidden · H' : 'Pins and areas stay on the page · H', hidden), () => (this.setMarksHidden(!hidden), this.togglePanel(null))],
      [item({ 'data-more': 'history' }, 'history', 'Batch and History', `${n} open · Batch (L)`), () => this.toggleNotes()],
    ];
    const target = this.guest
      ? [item({ 'data-more': 'share' }, 'file', 'Share feedback', 'Preview before downloading or sending'), () => this.primaryAction()]
      : [item({ 'data-more': 'targets' }, 'chevron', 'Copy or export', `Now: ${go.label} · ${modEnter}`), () => this.togglePanel('menu')];
    for (const [b, fn] of [...items, target]) b.addEventListener('click', fn);
    this.omenuList.replaceChildren(...items.map(([b]) => b), h('div', { class: 'menu-sep', role: 'separator' }), target[0]);
  }

  renderGo() {
    if (this.guest) {
      this.goLabel.textContent = 'Share feedback';
      this.go.setAttribute('aria-label', 'Share feedback');
      this.go.setAttribute('aria-haspopup', 'dialog');
      this.go.dataset.tip = 'Share feedback';
      this.goIcon.firstChild.replaceWith(icon('file'));
      this.placeToolbar();
      return;
    }
    const t = this.defaultChoice();
    this.goLabel.textContent = t.label;
    this.go.setAttribute('aria-label', `${t.label} (${modEnter})`);
    this.go.dataset.tip = t.description;
    this.goIcon.firstChild.replaceWith(icon(t.icon));
    this.placeToolbar();
  }

  // ================================================================ Notes from older builds
  // Notes saved by an older version lack newer fields (HTML snippet, occurrences, overlaps, insertion
  // context). On Copy, fill them from the live DOM when the target is still
  // there (text edits: only while the page shows the 'before' or the live edited text); otherwise
  // the note is marked legacy and the copy says its details are unavailable.
  backfill(anns) {
    let dirty = false;
    for (const a of anns) {
      if (a.v >= NOTE_VERSION && !a.legacy) continue;
      let ok = false;
      try {
        ok = this.backfillOne(a);
      } catch (e) {
        console.warn('[hitmark] backfill failed', e);
      }
      a.v = NOTE_VERSION;
      if (ok) delete a.legacy;
      else a.legacy = true;
      dirty = true;
    }
    if (dirty) this.persist();
  }

  backfillOne(a) {
    if (a.kind === 'text') {
      const e = a.edit;
      if (!e) return false;
      const loc = this.locateEdit(a);
      if (!loc || !loc.el) return false;
      const shows = (v) => v === e.nodeBefore || v === e.nodeAfter || norm(v) === norm(e.nodeBefore) || norm(v) === norm(e.nodeAfter);
      if (!shows(loc.value)) return false;
      if (!e.html) {
        e.html = e.attr ? snippet(loc.el) : snippet(loc.el, { textFor: (n) => (n === loc.node ? e.nodeBefore : n.data) });
        const p = loc.el.parentElement;
        e.parent = p ? { tag: p.localName, selector: robustSelector(p) } : null;
      }
      if (!e.attr && !e.occurrences && loc.node) e.occurrences = this.occurrencesOf(a, loc.node);
      return true;
    }
    if (a.kind === 'point') {
      const el = this.anchorOf(a);
      if (!el || !a.anchor) return false;
      const r = el.getBoundingClientRect();
      this.pointDetails(a, el, r.left + a.anchor.dx, r.top + a.anchor.dy);
      return true;
    }
    if (a.kind === 'area') {
      const el = a.anchor ? this.anchorOf(a) : null;
      if (a.anchor && !el) return false;
      const g = this.geom(a);
      if (!g) return false;
      this.areaDetails(a, el, { left: g.x, top: g.y, w: g.w, h: g.h });
      return true;
    }
    return this.elementsOf(a).length > 0;
  }

  // ================================================================ Targets
  makeContext(batch) {
    const names = assignNames(batch);
    const atts = allAtts(batch);
    let filesP = null;
    const ctx = {
      batch,
      names,
      signal: this.lifetime.signal,
      slug: slugFor(batch),
      stamp: stamp(),
      markdown: (o) => toMarkdown(batch, o),
      html: (o) => toHTML(batch, o),
      json: (o) => toJSON(batch, o),
      files: () =>
        (filesP ||= Promise.all(atts.map(async (att) => ({ name: names.get(att.id), type: att.type, att, blob: await this.store.getBlob(att.id) }))).then((fs) => fs.filter((f) => f.blob))),
      getBlob: (att) => this.store.getBlob(att.id),
      clipboard: { write: (map) => this.clipboardWrite(map) },
      companion: { url: this.companionUrl, check: () => this.checkCompanion(), save: (o) => this.companionSave(batch, ctx, o) },
      download: (blob, name) => { if (!this.destroyed) download(blob, name); },
    };
    return ctx;
  }

  // Must be called synchronously inside the user gesture; values may be promises.
  clipboardWrite(map) {
    const entries = Object.entries(map).map(([type, v]) => [type, Promise.resolve(v).then((x) => (x instanceof Blob ? x : new Blob([String(x)], { type })))]);
    const text = entries.find(([t]) => t === 'text/plain');
    const fallback = async (err) => {
      if (!text) throw err;
      const s = await (await text[1]).text();
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(s);
          return;
        } catch {}
      }
      if (!execCopy(s, this.shadow)) throw err || new Error('Clipboard unavailable');
    };
    if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return fallback(new Error('Clipboard API unavailable'));
    try {
      const write = navigator.clipboard.write([new ClipboardItem(Object.fromEntries(entries))]);
      return write.catch(async (e) => {
        // If the payload itself failed (e.g. companion offline), surface that error.
        for (const [, p] of entries) await p;
        if (map['image/png']) throw e;
        return fallback(e);
      });
    } catch (e) {
      return fallback(e);
    }
  }

  async companionSave(batch, ctx, { pasteboard = false } = {}) {
    if (!this.companionUrl) throw new Error('This target needs the local companion, which is not available on this page. Use Copy or Export.');
    const files = await ctx.files();
    const fd = new FormData();
    fd.append('batch', JSON.stringify(batch, (k, v) => (k.startsWith('_') ? undefined : v)));
    if (pasteboard) fd.append('pasteboard', '1');
    for (const f of files) fd.append('file', f.blob, f.name);
    let res;
    try {
      res = await fetch(`${this.companionUrl}/api/save`, { method: 'POST', body: fd, signal: this.lifetime.signal });
    } catch {
      throw new Error(`Companion not running at ${this.companionUrl}. Start it with: npm run serve`);
    }
    const j = await res.json().catch(() => ({}));
    if (!res.ok || !j.ok) throw new Error(j.error || `Companion error (HTTP ${res.status})`);
    return j;
  }

  primaryAction(input = 'keyboard') {
    if (!this.guest) {
      if (this.ui.target === chatResolve.id) {
        return this.runTarget(this.defaultTarget(), this.batch, { resolve: true, input });
      }
      return this.runTarget(this.defaultTarget());
    }
    if (!this.loaded || this.destroyed) return;
    this.closeActive(true, true);
    this.togglePanel(null);
    this.setMode(null);
    this.guest.share(this.batch);
  }

  async runTarget(target, batch = this.batch, opts = {}) {
    if (this.guest || !target || this.busy || !this.loaded || this.destroyed || this.archiving) return;
    if (target.requires && !this.companionUrl) {
      this.showToast({ msg: `${target.label} is unavailable here`, detail: 'It needs the local companion. Use Copy or Export.', error: true });
      return;
    }
    if (batch !== this.batch) return;
    const round = batch.round;
    if (this.active) this.closeActive(true, true);
    batch.page = pageMeta();
    // The draft contains all open notes across routes. Copy status only affects presentation.
    const open = batch.annotations.slice();
    // A note with no words and nothing attached leaves the LLM guessing: say so before copying.
    const blank = target.finishes && !opts.allowBlank
      ? open.filter((a) => a.kind !== 'text' && !(a.note || '').trim() && !(a.attachments || []).length)
      : [];
    if (blank.length) {
      const n = blank.length;
      this.showToast({
        msg: `${plural(n, 'note')} ${n === 1 ? 'has' : 'have'} no description`,
        detail: n === 1 ? `Note ${blank[0].number}` : `Notes ${blank.map((a) => a.number).join(', ')}`,
        actions: [
          { label: 'Add', fn: () => this.focusAnn(blank[0]) },
          { label: 'Copy anyway', fn: () => this.runTarget(target, batch, { ...opts, allowBlank: true }) },
        ],
      });
      return;
    }
    this.backfill(open);
    const payload = { ...batch, scope: 'all', annotations: open.map((a) => ({ ...a, route: a.route || this.route })) };
    if (opts.resolve && !payload.annotations.length) return this.showToast({ msg: 'No notes to copy.' });
    if (target.finishes && !payload.annotations.length && !opts.force) {
      this.showToast({ msg: 'No notes to copy.', action: { label: 'Copy anyway', fn: () => this.runTarget(target, batch, { ...opts, force: true }) } });
      return;
    }
    const signatures = opts.resolve && new Map(open.map((a) => [a.id, copySignature(a)]));
    if (signatures) payload.annotations = payload.annotations.map(cloneAnn);
    this.busy = true;
    this.send.setAttribute('data-busy', '');
    let res;
    try {
      res = await target.run(this.makeContext(payload));
      // SDK targets can deliver outside ctx.clipboard and return void or just a
      // message. Trust completion unless the target explicitly reports failure.
      if (res?.ok === false) throw new Error(res.detail || res.message || 'The target reported a failure.');
    } catch (e) {
      if (!this.destroyed) this.showToast({ msg: `${target.label} failed`, detail: e?.message || String(e), error: true });
      return;
    } finally {
      this.busy = false;
      this.send.removeAttribute('data-busy');
      this.retryRefresh();
    }
    if (this.destroyed) return;
    const entry = { target: target.id, label: target.label, at: Date.now(), detail: res?.detail || '', scope: payload.scope, n: payload.annotations.length };
    let msg = res?.message || 'Done';
    if (target.finishes) {
      if (!res?.message) msg = `Copied ${plural(entry.n, 'note')}`;
      if (this.batch.round !== round || this.archiving) {
        this.showToast({ msg, ok: true });
        return res;
      }
      // A partial resolve can replace the draft while the clipboard write is pending.
      batch = this.batch;
      batch.copies = [...(batch.copies || []), entry];
      batch.copiedAt = entry.at;
      const sent = signatures ? batch.annotations.filter(a => signatures.get(a.id) === copySignature(a)) : open;
      for (const a of sent) {
        a.copiedAt = entry.at;
        a.fp = this.fingerprint(a);
        delete a.changed;
        delete a.fixed;
      }
      delete batch.fixDismissed;
      this.persist();
      if (signatures) {
        this.lastResult = { target: target.id, ...res };
        const count = await this.resolveCopied(signatures);
        if (!sent.length) {
          await this.flush();
          const kept = batch.annotations.length;
          this.showToast({ msg, detail: `${plural(kept, 'note')} changed while copying and ${kept === 1 ? 'was' : 'were'} kept open` });
        } else if (count && opts.input === 'keyboard') this.toast.querySelector('.btn').focus({ preventScroll: true });
        return res;
      }
      await this.flush();
      this.schedule();
      if (this.panel === 'list') this.renderList();
    }
    if (this.destroyed) return;
    this.goIcon.setAttribute('data-done', '');
    this.clearAfter(this.goT);
    this.goT = this.after(() => this.goIcon.removeAttribute('data-done'), 1600);
    this.lastResult = { target: target.id, ...res };
    this.showToast({ msg, detail: res?.detail, ok: true });
    return res;
  }

  // ================================================================ Layout loop
  schedule() {
    if (!this.raf) this.raf = this.frame(() => ((this.raf = 0), this.layout()));
  }

  layout() {
    if (this.previewAnn) this.positionHistoryPreview();
    this.drawHighlight();
    this.drawEdits();
    this.drawOutlines();
    this.drawPins();
    if (this.active) this.placePop();
  }

  setChip(label, dims, left, top, bottom) {
    this.chip.firstChild.textContent = label;
    this.chip.lastChild.textContent = dims;
    this.chip.setAttribute('data-on', '');
    const cw = this.chip.offsetWidth;
    const y = top - 28 >= 4 ? top - 28 : Math.min(bottom + 6, innerHeight - 28);
    this.chip.style.transform = `translate(${clamp(left, 4, innerWidth - cw - 4)}px, ${Math.max(4, y)}px)`;
  }

  drawHighlight() {
    if (this.drag?.area) return;
    const el = this.mode && !this.drag && !this.editing ? this.hoverEl : null;
    this.ehl.removeAttribute('data-on');
    if (!el || !el.isConnected || this.active) {
      this.chip.removeAttribute('data-on');
      return;
    }
    const r = el.getBoundingClientRect();
    if (this.mode === 'text') {
      // Neutral outline + hint on text you can edit; nothing on elements without text of their own.
      const t = this.editTarget(el);
      if (!t) return this.chip.removeAttribute('data-on');
      const tr = t.getBoundingClientRect();
      place(this.ehl, { x: tr.left - 3, y: tr.top - 2, w: tr.width + 6, h: tr.height + 4 });
      this.ehl.setAttribute('data-on', '');
      this.setChip(shortLabel(t), fieldAttr(t) === 'placeholder' ? 'Click to edit placeholder' : 'Click to edit', tr.left - 3, tr.top - 2, tr.bottom + 2);
      return;
    }
    if (this.mode === 'point') {
      const p = this.pointer || { x: r.left, y: r.top };
      this.setChip(shortLabel(el), `${Math.round(p.x + scrollX)}, ${Math.round(p.y + scrollY)}`, p.x + 14, p.y + 18, p.y + 18);
      this.chip.style.transform = `translate(${clamp(p.x + 14, 4, innerWidth - this.chip.offsetWidth - 4)}px, ${clamp(p.y + 18, 4, innerHeight - 28)}px)`;
      return;
    }
  }

  drawOutlines() {
    // Persistent marks: area rectangles.
    // Keyed by note id, never reused by index: a leaving area must not hand its element (mid-fade)
    // to another area somewhere else on the page.
    const want = new Map();
    for (const a of this.batch.annotations.concat(this.active?.ann.draft ? [this.active.ann] : [])) {
      if (a.detached || a.kind !== 'area' || this.settling || !this.isHere(a)) continue;
      const g = this.geom(a);
      if (g && this.moving?.ann === a) Object.assign(g, { x: this.moving.x, y: this.moving.y });
      if (g) want.set(a.id, [a, g]);
    }
    for (const m of [...this.marks.children]) if (!want.has(m.dataset.id)) m.remove();
    for (const [id, [a, g]] of want) {
      let m = this.marks.querySelector(`[data-id="${id}"]`);
      if (!m) {
        m = h('div', { class: 'outline', 'data-mark': '', 'data-id': id });
        this.bindMark(m);
        this.marks.append(m);
      }
      place(m, g, this.active?.ann === a || id === this.selectedArea);
      m.toggleAttribute('data-hover', !a.draft && (this.hoverArea === id || this.hoverPin?.id === id || this.focusPin === id));
    }

    const selected = want.get(this.selectedArea);
    this.areaHandles.hidden = !selected;
    if (selected) place(this.areaHandles, selected[1]);
    else {
      this.selectedArea = null;
      if (this.drag?.ann) this.cancelDrag();
    }

    const els = [];
    if (this.active && this.active.ann.kind === 'element') els.push(...this.elementsOf(this.active.ann));
    if (this.moving) {
      const { ann, x, y } = this.moving;
      const el = this.elementAt(x, y);
      if (el) els.push((ann.area && this.areaContainer({ left: x, top: y, w: ann.area.w, h: ann.area.h })) || el);
    }
    if (!this.moving && this.hoverPin && this.hoverPin.kind !== 'area') els.push(...this.elementsOf(this.hoverPin));
    const uniq = [...new Set(els)].filter((e) => e.isConnected);
    sync(this.outlines, uniq.length, () => h('div', { class: 'outline' }));
    uniq.forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const o = this.outlines.children[i];
      place(o, { x: r.left, y: r.top, w: r.width, h: r.height });
    });
  }

  scrollToPin(button) {
    if (!button.nearest) return;
    const { pin, ann } = button.nearest;
    const g = this.geom(ann);
    if (!g) return;
    const behavior = prefersReducedMotion() ? 'instant' : 'smooth';
    const el = ON_ELEMENT(ann) && this.elementsOf(ann)[0];
    if (el) el.scrollIntoView({ block: 'center', behavior });
    else scrollBy({ top: g.y + Math.min(g.h, innerHeight / 2) / 2 - innerHeight / 2, behavior });
    this.edgeTarget = pin;
    this.clearAfter(this.edgeTimer);
    this.edgeTimer = this.after(() => (this.edgeTarget = null), 2500);
    this.schedule();
  }

  nearestGrip(x, y) {
    let best = null;
    let distance = Infinity;
    // Hit testing visits grips from front to back, so ties keep the top grip.
    for (const grip of this.pins.getRootNode().elementsFromPoint(x, y)) {
      if (!grip.matches('.grip')) continue;
      const box = this.pinBoxes.get(grip.dataset.id);
      if (!box) continue;
      const d = Math.hypot(box.ax - x, box.ay - y);
      if (d >= distance) continue;
      const ann = this.batch.annotations.find((a) => a.id === grip.dataset.id);
      if (!this.movable(ann) || ann.kind !== 'point') continue;
      best = { pin: grip.previousElementSibling, handle: grip, ann, box };
      distance = d;
    }
    return best;
  }

  drawPins() {
    const anns = this.batch.annotations.slice();
    if (this.active?.ann.draft) anns.push(this.active.ann);
    // Keep numbers stable even when a detached note has no pin.
    const counts = [0, 0];
    const nearest = [null, null];
    const want = new Map(anns.filter(a => !a.detached && !this.settling && this.isHere(a)).map(a => [a.id, a]));
    for (const pin of [...this.pins.children]) {
      if (want.has(pin.dataset.id)) continue;
      if (this.tipHandle === pin) this.hideTip();
      if (this.pinMotion?.pin === pin) this.cancelMove();
      pin.remove();
    }
    const todo = [];
    for (const [id, ann] of want) {
      let pin = this.pins.querySelector(`.pin[data-id="${id}"]`);
      if (!pin) {
        pin = h('button', { class: 'pin', type: 'button', 'data-id': id, 'data-kind': ann.kind }, h('span'), h('i', { class: 'pin-badge', 'aria-hidden': 'true' }), h('i', { class: 'cd', 'aria-hidden': 'true' }));
        pin.addEventListener('keydown', (e) => {
          if (e.code !== 'KeyR' || this.moving || this.drag?.ann || e.metaKey || e.ctrlKey || e.altKey) return;
          e.preventDefault();
          e.stopPropagation();
          this.resolveAnn(this.batch.annotations.find((x) => x.id === id));
        });
        const down = (e) => {
          e.stopPropagation();
          this.hideTip();
          if (e.button !== 0 || this.pinDown || this.drag) return;
          this.draggedPin = null;
          if (this.ui.collapsed || this.ui.marksHidden || this.peek || this.ui.hidden) return;
          let target;
          if (e.currentTarget !== pin) {
            target = this.nearestGrip(e.clientX, e.clientY);
            if (!target) return;
            target.handle.setPointerCapture(e.pointerId);
          } else {
            const ann = this.batch.annotations.find((a) => a.id === id);
            const box = this.pinBoxes.get(id);
            if (!this.movable(ann) || !box) return;
            target = { pin, handle: pin, ann, box };
          }
          const { ann, box } = target;
          const origin = ann.kind === 'area' ? this.geom(ann) : { x: box.ax, y: box.ay };
          this.pinDown = { ...target, pointerId: e.pointerId, x: e.clientX, y: e.clientY, origin };
        };
        const click = (e) => {
          if (this.moving || this.drag?.ann || (this.draggedPin === pin && e.detail)) return;
          const a = this.batch.annotations.find((x) => x.id === id);
          if (a) this.active?.ann === a ? this.closeActive(true) : this.openPop(a);
        };
        pin.addEventListener('pointerdown', down);
        pin.addEventListener('click', click);
        this.pins.append(pin);
        const handle = ann.kind === 'point' ? h('span', { class: 'grip', 'data-id': id, 'aria-hidden': 'true' }) : pin;
        if (handle !== pin) {
          handle.addEventListener('pointerdown', down);
          handle.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
          });
          this.pins.append(handle);
        }
        handle.addEventListener('pointerenter', (e) => {
          if (e.buttons || this.ui.moves >= MOVE_HINT_LIMIT || !pin.hasAttribute('data-movable') || this.pinDown || this.pinMotion || this.drag || this.endDrag) return;
          if (!this.ui.collapsed && !this.ui.hidden && !this.ui.marksHidden && !this.peek) this.showTip(handle, true, pin);
        });
        handle.addEventListener('pointerleave', () => {
          if (this.tipHandle === handle) this.hideTip();
        });
        pin.addEventListener('pointerenter', () => ((this.hoverPin = this.batch.annotations.find((x) => x.id === id)), this.schedule()));
        pin.addEventListener('focus', () => ((this.focusPin = id), this.schedule()));
        pin.addEventListener('blur', () => ((this.focusPin = null), this.schedule()));
        pin.addEventListener('pointerleave', () => ((this.hoverPin = null), this.schedule()));
      }
      const copied = !!ann.copiedAt;
      const state = copied ? 'Copied' : '';
      const number = ann.number ?? this.creationDraft().nextNumber;
      pin.firstChild.textContent = String(number);
      pin.toggleAttribute('data-movable', !!this.movable(ann));
      pin.toggleAttribute('data-copied', copied);
      pin.toggleAttribute('data-changed', !!ann.changed);
      pin.toggleAttribute('data-new', isNewSinceCopy(this.batch, ann));
      pin.title = ann.changed ? 'Changed, check it' : state;
      pin.setAttribute('aria-label', `Note ${number}${state ? ' (' + state.toLowerCase() + ')' : ''}${ann.changed ? ' (changed, check it)' : ''}${ann.note ? ': ' + ann.note.slice(0, 60) : ''}. Press R to resolve.`);
      if (this.mode === 'point' && ann.kind === 'area') pin.setAttribute('aria-description', `Arrows move, ${altKey} and arrows resize. Hold Shift for 10 pixels.`);
      else pin.removeAttribute('aria-description');
      pin.toggleAttribute('data-active', this.active?.ann === ann);
      const g = this.geom(ann);
      if (g && !ann.draft && (g.y + g.h < 0 || g.y >= innerHeight)) {
        const dir = g.y < 0 ? 0 : 1;
        const distance = dir ? g.y - innerHeight : -g.y - g.h;
        counts[dir]++;
        if (!nearest[dir] || distance < nearest[dir].distance) nearest[dir] = { pin, ann, distance };
      }
      const visible = this.moving?.pin === pin || (g && g.y + g.h > -24 && g.y < innerHeight + 24 && g.x + g.w > -24 && g.x < innerWidth + 24);
      pin.toggleAttribute('data-hidden', !visible || !!this.ui.collapsed);
      if (!visible && this.pinMotion?.pin === pin) this.pinMotion.stop();
      if (visible && g && !this.ui.collapsed) todo.push([pin, ann, g]);
    }
    this.edges.forEach((button, dir) => {
      const n = counts[dir];
      button.nearest = nearest[dir];
      if (button.count === n) return;
      button.count = n;
      button.hidden = !n;
      button.textContent = `${dir ? '↓' : '↑'} ${n}`;
      button.setAttribute('aria-label', `${plural(n, 'note')} ${button.dataset.dir}, scroll to the nearest`);
    });
    this.placePins(todo);
    // Let the layout loop reveal and position the destination before moving focus.
    const target = this.edgeTarget;
    if (target && !this.ui.hidden && !this.ui.marksHidden && !this.peek && todo.some(([pin, , g]) => pin === target && g.y < innerHeight && g.y + g.h >= 0)) {
      this.edgeTarget = null;
      target.focus({ preventScroll: true });
      target.setAttribute('data-highlight', '');
      this.after(() => target.removeAttribute('data-highlight'), 1200);
    }
  }

  // Bodies go next to their anchor (tip dot / box corner), never over the text or controls it marks,
  // and never on another pin. Writes only --x/--y (translate) and the tip offset: no transitions.
  placePins(todo) {
    const vw = innerWidth;
    const vh = innerHeight;
    const coarse = matchMedia('(pointer: coarse)').matches;
    const gap = coarse ? 18 : 14;
    // One layout read for every width, after all content writes above.
    const sizes = todo.map(([pin]) => [pin.offsetWidth || 18, pin.offsetHeight || 18]);
    // Reserve handle hit targets just like pin bodies, including on touch screens.
    const selection = this.selectedArea && todo.find(([, ann]) => ann.id === this.selectedArea)?.[2];
    const radius = coarse ? 22 : 12;
    const placed = selection ? AREA_HANDLES.map(([, u, v]) => {
      const x = selection.x + selection.w * u / 100;
      const y = selection.y + selection.h * v / 100;
      return { l: x - radius, t: y - radius, r: x + radius, b: y + radius };
    }) : [];
    this.pinBoxes = new Map();
    const cache = (this.obsCache ||= new Map());
    const live = new Set();
    todo.forEach(([pin, ann, g], i) => {
      const [w, hh] = sizes[i];
      const anchor = ann.kind === 'point' ? { kind: 'point', x: g.x, y: g.y, gap } : { kind: 'box', box: { l: g.x, t: g.y, r: g.x + g.w, b: g.y + g.h } };
      const { near, samples } = neighbourhood(anchor, w, hh);
      const complete = near.l >= 0 && near.t >= 0 && near.r <= vw && near.b <= vh;
      const key = [Math.round(g.x + scrollX), Math.round(g.y + scrollY), Math.round(g.w), Math.round(g.h), w, vw, vh, anchor.gap, this.domVersion || 0, complete ? '' : `${scrollX},${scrollY}`].join(',');
      live.add(ann.id);
      let hit = cache.get(ann.id);
      if (!hit || hit.key !== key) {
        const o = measureObstacles(samples, near, (el) => el === this.host || el.localName === 'hitmark-overlay');
        const toDoc = (r) => ({ l: r.l + scrollX, t: r.t + scrollY, r: r.r + scrollX, b: r.b + scrollY });
        hit = { key, text: o.text.map(toDoc), inter: o.inter.map(toDoc) };
        cache.set(ann.id, hit);
      }
      const toVp = (r) => ({ l: r.l - scrollX, t: r.t - scrollY, r: r.r - scrollX, b: r.b - scrollY });
      const obs = { text: hit.text.map(toVp), inter: hit.inter.map(toVp) };
      const { q, body, ax, ay } = choose(anchor, w, hh, obs, placed, vw, vh);
      placed.push(body);
      const x = Math.round(body.l);
      const y = Math.round(body.t);
      const cx = q[1] === 'r' ? 0 : w;
      const cy = q[0] === 'd' ? 0 : hh;
      const box = { ...body, x, y, ax, ay, cx, cy };
      this.pinBoxes.set(ann.id, box);
      if (this.moving?.pin === pin) return;
      if (ann.kind === 'point') {
        const grip = pin.nextElementSibling;
        grip.dataset.q = q;
        grip.style.translate = `${ax}px ${ay}px`;
      }
      if (this.pinMotion?.pin === pin) this.pinMotion.place(box);
      pin.dataset.q = q;
      pin.style.setProperty('--x', `${x}px`);
      pin.style.setProperty('--y', `${y}px`);
      // Anchor relative to the body: the tip dot's centre and the scale origin.
      const tx = Math.round((ax - x) * 2) / 2;
      const ty = Math.round((ay - y) * 2) / 2;
      pin.style.setProperty('--tx', `${tx}px`);
      pin.style.setProperty('--ty', `${ty}px`);
      // Leader from the body's sharp corner to the tip, only when the body was pushed or clamped away.
      const len = Math.hypot(tx - cx, ty - cy);
      const lead = ann.kind === 'point' && len > (anchor.gap ?? GAP) * 1.5 + 2;
      pin.toggleAttribute('data-lead', lead);
      if (lead) {
        pin.style.setProperty('--lx', `${cx}px`);
        pin.style.setProperty('--ly', `${cy}px`);
        pin.style.setProperty('--ll', `${Math.max(0, len - 3).toFixed(1)}px`);
        pin.style.setProperty('--la', `${Math.atan2(ty - cy, tx - cx).toFixed(4)}rad`);
      }
    });
    for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
  }

  // ================================================================ Toast
  focusNotes() {
    (this.ui.collapsed ? this.dot : this.compact ? this.btn.overflow : this.btn.history).focus({ preventScroll: true });
  }

  showToast({ msg, detail, ok, error, undo, undoLabel, action, actions, onExpire }) {
    this.clearAfter(this.toastT);
    this.hideTip();
    if (this.pendingExpire) this.pendingExpire();
    this.pendingExpire = onExpire || null;
    const kids = [];
    if (ok) kids.push(icon('check'));
    if (error) kids.push(icon('close'));
    kids.push(h('span', { class: 'msg' }, msg, detail ? h('small', null, detail) : null));
    const addBtn = (label, ic, fn, keys) => {
      const b = h('button', { class: 'btn', type: 'button', title: keys ? `${label} (${keys})` : null }, ic ? icon(ic) : null, label, keys ? h('kbd', null, keys) : null);
      b.addEventListener('click', () => {
        this.pendingExpire = null;
        this.hideToast();
        fn();
      });
      kids.push(b);
    };
    if (undo) addBtn(undoLabel || 'Undo', 'undo', undo, undoKeys);
    if (action) addBtn(action.label, null, action.fn);
    for (const a of actions || []) addBtn(a.label, null, a.fn);
    if (this.toast.contains(this.shadow.activeElement)) this.focusNotes();
    this.toast.replaceChildren(...kids);
    this.toast.toggleAttribute('data-tone', false);
    if (error) this.toast.setAttribute('data-tone', 'error');
    this.toast.setAttribute('data-open', '');
    this.toast.setAttribute('role', error ? 'alert' : 'status');
    this.placeToast();
    const duration = undo || action || actions || error ? 6000 : 2600;
    const expire = () => {
      if ((undo || action || actions) && this.toast.matches(':hover, :focus-within')) this.toastT = this.after(expire, duration);
      else this.hideToast();
    };
    this.toastT = this.after(expire, duration);
  }

  placeToast() {
    const tw = this.toast.offsetWidth;
    const th = this.toast.offsetHeight;
    const { x, y, w, h: tbh, corner } = this.tb;
    const tx = corner[1] === 'r' ? x + w - tw : x;
    const ty = corner[0] === 'b' ? y - th - 8 : y + tbh + 8;
    const covered = this.panel === 'list';
    let y2 = covered ? (corner[0] === 'b' ? 8 : innerHeight - th - 8) : ty;
    if (!covered && this.fixp.hasAttribute('data-open')) {
      // Stack beside the fixed-items prompt, never over it.
      const pr = this.fixp.getBoundingClientRect();
      y2 = corner[0] === 'b' ? pr.top - th - 8 : pr.bottom + 8;
    }
    this.setXY(this.toast, clamp(tx, 8, innerWidth - tw - 8), y2);
    this.toast.style.setProperty('--origin', corner[0] === 'b' ? 'bottom center' : 'top center');
  }

  hideToast() {
    this.clearAfter(this.toastT);
    if (this.toast.contains(this.shadow.activeElement)) this.focusNotes();
    this.toast.removeAttribute('data-open');
    if (this.pendingExpire) {
      const f = this.pendingExpire;
      this.pendingExpire = null;
      f();
    }
  }

  announce(msg) {
    this.live.textContent = '';
    this.after(() => (this.live.textContent = msg), 30);
  }

  after(fn, ms) {
    if (this.destroyed) return 0;
    const id = setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
    return id;
  }

  clearAfter(id) {
    clearTimeout(id);
    this.timers.delete(id);
  }

  frame(fn) {
    if (this.destroyed) return 0;
    const id = requestAnimationFrame(() => {
      this.frames.delete(id);
      fn();
    });
    this.frames.add(id);
    return id;
  }

  destroy() {
    if (this.destroyed) return;
    this.previewHistory();
    this.cancelMove();
    if (this.active) this.closeActive(true, true);
    else if (this.saveT) this.flush();
    this.destroyed = true;
    this.lifetime.abort();
    this.endDrag?.();
    this.stopSettling?.();
    if (this.editing) this.endEditDom(this.editing, false);
    for (const ann of this.batch.annotations) this.unapplyEdit(ann);
    this.gcBlobs(true);
    (this.offs || []).forEach((f) => f());
    this.mo.disconnect();
    this.themeMo?.disconnect();
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    for (const id of this.frames) cancelAnimationFrame(id);
    this.frames.clear();
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    this.host.remove();
  }
}

function sync(container, n, make) {
  while (container.children.length < n) container.append(make());
  while (container.children.length > n) container.lastChild.remove();
}
function place(el, g, active) {
  Object.assign(el.style, { width: `${g.w}px`, height: `${g.h}px`, transform: `translate(${g.x}px, ${g.y}px)` });
  if (active !== undefined) el.toggleAttribute('data-active', !!active);
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export async function toPNG(blobOrPromise) {
  const blob = await blobOrPromise;
  if (!blob) throw new Error('Image not found');
  if (blob.type === 'image/png') return blob;
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  return new Promise((r) => c.toBlob(r, 'image/png'));
}

function execCopy(text, shadow) {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    shadow.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
