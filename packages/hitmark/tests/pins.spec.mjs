// Pins must not cover what they point at: the tip dot sits on the point, the numbered body goes to the
// quadrant that covers the least text / controls, stays in the viewport, never on another pin, and
// its position never transitions.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { seedElementNote, ui, ready, writeNote, save } from './helpers.mjs';

const DARK_FIXTURE = readFileSync(new URL('./fixtures/dark/index.html', import.meta.url), 'utf8');

// A point on the element's own text: `fx` along the first text line (or the line `line`).
const textPoint = (page, sel, fx = 0.3, line = 0) =>
  page.locator(sel).first().evaluate(
    (el, [fx, line]) => {
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n = tw.nextNode();
      while (n && !n.data.trim()) n = tw.nextNode();
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getClientRects()[line];
      return { x: Math.round(r.left + r.width * fx), y: Math.round(r.top + r.height / 2) };
    },
    [fx, line],
  );

// Text line boxes of an element (every text node inside it), viewport coordinates.
const textRects = (page, sel) =>
  page.locator(sel).first().evaluate((el) => {
    const out = [];
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      if (!n.data.trim()) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) out.push({ l: r.left, t: r.top, r: r.right, b: r.bottom });
    }
    return out;
  });

// Every visible pin: body rect, tip dot centre (from the ::after's resolved left/top), quadrant.
const pinGeom = async (page, n) => {
  if (n) await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(n);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  return page.evaluate(() =>
    [...document.querySelector('hitmark-overlay').shadowRoot.querySelectorAll('.pin:not([data-hidden])')].map((p) => {
      const r = p.getBoundingClientRect();
      const a = getComputedStyle(p, '::after');
      const tip = a.content === 'none' ? null : { x: r.left + parseFloat(a.left) + 3, y: r.top + parseFloat(a.top) + 3 };
      return { n: p.firstChild.textContent, l: r.left, t: r.top, r: r.right, b: r.bottom, tip, q: p.dataset.q };
    }),
  );
};

const overlap = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));

async function drop(page, p, text = 'note') {
  await page.mouse.click(p.x, p.y);
  await writeNote(page, text);
  await save(page);
}

async function open(page, path) {
  if (path !== '/demo/') await page.route(`**${path}`, (r) => r.fulfill({ contentType: 'text/html', body: DARK_FIXTURE }));
  await page.goto(path);
  await ready(page);
  await page.keyboard.press('c');
}

// The body plus its 4px active/focus ring must stay off the target's text.
function expectClear(pin, rects, label) {
  const ring = { l: pin.l - 4, t: pin.t - 4, r: pin.r + 4, b: pin.b + 4, n: pin.n };
  const hit = rects.reduce((s, t) => s + overlap(ring, t), 0);
  expect(hit, `${label}: pin ${pin.n} body over the target text (px²)`).toBeLessThanOrEqual(1);
}

test('point pins: body off the target text, tip dot on the click point (light demo + dark fixture)', async ({ page }) => {
  await open(page, '/demo/');
  const up = await textPoint(page, '[data-testid=upgrade]', 0.3);
  await drop(page, up, 'Upgrade');
  const li = await textPoint(page, '.features li:nth-child(2)', 0.5);
  await drop(page, li, 'Seats');
  const lede = await textPoint(page, '.lede', 0.25);
  await drop(page, lede, 'Lede');
  // The theme screenshot's click: a few px above the label's middle, at its left.
  const up2 = { x: up.x - 7, y: up.y - 4 };
  await drop(page, up2, 'Upgrade, upper half');
  const pins = await pinGeom(page, 4);
  expect(Math.hypot(pins[3].tip.x - up2.x, pins[3].tip.y - up2.y)).toBeLessThanOrEqual(1);
  expectClear(pins[3], await textRects(page, '[data-testid=upgrade]'), 'Upgrade to Team (upper half)');
  for (const [pin, at] of [[pins[0], up], [pins[1], li], [pins[2], lede]]) {
    expect(Math.abs(pin.tip.x - at.x), `pin ${pin.n} tip x`).toBeLessThanOrEqual(1);
    expect(Math.abs(pin.tip.y - at.y), `pin ${pin.n} tip y`).toBeLessThanOrEqual(1);
  }
  expectClear(pins[0], await textRects(page, '[data-testid=upgrade]'), 'Upgrade to Team');
  expectClear(pins[1], await textRects(page, '.features li:nth-child(2)'), 'list line');
  expectClear(pins[2], await textRects(page, '.lede'), 'lede');

  // Dark fixture: the same on its primary button and heading.
  const ctx = await page.context().browser().newContext({ colorScheme: 'light', viewport: { width: 1280, height: 800 } });
  const dark = await ctx.newPage();
  await open(dark, '/fixture-dark/');
  const pr = await textPoint(dark, '[data-testid=promote]', 0.3);
  await drop(dark, pr, 'Promote');
  const h1 = await textPoint(dark, 'h1', 0.5);
  await drop(dark, h1, 'Heading');
  const dp = await pinGeom(dark, 2);
  expectClear(dp[0], await textRects(dark, '[data-testid=promote]'), 'Promote to production');
  expectClear(dp[1], await textRects(dark, 'h1'), 'h1');
  for (const [pin, at] of [[dp[0], pr], [dp[1], h1]]) expect(Math.hypot(pin.tip.x - at.x, pin.tip.y - at.y)).toBeLessThanOrEqual(1);
  await ctx.close();
});

test('point pins near the viewport edges stay inside it, tip still on the point', async ({ page }) => {
  await open(page, '/demo/');
  const corners = [{ x: 1276, y: 70 }, { x: 4, y: 90 }, { x: 640, y: 3 }, { x: 4, y: 700 }, { x: 700, y: 797 }];
  for (const [i, p] of corners.entries()) await drop(page, p, `edge ${i}`);
  const pins = await pinGeom(page, corners.length);
  pins.forEach((pin, i) => {
    expect(pin.l, `pin ${pin.n} left`).toBeGreaterThanOrEqual(0);
    expect(pin.t, `pin ${pin.n} top`).toBeGreaterThanOrEqual(0);
    expect(pin.r, `pin ${pin.n} right`).toBeLessThanOrEqual(1280);
    expect(pin.b, `pin ${pin.n} bottom`).toBeLessThanOrEqual(800);
    expect(Math.hypot(pin.tip.x - corners[i].x, pin.tip.y - corners[i].y), `pin ${pin.n} tip`).toBeLessThanOrEqual(1);
    // Near: the body stays within a couple of pin sizes of its point.
    expect(Math.hypot((pin.l + pin.r) / 2 - corners[i].x, (pin.t + pin.b) / 2 - corners[i].y), `pin ${pin.n} distance`).toBeLessThan(60);
  });
  // Up-right is the default; a pin on the right edge flips left, on the top edge flips down.
  expect(pins[0].q[1]).toBe('l');
  expect(pins[2].q[0]).toBe('d');
});

test('a crowded cluster: no two pin bodies overlap, every tip stays on its point', async ({ page }) => {
  await open(page, '/demo/');
  const c = await textPoint(page, '.actions .btn:not(.btn-primary)', 0.5);
  const pts = [[0, 0], [6, 2], [-5, 4], [3, -4], [-2, -3], [8, 5]].map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy }));
  // Click through the pins already there: a free spot just beside each one in turn.
  for (const [i, p] of pts.entries()) await drop(page, p, `cluster ${i}`);
  const pins = await pinGeom(page, pts.length);
  for (let i = 0; i < pins.length; i++) {
    expect(Math.hypot(pins[i].tip.x - pts[i].x, pins[i].tip.y - pts[i].y), `pin ${pins[i].n} tip`).toBeLessThanOrEqual(1);
    for (let j = i + 1; j < pins.length; j++) expect(overlap(pins[i], pins[j]), `pins ${pins[i].n} and ${pins[j].n} overlap`).toBe(0);
  }
});

test('element and area pins sit outside the box corner, off its text', async ({ page }) => {
  await open(page, '/demo/');
  // Area over the stats row.
  const st = await page.locator('.stats').boundingBox();
  await page.mouse.move(st.x - 6, st.y - 6);
  await page.mouse.down();
  await page.mouse.move(st.x + st.width / 2, st.y + st.height / 2, { steps: 4 });
  await page.mouse.move(st.x + st.width + 6, st.y + st.height + 6, { steps: 4 });
  await page.mouse.up();
  await writeNote(page, 'Stats');
  await save(page);
  await expect(ui(page, '.root')).not.toHaveAttribute('data-capturing', '', { timeout: 5000 });
  // Element pin on the Upgrade button.
  await page.keyboard.press('Escape');
  const up = await page.locator('[data-testid=upgrade]').boundingBox();
  await seedElementNote(page, ['[data-testid=upgrade]'], 'Button');
  const [area, el] = await pinGeom(page, 2);
  const box = await ui(page, '.marks .outline').boundingBox();
  // Area: the body is outside the area box, touching one of its corners (within a few px).
  expect(overlap(area, { l: box.x + 2, t: box.y + 2, r: box.x + box.width - 2, b: box.y + box.height - 2 })).toBe(0);
  const corner = (b, p) => Math.min(...[[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => Math.hypot(x - Math.max(p.l, Math.min(x, p.r)), y - Math.max(p.t, Math.min(y, p.b)))));
  expect(corner(box, area)).toBeLessThanOrEqual(4);
  // Element: outside the button entirely (no label, no box), next to a corner.
  expect(overlap(el, { l: up.x, t: up.y, r: up.x + up.width, b: up.y + up.height })).toBe(0);
  expect(corner(up, el)).toBeLessThanOrEqual(4);
  expect(el.tip).toBeNull();
});

test('pin positions never transition; scroll / resize re-place them in the same frame', async ({ page }) => {
  await open(page, '/demo/');
  const up = await textPoint(page, '[data-testid=upgrade]', 0.3);
  await drop(page, up, 'Upgrade');
  const cs = await ui(page, '.pin').first().evaluate((p) => {
    const s = getComputedStyle(p);
    return { prop: s.transitionProperty, transform: s.transform };
  });
  expect(cs.prop).not.toMatch(/\b(all|translate|transform|left|top|inset)\b/);
  expect(cs.transform).toBe('none');
  // Scroll: sample every frame; the tip is always within 1px of the button text point.
  const frames = await page.evaluate(async () => {
    const pin = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.pin');
    const btn = document.querySelector('[data-testid=upgrade]');
    const b0 = btn.getBoundingClientRect();
    const out = [];
    const tick = () => {
      const r = pin.getBoundingClientRect();
      const a = getComputedStyle(pin, '::after');
      const b = btn.getBoundingClientRect();
      out.push({ dx: r.left + parseFloat(a.left) + 3 - (b.left - b0.left), dy: r.top + parseFloat(a.top) + 3 - (b.top - b0.top) });
    };
    for (let i = 0; i < 12; i++) {
      scrollBy({ top: 15, behavior: 'instant' });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      tick();
    }
    return out;
  });
  for (const f of frames) {
    expect(Math.abs(f.dx - up.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(f.dy - up.y)).toBeLessThanOrEqual(1);
  }
});

test('hover lifts the pin about its tip: the tip dot does not move', async ({ page }) => {
  await open(page, '/demo/');
  const up = await textPoint(page, '[data-testid=upgrade]', 0.3);
  await drop(page, up, 'Upgrade');
  await page.keyboard.press('Escape');
  const b = await ui(page, '.pin').first().boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(300);
  const g = await ui(page, '.pin').first().evaluate((p) => ({ scale: parseFloat(getComputedStyle(p).scale) }));
  expect(g.scale).toBeGreaterThan(1);
  // Scale is about the tip: the painted tip = box origin + origin (unchanged by the scale).
  const pinRect = await ui(page, '.pin').first().evaluate((p) => {
    const s = getComputedStyle(p);
    const r = p.getBoundingClientRect();
    const [ox, oy] = s.transformOrigin.split(' ').map(parseFloat);
    const k = parseFloat(s.scale);
    return { x: r.left + ox * k, y: r.top + oy * k };
  });
  expect(Math.abs(pinRect.x - up.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(pinRect.y - up.y)).toBeLessThanOrEqual(1);
});
