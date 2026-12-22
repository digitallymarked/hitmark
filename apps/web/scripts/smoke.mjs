// npm run web:test · set SHOTS_DIR for render evidence (full pages, cards, docked panels, entrance and replay frames).
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { serveDist } from './serve-dist.mjs';

const shots = process.env.SHOTS_DIR;
if (shots) await mkdir(shots, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ headless: true });
const url = server.base;
// Every response carries the deployment headers from dist/vercel.json; a blocked resource or
// inline script is a console error and fails the suite (see probes).
const home = await fetch(url + '/');
const csp = home.headers.get('content-security-policy') ?? '';
assert.match(csp, /script-src 'self'( 'sha256-[A-Za-z0-9+/=]+')+;/, 'CSP must allow scripts only from self and hashed inline scripts');
assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*unsafe-inline/, 'CSP must not allow eval or unhashed inline scripts');
assert.match(csp, /frame-ancestors 'none'/);
assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
const guide = await (await fetch(url + '/llms.txt')).text();
assert.match(guide, /^# hitmark/);
assert.match(guide, /npm install -D hitmark/);
assert.equal(guide, await readFile(new URL('../src/content/agent.md', import.meta.url), 'utf8'), '/llms.txt is not the raw guide');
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
  // The site binds its own listeners locally: any attempt to patch the global one throws (a page error).
  Object.defineProperty(EventTarget.prototype, 'addEventListener', { writable: false, configurable: false });
  window.__entranceTrace = [];
  document.addEventListener('securitypolicyviolation', e => console.error(`CSP violation: ${e.effectiveDirective} ${e.blockedURI}`));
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
// The painted dot of the period (Geist's ink: .112em in, .245em above the line box bottom), plus an offset.
const periodDot = (page, dx = 0, dy = 0) => page.locator('.hero-period').evaluate((node, [dx, dy]) => {
  const r = node.getBoundingClientRect();
  const fs = parseFloat(getComputedStyle(node).fontSize);
  return { x: r.left + 0.112 * fs + dx, y: r.bottom - 0.245 * fs + dy };
}, [dx, dy]);
// Everything a replay must leave alone: the notes, their pins, the docks, the saved toolbar state.
const sdkSnapshot = page => page.evaluate(key => {
  const root = document.querySelector('hitmark-overlay').shadowRoot;
  const list = document.querySelector('[data-dock=list]').shadowRoot;
  return {
    hosts: document.querySelectorAll('hitmark-overlay').length,
    pins: [...root.querySelectorAll('.pin')].map(p => [p.dataset.kind, ...Object.values(p.getBoundingClientRect().toJSON()).map(Math.round)]),
    items: [...list.querySelectorAll('.panel-body .item')].map(n => n.textContent),
    ui: localStorage.getItem(key),
    headline: document.querySelector('#headline').textContent,
    hero: document.querySelector('.hero').getBoundingClientRect().toJSON(),
  };
}, UI_KEY);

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
  return { page, errors, rec, trace, tb, sheet };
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

// A replay from the period, stepped on the paused page clock: the same flight, burst and native
// expansion as the first load. `during` may press again mid-run. Returns the last run's trace.
async function replay(page, name, trigger, { during, shotsAs } = {}) {
  const before = await sdkSnapshot(page);
  await page.evaluate(() => { window.__entranceTrace = []; Object.assign(window.__rec, { canvas: 0, frames: [], periodHidden: 0 }); });
  await trigger();
  assert.equal(await entranceState(page), 'flight', `${name}: replay did not start`);
  let maxCanvas = 0;
  let step = 0;
  for (let state; (state = await entranceState(page)) !== 'done' && state !== 'skipped'; step++) {
    assert(step < 400, `${name}: replay never finished`);
    if (during) await during(page, step);
    maxCanvas = Math.max(maxCanvas, await page.locator('canvas').count());
    if (shotsAs && step % 6 === 0 && step < 90) await page.screenshot({ path: join(shots, `${shotsAs}-${String(step).padStart(3, '0')}.png`) });
    await page.clock.runFor(16);
  }
  assert.equal(await entranceState(page), 'done', `${name}: replay was cut short`);
  await page.clock.runFor(1000);
  if (shotsAs) await page.screenshot({ path: join(shots, `${shotsAs}-end.png`) });
  const rec = await page.evaluate(() => window.__rec);
  assert.equal(maxCanvas, 1, `${name}: ${maxCanvas} entrance canvases at once`);
  for (const f of rec.frames) if (f.state === 'flight') assert.equal(f.visibility, 'hidden', `${name}: toolbar painted during the replay flight`);
  assert(rec.periodHidden > 0, `${name}: the period never flew`);
  assert.equal(await page.locator('canvas').count(), 0, `${name}: canvas left behind`);
  await expect(page.locator('.hero-period')).toHaveCSS('visibility', 'visible');
  await expect(page.locator('.hero-period')).toHaveCSS('opacity', '1');
  const tb = await page.locator(host).evaluate(node => {
    const t = node.shadowRoot.querySelector('.toolbar');
    return { visibility: getComputedStyle(t).visibility, collapsed: t.hasAttribute('data-collapsed'), origin: t.style.transformOrigin, inert: node.shadowRoot.querySelector('.tbar-tools').inert, ind: node.shadowRoot.querySelector('.tbar-ind').style.visibility };
  });
  assert.deepEqual({ ...tb, collapsed: undefined, inert: undefined }, { visibility: 'visible', origin: '', ind: '', collapsed: undefined, inert: undefined }, `${name}: toolbar stuck ${JSON.stringify(tb)}`);
  assert.equal(tb.inert, tb.collapsed, `${name}: toolbar tools inert ${tb.inert} while collapsed ${tb.collapsed}`);
  assert.deepEqual(await sdkSnapshot(page), before, `${name}: replay changed SDK data, pins, docks or layout`);
  assert.deepEqual(rec.shifts, [], `${name}: layout shifted`);
  const trace = await page.evaluate(() => window.__entranceTrace);
  const last = trace.findLastIndex((p, i) => i && p.t < trace[i - 1].t);
  return { trace: last > 0 ? trace.slice(last) : trace, tb, steps: step };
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
  // Replay: the period is a button that replays the whole entrance on every press, by mouse, key and
  // touch, also mid-run, without touching the notes, the docks or the saved toolbar state.
  {
    const name = 'replay 1440';
    const { page, errors } = await entrance(name);
    const button = page.locator('.hero-replay');
    await expect(button).toHaveAccessibleName('Replay toolbar entrance');
    await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName('Hit your mark.');
    await expect(button).toHaveCSS('cursor', 'pointer');
    // A generous 44px target centred on the dot; the visible heading is untouched.
    const hit = await page.evaluate(([x, y]) => [[0, 0], [-18, 0], [18, 0], [0, -18], [0, 18]].map(([dx, dy]) => document.elementFromPoint(x + dx, y + dy)?.closest('.hero-replay') != null), Object.values(await periodDot(page)));
    assert.deepEqual(hit, [true, true, true, true, true], `${name}: hit area ${hit}`);
    const pseudo = await button.evaluate(n => { const s = getComputedStyle(n, '::before'); return [s.width, s.height]; });
    assert.deepEqual(pseudo, ['44px', '44px']);
    const dot = await dotCenter(page);
    const click = async () => { const p = await periodDot(page, 16, -12); await page.mouse.click(p.x, p.y); };
    let run = await replay(page, `${name} click`, click, { shotsAs: shots && 'replay-1440-light' });
    const m = flightChecks(`${name} click`, run.trace, dot, await periodBox(page));
    assert.equal(run.tb.collapsed, false, `${name}: toolbar did not reopen`);
    // Rapid repeat: each press restarts the flight from the period; one flier at a time, never stuck.
    let presses = 0;
    run = await replay(page, `${name} rapid`, click, { during: async (p, step) => { if ([3, 6, 9, 20, 41].includes(step)) { presses++; await click(); } } });
    assert.equal(presses, 5);
    flightChecks(`${name} rapid`, run.trace, dot, await periodBox(page));
    // Keyboard: Enter and Space on the focused button, focus stays on it.
    await button.focus();
    await expect(button).toBeFocused();
    run = await replay(page, `${name} Enter`, () => page.keyboard.press('Enter'), { during: async (p, step) => step === 15 && p.keyboard.press('Enter') });
    flightChecks(`${name} Enter`, run.trace, dot, await periodBox(page));
    run = await replay(page, `${name} Space`, () => page.keyboard.press(' '));
    flightChecks(`${name} Space`, run.trace, dot, await periodBox(page));
    await expect(button).toBeFocused();
    if (shots) await page.screenshot({ path: join(shots, 'replay-focus-1440-light.png') });
    assert.deepEqual(errors, []);
    await page.close();
    out.push(`replay click ${JSON.stringify(m)} · rapid x5 · Enter · Space`);
  }
  for (const scheme of ['light', 'dark']) {
    const name = `replay 390 touch ${scheme}`;
    const { page, errors } = await entrance(name, { width: 390, scheme });
    const dot = await dotCenter(page);
    const tap = async () => { const p = await periodDot(page, 14, 10); await page.touchscreen.tap(p.x, p.y); };
    let run = await replay(page, name, tap, { shotsAs: shots && `replay-390-${scheme}` });
    flightChecks(name, run.trace, dot, await periodBox(page), page.viewportSize());
    run = await replay(page, `${name} rapid`, tap, { during: async (p, step) => [4, 12].includes(step) && tap() });
    flightChecks(`${name} rapid`, run.trace, dot, await periodBox(page), page.viewportSize());
    assert.equal(run.tb.collapsed, false);
    assert.deepEqual(errors, []);
    await page.close();
  }
  out.push('replay 390 tap light/dark + rapid');
  // A saved corner and collapsed state survive the replay.
  {
    const { page } = await entrance('replay saved tl collapsed', { ui: { corner: 'tl', collapsed: true } });
    const run = await replay(page, 'replay saved tl collapsed', async () => { const p = await periodDot(page); await page.mouse.click(p.x, p.y); });
    flightChecks('replay saved tl', run.trace, await dotCenter(page), await periodBox(page));
    assert.equal(run.tb.collapsed, true, 'replay opened a saved collapsed toolbar');
    await page.close();
    out.push('replay keeps saved corner + collapsed');
  }
  // Switching to Agent mid-replay tears it down cleanly; back on Human the toolbar returns without a
  // flight, and the period replays again. Programmatic clicks: no press that would skip it first.
  {
    const name = 'replay agent switch';
    const { page, errors } = await entrance(name);
    const before = await sdkSnapshot(page);
    const p0 = await periodDot(page);
    await page.mouse.click(p0.x, p0.y);
    for (let i = 0; i < 10; i++) await page.clock.runFor(16);
    assert.equal(await entranceState(page), 'flight');
    await page.evaluate(() => document.querySelector('[value=agent]').click());
    await page.screenshot(); // runs the rendering steps (ResizeObserver) under the paused clock
    await page.clock.runFor(16);
    await expect(page.locator(host)).toHaveCount(0);
    assert.equal(await page.locator('canvas').count(), 0, `${name}: canvas left on Agent`);
    assert.equal(await page.locator('.hero-period').evaluate(n => n.style.visibility), '', `${name}: period left hidden`);
    await expect(page.locator('.agent-guide')).toBeVisible();
    await page.evaluate(() => document.querySelector('[value=human]').click());
    for (const started = Date.now(); !(await page.locator(`${host} .pin`).count());) {
      assert(Date.now() - started < 10000, `${name}: toolbar never returned`);
      await page.screenshot();
      await page.clock.runFor(16);
    }
    await page.clock.runFor(1000);
    assert.equal(await entranceState(page), null, `${name}: Human replayed the entrance by itself`);
    await expect(page.locator(`${host} .toolbar`)).toHaveCSS('visibility', 'visible');
    const run = await replay(page, `${name} again`, async () => { const p = await periodDot(page); await page.mouse.click(p.x, p.y); });
    flightChecks(`${name} again`, run.trace, await dotCenter(page), await periodBox(page));
    const after = await sdkSnapshot(page);
    assert.deepEqual({ ...after, pins: after.pins.length }, { ...before, pins: before.pins.length }, `${name}: data changed across the switch`);
    assert.deepEqual(errors, []);
    await page.close();
    out.push('replay through Agent switch');
  }
  // Reduced motion: no flight, no canvas, the period never leaves; the toolbar fades in.
  // The fade is 240 ms of wall-clock animation time; under CPU load the first sampled frame can land
  // past its midpoint. Freezing the page's animation clock (CDP playback rate 0) holds it at its start,
  // so its first frame is observable exactly; resuming must then finish it at full opacity.
  const animationClock = async (page, playbackRate) => {
    const cdp = page.__cdp ??= await page.context().newCDPSession(page);
    await cdp.send('Animation.enable');
    await cdp.send('Animation.setPlaybackRate', { playbackRate });
  };
  for (const width of [1440, 390]) {
    const { page, errors } = await newPage({ width, scheme: 'light', reduced: true });
    await animationClock(page, 0);
    await page.goto(url + '/');
    await expect(page.locator(host)).toHaveAttribute('data-entrance', 'reduced');
    await page.waitForTimeout(400);
    const rec = await page.evaluate(() => window.__rec);
    assert.equal(rec.canvas, 0);
    assert.equal(rec.periodHidden, 0);
    assert.equal(rec.inserted.visibility, 'visible');
    assert(rec.frames[0].opacity < 0.5, `reduced motion: toolbar did not fade in ${JSON.stringify(rec.frames.slice(0, 4))}`);
    assert.deepEqual(rec.shifts, []);
    await animationClock(page, 1);
    await expect(page.locator(`${host} .toolbar`)).toHaveCSS('opacity', '1');
    // The replay respects it too: the same fade, no flight, on every press.
    await animationClock(page, 0);
    await page.evaluate(() => { window.__rec.frames = []; document.querySelector('hitmark-overlay').removeAttribute('data-entrance'); });
    const p = await periodDot(page);
    for (let i = 0; i < 3; i++) await (width < 768 ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y));
    await expect(page.locator(host)).toHaveAttribute('data-entrance', 'reduced');
    await page.waitForTimeout(400);
    const again = await page.evaluate(() => window.__rec);
    assert.equal(again.canvas, 0, 'reduced replay drew a canvas');
    assert.equal(again.periodHidden, 0, 'reduced replay hid the period');
    assert(again.frames.some(f => f.opacity < 0.5), 'reduced replay did not fade the toolbar');
    await animationClock(page, 1);
    await expect(page.locator(`${host} .toolbar`)).toHaveCSS('opacity', '1');
    assert.deepEqual(errors, []);
    await page.close();
  }
  out.push('reduced motion fade + replay');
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
  // Header and footer: no dividers; the footer is only the credit, with the name linked.
  async function chromeChecks(view) {
    await expect(el('.site-footer')).toHaveText('Created with care by Mark Markov.');
    await expect(el('.site-footer a')).toHaveCount(1);
    await expect(el('.site-footer a')).toHaveText('Mark Markov');
    await expect(el('.site-footer a')).toHaveAttribute('href', 'https://digitallymarked.com');
    await expect(el('.site-footer')).not.toContainText(/GitHub|npm|llms\.txt|MIT|licen[cs]e/i);
    const lines = await page.evaluate(() => {
      const edges = [];
      for (const n of document.querySelectorAll('.site-header, .site-footer, .header-row, .footer-row, .site-footer p')) {
        const cs = getComputedStyle(n);
        for (const side of ['Top', 'Bottom']) if (parseFloat(cs[`border${side}Width`]) && cs[`border${side}Style`] !== 'none' && !/rgba\(.*, 0\)|transparent/.test(cs[`border${side}Color`])) edges.push(`${n.className || n.nodeName} ${side}`);
      }
      const main = document.querySelector('main');
      const last = [...main.querySelectorAll(':scope > *')].filter(n => n.offsetHeight).at(-1);
      const cs = getComputedStyle(last);
      if (parseFloat(cs.borderBottomWidth)) edges.push('main last bottom');
      return edges;
    });
    assert.deepEqual(lines, [], `${view}: divider lines in header/footer ${lines}`);
    if (shots) {
      await el('.site-footer').scrollIntoViewIfNeeded();
      await page.screenshot({ path: join(shots, `footer-${view}-${width}-${colorScheme}.png`) });
    }
  }
  async function layout(view) {
    await page.evaluate(() => document.fonts.ready);
    assert(await page.evaluate(() => {
      const a = document.querySelector('.brand').getBoundingClientRect();
      const b = document.querySelector('.audience-switch').getBoundingClientRect();
      return document.documentElement.scrollWidth <= innerWidth && a.right <= b.left && b.right <= innerWidth;
    }));
    if (shots && width !== 320) await page.screenshot({ fullPage: true, path: join(shots, `${view}-${width}-${colorScheme}.png`) });
  }
  // The toolbar opens the SDK's own Batch/History and Copy popovers beside the toolbar, without moving
  // the page. The docked panels stay live and show the same SDK state: one instance, one store, one handler per action.
  async function toolbarPopovers() {
    const popList = `${host} .panel[data-open]`;
    const popMenu = `${host} .menu[data-open]`;
    const shown = s => el(s).first().isVisible();
    // Icon toolbars show the trigger itself; compact ones keep it in More. Follow what is actually visible.
    const triggerFor = async which => {
      const direct = which === 'history' ? `${host} [data-action=history]` : `${host} .send .more`;
      return await shown(direct) ? direct : `${host} [data-action=overflow]`;
    };
    const open = async which => {
      const trigger = await triggerFor(which);
      await act(trigger);
      if (trigger.endsWith('[data-action=overflow]')) {
        await expect(el(`${host} .omenu[data-open]`)).toBeVisible();
        await act(`${host} .omenu [data-more=${which}]`);
      }
      return trigger;
    };
    const settle = s => el(s).evaluate(n => Promise.all(n.getAnimations().map(a => a.finished)));
    const scroll = () => page.evaluate(() => Math.round(scrollY));
    const still = () => expect.poll(async () => {
      const a = await scroll();
      await page.waitForTimeout(150);
      return a === await scroll();
    }).toBe(true);
    const focusIn = (s, match) => el(s).evaluate((n, m) => !!n.getRootNode().activeElement?.closest(m), match);
    const bodyText = s => el(s).evaluate(n => n.querySelector('.panel-body').innerText.trim());
    // Beside the toolbar (8px gap, above it from a bottom corner, below it from a top one), inside the viewport.
    async function besideToolbar(s, name) {
      await settle(s);
      const [p, t] = await Promise.all([el(s).boundingBox(), el(`${host} .toolbar`).boundingBox()]);
      const above = t.y - (p.y + p.height), below = p.y - (t.y + t.height);
      assert(p.x >= 0 && p.y >= 0 && p.x + p.width <= width + 0.5 && p.y + p.height <= page.viewportSize().height + 0.5, `${name} popover clipped ${JSON.stringify(p)}`);
      assert((above >= 0 && above <= 24) || (below >= 0 && below <= 24), `${name} popover not beside the toolbar: ${JSON.stringify({ p, t })}`);
      assert(p.x < t.x + t.width && p.x + p.width > t.x, `${name} popover not over the toolbar's edge`);
    }
    await page.evaluate(() => document.activeElement?.blur());

    // Batch and History: native popover, the dock in view and unchanged in place.
    await center(LIST);
    let y = await scroll();
    const dockBox = await el(LIST).boundingBox();
    const listTrigger = await open('history');
    await expect(el(popList)).toBeVisible();
    await expect(el(`${host} .panel`)).toHaveCount(1);
    await besideToolbar(popList, 'list');
    assert.equal(await scroll(), y, 'opening Batch and History scrolled the page');
    assert.deepEqual(await el(LIST).boundingBox(), dockBox, 'the docked list moved');
    await expect(el(`${LIST} .docked`)).toHaveCSS('opacity', '1');
    assert(await focusIn(popList, '.item, .history-note, .btn, [role=tab]'), 'popover list not focused');
    // Same default tab and the same rows in both.
    await expect(el(`${popList} [role=tab][aria-selected=true]`)).toHaveText('Batch');
    await expect(el(`${tabs}[aria-selected=true]`)).toHaveText('Batch');
    await expect(el(`${popList} .item`)).toHaveCount(3);
    assert.equal(await bodyText(popList), await bodyText(`${LIST} .docked`));
    if (shots) await page.screenshot({ path: join(shots, `popover-list-${width}-${colorScheme}.png`) });
    // Tab switching in the popover is the dock's tab too.
    await act(`${popList} [role=tab] >> nth=1`);
    await expect(el(`${popList} [role=tab] >> nth=1`)).toHaveAttribute('aria-selected', 'true');
    await expect(el(`${tabs} >> nth=1`)).toHaveAttribute('aria-selected', 'true');
    assert.equal(await bodyText(popList), await bodyText(`${LIST} .docked`));
    await act(`${popList} [role=tab] >> nth=0`);
    await expect(el(`${tabs} >> nth=0`)).toHaveAttribute('aria-selected', 'true');
    // Resolving from the popover updates the dock live; Undo brings it back in both.
    await act(`${popList} [data-resolve] >> nth=0`);
    await expect(el(`${host} .toast[data-open]`)).toContainText('Resolved note 1');
    await expect(el(popList)).toBeVisible();
    await expect(el(`${popList} .item`)).toHaveCount(2);
    await expect(el(items)).toHaveCount(2);
    await expect(el(count)).toHaveText('2 notes · 1 file');
    // The resolved note in History: opening it in the popover opens it in the dock; Back returns both.
    await act(`${popList} [role=tab] >> nth=1`);
    await expect(el(`${tabs} >> nth=1`)).toHaveAttribute('aria-selected', 'true');
    await act(`${popList} .history-note >> nth=0`);
    await expect(el(`${popList} .history-detail`)).toBeVisible();
    await expect(el(`${LIST} .history-detail h3`)).toHaveText(await el(`${popList} .history-detail h3`).innerText());
    assert.equal(await bodyText(popList), await bodyText(`${LIST} .docked`));
    assert(await focusIn(popList, '.history-detail'), 'the docked copy took focus from the popover');
    await act(`${popList} .history-detail [aria-label=Back]`);
    await expect(el(`${popList} .history-detail`)).toHaveCount(0);
    await expect(el(`${LIST} .history-detail`)).toHaveCount(0);
    await act(`${popList} [role=tab] >> nth=0`);
    await act(`${host} .toast[data-open] button:has-text("Undo")`);
    await expect(el(`${popList} .item`)).toHaveCount(3);
    await expect(el(items)).toHaveCount(3);
    assert.equal(await bodyText(popList), await bodyText(`${LIST} .docked`));
    // Opening a History note reveals its spot on the page (native, smooth); measure again once it settles.
    await still();
    await center(LIST);
    await still();
    y = await scroll();
    // Escape dismisses it and returns focus to the trigger; the dock stays.
    await page.keyboard.press('Escape');
    await expect(el(popList)).toHaveCount(0);
    assert(await el(host).evaluate((n, s) => n.shadowRoot.activeElement?.matches(s), listTrigger.replace(`${host} `, '')), 'focus did not return to the trigger');
    await expect(el(items)).toHaveCount(3);
    // The trigger toggles it closed.
    await open('history');
    await expect(el(popList)).toBeVisible();
    if (listTrigger.endsWith('[data-action=history]')) {
      await act(listTrigger);
      await expect(el(popList)).toHaveCount(0);
      await open('history');
      await expect(el(popList)).toBeVisible();
    }
    // A press on the dock dismisses the popover and still lands once in the dock.
    await act(`${tabs} >> nth=1`);
    await expect(el(popList)).toHaveCount(0);
    await expect(el(`${tabs} >> nth=1`)).toHaveAttribute('aria-selected', 'true');
    await act(`${tabs} >> nth=0`);
    await expect(el(items)).toHaveCount(3);
    // The dock's own tab state carries over: the toolbar opens on the SDK default (Batch with open notes).
    if (!touch) {
      // Keyboard: L opens it from the page, Escape closes; Enter on the trigger opens it focused.
      await page.evaluate(() => document.activeElement?.blur());
      await page.keyboard.press('l');
      await expect(el(popList)).toBeVisible();
      assert(await focusIn(popList, '.item'), 'L did not focus the first note');
      await page.keyboard.press('ArrowDown');
      assert(await el(popList).evaluate(n => n.getRootNode().activeElement === n.querySelectorAll('.item')[1]), 'arrow keys in the popover');
      await page.keyboard.press('Escape');
      await expect(el(popList)).toHaveCount(0);
      await el(listTrigger).focus();
      await page.keyboard.press('Enter');
      await expect(el(popList)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(el(popList)).toHaveCount(0);
    }
    assert.equal(await scroll(), y, 'list routes scrolled the page');

    // Copy or export: native menu beside the toolbar, the same choice as the dock.
    await center(MENU);
    const my = await scroll();
    const menuDock = await el(MENU).boundingBox();
    const checked = s => el(`${s} [data-target][aria-checked=true]`).getAttribute('data-target');
    const before = await checked(MENU);
    const menuTrigger = await open('targets');
    await expect(el(popMenu)).toBeVisible();
    await besideToolbar(popMenu, 'menu');
    assert.equal(await scroll(), my, 'opening the Copy menu scrolled the page');
    assert.deepEqual(await el(MENU).boundingBox(), menuDock, 'the docked menu moved');
    await expect(el(`${popMenu} [role=menu] .mi[data-target] .t`)).toHaveText(['Copy', 'Export', 'Copy & Resolve']);
    assert.equal(await checked(popMenu), before);
    assert(await focusIn(popMenu, `[data-target=${before}][aria-checked=true]`), 'Copy menu not focused on the default');
    if (await el(`${MENU} [data-theme]`).count()) {
      assert.deepEqual(await el(`${popMenu} [data-theme]`).evaluateAll(n => n.map(b => b.getAttribute('aria-checked'))),
        await el(`${MENU} [data-theme]`).evaluateAll(n => n.map(b => b.getAttribute('aria-checked'))));
    }
    if (shots) await page.screenshot({ path: join(shots, `popover-menu-${width}-${colorScheme}.png`) });
    if (!touch) {
      await page.keyboard.press('ArrowDown');
      assert(await focusIn(popMenu, '.mi[data-target]'), 'arrow keys left the Copy menu');
    }
    // Choosing in the popover sets the default once, closes it natively and checks the same row in the dock.
    const pick = before === 'chat' ? 'zip' : 'chat';
    await act(`${popMenu} [data-target=${pick}]`);
    await expect(el(popMenu)).toHaveCount(0);
    await expect(el(`${MENU} [data-target=${pick}]`)).toHaveAttribute('aria-checked', 'true');
    await expect(el(`${MENU} [aria-checked=true][data-target]`)).toHaveCount(1);
    assert.equal(JSON.parse(await page.evaluate(key => localStorage.getItem(key), UI_KEY)).target, pick);
    assert(await el(host).evaluate((n, s) => n.shadowRoot.activeElement?.matches(s), menuTrigger.replace(`${host} `, '')), 'focus did not return to the Copy trigger');
    // Choosing in the dock shows in the popover next time.
    await act(`${MENU} [data-target=chat]`);
    await open('targets');
    await expect(el(`${popMenu} [data-target=chat]`)).toHaveAttribute('aria-checked', 'true');
    await expect(el(`${popMenu} [aria-checked=true][data-target]`)).toHaveCount(1);
    await expect(el(go)).toHaveAccessibleName(/^Copy \(/);
    // Escape closes it; a press on the dock closes it and still chooses there.
    await page.keyboard.press('Escape');
    await expect(el(popMenu)).toHaveCount(0);
    await open('targets');
    await act(`${MENU} [data-target=zip]`);
    await expect(el(popMenu)).toHaveCount(0);
    await expect(el(`${MENU} [data-target=zip]`)).toHaveAttribute('aria-checked', 'true');
    await expect(el(go)).toHaveAccessibleName(/^Export/);
    await act(`${MENU} [data-target=chat]`);
    await expect(el(go)).toHaveAccessibleName(/^Copy \(/);
    assert.equal(await scroll(), my, 'menu routes scrolled the page');
    assert.deepEqual(errors, []);
  }
  const go = `${host} .send .go`;
  await page.goto(url + '/');
  await expect(el('.site-header a')).toHaveCount(1);
  await expect(el('.site-header input')).toHaveCount(2);
  await expect(el('#examples article h3')).toHaveText(['Point', 'Area', 'Copy edit', 'Batch and history', 'Copy or export']);
  await expect(el('h1.h-display')).toHaveText('Hit your mark.');
  await expect(page.getByRole('button', { name: 'Replay toolbar entrance' })).toHaveCount(1);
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
  await expect(el(`${MENU} [role=menu] .mi[data-target]`)).toHaveCount(3);
  for (const [dock, native] of [[LIST, 328], [MENU, 320]]) {
    await expect(el(`${dock} .docked`)).toHaveCSS('opacity', '1');
    const head = await el(`article:has(${dock}) header`).boundingBox();
    const box = await el(dock).boundingBox();
    assert(touch ? box.y >= head.y + head.height : box.x >= head.x + head.width, `${dock} not beside its copy`);
    assert(box.width >= 280 && box.height >= 240, `${dock} too small`);
    // The SDK's own surface at its native width (as the popover on main), never stretched to the dock.
    const surface = await el(`${dock} .docked`).evaluate(n => [n.offsetWidth, n.offsetHeight]);
    assert.equal(surface[0], Math.min(native, Math.floor(box.width)), `${dock} surface width ${surface[0]}`);
    assert(surface[1] <= Math.ceil(box.height), `${dock} surface overflows its reserved box`);
  }
  await expect(el(tabs)).toHaveText(['Batch', 'History']);
  // The native menu, exactly as on main without a companion: Copy, Export, then Copy & Resolve.
  // No site-added targets (the old Copy JSON / batch.json row); companion targets stay API-only.
  await expect(el(`${MENU} [role=menu] .mi[data-target] .t`)).toHaveText(['Copy', 'Export', 'Copy & Resolve']);
  assert.deepEqual(await el(`${MENU} [role=menu] > *`).evaluateAll(n => n.map(e => e.dataset.target || e.getAttribute('role'))), ['chat', 'zip', 'separator', 'chat-resolve']);
  await expect(el(`${MENU} :is([data-target=json], [data-target=paths], [data-target=files], [data-scope])`)).toHaveCount(0);
  await expect(el(`${MENU} .menu`)).not.toContainText(/Copy JSON|batch\.json/);
  await expect(el(`${MENU} [data-target=chat]`)).toHaveAttribute('aria-checked', 'true');
  // The theme override follows the SDK: in the Copy menu on a full toolbar, in More on a compact one.
  // Where it sits is the SDK's call (More on compact toolbars); follow the DOM, not a width.
  const compact = await el(`${host} .omenu [data-theme]`).count() > 0;
  const themes = compact ? `${host} .omenu` : MENU;
  await expect(el(`${themes} [data-theme]`)).toHaveText(['Auto (inverse)', 'Light', 'Dark']);
  await expect(el(`${compact ? MENU : `${host} .omenu`} [data-theme]`)).toHaveCount(0);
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
  const toast = `${host} .toast[data-open]`;
  await page.evaluate(() => navigator.clipboard.writeText('unchanged'));
  let downloads = 0;
  page.on('download', () => downloads++);
  // Choosing Export or Copy & Resolve only sets the default: nothing is copied, saved or resolved.
  for (const [id, name] of [['zip', /^Export/], ['chat-resolve', /^Copy & Resolve/]]) {
    await act(`${MENU} [data-target=${id}]`);
    await expect(el(`${MENU} [data-target=${id}]`)).toHaveAttribute('aria-checked', 'true');
    await expect(el(`${MENU} [aria-checked=true][data-target]`)).toHaveCount(1);
    await expect(el(go)).toHaveAccessibleName(name);
    await page.waitForTimeout(150);
    assert.equal(await clip(), 'unchanged', `choosing ${id} ran it`);
    assert.equal(downloads, 0, `choosing ${id} downloaded`);
    await expect(el(`${host} .pin`)).toHaveCount(3);
  }
  assert.equal(JSON.parse(await page.evaluate(key => localStorage.getItem(key), UI_KEY)).target, 'chat-resolve');
  await act(`${MENU} [data-target=chat]`);
  await expect(el(`${MENU} [data-target=chat]`)).toHaveAttribute('aria-checked', 'true');
  await expect(el(go)).toHaveAccessibleName(/^Copy \(/);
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
  assert.deepEqual(notes.map(n => n.kind), ['point', 'area', 'text']);
  assert.equal(notes[1].targets.length, 7);
  assert.equal(notes[0].targets[0].selector, '#duration');
  assert.equal(notes[1].note, 'Label weekends');
  assert.equal(notes[2].edit.after, 'Mira at The Loft');
  if (!touch) {
    await el(`${MENU} [data-target=chat]`).focus();
    await page.keyboard.press('ArrowDown');
    await expect(el(`${MENU} [data-target=zip]`)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(el(`${MENU} [data-target=chat-resolve]`)).toBeFocused();
    await page.keyboard.press('Home');
    await expect(el(`${MENU} [data-target=chat]`)).toBeFocused();
    await page.keyboard.press('End');
    await expect(el(`${MENU} [data-target=chat-resolve]`)).toBeFocused();
  }
  const theme = async value => {
    if (compact && !(await el(`${themes} [data-theme=${value}]`).isVisible())) await act(`${host} [data-action=overflow]`);
    await act(`${themes} [data-theme=${value}]`);
    await expect(el(`${themes} [data-theme=${value}]`)).toHaveAttribute('aria-checked', 'true');
  };
  await theme(colorScheme);
  assert.deepEqual(await chrome(), Array(3).fill(colorScheme));
  await theme('auto');
  assert.deepEqual(await chrome(), Array(3).fill(inverse));
  if (compact) await page.keyboard.press('Escape');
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

  await toolbarPopovers();

  // Install and Usage: one column, highlighted, tabbed; Copy takes exactly the visible snippet.
  await chromeChecks('human');
  // The repo link beside the setup heading: GitHub mark, visible owner/name, new tab.
  const repo = el('#install .section-heading a.repo-link');
  await expect(el('#install a[href^="https://github.com"]')).toHaveCount(1);
  await expect(repo).toHaveAttribute('href', 'https://github.com/digitallymarked/hitmark');
  await expect(repo).toHaveAttribute('target', '_blank');
  await expect(repo).toHaveAttribute('rel', /\bnoopener\b/);
  await expect(repo).toHaveAccessibleName('GitHub: digitallymarked/hitmark (opens in a new tab)');
  await expect(repo).toBeVisible();
  assert.equal(await repo.evaluate(n => { const c = n.cloneNode(true); c.querySelectorAll('.sr-only').forEach(s => s.remove()); return c.textContent.trim(); }), 'digitallymarked/hitmark');
  assert(await repo.evaluate(n => [...n.querySelectorAll('.sr-only')].every(s => s.getBoundingClientRect().width <= 1)), 'repo link helper text is visible');
  await expect(repo.locator('svg[aria-hidden=true] path')).toHaveCount(1);
  const repoBox = await repo.boundingBox();
  assert(repoBox.height >= (touch ? 44 : 32) && repoBox.x + repoBox.width <= width, `repo link box ${JSON.stringify(repoBox)}`);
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
    await expect(el('.agent .agent-guide')).toBeVisible();
    assert.equal(await el('.agent .agent-guide').textContent(), guide);
    await expect(el(host)).toHaveCount(0);
  }
  // The raw guide sits on the page as plain text: no card, header or copy control, wrapped, selectable.
  await expect(el('.agent :is(.code, .code-head, .code-card, button, [data-copy], code)')).toHaveCount(0);
  assert.deepEqual(await el('.agent .agent-guide').evaluate(n => {
    const cs = getComputedStyle(n);
    const page = n.parentElement.getBoundingClientRect();
    const r = n.getBoundingClientRect();
    return { parent: n.parentElement.matches('section.agent'), white: cs.whiteSpace, border: cs.borderTopWidth, bg: cs.backgroundColor, radius: cs.borderTopLeftRadius, pad: cs.paddingLeft, select: cs.userSelect, overflow: n.scrollWidth <= n.clientWidth, inset: Math.round(r.left - page.left) === parseInt(getComputedStyle(n.parentElement).paddingLeft) };
  }), { parent: true, white: 'pre-wrap', border: '0px', bg: 'rgba(0, 0, 0, 0)', radius: '0px', pad: '0px', select: 'auto', overflow: true, inset: true });
  await el('.agent .agent-guide').evaluate(n => getSelection().selectAllChildren(n));
  // Selection serialisation drops the file's final newline; textContent above is exact.
  assert.equal(await page.evaluate(() => getSelection().toString()), guide.replace(/\n$/, ''), 'guide is not selectable as written');
  await page.evaluate(() => getSelection().removeAllRanges());
  await chromeChecks('agent');
  await layout('agent');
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
  console.log(`PASS ${width} ${colorScheme}: native pins, area, save/reload, attachment, resize, diff/revert, docked batch/history (live notes, tabs, keys, delete confirm over dock, resolve all, history, undo), native copy menu (Copy, Export, Copy & Resolve only; default choice without running, chat copy, ZIP with batch.json, arrow keys, no companion or site targets, native widths, theme in Copy menu or More), footer credit only, no header/footer dividers, repo link, toolbar popovers (beside the toolbar, no scroll, tabs, dismissal, keys, synced with live docks), code tabs with exact copy and failure, keyboard, routing, guide, no layout shift`);
}

// A saved Copy JSON default from the old site target falls back to Copy, in the UI and in storage.
async function staleTarget() {
  const { page, errors } = await newPage({ width: 1440, scheme: 'light', reduced: true, ui: { target: 'json', theme: 'auto' } });
  await page.goto(url + '/');
  await expect(page.locator(`${MENU} [role=menu] .mi[data-target] .t`)).toHaveText(['Copy', 'Export', 'Copy & Resolve']);
  await expect(page.locator(`${MENU} [data-target=chat]`)).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator(`${host} .send .go`)).toHaveAccessibleName(/^Copy \(/);
  await expect(page.locator(`${host} .send .go .tname`)).toHaveText('Copy');
  await expect(page.locator(`${MENU} .menu`)).not.toContainText(/JSON|batch\.json/);
  assert.equal(JSON.parse(await page.evaluate(key => localStorage.getItem(key), UI_KEY)).target, 'chat', 'stale json target kept in storage');
  await page.reload();
  await expect(page.locator(`${MENU} [data-target=chat]`)).toHaveAttribute('aria-checked', 'true');
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS stale saved Copy JSON default falls back to Copy (UI + storage)');
}

// The seeded chart area follows the chart while unedited. A reader's resize is saved and kept:
// after a reload and after a viewport change. Reset restores the fitted, responsive area.
async function areaFit() {
  const { page, errors } = await newPage({ width: 1440, scheme: 'light', reduced: true });
  const mark = `${host} [data-mark]`;
  const size = async s => { const b = await page.locator(s).boundingBox(); return [Math.round(b.width), Math.round(b.height)]; };
  const center = () => page.evaluate(() => document.querySelector('#week').scrollIntoView({ block: 'center' }));
  const near = (a, b) => Math.abs(a[0] - b[0]) < 2 && Math.abs(a[1] - b[1]) < 2;
  await page.goto(url + '/');
  await expect(page.locator(mark)).toHaveCount(1);
  await center();
  // Unedited: the area follows the chart through a viewport change and a reload.
  await expect.poll(async () => near(await size(mark), await size('#week'))).toBe(true);
  const wide = await size('#week');
  await page.setViewportSize({ width: 820, height: 760 });
  await center();
  await expect.poll(async () => near(await size(mark), await size('#week'))).toBe(true);
  assert(!near(wide, await size('#week')), 'the chart did not change size between 1440 and 820px');
  await page.reload();
  await center();
  await expect.poll(async () => near(await size(mark), await size('#week'))).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await center();
  await expect.poll(async () => near(await size(mark), await size('#week'))).toBe(true);
  const chart = await size('#week');
  // Select the area in Point mode and drag its bottom-right handle up and left.
  await page.keyboard.press('c');
  const box = await page.locator(mark).boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.keyboard.press('Escape');
  const handle = page.locator(`${host} .area-handle[data-handle=se]`);
  await expect(handle).toBeVisible();
  const hb = await handle.boundingBox();
  const [x, y] = [hb.x + hb.width / 2, hb.y + hb.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 120, y - 40, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator(`${host} .toast[data-open] .msg`)).toContainText('Area resized');
  const resized = [chart[0] - 120, chart[1] - 40];
  await expect.poll(async () => near(await size(mark), resized)).toBe(true);
  // Kept after a reload and after a viewport change.
  await page.reload();
  await center();
  await expect.poll(async () => near(await size(mark), resized)).toBe(true);
  await page.setViewportSize({ width: 820, height: 760 });
  await center();
  await page.waitForTimeout(300);
  assert(near(await size(mark), resized), 'resized area refit after a viewport change');
  // Reset restores the fitted area, which follows the chart again.
  await page.locator('#reset').click();
  await center();
  await expect.poll(async () => near(await size(mark), await size('#week'))).toBe(true);
  await page.setViewportSize({ width: 1440, height: 900 });
  await center();
  await expect.poll(async () => near(await size(mark), await size('#week'))).toBe(true);
  if (shots) await page.screenshot({ path: join(shots, 'area-fit-reset.png') });
  assert.deepEqual(errors, []);
  await page.close();
  console.log('PASS chart area: unedited follows the chart (resize, reload), reader resize kept (reload, viewport), Reset refits');
}

if (process.env.SMOKE_ONLY === 'area-fit') {
  try {
    await areaFit();
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(0);
}

try {
  await staleTarget();
  await areaFit();
  await entranceSuite();
  for (const scheme of ['light', 'dark']) for (const width of [1440, 390, 320]) await run(width, scheme);
} finally {
  await browser.close();
  server.close();
}
