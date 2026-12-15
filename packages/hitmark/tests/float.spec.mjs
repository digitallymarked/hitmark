// Regression: floating surfaces (note popover, list panel, copy menu) must never travel.
// Position is applied instantly; only opacity + scale (about the anchor) animate on entry.
// Each case samples the surface every animation frame from just before the trigger.
import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save } from './helpers.mjs';

const SAMPLER = () => {
  window.__sample = (sel, frames = 24) =>
    new Promise((res) => {
      const el = document.querySelector('hitmark-overlay').shadowRoot.querySelector(sel);
      const out = [];
      const tick = () => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        // Undo the entry scale (about transform-origin) to get the surface's layout position.
        const s = cs.scale === 'none' ? 1 : parseFloat(cs.scale);
        const [ox, oy] = cs.transformOrigin.split(' ').map(parseFloat);
        out.push({ x: r.x - ox * (1 - s), y: r.y - oy * (1 - s), rx: r.x, ry: r.y, w: r.width, s, o: parseFloat(cs.opacity) });
        if (out.length >= frames) res(out);
        else requestAnimationFrame(tick);
      };
      tick();
    });
};

async function sampleDuring(page, sel, act, frames) {
  const p = page.evaluate(([s, n]) => window.__sample(s, n), [sel, frames]);
  await act();
  return p;
}

// Every painted frame is either where the surface already was (if it was showing) or its final spot.
function expectNoTravel(name, frames) {
  const last = frames[frames.length - 1];
  const at = (f, g) => Math.abs(f.x - g.x) <= 1 && Math.abs(f.y - g.y) <= 1;
  const start = frames[0].o > 0 ? frames[0] : null;
  const visible = frames.filter((f) => f.o > 0);
  const between = visible.filter((f) => !at(f, last) && !(start && at(f, start)));
  const firstNew = visible.find((f) => !(start && at(f, start)) || at(f, last));
  console.log(`    ${name}: ${visible.length} visible frames, first at (${Math.round(firstNew?.x)},${Math.round(firstNew?.y)}) o=${firstNew?.o.toFixed(2)}, final (${Math.round(last.x)},${Math.round(last.y)}), in-between ${between.length}`);
  expect(between, `${name}: frames painted between the old and the final position`).toEqual([]);
  expect(at(firstNew, last), `${name}: first painted frame is at the final position`).toBe(true);
  // Entry is scale-only about the anchor: the raw rect never strays more than the 3% scale-down.
  for (const f of visible) if (!(start && at(f, start))) expect(Math.abs(f.rx - last.rx)).toBeLessThanOrEqual(f.w * 0.035 + 1);
}

test('floating surfaces never fly: first painted frame is already at the final position', async ({ page }) => {
  await page.addInitScript(SAMPLER);
  await page.goto('/demo/');
  await ready(page);

  // First pin ever: the popover starts from its default 0,0.
  await page.keyboard.press('c');
  let f = await sampleDuring(page, '.pop', () => page.mouse.click(900, 600), 24);
  expectNoTravel('first pin', f);
  await writeNote(page, 'A');
  await save(page);

  // A new pin far from the last one.
  f = await sampleDuring(page, '.pop', () => page.mouse.click(140, 190), 24);
  expectNoTravel('new pin far away', f);
  await writeNote(page, 'B');
  await save(page);
  await page.keyboard.press('Escape');

  // Note open on pin A, then pin B (and back).
  const pins = await ui(page, '.pin').evaluateAll((ps) => ps.map((p) => { const r = p.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }));
  await page.mouse.click(pins[0].x, pins[0].y);
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  await page.waitForTimeout(350);
  f = await sampleDuring(page, '.pop', () => page.mouse.click(pins[1].x, pins[1].y), 24);
  expectNoTravel('pin A -> pin B', f);
  await page.waitForTimeout(350);
  f = await sampleDuring(page, '.pop', () => page.mouse.click(pins[0].x, pins[0].y), 24);
  expectNoTravel('pin B -> pin A', f);

  // Scroll while the popover is open: it follows its anchor in the same frame.
  await page.waitForTimeout(350);
  f = await sampleDuring(page, '.pop', () => page.evaluate(() => scrollBy({ top: 90, behavior: 'instant' })), 16);
  expectNoTravel('scroll while open', f);
  await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
  await page.keyboard.press('Escape');
  await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');

  // Copy menu after snapping the toolbar to another corner.
  await ui(page, '.send .more').click();
  await page.keyboard.press('Escape');
  await ui(page, '.dot').focus();
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Shift+ArrowLeft');
  await page.waitForTimeout(400);
  f = await sampleDuring(page, '.menu', () => ui(page, '.send .more').click(), 24);
  expectNoTravel('menu after snap br -> tl', f);
  await page.keyboard.press('Escape');

  // List after snapping back, and after a collapse / move / expand.
  await ui(page, '.dot').focus();
  await page.keyboard.press('Shift+ArrowDown');
  await page.keyboard.press('Shift+ArrowRight');
  await page.waitForTimeout(400);
  f = await sampleDuring(page, '.panel', () => page.keyboard.press('l'), 24);
  expectNoTravel('list after snap tl -> br', f);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Alt+KeyD');
  await page.waitForTimeout(350);
  await page.evaluate(() => window.__hitmark.instance.setCorner('tr'));
  await page.keyboard.press('Alt+KeyD');
  await page.waitForTimeout(400);
  f = await sampleDuring(page, '.panel', () => page.keyboard.press('l'), 24);
  expectNoTravel('list after collapse, move, expand', f);
});
