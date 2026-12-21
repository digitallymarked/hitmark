// npm run web:test · set SHOTS_DIR for render evidence (full pages, cards, docked panels, entrance frames).
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { serveDist } from './serve-dist.mjs';

const shots = process.env.SHOTS_DIR;
if (shots) await mkdir(shots, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ headless: true });
const url = server.base;
const guide = await (await fetch(url + '/llms.txt')).text();
assert.match(guide, /^# hitmark/);
assert.match(guide, /npm install -D hitmark/);
const block = lang => guide.split('```' + lang + '\n')[1].split('```')[0].trim();
const host = 'hitmark-overlay';
const LIST = '[data-dock=list]';
const MENU = '[data-dock=menu]';
const UI_KEY = 'hitmark:v2:project:"hitmark.dev:examples:v2":ui';

// Runs before page code. Records the toolbar's computed state when the SDK inserts it, the toolbar
// and entrance state in every frame, entrance canvases, hidden-period frames, layout shifts and the
// docks' reserved boxes before any script touches them.
function probes() {
  const rec = window.__rec = { inserted: null, frames: [], canvas: 0, periodHidden: 0, shifts: [], docks: null };
  window.__entranceTrace = [];
  const toolbar = () => document.querySelector('hitmark-overlay')?.shadowRoot?.querySelector('.toolbar');
  new MutationObserver(list => {
    for (const m of list) for (const n of m.addedNodes) {
      if (n.localName === 'hitmark-overlay' && !rec.inserted) {
        const cs = getComputedStyle(toolbar());
        rec.inserted = { visibility: cs.visibility, opacity: cs.opacity };
      }
      if (n.localName === 'canvas') rec.canvas++;
    }
  }).observe(document, { childList: true, subtree: true });
  const tick = () => {
    const tb = toolbar();
    if (tb) {
      const cs = getComputedStyle(tb);
      const period = document.querySelector('.hero-period');
      if (period && getComputedStyle(period).visibility === 'hidden') rec.periodHidden++;
      rec.frames.push({ state: tb.getRootNode().host.dataset.entrance || '', visibility: cs.visibility, opacity: Number(cs.opacity) });
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  // Page content only: shifts inside shadow roots report no node (the SDK's own toolbar expand
  // animates its insets, and its pins settle from the origin), while a dock that changed size would
  // move the light-DOM content after it.
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) {
      const nodes = e.sources.filter(s => s.node).map(s => s.node.id || s.node.className || s.node.nodeName);
      if (!e.hadRecentInput && nodes.length) rec.shifts.push({ value: e.value, nodes });
    }
  }).observe({ type: 'layout-shift', buffered: true });
  document.addEventListener('DOMContentLoaded', () => {
    rec.docks = [...document.querySelectorAll('.sdk-dock')].map(d => d.getBoundingClientRect().toJSON());
  });
}

async function newPage({ width, scheme, reduced, touch = width < 768, height = touch ? 844 : 900, ui }) {
  const page = await browser.newPage({ viewport: { width, height }, colorScheme: scheme,
    reducedMotion: reduced ? 'reduce' : 'no-preference', hasTouch: touch, isMobile: touch,
    permissions: ['clipboard-read', 'clipboard-write'] });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
  await page.addInitScript(probes);
  if (ui) await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [UI_KEY, JSON.stringify(ui)]);
  return { page, errors };
}

const dotCenter = page => page.locator(host).evaluate(node => {
  const r = node.shadowRoot.querySelector('.dot').getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
const entranceState = page => page.evaluate(() => document.querySelector('hitmark-overlay')?.dataset.entrance ?? null);
const periodBox = page => page.locator('.hero-period').evaluate(node => node.getBoundingClientRect().toJSON());

// The entrance under a paused page clock: rAF, timers and performance.now advance 16 ms per step.
async function entrance(name, { width = 1440, scheme = 'light', ui, during } = {}) {
  const { page, errors } = await newPage({ width, scheme, ui });
  await page.clock.install({ time: new Date('2026-12-21T09:41:00Z') });
  await page.clock.pauseAt(new Date('2026-12-21T09:41:01Z'));
  await page.goto(url + '/');
  // Fonts and IndexedDB load in real time; keep stepping the page clock until the SDK mounts.
  for (const started = Date.now(); !(await entranceState(page));) {
    assert(Date.now() - started < 10000, `${name}: entrance never started`);
    await page.clock.runFor(16);
    await new Promise(r => setTimeout(r, 10));
  }
  const { inserted } = await page.evaluate(() => window.__rec);
  assert.deepEqual(inserted, { visibility: 'hidden', opacity: '1' }, `${name}: toolbar visible when inserted`);
  const sheet = [];
  let step = 0;
  for (let state; (state = await entranceState(page)) !== 'done' && state !== 'skipped'; step++) {
    assert(step < 400, `${name}: entrance never finished`);
    if (during) await during(page, step);
    if (shots && !during && step % 3 === 0 && step < 150) sheet.push(await page.screenshot());
    await page.clock.runFor(16);
  }
  await page.clock.runFor(1000);
  const rec = await page.evaluate(() => window.__rec);
  const trace = await page.evaluate(() => window.__entranceTrace);
  // No early toolbar: hidden in every flight frame, until the burst reveals it.
  for (const f of rec.frames) if (f.state === 'flight') assert.equal(f.visibility, 'hidden', `${name}: toolbar painted during the flight`);
  assert.equal(await page.locator('canvas').count(), 0, `${name}: entrance canvas left behind`);
  await expect(page.locator('.hero-period')).toHaveCSS('visibility', 'visible');
  await expect(page.locator('.hero-period')).toHaveCSS('opacity', '1');
  const tb = await page.locator(host).evaluate(node => {
    const t = node.shadowRoot.querySelector('.toolbar');
    return { visibility: getComputedStyle(t).visibility, collapsed: t.hasAttribute('data-collapsed'), origin: t.style.transformOrigin, inert: node.shadowRoot.querySelector('.tbar-tools').inert };
  });
  assert.equal(tb.visibility, 'visible');
  assert.equal(tb.origin, '');
  assert.deepEqual(rec.shifts, [], `${name}: layout shifted`);
  assert.deepEqual(errors, []);
  return { page, rec, trace, tb, sheet };
}

function flightChecks(name, trace, dot, period, view = { width: 1440, height: 900 }) {
  const flight = trace.filter(t => t.phase === 'flight');
  const burst = trace.filter(t => t.phase === 'burst');
  assert(flight.length >= 30, `${name}: ${flight.length} flight frames`);
  assert(flight.every(p => p.x >= 0 && p.y >= 0 && p.x <= view.width && p.y <= view.height), `${name}: flight left the viewport`);
  const [a] = flight;
  assert(a.x >= period.left && a.x <= period.right && a.y >= period.top && a.y <= period.bottom, `${name}: flight starts off the period`);
  // A clear arc: the path bows away from the straight chord.
  const end = burst[0];
  const len = Math.hypot(end.tx - a.x, end.ty - a.y);
  const bow = Math.max(...flight.map(p => Math.abs((end.tx - a.x) * (a.y - p.y) - (a.x - p.x) * (end.ty - a.y)) / len));
  assert(bow > len * 0.08, `${name}: arc bow ${bow.toFixed(1)} of ${len.toFixed(1)}`);
  // Lands on the measured collapsed circle, with a small overshoot that settles back.
  assert(Math.hypot(end.tx - dot.x, end.ty - dot.y) < 0.75, `${name}: landed ${end.tx},${end.ty} vs dot ${dot.x},${dot.y}`);
  const over = Math.max(...burst.filter(t => t.t - end.t < 190).map(t => Math.hypot(t.x - t.tx, t.y - t.ty)));
  assert(over > 1.5 && over < 12, `${name}: overshoot ${over.toFixed(2)}px`);
  assert(Math.hypot(burst.at(-1).x - dot.x, burst.at(-1).y - dot.y) < 0.75, `${name}: burst did not settle on the dot`);
  return { frames: flight.length, bow: +(bow / len).toFixed(3), overshoot: +over.toFixed(2) };
}

async function entranceSuite() {
  const out = [];
  for (const scheme of ['light', 'dark']) {
    for (const width of [1440, 390]) {
      const name = `entrance ${width} ${scheme}`;
      const { page, trace, tb, sheet } = await entrance(name, { width, scheme });
      const m = flightChecks(name, trace, await dotCenter(page), await periodBox(page), page.viewportSize());
      assert.equal(tb.collapsed, false, `${name}: toolbar did not open`);
      assert.equal(tb.inert, false);
      if (shots) {
        await page.screenshot({ path: join(shots, `entrance-end-${width}-${scheme}.png`) });
        for (const [i, png] of sheet.entries()) await writeFile(join(shots, `entrance-${width}-${scheme}-${String(i).padStart(3, '0')}.png`), png);
      }
      out.push(`${width} ${scheme} ${JSON.stringify(m)}`);
      await page.close();
    }
  }
  // Saved position and collapsed state: lands top-left and stays collapsed.
  {
    const { page, trace, tb } = await entrance('saved tl collapsed', { ui: { corner: 'tl', collapsed: true } });
    const dot = await dotCenter(page);
    assert(dot.x < 80 && dot.y < 80, `saved corner ignored: ${JSON.stringify(dot)}`);
    flightChecks('saved tl', trace, dot, await periodBox(page));
    assert.equal(tb.collapsed, true, 'saved collapsed state was opened');
    await page.close();
    out.push('saved tl + collapsed');
  }
  {
    const { page, trace, tb } = await entrance('saved bl', { ui: { corner: 'bl' } });
    const dot = await dotCenter(page);
    assert(dot.x < 80 && dot.y > 800, `saved corner ignored: ${JSON.stringify(dot)}`);
    flightChecks('saved bl', trace, dot, await periodBox(page));
    assert.equal(tb.collapsed, false);
    await page.close();
    out.push('saved bl');
  }
  // Scroll mid-flight: the path is in viewport space and still lands on the dot.
  {
    const { page, trace } = await entrance('scroll', { during: (p, step) => step === 12 && p.evaluate(() => scrollBy(0, 420)) });
    assert.equal(await page.evaluate(() => scrollY), 420);
    const dot = await dotCenter(page);
    const land = trace.find(t => t.phase === 'burst');
    assert(Math.hypot(land.tx - dot.x, land.ty - dot.y) < 0.75, 'scroll moved the landing');
    await page.close();
    out.push('scroll mid-flight');
  }
  // Resize mid-flight: the target is measured every frame, so the landing follows the toolbar.
  {
    // With the page clock paused Chromium schedules no frame by itself; a screenshot runs the
    // real resize steps (the resize event) right after the viewport change.
    const { page, trace } = await entrance('resize', {
      during: async (p, step) => step === 14 && (await p.setViewportSize({ width: 1100, height: 760 }), await p.screenshot()),
    });
    const dot = await dotCenter(page);
    assert(dot.x > 1000 && dot.x < 1100 && dot.y > 690 && dot.y < 760, `toolbar not refit: ${JSON.stringify(dot)}`);
    const land = trace.find(t => t.phase === 'burst');
    assert(Math.hypot(land.tx - dot.x, land.ty - dot.y) < 0.75, 'landing did not follow the resized toolbar');
    assert(trace.some(t => t.phase === 'flight' && t.tx > 1300) && trace.some(t => t.phase === 'flight' && t.tx < 1100), 'flight did not retarget');
    await page.close();
    out.push('resize mid-flight');
  }
  // Interruption by key: straight to the final state, and the key still reaches the SDK (H hides marks).
  {
    let checked = false;
    const { page, tb } = await entrance('interrupt key', {
      during: async (p, step) => {
        if (step !== 10) return;
        await p.keyboard.press('h');
        assert.deepEqual(await p.evaluate(() => ({
          state: document.querySelector('hitmark-overlay').dataset.entrance,
          canvas: document.querySelectorAll('canvas').length,
          toolbar: getComputedStyle(document.querySelector('hitmark-overlay').shadowRoot.querySelector('.toolbar')).visibility,
          period: getComputedStyle(document.querySelector('.hero-period')).visibility,
        })), { state: 'skipped', canvas: 0, toolbar: 'visible', period: 'visible' });
        checked = true;
      },
    });
    assert(checked);
    assert.equal(tb.collapsed, false);
    assert.equal(await page.locator(host).evaluate(n => n.shadowRoot.querySelector('.root').hasAttribute('data-marks-hidden')), true, 'H did not reach the SDK');
    await page.close();
    out.push('interrupt by key');
  }
  // Interruption by pointer on a pin: the press skips the entrance and opens the note.
  {
    const { page } = await entrance('interrupt pointer', {
      during: async (p, step) => {
        if (step !== 8) return;
        const r = await p.locator(`${host} button.pin[data-kind=point]`).evaluate(n => n.getBoundingClientRect().toJSON());
        await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
      },
    });
    await expect(page.locator(`${host} .pop[data-open] textarea`)).toBeFocused();
    await page.close();
    out.push('interrupt by pointer');
  }
  // Reduced motion: no flight, no canvas, the period never leaves; the toolbar fades in.
  for (const width of [1440, 390]) {
    const { page, errors } = await newPage({ width, scheme: 'light', reduced: true });
    await page.goto(url + '/');
    await expect(page.locator(host)).toHaveAttribute('data-entrance', 'reduced');
    await page.waitForTimeout(400);
    const rec = await page.evaluate(() => window.__rec);
    assert.equal(rec.canvas, 0);
    assert.equal(rec.periodHidden, 0);
    assert.equal(rec.inserted.visibility, 'visible');
    assert(rec.frames[0].opacity < 0.5, 'reduced motion: toolbar did not fade in');
    assert.deepEqual(rec.shifts, []);
    assert.deepEqual(errors, []);
    await page.close();
  }
  out.push('reduced motion fade');
  // Agent first: no toolbar and no entrance; switching to Human mounts the toolbar without the flight.
  {
    const { page, errors } = await newPage({ width: 1440, scheme: 'light' });
    await page.goto(url + '/agent');
    await page.waitForTimeout(300);
    await expect(page.locator(host)).toHaveCount(0);
    await page.locator('[value=human]').click();
    await expect(page.locator(`${host} .toolbar`)).toBeVisible();
    assert.equal(await entranceState(page), null);
    assert.equal((await page.evaluate(() => window.__rec)).canvas, 0);
    assert.deepEqual(errors, []);
    await page.close();
  }
  out.push('agent first');
  // Loaded away from the heading: no flight.
  {
    const { page } = await newPage({ width: 1440, scheme: 'light' });
    await page.goto(url + '/#install');
    await expect(page.locator(host)).toHaveAttribute('data-entrance', 'skipped');
    await expect(page.locator(`${host} .toolbar`)).toBeVisible();
    assert.equal((await page.evaluate(() => window.__rec)).canvas, 0);
    await page.close();
  }
  out.push('deep link');
  console.log(`PASS entrance: ${out.join(' · ')}`);
}

async function run(width, colorScheme) {
  const touch = width < 768;
  const { page, errors } = await newPage({ width, scheme: colorScheme, reduced: touch });
  const el = s => page.locator(s);
  const act = s => touch ? el(s).tap() : el(s).click();
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  const chrome = () => page.evaluate(() => [document.querySelector('hitmark-overlay'), ...document.querySelectorAll('.sdk-dock')].map(n => n.shadowRoot.querySelector('.root').dataset.chrome));
  async function layout(view) {
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => {
      const a = document.querySelector('.brand').getBoundingClientRect();
      const b = document.querySelector('.audience-switch').getBoundingClientRect();
      return document.documentElement.scrollWidth <= innerWidth && a.right <= b.left && b.right <= innerWidth;
    }));
    if (shots && width !== 320) await page.screenshot({ fullPage: true, path: join(shots, `${view}-${width}-${colorScheme}.png`) });
  }
  await page.goto(url + '/');
  await expect(el('.site-header a')).toHaveCount(1);
  await expect(el('.site-header input')).toHaveCount(2);
  await expect(el('#examples article h3')).toHaveText(['Point', 'Area', 'Copy edit', 'Batch and history', 'Copy or export']);
  await expect(el('h1.h-display')).toHaveText('Hit your mark.');
  const pin = kind => `${host} button.pin[data-kind=${kind}]`;
  const pop = `${host} .pop[data-open]`;
  await expect(el(`${host} .pin`)).toHaveCount(3);
  assert(await el(host).evaluate(node => !!node.shadowRoot.querySelector('[data-mark]')));
  await expect(el(host)).toHaveAttribute('data-entrance', touch ? 'reduced' : /flight|burst|done/);

  // Docked SDK panels: both open and live on load, beside their copy (below it on touch).
  const items = `${LIST} .panel-body .item`;
  const count = `${LIST} .panel-title span`;
  const tabs = `${LIST} [role=tab]`;
  await expect(el(items)).toHaveCount(3);
  await expect(el(count)).toHaveText('3 notes · 0 files');
  await expect(el(`${MENU} [role=menu] .mi[data-target]`)).toHaveCount(4);
  for (const dock of [LIST, MENU]) {
    await expect(el(`${dock} .docked`)).toHaveCSS('opacity', '1');
    const head = await el(`article:has(${dock}) header`).boundingBox();
    const box = await el(dock).boundingBox();
    assert(touch ? box.y >= head.y + head.height : box.x >= head.x + head.width, `${dock} not beside its copy`);
    assert(box.width >= 280 && box.height >= 300, `${dock} too small`);
  }
  await expect(el(tabs)).toHaveText(['Batch', 'History']);
  // The menu offers Copy, Export, the site's JSON target and Copy & Resolve; companion targets stay API-only.
  await expect(el(`${MENU} [role=menu] .mi[data-target] .t`)).toHaveText(['Copy', 'Export', 'Copy JSON', 'Copy & Resolve']);
  await expect(el(`${MENU} :is([data-target=paths], [data-target=files], [data-scope])`)).toHaveCount(0);
  await expect(el(`${MENU} [data-target=chat]`)).toHaveAttribute('aria-checked', 'true');
  await expect(el(`${MENU} [data-theme]`)).toHaveText(['Auto (inverse)', 'Light', 'Dark']);
  // No layout jump while the panels load: reserved boxes unchanged and no layout shift.
  const rec = await page.evaluate(() => window.__rec);
  const docks = await page.evaluate(() => [...document.querySelectorAll('.sdk-dock')].map(d => d.getBoundingClientRect().toJSON()));
  for (const [i, d] of docks.entries()) assert.equal(Math.round(d.height), Math.round(rec.docks[i].height), `dock ${i} height changed on load`);
  await page.waitForTimeout(touch ? 300 : 2000);
  assert.deepEqual((await page.evaluate(() => window.__rec)).shifts, [], 'layout shifted on load');
  if (!touch) await expect(el(host)).toHaveAttribute('data-entrance', 'done');
  const inverse = colorScheme === 'dark' ? 'light' : 'dark';
  assert.deepEqual(await chrome(), Array(3).fill(inverse));
  const header = await el('#point header').boundingBox();
  const demo = await el('#point .demo').boundingBox();
  assert(touch ? demo.y >= header.y + header.height : demo.x >= header.x + header.width);
  await layout('human');
  const center = selector => el(selector).evaluate(node => node.scrollIntoView({ block: 'center' }));
  if (shots) {
    await center(LIST);
    await page.screenshot({ path: join(shots, `docks-${width}-${colorScheme}.png`) });
  }
  const note = el(`${pop} textarea`);
  const mark = `${host} [data-mark]`;
  async function checkCard(kind) {
    await expect(el(`${pop} .target b`)).toContainText(kind);
    await expect(note).toBeFocused();
    await expect(el(`${pop} .pop-foot`)).toContainText(/Resolve.*Save/);
    await expect(el(`${pop} .act`)).toBeVisible();
    if (kind !== 'Text edit') await expect(el(`${pop} .danger`)).toHaveText('Delete');
    await el(pop).evaluate(async node => Promise.all(node.getAnimations().map(a => a.finished)));
    assert(await el(pop).evaluate(node => {
      const r = node.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && node.scrollWidth <= node.clientWidth;
    }), `${width} ${kind} card clipped`);
    if (shots) await page.screenshot({ path: join(shots, `${kind}-${width}-${colorScheme}.png`) });
  }
  await center('#point');
  await act(pin('point'));
  await checkCard('Point');
  await expect(note).toHaveValue(/fade-out/);
  await note.fill('Include seconds');
  // The docked list follows the note as it is typed.
  await expect(el(items).first()).toContainText('Include seconds');
  await act(`${pop} .primary`);
  await page.goto(url + '/?source=test');
  await center('#point');
  await el(pin('point')).press('Enter');
  await expect(note).toHaveValue('Include seconds');
  await page.keyboard.press('Escape');
  // A campaign query does not split the round into route sections.
  await expect(el(`${LIST} .sec.route`)).toHaveCount(0);
  await center('#week');
  await act(mark);
  await checkCard('Area');
  await note.fill('Label weekends');
  const chooser = page.waitForEvent('filechooser');
  await act(`${pop} .act`);
  await (await chooser).setFiles({ name: 'week.txt', mimeType: 'text/plain', buffer: Buffer.from('Sat and Sun') });
  await expect(el(`${pop} .thumbs > *`).first()).toBeVisible();
  await act(`${pop} .primary`);
  await expect(el(count)).toHaveText('3 notes · 1 file');
  await expect(el(items).nth(1)).toContainText('Label weekends');
  await act(pin('area'));
  await expect(note).toHaveValue('Label weekends');
  await page.setViewportSize({ width: touch ? width + 40 : 820, height: 760 });
  await center('#week');
  await page.evaluate(() => scrollBy(0, 60));
  await expect.poll(async () => {
    const chart = await el('#week').boundingBox();
    const box = await el(mark).boundingBox();
    const card = await el(pop).boundingBox();
    return Object.keys(chart).every(k => Math.abs(chart[k] - box[k]) < 2) && Math.abs(card.y - box.y - box.height - 8) < 2;
  }).toBe(true);
  await act(`${pop} .primary`);
  await page.setViewportSize({ width, height: touch ? 844 : 900 });
  await center('#edit');
  await expect(el('#headline')).toHaveText('Live with Mira Sol');
  await expect(el(`${host} .emark`)).toBeVisible();
  await act(pin('text'));
  await checkCard('Text edit');
  await expect(el(`${pop} .del .tx`)).toHaveText('New event');
  await expect(el(`${pop} .ins .tx`)).toHaveText('Live with Mira Sol');
  await act(`${pop} button:has-text("Revert")`);
  await expect(el('#headline')).toHaveText('New event');
  await expect(el(pin('text'))).toHaveCount(0);
  await expect(el(items)).toHaveCount(2);
  await act(`${host} [data-action=text]`);
  const target = await el('#headline').boundingBox();
  const hit = touch ? page.touchscreen.tap.bind(page.touchscreen) : page.mouse.click.bind(page.mouse);
  await hit(target.x + 12, target.y + target.height / 2);
  await el('#headline hitmark-edit').fill('Mira at The Loft');
  await page.keyboard.press('Control+Enter');
  await page.keyboard.press('Escape');
  await expect(el('#headline')).toHaveText('Mira at The Loft');
  await expect(el(items).nth(2)).toContainText('“New event” → “Mira at The Loft”');

  // Docked list: tabs, arrow keys, and a click on a note opens it on the page.
  await center(LIST);
  const listBox = await el(LIST).boundingBox();
  await act(`${tabs} >> nth=1`);
  await expect(el(`${tabs} >> nth=1`)).toHaveAttribute('aria-selected', 'true');
  await expect(el(`${LIST} .panel-body`)).toContainText('No notes in History yet');
  await act(`${tabs} >> nth=0`);
  await expect(el(items)).toHaveCount(3);
  if (!touch) {
    await el(items).first().focus();
    await page.keyboard.press('ArrowDown');
    await expect(el(items).nth(1)).toBeFocused();
  }
  await act(`${items} >> nth=0`);
  await expect(el(`${pop} .target b`)).toContainText('Point');
  await page.keyboard.press('Escape');
  assert.equal(Math.round((await el(LIST).boundingBox()).height), Math.round(listBox.height), 'docked list changed height');

  // Docked menu: choosing sets the default without running it; Copy runs it on every open note.
  await center(MENU);
  const menuBox = await el(MENU).boundingBox();
  const go = `${host} .send .go`;
  const toast = `${host} .toast[data-open]`;
  await page.evaluate(() => navigator.clipboard.writeText('unchanged'));
  await act(`${MENU} [data-target=json]`);
  await expect(el(`${MENU} [data-target=json]`)).toHaveAttribute('aria-checked', 'true');
  await expect(el(go)).toHaveAccessibleName(/^Copy JSON/);
  await page.waitForTimeout(150);
  assert.equal(await clip(), 'unchanged', 'choosing a target ran it');
  await act(go);
  await expect.poll(clip).toContain('Mira at The Loft');
  const seed = JSON.parse(await clip());
  assert.deepEqual(seed.annotations.map(n => n.kind), ['point', 'area', 'text']);
  assert.equal(seed.annotations[1].targets.length, 7);
  await act(`${MENU} [data-target=chat]`);
  await expect(el(`${MENU} [data-target=chat]`)).toHaveAttribute('aria-checked', 'true');
  if (touch) await act(go);
  else {
    await el('#examples-title').click();
    await page.keyboard.press('ControlOrMeta+Enter');
  }
  await expect.poll(clip).toContain('+ Mira at The Loft');
  assert.match(await clip(), /Include seconds/);
  await expect(el(toast)).toContainText('Copied 3 notes');
  const download = page.waitForEvent('download');
  await act(`${MENU} [data-target=zip]`);
  await expect(el(`${MENU} [data-target=zip]`)).toHaveAttribute('aria-checked', 'true');
  await act(go);
  const path = await (await download).path();
  const file = name => execFileSync('unzip', ['-p', path, name], { encoding: 'utf8' });
  assert.match(file('notes.md'), /Mira at The Loft/);
  assert.equal(file('attachments/*'), 'Sat and Sun');
  const notes = JSON.parse(file('batch.json')).annotations;
  assert.equal(notes[0].targets[0].selector, '#duration');
  assert.equal(notes[1].note, 'Label weekends');
  assert.equal(notes[2].edit.after, 'Mira at The Loft');
  if (!touch) {
    await el(`${MENU} [data-target=chat]`).focus();
    await page.keyboard.press('ArrowDown');
    await expect(el(`${MENU} [data-target=zip]`)).toBeFocused();
  }
  await act(`${MENU} [data-theme=${colorScheme}]`);
  await expect(el(`${MENU} [data-theme=${colorScheme}]`)).toHaveAttribute('aria-checked', 'true');
  assert.deepEqual(await chrome(), Array(3).fill(colorScheme));
  await act(`${MENU} [data-theme=auto]`);
  assert.deepEqual(await chrome(), Array(3).fill(inverse));
  assert.equal(Math.round((await el(MENU).boundingBox()).height), Math.round(menuBox.height), 'docked menu changed height');

  // Clearing asks first, over the docked list; Resolve all moves notes to History and Undo brings them back.
  await center(LIST);
  await act(`${LIST} .panel-foot .ib.danger`);
  const confirm = `${LIST} .delete-confirm[open]`;
  await expect(el(confirm)).toContainText('Delete 3 open notes and 1 file?');
  const c = await el(confirm).boundingBox();
  const l = await el(LIST).boundingBox();
  assert(c.y >= l.y && c.y + c.height <= l.y + l.height + 1 && c.x >= l.x && c.x + c.width <= l.x + l.width + 1, 'confirm not over the docked list');
  await act(`${confirm} .btn.ghost`);
  await expect(el(confirm)).toHaveCount(0);
  await expect(el(items)).toHaveCount(3);
  await act(`${LIST} .panel-foot .resolve-all`);
  await expect(el(toast)).toContainText('Resolved 3 notes');
  await expect(el(`${host} .pin`)).toHaveCount(0);
  await expect(el(count)).toHaveText('0 notes · 0 files');
  await act(`${tabs} >> nth=1`);
  await expect(el(`${LIST} .history-note`)).toHaveCount(3);
  await expect(el(`${LIST} .history-note >> nth=1`)).toContainText('Label weekends');
  await act(`${LIST} .history-note >> nth=1`);
  await expect(el(`${LIST} .history-actions .primary`)).toHaveText('Restore as #1');
  await act(`${toast} button:has-text("Undo")`);
  await expect(el(`${host} .pin`)).toHaveCount(3);
  await expect(el('#headline')).toHaveText('Mira at The Loft');
  await act(`${tabs} >> nth=0`);
  await expect(el(items)).toHaveCount(3);
  assert.equal(Math.round((await el(LIST).boundingBox()).height), Math.round(listBox.height));

  // The toolbar's list trigger (More on compact toolbars) brings the docked list into view and focuses it.
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  if (touch) {
    await act(`${host} [data-action=overflow]`);
    await act(`${host} [data-more=history]`);
  } else await act(`${host} [data-action=history]`);
  await expect.poll(() => el(LIST).evaluate(n => { const r = n.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })).toBe(true);
  await expect.poll(() => el(LIST).evaluate(n => !!n.shadowRoot.activeElement?.matches('.item, .history-note, .btn, [role=tab]'))).toBe(true);

  // Install and Usage: one column, highlighted, tabbed; Copy takes exactly the visible snippet.
  await expect(el('#install h3')).toHaveText(['Install', 'Usage']);
  await expect(el('#install')).not.toContainText('Run a round');
  const setup = await el('#install .setup > section').evaluateAll(n => n.map(s => s.getBoundingClientRect().toJSON()));
  assert(setup[1].top >= setup[0].bottom && Math.abs(setup[1].left - setup[0].left) < 1, 'setup is not one column');
  await expect(el('#pm-panel-npm .astro-code span[style*="--code-keyword"]').first()).toHaveText('npm');
  assert(await el('#usage-panel-js .astro-code').evaluate(n => n.querySelectorAll('span[style*="--code-string"]').length > 1));
  await center('#install');
  const pm = { npm: 'npm install -D hitmark', pnpm: 'pnpm add -D hitmark', yarn: 'yarn add -D hitmark', bun: 'bun add -d hitmark' };
  for (const [id, code] of Object.entries(pm)) {
    await act(`#pm-tab-${id}`);
    await expect(el(`#pm-panel-${id}`)).toBeVisible();
    await expect(el('#install .code-tabs >> nth=0').locator('[role=tabpanel]:visible')).toHaveCount(1);
    await act(`#pm-panel-${id} .code-copy`);
    await expect.poll(clip).toBe(code);
    await expect(el(`#pm-panel-${id} .code-copy`)).toHaveAttribute('data-state', 'done');
    await expect(el(`#pm-panel-${id} [data-copy-note]`)).toHaveText('Copied');
  }
  await expect(el('#pm-panel-bun .code-copy')).toHaveAccessibleName('Copy bun command');
  await el('#pm-tab-bun').press('Home');
  await expect(el('#pm-tab-npm')).toBeFocused();
  await expect(el('#pm-panel-npm')).toBeVisible();
  await el('#usage-tab-js').press('End');
  await expect(el('#usage-panel-html')).toBeVisible();
  await expect(el('#usage-panel-html')).toContainText('npx hitmark serve');
  await act('#usage-panel-html .code-copy');
  await expect.poll(clip).toBe(block('html'));
  await el('#usage-tab-html').press('ArrowLeft');
  await expect(el('#usage-panel-tsx')).toBeVisible();
  await act('#usage-panel-tsx .code-copy');
  await expect.poll(clip).toBe(block('tsx'));
  await el('#usage-tab-tsx').press('Home');
  await expect(el('#usage-panel-js')).toContainText('import.meta.env.DEV');
  await act('#usage-panel-js .code-copy');
  await expect.poll(clip).toBe(block('js'));
  // Clipboard failure: say so and select the code for a manual copy.
  await page.evaluate(() => {
    window.__write = navigator.clipboard.writeText;
    navigator.clipboard.writeText = () => Promise.reject(new Error('denied'));
  });
  await act('#usage-panel-js .code-copy');
  await expect(el('#usage-panel-js .code-copy')).toHaveAttribute('data-state', 'fail');
  await expect(el('#usage-panel-js [data-copy-note]')).toHaveText(/Couldn’t copy\. Press (⌘C|Ctrl\+C)\./);
  assert.equal(await page.evaluate(() => getSelection().toString().trim()), block('js'));
  if (shots) await page.screenshot({ path: join(shots, `code-fail-${width}-${colorScheme}.png`) });
  await page.evaluate(() => { navigator.clipboard.writeText = window.__write; });

  // Human / Agent.
  await el('[value=human]').press('ArrowRight');
  await expect(page).toHaveURL(url + '/agent?source=test');
  await expect(el('#examples')).toBeHidden();
  await expect(el(host)).toHaveCount(0);
  await page.keyboard.press('Home');
  await expect(el('#examples')).toBeVisible();
  await expect(el(items)).toHaveCount(3);
  await page.goBack();
  await expect(el('.agent')).toBeVisible();
  for (const route of ['/agent', '/#agent']) {
    assert.equal((await page.goto(url + route)).status(), 200);
    await expect(el('[value=agent]')).toBeChecked();
    await expect(el('.agent pre')).toBeVisible();
    assert.equal(await el('.agent code').textContent(), guide);
    await expect(el(host)).toHaveCount(0);
  }
  await layout('agent');
  await act('.agent [data-copy]');
  await expect.poll(clip).toBe(guide);
  await act('[value=human]');
  await expect(el('#headline')).toHaveText('Mira at The Loft');
  await expect(el(host)).not.toHaveAttribute('data-entrance', /./);
  await center('#point');
  await act(pin('point'));
  await act(`${pop} .danger`);
  await expect(el(`${host} .delete-confirm[open]`)).toContainText('Delete note 1?');
  await act(`${host} .delete-confirm .btn.danger`);
  await expect(el(pin('point'))).toHaveCount(0);
  await center('#week');
  await act(pin('area'));
  await act(`${pop} button:has-text("Resolve")`);
  await expect(el(pin('area'))).toHaveCount(0);
  await center('#history');
  await act(`${tabs} >> nth=1`);
  await expect(el(`${LIST} .history-note`)).toContainText(['Label weekends']);
  await act(`${tabs} >> nth=0`);
  await center('#reset');
  await act('#reset');
  await expect(el(`${host} .pin`)).toHaveCount(3);
  await expect(el(`${host} .pin`)).toHaveText(['1', '2', '3']);
  await expect(el('#headline')).toHaveText('Live with Mira Sol');
  await expect(el(items)).toHaveCount(3);
  await page.evaluate(() => { document.documentElement.style.zoom = '200%'; });
  if (!touch) assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.evaluate(() => { document.documentElement.style.zoom = ''; document.documentElement.dir = 'rtl'; });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  assert.deepEqual(errors, []);
  await page.close();
  console.log(`PASS ${width} ${colorScheme}: native pins, area, save/reload, attachment, resize, diff/revert, docked batch/history (live notes, tabs, keys, delete confirm over dock, resolve all, history, undo), docked copy menu (default choice, JSON, chat, ZIP, no companion targets, theme), toolbar to dock, code tabs with exact copy and failure, keyboard, routing, guide, no layout shift`);
}

try {
  await entranceSuite();
  for (const scheme of ['light', 'dark']) for (const width of [1440, 390, 320]) await run(width, scheme);
} finally {
  await browser.close();
  server.close();
}
