import { Hitmark } from '../../../../packages/hitmark/src/app.js';
import { css } from '../../../../packages/hitmark/src/css.js';
import { routeKey } from '../../../../packages/hitmark/src/store.js';
import { changedSegment } from '../../../../packages/hitmark/src/textedit.js';
import { playEntrance } from './entrance.js';

const get = selector => document.querySelector(selector);
const week = get('#week');
const duration = get('#duration');
const headline = get('#headline');
const resetButton = get('#reset');
const docks = { list: get('[data-dock=list]'), menu: get('[data-dock=menu]') };

// The SDK's own panels render inside the examples, each in its own shadow root with the SDK styles.
// Only layout changes: the surfaces stay in the page flow, always open, at their native width and the
// dock's reserved height, so nothing below them moves when they load or change.
const DOCK_CSS = `
:host {
  position: relative !important; inset: auto !important; z-index: auto !important; display: block !important;
  height: var(--dock-height, auto) !important; min-height: var(--dock-min-height, 0) !important; max-width: 26rem !important;
  pointer-events: auto !important; contain: layout style !important;
}
.root { height: 100%; }
.root[data-loading] .docked { opacity: 0; }
.docked.float {
  position: relative; max-width: 100%; max-height: none;
  opacity: 1; visibility: visible; translate: none; scale: 1; pointer-events: auto;
  transition: opacity 180ms ease;
}
.docked.panel { height: 100%; }
.docked [data-close] { display: none; }
/* In the page flow there is nothing to blur; the SDK's own opaque surface (its no-blur fallback)
   keeps the same contrast without a backdrop filter repainting on every scroll. */
.docked.surface { -webkit-backdrop-filter: none; backdrop-filter: none; background: var(--bg-raised); }
.docked.panel .panel-head { padding-inline-end: 12px; }
.docked.panel .panel-body { flex: 1; }
`;

// The SDK surfaces a view is made of. The toolbar's popovers use the SDK's own; the docks use copies of
// them that the same instance renders from the same state and drives through the same SDK methods.
const VIEW = ['list', 'lBody', 'lCount', 'lFoot', 'lClear', 'lResolve', 'tabBatch', 'tabHist', 'menu', 'menuList'];
const pathOf = (root, node) => {
  const path = [];
  for (; node !== root; node = node.parentNode) path.unshift([...node.parentNode.childNodes].indexOf(node));
  return path;
};
const at = (root, path) => path.reduce((node, i) => node.childNodes[i], root);

// Native picking uses elementFromPoint, which cannot see a chart below the fold.
class ExampleOverlay extends Hitmark {
  constructor(options, hosts) {
    super(options);
    // A Copy default the SDK no longer offers (the site's old Copy JSON) falls back to Copy; save that.
    if (this.store.loadUI().target !== this.ui.target) this.store.saveUI(this.ui);
    this.dockHosts = hosts;
    this.attachDocks();
  }

  // Campaign query parameters do not identify separate examples on the Human page.
  get route() { return this._route; }
  set route(value) { this._route = value.split('?')[0]; }
  onRouteMaybe() {
    queueMicrotask(() => !this.destroyed && routeKey().split('?')[0] !== this.route && this.routeChanged());
  }

  areaContainer(rect) {
    return rect.element ?? super.areaContainer(rect);
  }

  attachDocks() {
    const native = Object.fromEntries(VIEW.map(key => [key, this[key]]));
    const copies = new Map([[native.list, native.list.cloneNode(true)], [native.menu, native.menu.cloneNode(true)]]);
    const copyOf = node => {
      for (const [root, copy] of copies) if (root.contains(node)) return at(copy, pathOf(root, node));
    };
    const dock = Object.fromEntries(VIEW.map(key => [key, copyOf(native[key])]));
    // The theme row moves between the Copy menu and More; the dock keeps its own row (see syncDockTheme).
    dock.menu.querySelector('.theme-row')?.remove();
    this.dockTheme = this.themeSwitch.cloneNode(true);
    this.dockThemeBtns = [...this.dockTheme.querySelectorAll('[data-theme]')];
    this.views = { native, dock };
    this.bindDock(dock);

    const surfaces = { list: dock.list, menu: dock.menu };
    this.dockRoots = Object.entries(this.dockHosts).map(([name, host]) => {
      const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = css + DOCK_CSS;
      const root = document.createElement('div');
      root.className = 'root';
      root.toggleAttribute('data-loading', true);
      const surface = surfaces[name];
      surface.classList.add('docked');
      surface.setAttribute('role', 'region');
      surface.setAttribute('aria-label', name === 'list' ? 'Batch and history panel' : 'Copy or export menu');
      root.append(surface);
      shadow.replaceChildren(style, root);
      // Moving into a dock while a toolbar popover is open dismisses it, as any press outside does.
      host.addEventListener('focusin', () => this.view === native && this.togglePanel(null), { signal: this.lifetime.signal });
      return root;
    });
    // Focus inside a docked panel lives in that panel's shadow root; the SDK reads focus from this.shadow.
    // While the docks repeat a render, nothing there is focused, so it never takes focus from the popover.
    const shadows = Object.values(this.dockHosts).map(host => host.shadowRoot);
    const app = this;
    this.shadow = new Proxy(this.shadow, {
      get(target, key) {
        if (key === 'activeElement') {
          if (app.mirroring) return null;
          return target.activeElement ?? shadows.map(s => s.activeElement).find(Boolean) ?? null;
        }
        const value = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    // Loading and archiving make the overlay inert; the docked panels follow it.
    const syncInert = () => {
      for (const host of Object.values(this.dockHosts)) host.inert = this.host.inert;
    };
    this.inertSync = new MutationObserver(syncInert);
    this.inertSync.observe(this.host, { attributes: true, attributeFilter: ['inert'] });
    syncInert();
    this.useView(dock);
    this.syncDockTheme();
    this.applyTheme();
  }

  // The docks' own controls, bound like the SDK binds its panels (app.js, "List" and "Menu"). Each press
  // runs once, in the dock it happened in: a press or focus there first closes any toolbar popover.
  bindDock(dock) {
    const signal = this.lifetime.signal;
    const on = (el, type, fn) => el.addEventListener(type, fn, { signal });
    on(dock.tabBatch, 'click', () => this.setTab('batch'));
    on(dock.tabHist, 'click', () => this.setTab('history'));
    on(dock.lClear, 'click', () => this.confirmDelete(dock.lClear));
    on(dock.lResolve, 'click', () => this.resolveAll({ fromBatch: true }));
    // Arrow keys move between notes; Delete (or ⌘⌫) asks to delete the focused open note.
    on(dock.lBody, 'keydown', e => {
      const items = [...dock.lBody.querySelectorAll('.history-note, .item')]
        .filter(el => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
      const i = items.indexOf(this.shadow.activeElement);
      if (i < 0) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        items[Math.min(Math.max(i + (e.key === 'ArrowDown' ? 1 : -1), 0), items.length - 1)].focus();
      } else if (this.tab === 'batch' && ((e.key === 'Backspace' && (e.metaKey || e.ctrlKey)) || e.key === 'Delete')) {
        e.preventDefault();
        const ann = this.batch.annotations.find(a => a.id === items[i].dataset.id);
        if (ann) this.confirmDelete(items[i], ann, i);
      }
    });
    // Arrow keys, Home and End move through the choices; Tab goes on to the dock's theme row.
    on(dock.menu, 'keydown', e => {
      const items = [...dock.menuList.querySelectorAll('.mi:not([disabled]), .capoff button')];
      const i = items.indexOf(this.shadow.activeElement);
      if (i < 0) return;
      if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        items[e.key === 'Home' ? 0 : items.length - 1].focus();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      }
    });
    on(this.dockTheme, 'click', e => {
      const b = e.target.closest('[data-theme]');
      if (b) this.setThemePref(b.dataset.theme);
    });
    on(this.dockTheme, 'keydown', e => {
      const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
      if (!d) return;
      e.preventDefault();
      e.stopPropagation();
      const buttons = this.dockThemeBtns;
      const i = buttons.findIndex(b => b.dataset.theme === (this.ui.theme || 'auto'));
      const next = buttons[(i + d + buttons.length) % buttons.length];
      this.setThemePref(next.dataset.theme);
      next.focus({ preventScroll: true });
    });
  }

  // With no toolbar popover open, the SDK works on the docks. Opening one switches it to its own surfaces.
  useView(view) {
    Object.assign(this, view);
    this.view = view;
  }

  inView(view, fn) {
    const previous = this.view;
    if (previous === view) return fn();
    this.useView(view);
    try {
      return fn();
    } finally {
      this.useView(previous);
    }
  }

  // The open popover renders itself; the docks then repeat that render from the same state.
  mirror(fn) {
    if (!this.views || this.view !== this.views.native || this.mirroring) return;
    this.mirroring = true;
    try {
      this.inView(this.views.dock, fn);
    } finally {
      this.mirroring = false;
    }
  }

  async showDocks() {
    await this.checkCompanion();
    if (this.destroyed) return;
    this.inView(this.views.dock, () => {
      this.renderList();
      this.renderMenu(true);
    });
    for (const root of this.dockRoots) root.removeAttribute('data-loading');
  }

  applyTheme() {
    super.applyTheme();
    for (const root of this.dockRoots ?? []) {
      if (root.dataset.chrome === this.root.dataset.chrome && root.dataset.page === this.root.dataset.page) continue;
      root.setAttribute('data-theme-switch', '');
      root.dataset.chrome = this.root.dataset.chrome;
      root.dataset.page = this.root.dataset.page;
      void getComputedStyle(root).color;
      root.removeAttribute('data-theme-switch');
    }
  }

  // The docked menu shows the theme row where the SDK does: in the Copy menu on a full toolbar.
  syncDockTheme() {
    if (!this.views) return;
    if (this.views.native.menu.contains(this.themeSwitch)) this.views.dock.menu.append(this.dockTheme);
    else this.dockTheme.remove();
    const value = this.ui.theme || 'auto';
    for (const b of this.dockThemeBtns) {
      b.setAttribute('aria-checked', String(b.dataset.theme === value));
      b.tabIndex = b.dataset.theme === value ? 0 : -1;
    }
  }

  renderThemeSwitch() {
    super.renderThemeSwitch();
    this.syncDockTheme();
  }

  fitToolbar(...args) {
    if (!this.views) return super.fitToolbar(...args);
    const margin = this.inView(this.views.native, () => super.fitToolbar(...args));
    this.syncDockTheme();
    return margin;
  }

  // The toolbar's Batch/History and Copy triggers open the SDK's own popovers, beside the toolbar.
  togglePanel(name, tab) {
    if (!this.views) return super.togglePanel(name, tab);
    this.cancelDelete?.();
    const selection = this.historySelection;
    if (name === 'list' || name === 'menu') this.useView(this.views.native);
    super.togglePanel(name, tab);
    if (this.panel === 'list' || this.panel === 'menu') return;
    this.useView(this.views.dock);
    // The docked list still shows the History note that was open in it (or in the popover).
    this.historySelection = selection;
  }

  syncDockTabs() {
    this.tabBatch.setAttribute('aria-selected', String(this.tab === 'batch'));
    this.tabHist.setAttribute('aria-selected', String(this.tab === 'history'));
  }

  renderList() {
    this.renderingList = true;
    try {
      super.renderList();
    } finally {
      this.renderingList = false;
    }
    this.mirror(() => (this.syncDockTabs(), super.renderList()));
  }

  renderHistory(reveal) {
    super.renderHistory(reveal);
    if (!this.renderingList) this.mirror(() => super.renderList());
  }

  renderMenu(checked) {
    super.renderMenu(checked);
    this.mirror(() => super.renderMenu(true));
  }

  // A repeated render must not reveal, preview or scroll again: the popover already did.
  previewHistory(...args) {
    if (!this.mirroring) return super.previewHistory(...args);
  }

  positionHistoryPreview(g) {
    if (!this.views || this.historyPreview) return super.positionHistoryPreview(g);
    // History previews sit just before the SDK's own list, also while a docked list is the active one.
    const insert = this.root.insertBefore;
    this.root.insertBefore = (node, ref) => insert.call(this.root, node, ref?.parentNode === this.root ? ref : this.views.native.list);
    try {
      return super.positionHistoryPreview(g);
    } finally {
      delete this.root.insertBefore;
    }
  }

  placeNear(panel, anchor) {
    if (this.views && (panel === this.views.dock.list || panel === this.views.dock.menu)) return;
    super.placeNear(panel, anchor);
  }

  persist(save) {
    super.persist(save);
    if (this.views && this.panel !== 'list') this.renderList();
  }

  renderGo() {
    super.renderGo();
    if (this.views && this.loaded) this.renderMenu(true);
  }

  // Delete confirmations sit inside their panel, positioned from the floating panel's --x and --y.
  // A docked panel scrolls with the page, so give it the same coordinates from its live box.
  confirmDelete(trigger, ann, rowIndex) {
    this.placeDockedConfirm(trigger.closest('.docked'));
    super.confirmDelete(trigger, ann, rowIndex);
  }

  placeDockedConfirm(surface = this.list.querySelector('.delete-confirm[open]') && this.list) {
    if (!surface?.classList.contains('docked')) return;
    const r = surface.getBoundingClientRect();
    surface.style.setProperty('--x', r.left + 'px');
    surface.style.setProperty('--y', r.top + 'px');
    surface.style.setProperty('--anchor-height', r.height + 'px');
  }

  layout() {
    super.layout();
    this.placeDockedConfirm();
  }

  destroy() {
    this.inertSync?.disconnect();
    super.destroy();
    for (const host of Object.values(this.dockHosts)) {
      host.shadowRoot?.replaceChildren();
      host.inert = false;
    }
  }
}

function chartRect() {
  const { left, top, width, height } = week.getBoundingClientRect();
  return { element: week, left, top, w: width, h: height };
}

function seed(app) {
  const r = duration.getBoundingClientRect();
  const inset = parseFloat(getComputedStyle(duration).paddingLeft) / 2;
  const point = app.draft('point', { el: duration, x: r.left + inset, y: r.top + r.height / 2 });
  point.note = 'Show the full duration, including the fade-out.';
  app.changed(point);

  const area = app.draft('area', { rect: chartRect() });
  area.note = 'Show the exact play count above each bar.';
  app.changed(area);
  saveFit(area);

  const before = headline.textContent;
  const after = 'Live with Mira Sol';
  const text = app.draft('text', { elements: [headline] });
  text.note = 'Lead with the artist’s name.';
  text.edit = {
    ...app.sourceOf(headline), attr: null, textIndex: 0, before, after,
    nodeBefore: before, nodeAfter: after, segment: changedSegment(before, after),
  };
  app.syncEdit(text);
  app.changed(text);
  // The restored examples start a fresh undo history.
  app.undoStack = [];
  app.redoStack = [];
  app.gcBlobs();
  app.flush();
}

function reset(app) {
  if (app.archiving || app.busy) return;
  app.setHiddenAll(false);
  app.setCollapsed(false);
  app.setMarksHidden(false);
  if (app.batch.annotations.length) app.clearBatch();
  // Restored examples start again at #1, as after resolving the last open note.
  app.batch.nextNumber = 1;
  seed(app);
  app.showToast({ msg: 'Examples restored', detail: 'Resolved notes stay in History.' });
}

// The toolbar entrance plays once, when the page first loads on Human, and again from the period.
let entrance = !!get('[name=audience][value=human]')?.checked;
let overlay;
get('.hero-replay')?.addEventListener('click', () => {
  if (!overlay || overlay.destroyed) return;
  if (overlay.panel) overlay.togglePanel(null);
  playEntrance(overlay, get('.hero-period'));
});
async function mount() {
  const app = overlay = new ExampleOverlay({ projectKey: 'hitmark.dev:examples:v2' }, docks);
  if (entrance) playEntrance(app, get('.hero-period'));
  entrance = false;
  await app.ready;
  if (app.destroyed) return;
  if (!app.batch.annotations.length && !app.history.length) seed(app);
  resetButton.addEventListener('click', () => reset(app), { signal: app.lifetime.signal });
  resetButton.disabled = false;
  fitChart(app);
  await app.showDocks();
}

// Areas normally keep their pixel dimensions. Only the seeded chart area follows the chart, and
// only while it still has the size it was last fitted to: a move or resize by the reader is kept.
// The fitted size lives in site storage, so the SDK's notes, copies and exports stay unchanged.
const FIT_KEY = 'hitmark.dev:examples:v2:fit';

function loadFit() {
  try { return JSON.parse(localStorage.getItem(FIT_KEY)); } catch { return null; }
}

function saveFit(note) {
  const fit = { id: note.id, w: note.area.w, h: note.area.h };
  try { localStorage.setItem(FIT_KEY, JSON.stringify(fit)); } catch {}
  return fit;
}

function fitChart(app) {
  const rect = chartRect();
  const w = Math.round(rect.w), h = Math.round(rect.h);
  let fit = loadFit();
  let refit = false;
  for (const note of app.batch.annotations) {
    if (note.kind !== 'area' || note.anchor?.selector !== '#week' || note.anchor.dx || note.anchor.dy) continue;
    // A chart note saved before fitted sizes were stored counts as unedited only while it matches the chart.
    if (!fit && note.area.w === w && note.area.h === h) fit = saveFit(note);
    if (fit?.id !== note.id || note.area.w !== fit.w || note.area.h !== fit.h) continue;
    if (note.area.w === w && note.area.h === h) continue;
    app.setAnchor(note, { rect });
    fit = saveFit(note);
    refit = true;
  }
  // Save a refit at once, so after a reload the stored note still matches its fitted size.
  if (refit) app.flush();
  app.schedule();
}

const observer = new ResizeObserver(() => {
  if (!week.offsetWidth) {
    overlay?.destroy();
    overlay = null;
    entrance = false;
    resetButton.disabled = true;
  } else if (!overlay) mount();
  else if (overlay.loaded) fitChart(overlay);
});
document.fonts.ready.then(() => observer.observe(week));
