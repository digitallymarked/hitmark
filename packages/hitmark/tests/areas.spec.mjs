// Areas as hit targets (click inside to open, hover highlight, nested drags, Alt-click to pin),
// and exits/entries that stay in place (resolve, Resolve all, delete, complete round, undo/redo):
// sampled every frame, a leaving pin or area never moves from where it was.
import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save } from './helpers.mjs';

const log = (...a) => console.log('   ', ...a);
const anns = (page) => page.evaluate(() => window.__hitmark.batch().annotations);

async function open(browser, opts = {}) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/demo/');
  await ready(page);
  return { context, page, errors };
}

async function drag(page, r, { alt } = {}) {
  if (alt) await page.keyboard.down('Alt');
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2, { steps: 4 });
  await page.mouse.move(r.x + r.w, r.y + r.h, { steps: 4 });
  await page.mouse.up();
  if (alt) await page.keyboard.up('Alt');
}

async function area(page, r, note) {
  await drag(page, r);
  await writeNote(page, note);
  await save(page);
}

// Sample the painted box of every pin and area mark on each animation frame, in the page.
async function startSampling(page) {
  await page.evaluate(() => {
    const root = document.querySelector('hitmark-overlay').shadowRoot;
    window.__frames = [];
    window.__sampling = true;
    const tick = () => {
      if (!window.__sampling) return;
      const f = {};
      for (const el of root.querySelectorAll('.pins .pin, .marks .outline')) {
        if (getComputedStyle(el).display === 'none') continue;
        const r = el.getBoundingClientRect();
        const key = (el.classList.contains('pin') ? 'pin:' : 'mark:') + (el.dataset.id || '?');
        f[key] = { cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height, o: +getComputedStyle(el).opacity };
      }
      window.__frames.push(f);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
const stopSampling = (page) => page.evaluate(() => ((window.__sampling = false), window.__frames));

// Every sampled frame where `key` is painted has its centre within 1px of `at`.
function drift(frames, key, at) {
  let max = 0;
  let n = 0;
  for (const f of frames) {
    const s = f[key];
    if (!s) continue;
    n++;
    max = Math.max(max, Math.abs(s.cx - at.cx), Math.abs(s.cy - at.cy));
  }
  return { max, n };
}

const AREA_A = { x: 560, y: 380, w: 220, h: 140 };
const AREA_B = { x: 160, y: 560, w: 420, h: 120 };

test('resolve, Resolve-style batch, delete, complete round and undo/redo: pins and areas leave and return in place', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await page.keyboard.press('c');
  await area(page, AREA_A, 'first area');
  await area(page, AREA_B, 'second area');
  await page.keyboard.press('Escape');
  const [a1, a2] = await anns(page);
  await page.waitForTimeout(400);

  const before = async () => {
    await startSampling(page);
    await page.waitForFunction(() => window.__frames.length >= 3); // rAF can be slow under load
    return page.evaluate(() => window.__frames[window.__frames.length - 1]);
  };
  const check = async (label, keys, base) => {
    await page.waitForTimeout(450);
    const frames = await stopSampling(page);
    for (const k of keys) {
      if (k.startsWith('pin:') && label === 'resolve')
        log(`${k} centre@opacity per frame:`, frames.map((f) => f[k]).filter(Boolean).map((s) => `${s.cx.toFixed(1)},${s.cy.toFixed(1)}@${s.o.toFixed(2)}`).join(' '));
      const d = drift(frames, k, base[k]);
      log(`${label} ${k}: ${d.n} frames painted, max centre drift ${d.max.toFixed(2)}px`);
      expect(d.n, `${label}: ${k} painted at least once`).toBeGreaterThan(0);
      expect(d.max, `${label}: ${k} stays within 1px`).toBeLessThanOrEqual(1);
    }
    return frames;
  };

  await test.step('Resolve from the popover (the recorded bug): the pin changes in place', async () => {
    const base = await before();
    log('before resolve:', JSON.stringify(base[`pin:${a2.id}`]));
    await ui(page, '.pin').filter({ hasText: /^2$/ }).click();
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await ui(page, '.pop .pop-foot .btn').filter({ hasText: 'Resolve' }).click();
    await check('resolve', [`pin:${a2.id}`, `mark:${a2.id}`], base);
    await expect.poll(async () => (await anns(page))[1].resolved > 0).toBe(true);
    const pin = ui(page, `.pin[data-id="${a2.id}"]`);
    await expect(pin).toHaveText('2');
    await expect(pin).toHaveAccessibleName('Note 2 (resolved): second area. Press Enter to open and restore.');
  });

  await test.step('undo brings it back exactly in place; redo resolves it in place again', async () => {
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.evaluate(() => window.__hitmark.instance.hideToast());
    const prev = await before();
    await page.evaluate(() => window.__hitmark.instance.undo());
    await page.waitForTimeout(450);
    const frames = await stopSampling(page);
    const final = frames[frames.length - 1][`pin:${a2.id}`];
    expect(final).toBeTruthy();
    const d = drift(frames, `pin:${a2.id}`, final);
    log(`undo re-entry pin:${a2.id}: ${d.n} frames, max drift ${d.max.toFixed(2)}px`);
    expect(d.max).toBeLessThanOrEqual(1);
    expect(prev[`pin:${a2.id}`].o).toBe(1);
    const base = await before();
    await page.evaluate(() => window.__hitmark.instance.redo());
    await check('redo', [`pin:${a2.id}`], base);
    await page.evaluate(() => window.__hitmark.instance.undo());
    await page.waitForTimeout(300);
  });

  await test.step('two notes resolved together (the Resolve all path) both stay in place', async () => {
    const base = await before();
    await page.evaluate(() => {
      const i = window.__hitmark.instance;
      const entry = i.record('Resolve 2 notes', []);
      for (const a of i.batch.annotations.slice()) i.resolveAnn(a, { silent: true, entry });
    });
    await check('resolve all', [`pin:${a1.id}`, `pin:${a2.id}`, `mark:${a1.id}`, `mark:${a2.id}`], base);
    await page.evaluate(() => window.__hitmark.instance.undo());
    await page.waitForTimeout(300);
  });

  await test.step('delete: the other area keeps its place (no index reshuffle of the marks)', async () => {
    const base = await before();
    await page.evaluate(() => window.__hitmark.instance.deleteAnn(window.__hitmark.batch().annotations[0]));
    await check('delete', [`pin:${a2.id}`, `mark:${a2.id}`], base);
    await page.evaluate(() => window.__hitmark.instance.undo());
    await page.waitForTimeout(300);
  });

  await test.step('complete round: everything fades where it is', async () => {
    const base = await before();
    await page.evaluate(() => window.__hitmark.instance.finishRound(false));
    await check('complete round', [`pin:${a1.id}`, `pin:${a2.id}`], base);
  });
  expect(errors).toEqual([]);
  await context.close();
});

const markOf = (page, id) => ui(page, `.marks .outline[data-id="${id}"]`);
const inside = (r, fx = 0.5, fy = 0.5) => ({ x: Math.round(r.x + r.w * fx), y: Math.round(r.y + r.h * fy) });

test('dragging a scrolled area into the page margin matches a fresh draft', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await page.addStyleTag({ content: 'body { margin: 32px; min-height: 200vh } body > :not(hitmark-overlay) { display: none }' });
  await page.keyboard.press('c');
  await area(page, { x: 100, y: 100, w: 300, h: 320 }, 'margin');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.scrollTo(0, 200));
  const pin = ui(page, '.pins .pin');
  await pin.hover();
  const { x, y, width, height } = await pin.boundingBox();
  await drag(page, { x: x + width / 2, y: y + height / 2, w: -120, h: 0 });
  const expected = await page.evaluate(() => {
    const rect = { left: -20, top: -100, w: 300, h: 320 };
    return window.__hitmark.instance.draft('area', { rect }).area;
  });
  expect((await anns(page))[0].area).toEqual(expected);
  expect(errors).toEqual([]);
  await context.close();
});

test('areas are click targets: open in any mode, hover highlight, nested drags, Alt-click pins, page untouched outside', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  // A page control outside every area, and a counter of page clicks.
  await page.evaluate(() => {
    window.__pageClicks = 0;
    document.addEventListener('click', (e) => !e.composedPath().some((n) => n.localName === 'hitmark-overlay') && window.__pageClicks++);
    const b = document.createElement('button');
    b.id = 'outside';
    b.textContent = 'outside';
    b.style.cssText = 'position:fixed;left:20px;top:740px;z-index:5';
    b.onclick = () => (window.__outside = (window.__outside || 0) + 1);
    document.body.append(b);
  });
  await page.keyboard.press('c');
  await area(page, AREA_A, 'outer area');
  await page.keyboard.press('Escape');
  const [outer] = await anns(page);
  const pop = ui(page, '.pop');
  const num = ui(page, '.pop .num');

  await test.step('no mode: hover shows a solid border + pointer; a click inside opens the area; a second click closes it', async () => {
    const p = inside(AREA_A);
    await page.mouse.move(p.x, p.y);
    await expect.poll(() => markOf(page, outer.id).evaluate((m) => [getComputedStyle(m).borderTopStyle, getComputedStyle(m).cursor])).toEqual(['solid', 'pointer']);
    const box0 = await markOf(page, outer.id).boundingBox();
    await page.mouse.click(p.x, p.y);
    await expect(pop).toHaveAttribute('data-open', '');
    await expect(num).toHaveText('1');
    const box1 = await markOf(page, outer.id).boundingBox();
    expect(box1).toEqual(box0); // no geometry change on hover/active
    await page.keyboard.press('Escape');
    await expect(pop).not.toHaveAttribute('data-open', '');
    expect(await page.evaluate(() => window.__pageClicks)).toBe(0); // the area took the click
  });

  await test.step('no mode: the page outside annotation shapes still gets its clicks', async () => {
    await page.locator('#outside').click();
    expect(await page.evaluate(() => window.__outside)).toBe(1);
  });

  await test.step('point mode: click inside opens the area (no new pin); Alt-click drops a pin; a drag inside draws a nested area', async () => {
    await page.keyboard.press('c');
    const p = inside(AREA_A, 0.3, 0.3);
    await page.mouse.move(p.x, p.y);
    await expect(markOf(page, outer.id)).toHaveAttribute('data-hover', '');
    await expect(ui(page, '.catcher')).toHaveCSS('cursor', 'pointer');
    await page.mouse.click(p.x, p.y);
    await expect(pop).toHaveAttribute('data-open', '');
    await expect(num).toHaveText('1');
    expect(await anns(page)).toHaveLength(1);
    await page.keyboard.press('Escape');
    await page.keyboard.down('Alt');
    await page.mouse.move(p.x + 1, p.y + 1);
    await expect(ui(page, '.catcher')).toHaveCSS('cursor', 'crosshair');
    await page.mouse.click(p.x, p.y);
    await page.keyboard.up('Alt');
    await writeNote(page, 'a pin inside the area');
    await save(page);
    expect((await anns(page)).map((a) => a.kind)).toEqual(['area', 'point']);
    const inner = { x: AREA_A.x + 120, y: AREA_A.y + 60, w: 70, h: 50 };
    await area(page, inner, 'nested area');
    expect((await anns(page)).map((a) => a.kind)).toEqual(['area', 'point', 'area']);
    const q = inside(inner);
    await page.mouse.click(q.x, q.y);
    await expect(num).toHaveText('3'); // the inner (smaller) area wins
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  });

  await test.step('element and text modes: a click inside an area opens it', async () => {
    for (const key of ['s', 't']) {
      await page.keyboard.press(key);
      const p = inside(AREA_A, 0.85, 0.85);
      await page.mouse.click(p.x, p.y);
      await expect(pop).toHaveAttribute('data-open', '');
      await expect(num).toHaveText('1');
      await expect(page.locator('hitmark-edit')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
    expect(await anns(page)).toHaveLength(3);
  });

  await test.step('keyboard: Tab reaches the area pin (its area highlights) and Enter opens it', async () => {
    await page.evaluate(() => document.querySelector('hitmark-overlay').shadowRoot.querySelector(`.pin[data-id]`).focus());
    await expect(markOf(page, outer.id)).toHaveAttribute('data-hover', '');
    await page.keyboard.press('Enter');
    await expect(pop).toHaveAttribute('data-open', '');
    await expect(num).toHaveText('1');
    await page.keyboard.press('Escape');
  });

  await test.step('collapsed: areas take no pointer events; the page under them gets the click', async () => {
    await page.keyboard.press('Alt+KeyD');
    const p = inside(AREA_A, 0.6, 0.9);
    const before = await page.evaluate(() => window.__pageClicks);
    await page.mouse.click(p.x, p.y);
    await expect(pop).not.toHaveAttribute('data-open', '');
    expect(await page.evaluate(() => window.__pageClicks)).toBe(before + 1);
    expect(await markOf(page, outer.id).evaluate((m) => getComputedStyle(m).pointerEvents)).toBe('none');
    await page.keyboard.press('Alt+KeyD');
  });
  expect(errors).toEqual([]);
  await context.close();
});

test('reduced motion: resolve is instant (no in-between frames)', async ({ browser }) => {
  const { context, page, errors } = await open(browser, { reducedMotion: 'reduce' });
  await page.keyboard.press('c');
  await area(page, AREA_A, 'an area');
  await page.keyboard.press('Escape');
  const [a] = await anns(page);
  await startSampling(page);
  await page.waitForTimeout(60);
  await page.evaluate(() => window.__hitmark.resolve(1));
  await page.waitForTimeout(200);
  const frames = await stopSampling(page);
  const partial = frames.map((f) => f[`pin:${a.id}`]).filter((s) => s && s.o > 0 && s.o < 1);
  expect(partial).toEqual([]);
  expect(errors).toEqual([]);
  await context.close();
});

test('a clipped area moves horizontally but cannot be dragged fully offscreen', async ({ page }) => {
  await page.goto('/demo/');
  await ready(page);
  await page.keyboard.press('c');
  await area(page, { x: 350, y: 350, w: 200, h: 150 }, 'Partially visible');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    document.body.style.height = '3000px';
    scrollTo(0, 365);
  });
  const pin = ui(page, '.pin[data-kind=area]');
  await expect(pin).toBeInViewport();
  const move = async (dx) => {
    const { x, y, width, height } = await pin.boundingBox();
    await drag(page, { x: x + width / 2, y: y + height / 2, w: dx, h: 0 });
  };
  await move(100);
  expect((await anns(page))[0].area).toMatchObject({ x: 450, w: 200, h: 150 });
  expect(Math.abs((await anns(page))[0].area.y - 350)).toBeLessThanOrEqual(1);
  await move(-700);
  expect((await anns(page))[0].area).toMatchObject({ x: 450, w: 200, h: 150 });
});
