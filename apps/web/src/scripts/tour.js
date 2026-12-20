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
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const json = {
  id: 'json', label: 'Copy JSON', description: 'batch.json',
  async run(ctx) {
    await ctx.clipboard.write({ 'text/plain': ctx.json() });
    return { message: 'Copied JSON' };
  },
};

// The SDK's own panels render inside the examples, each in its own shadow root with the SDK styles.
// Only layout changes: the surfaces stay in the page flow, always open, at the dock's fixed size,
// so nothing below them moves when they load or change.
const DOCK_CSS = `
:host {
  position: relative !important; inset: auto !important; z-index: auto !important; display: block !important;
  height: var(--dock-height, auto) !important; min-height: var(--dock-min-height, 0) !important; max-width: 26rem !important;
  pointer-events: auto !important; contain: layout style !important;
}
.root { height: 100%; }
.root[data-loading] .docked { opacity: 0; }
.docked.float {
  position: relative; width: 100%; max-width: none; max-height: none;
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

// Native picking uses elementFromPoint, which cannot see a chart below the fold.
class ExampleOverlay extends Hitmark {
  constructor(options, hosts) {
    super(options);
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
    const surfaces = { list: this.list, menu: this.menu };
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
      // Confirmations opened from a docked panel appear over that panel, not beside the toolbar.
      for (const type of ['pointerdown', 'keydown']) {
        host.addEventListener(type, () => (this.dockTouch = { surface, at: performance.now() }), { capture: true, signal: this.lifetime.signal });
      }
      return root;
    });
    // Focus inside a docked panel lives in that panel's shadow root; the SDK reads focus from this.shadow.
    const shadows = Object.values(this.dockHosts).map(host => host.shadowRoot);
    this.shadow = new Proxy(this.shadow, {
      get(target, key) {
        if (key === 'activeElement') return target.activeElement ?? shadows.map(s => s.activeElement).find(Boolean) ?? null;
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
    this.applyTheme();
    this.fitToolbar(this.safeArea());
  }

  async showDocks() {
    await this.checkCompanion();
    if (this.destroyed) return;
    this.renderList();
    this.renderMenu(true);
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

  // The theme switch stays in the docked Copy menu, which is always on the page.
  fitToolbar(sa) {
    const margin = super.fitToolbar(sa);
    if (this.dockRoots && this.themeSwitch.parentNode !== this.menu) this.menu.append(this.themeSwitch);
    return margin;
  }

  // The toolbar's list and Copy-menu triggers bring the docked panel into view instead of a popover.
  togglePanel(name) {
    if (!this.dockRoots || (name !== 'list' && name !== 'menu')) return super.togglePanel(name);
    super.togglePanel(null);
    this.dockHosts[name].scrollIntoView({ block: 'center', behavior: reduceMotion() ? 'auto' : 'smooth' });
    const focus = name === 'list'
      ? this.lBody.querySelector('.item, .btn') || this.tabBatch
      : this.menuList.querySelector('[aria-checked="true"]:not([disabled])') || this.menuList.querySelector('.mi:not([disabled])');
    focus?.focus({ preventScroll: true });
  }

  placeNear(panel, anchor) {
    if (this.dockRoots && (panel === this.list || panel === this.menu)) return;
    super.placeNear(panel, anchor);
  }

  persist(save) {
    super.persist(save);
    if (this.dockRoots && this.panel !== 'list') this.renderList();
  }

  renderGo() {
    super.renderGo();
    if (this.dockRoots && this.loaded) this.renderMenu(true);
  }

  confirm(options) {
    const touch = this.dockTouch;
    super.confirm(options);
    this.confirmDock = touch && performance.now() - touch.at < 1500 ? touch.surface : null;
    this.placeConfirm();
  }

  closeConfirm() {
    this.confirmDock = null;
    super.closeConfirm();
  }

  placeConfirm() {
    if (!this.confirmDock || !this.confirmEl.hasAttribute('data-open')) return;
    const r = this.confirmDock.getBoundingClientRect();
    const w = this.confirmEl.offsetWidth;
    const h = this.confirmEl.offsetHeight;
    const fit = (v, max) => Math.min(Math.max(v, 8), Math.max(8, max));
    this.setXY(this.confirmEl, fit(r.right - w - 8, innerWidth - w - 8), fit(r.bottom - h - 8, innerHeight - h - 8));
    this.confirmEl.style.setProperty('--origin', 'bottom right');
  }

  layout() {
    super.layout();
    this.placeConfirm();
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
  app.resetHistory();
  app.flush();
}

function reset(app) {
  if (app.archiving || app.busy) return;
  app.setHiddenAll(false);
  app.setCollapsed(false);
  app.setMarksHidden(false);
  if (app.batch.annotations.length) app.clearBatch();
  seed(app);
  app.showToast({ msg: 'Examples restored', detail: 'Completed rounds stay in History.' });
}

// The toolbar entrance plays once, when the page first loads on Human.
let entrance = !!get('[name=audience][value=human]')?.checked;
let overlay;
async function mount() {
  const app = overlay = new ExampleOverlay({ projectKey: 'hitmark.dev:examples:v2', targets: [json] }, docks);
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

// Areas normally keep their pixel dimensions. Only fit an unmoved, full-chart selection.
function fitChart(app) {
  const rect = chartRect();
  for (const note of app.batch.annotations) {
    if (note.kind !== 'area' || note.anchor?.selector !== '#week' || note.anchor.dx || note.anchor.dy) continue;
    if (note.area.w !== Math.round(rect.w) || note.area.h !== Math.round(rect.h)) {
      app.setAnchor(note, { rect });
    }
  }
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
