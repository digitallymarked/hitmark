// Toolbar collapse/expand: state, indicator, expand direction per corner, interruptibility,
// reduced motion, drag/snap in both states and hit areas.
import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save } from './helpers.mjs';

const KEY = 'hitmark:v2:ui';

async function open(page, { corner = 'br', collapsed = false, reduced = false } = {}) {
  if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(([k, v]) => sessionStorage.getItem('seeded') || (localStorage.setItem(k, v), sessionStorage.setItem('seeded', '1')), [KEY, JSON.stringify({ corner, collapsed, target: 'chat' })]);
  await page.goto('/demo/');
  await ready(page);
}

// Rects of the visible shape, the glyph and the layout box, in viewport px.
const geo = (page) =>
  page.evaluate(() => {
    const i = window.__hitmark.instance;
    const r = (el) => {
      const b = el.getBoundingClientRect();
      return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width, h: b.height };
    };
    return { shell: r(i.shell), dot: r(i.dot), box: r(i.toolbar), collapsed: !!i.ui.collapsed, side: i.side };
  });

// Pause every running toolbar transition at `ms` (deterministic mid-flight sampling).
const pauseAt = (page, ms) =>
  page.evaluate((ms) => {
    const i = window.__hitmark.instance;
    const anims = i.shadow.getAnimations().filter((a) => i.toolbar.contains(a.effect.target));
    for (const a of anims) (a.pause(), (a.currentTime = ms));
    return anims.length;
  }, ms);

const settle = (page) => page.waitForTimeout(500);

async function addNote(page, x, y, text) {
  await page.keyboard.press('c');
  await page.mouse.click(x, y);
  await writeNote(page, text);
  await save(page);
  await page.keyboard.press('Escape');
}

test('collapse/expand: logo and ⌥D toggle; state persists; glyph never moves', async ({ page }) => {
  await open(page);
  const tb = ui(page, '.toolbar');
  const dot = ui(page, '.dot');
  await expect(tb.locator('.grip, [data-action=collapse], [data-action=clear], .tbar-ghost')).toHaveCount(0);
  await expect(tb.locator('button')).toHaveCount(9);
  await expect(dot).toHaveAttribute('aria-keyshortcuts', 'Alt+D');
  await expect(dot).toHaveAttribute('data-keys', '⌥ D');
  await expect(dot).toHaveAccessibleName('Collapse hitmark · drag or Shift+arrow keys to move');
  await expect(dot).toHaveAttribute('data-tip', 'Collapse · drag to move');
  const open0 = await geo(page);
  expect(open0.collapsed).toBe(false);
  await expect(ui(page, '.dot')).toHaveAttribute('aria-expanded', 'true');

  await ui(page, '.dot').click();
  await expect(tb).toHaveAttribute('data-collapsed', '');
  await expect(ui(page, '.dot')).toHaveAttribute('aria-expanded', 'false');
  await expect(dot).toBeFocused();
  await expect(dot).toHaveAccessibleName('Open hitmark · drag or Shift+arrow keys to move');
  await expect(dot).toHaveAttribute('data-tip', 'Open hitmark · drag to move');
  expect(await ui(page, '.tbar-tools').evaluate((el) => el.inert)).toBe(true);
  await settle(page);
  const closed = await geo(page);
  expect(closed.shell.w).toBe(36);
  expect(closed.shell.h).toBe(36);
  expect(closed.dot).toEqual(open0.dot); // the glyph stays put
  expect(closed.box).toEqual(open0.box); // so does the layout box

  await page.reload();
  await ready(page);
  await expect(tb).toHaveAttribute('data-collapsed', ''); // persisted
  expect((await geo(page)).shell.w).toBe(36); // and painted collapsed at once, no entry animation

  const c = await geo(page);
  await page.mouse.click(c.dot.l + 16, c.dot.t + 16);
  await expect(tb).not.toHaveAttribute('data-collapsed', '');
  await expect(dot).toBeFocused();
  await page.keyboard.press('Alt+KeyD');
  await expect(tb).toHaveAttribute('data-collapsed', '');
  await page.keyboard.press('Alt+KeyD');
  await expect(tb).not.toHaveAttribute('data-collapsed', '');
  await settle(page);
  expect((await geo(page)).shell).toEqual(open0.shell);
});

test('indicator: shows on the collapsed circle only while the round has unresolved notes; count rolls', async ({ page }) => {
  await open(page);
  const ind = ui(page, '.tbar-ind');
  const opacity = () => ind.evaluate((el) => getComputedStyle(el).opacity);

  await page.keyboard.press('Alt+KeyD');
  await settle(page);
  expect(await opacity()).toBe('0'); // nothing to flag
  await page.keyboard.press('Alt+KeyD');

  await addNote(page, 420, 300, 'One');
  await addNote(page, 640, 420, 'Two');
  expect(await opacity()).toBe('0'); // hidden while open
  await page.keyboard.press('Alt+KeyD');
  // It pops in after the pill has closed (150 ms delay), not with it.
  expect(await pauseAt(page, 100)).toBeGreaterThan(0);
  expect(await ind.evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a)).toBe(0);
  await page.evaluate(() => window.__hitmark.instance.shadow.getAnimations().forEach((a) => a.finish()));
  expect(await opacity()).toBe('1');
  await expect(ind.locator('.badge')).toHaveText('2');
  const red = await ind.locator('.badge').evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(red).toBe('rgb(217, 48, 54)'); // annotation red, not chrome

  // Count change while collapsed: old digit rolls out, new one in.
  const rolled = await page.evaluate(
    () =>
      new Promise((res) => {
        const b = window.__hitmark.instance.dotBadge;
        const mo = new MutationObserver(() => {
          const out = b.querySelector('.digit[data-out]');
          const inn = b.querySelector('.digit[data-in]');
          if (out && inn) (mo.disconnect(), res({ out: out.textContent, in: inn.textContent, anim: getComputedStyle(out).animationName, dir: b.style.getPropertyValue('--dir') }));
        });
        mo.observe(b, { subtree: true, childList: true, attributes: true });
        window.__hitmark.resolve(1);
        setTimeout(() => res(null), 2000);
      }),
  );
  expect(rolled).toEqual({ out: '2', in: '1', anim: 'hm-roll-out', dir: '-1' });
  await expect(ind.locator('.badge')).toHaveAttribute('data-n', '1');
  await expect(ind.locator('.digit')).toHaveCount(1);
  await expect(ind.locator('.badge')).toHaveText('1');

  await page.evaluate(() => window.__hitmark.resolve(2));
  await expect(ui(page, '.toolbar')).not.toHaveAttribute('data-has-open', '');
  await settle(page);
  expect(await opacity()).toBe('0'); // everything resolved: no indicator
});

for (const [corner, side] of [['br', 'r'], ['bl', 'l'], ['tr', 'r'], ['tl', 'l']]) {
  test(`expand direction (${corner}): grows from the circle toward the interior, revealed by clipping`, async ({ page }) => {
    await open(page, { corner, collapsed: true });
    const c = await geo(page);
    expect(c.side).toBe(side);
    // Circle anchored at the snapped corner: 16px margin + 4px inset to the layout box.
    if (side === 'r') expect(Math.round(1280 - c.shell.r)).toBe(20);
    else expect(Math.round(c.shell.l)).toBe(20);

    await page.mouse.click(c.dot.l + 16, c.dot.t + 16);
    await pauseAt(page, 60);
    const mid = await geo(page);
    // The corner edge stays (within the 4px circle inset); the interior edge has moved part way.
    if (side === 'r') {
      expect(mid.shell.r).toBeGreaterThan(c.shell.r);
      expect(mid.shell.r).toBeLessThanOrEqual(c.shell.r + 4);
      expect(mid.shell.l).toBeLessThan(c.shell.l - 40);
      expect(mid.shell.l).toBeGreaterThan(mid.box.l + 20);
    } else {
      expect(mid.shell.l).toBeLessThan(c.shell.l);
      expect(mid.shell.l).toBeGreaterThanOrEqual(c.shell.l - 4);
      expect(mid.shell.r).toBeGreaterThan(c.shell.r + 40);
      expect(mid.shell.r).toBeLessThan(mid.box.r - 20);
    }
    expect(mid.dot).toEqual(c.dot);
    // Controls are clipped, not scaled: the clip path tracks the shell, the controls keep full size.
    const clip = await ui(page, '.tbar-clip').evaluate((el) => getComputedStyle(el).clipPath);
    expect(clip).toMatch(/^inset\(/);
    expect(await ui(page, '[data-action=point]').evaluate((el) => el.getBoundingClientRect().width)).toBe(32);
    expect(await ui(page, '.tbar-tools').evaluate((el) => getComputedStyle(el).transform)).toBe('none');
  });
}

test('interruptible: re-clicking mid-collapse reverses from the current width, no jump', async ({ page }) => {
  await open(page);
  const o = await geo(page);
  await ui(page, '.dot').click();
  await pauseAt(page, 60);
  const mid = await geo(page);
  expect(mid.shell.w).toBeLessThan(o.shell.w - 40);
  expect(mid.shell.w).toBeGreaterThan(36);
  // Expand from here: the reversing transition must start at the paused width.
  await page.evaluate(() => {
    const i = window.__hitmark.instance;
    i.dot.click();
    i.shadow.getAnimations().forEach((a) => (a.pause(), (a.currentTime = 0)));
  });
  const start = await geo(page);
  expect(Math.abs(start.shell.w - mid.shell.w)).toBeLessThanOrEqual(1);
  await page.evaluate(() => window.__hitmark.instance.shadow.getAnimations().forEach((a) => a.finish()));
  expect((await geo(page)).shell.w).toBe(o.shell.w);
});

test('the logo ignores a 4px drag but toggles on 2px pointer jitter', async ({ page }) => {
  await open(page, { reduced: true });
  const { dot } = await geo(page);
  await page.mouse.move(dot.l + 16, dot.t + 16);
  await page.mouse.down();
  await page.mouse.move(dot.l + 12, dot.t + 16);
  await expect(ui(page, '.toolbar')).toHaveAttribute('data-dragging', '');
  await page.mouse.up();
  await expect(ui(page, '.dot')).toHaveAttribute('aria-expanded', 'true');
  expect(await page.evaluate(() => window.__hitmark.instance.dragMoved)).toBe(false);

  await page.mouse.move(dot.l + 16, dot.t + 16);
  await page.mouse.down();
  await page.mouse.move(dot.l + 18, dot.t + 16);
  await page.mouse.up();
  await expect(ui(page, '.dot')).toHaveAttribute('aria-expanded', 'false');
});

test('logo keyboard movement, roving focus and activation during element picking and while collapsed', async ({ page }) => {
  await open(page);
  const dot = ui(page, '.dot');
  await page.keyboard.press('s');
  await dot.focus();
  const move = async (direction, corner) => {
    await page.keyboard.press('Shift+Arrow' + direction);
    expect(await page.evaluate(() => window.__hitmark.instance.ui.corner)).toBe(corner);
    await expect(dot).toBeFocused();
  };
  await move('Left', 'bl');
  await move('Up', 'tl');
  await page.keyboard.press('ArrowDown');
  await expect(dot).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(ui(page, '[data-action=point]')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(dot).toBeFocused();
  await expect(ui(page, '[data-action=element]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expect(dot).toHaveAttribute('aria-expanded', 'false');
  await expect(dot).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dot).toHaveAttribute('aria-expanded', 'true');
  await expect(dot).toBeFocused();
  await page.keyboard.press('Space');
  await expect(dot).toHaveAttribute('aria-expanded', 'false');
  await expect(dot).toBeFocused();
  await move('Right', 'tr');
  await move('Down', 'br');
  await page.keyboard.press('Space');
  await expect(dot).toHaveAttribute('aria-expanded', 'true');
  await expect(dot).toBeFocused();
  await page.keyboard.press('Alt+KeyD');
  await expect(dot).toHaveAttribute('aria-expanded', 'false');
  await expect(dot).toBeFocused();
  await page.keyboard.press('Alt+KeyD');
  await expect(dot).toHaveAttribute('aria-expanded', 'true');
  await expect(ui(page, '[data-action=point]')).toBeFocused();
});

test.describe('touch logo', () => {
  test.use({ hasTouch: true });
  test('a drag without a click leaves the next tap usable in either state', async ({ page }) => {
    await open(page, { reduced: true });
    const touch = await page.context().newCDPSession(page);
    const send = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints });
    for (const [collapsed, x, y, corner] of [[false, 60, 60, 'tl'], [true, 1200, 700, 'br']]) {
      const { dot } = await geo(page);
      await send('touchStart', { x: dot.l + 16, y: dot.t + 16 });
      await send('touchMove', { x, y });
      await send('touchEnd');
      expect(await page.evaluate(() => window.__hitmark.instance.ui.corner)).toBe(corner);
      expect((await geo(page)).collapsed).toBe(collapsed);
      await ui(page, '.dot').tap();
      expect((await geo(page)).collapsed).toBe(!collapsed);
    }
  });
});

test('reduced motion: state changes are instant, no transitions', async ({ page }) => {
  await open(page, { reduced: true });
  const o = await geo(page);
  const b = await ui(page, '.dot').boundingBox();
  await page.mouse.move(b.x + 16, b.y + 16);
  await page.mouse.down();
  await page.mouse.up();
  const now = await page.evaluate(() => {
    const i = window.__hitmark.instance;
    return {
      running: i.shadow.getAnimations().filter((a) => i.toolbar.contains(a.effect.target) && a.effect.target !== i.dot).length,
      shellW: i.shell.getBoundingClientRect().width,
      dur: getComputedStyle(i.shell).transitionDuration,
      clipDur: getComputedStyle(i.clipEl).transitionDuration,
    };
  });
  expect(now).toEqual({ running: 0, shellW: 36, dur: '0s', clipDur: '0s' });
  await ui(page, '.dot').click();
  expect((await geo(page)).shell.w).toBe(o.shell.w);
});

test('drag + snap: collapsed circle and open pill snap to corners; hit area is the visible shape only', async ({ page }) => {
  await open(page, { collapsed: true });
  const c = await geo(page);
  const host = (x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName.toLowerCase(), [x, y]);
  // Collapsed: the circle catches the pointer; the empty layout box to its left does not.
  expect(await host(c.dot.l + 16, c.dot.t + 16)).toBe('hitmark-overlay');
  expect(await host(c.shell.l - 30, c.shell.t + 18)).not.toBe('hitmark-overlay');
  expect(await host(c.box.l + 10, c.box.t + 22)).not.toBe('hitmark-overlay');

  // Drag the circle to the top-left: it flips side live and snaps to 'tl'.
  await page.mouse.move(c.dot.l + 16, c.dot.t + 16);
  await page.mouse.down();
  await page.mouse.move(600, 300, { steps: 6 });
  await page.mouse.move(80, 60, { steps: 6 });
  await page.mouse.up();
  await settle(page);
  let g = await geo(page);
  expect(g.collapsed).toBe(true);
  expect(g.side).toBe('l');
  expect(await page.evaluate(() => window.__hitmark.instance.ui.corner)).toBe('tl');
  // poll: under full-suite load the snap spring can still be ~1px short after the fixed settle
  await expect.poll(async () => ((g = await geo(page)), [Math.round(g.shell.l), Math.round(g.shell.t)]), { timeout: 3000 }).toEqual([20, 20]);
  expect(await page.evaluate(() => window.__hitmark.instance.ui.collapsed)).toBe(true); // a drag is not a click

  // Expand there: grows to the right.
  await page.mouse.click(g.dot.l + 16, g.dot.t + 16);
  await settle(page);
  g = await geo(page);
  expect(g.collapsed).toBe(false);
  // poll: same as above, the expand spring can lag the fixed settle under full-suite load
  await expect.poll(async () => ((g = await geo(page)), [Math.round(g.shell.l), g.shell.r > 300]), { timeout: 3000 }).toEqual([16, true]);
  // The open pill's gaps between controls still belong to the toolbar.
  expect(await host(g.shell.r - 4, g.shell.t + 22)).toBe('hitmark-overlay');

  // Drag the open pill by the logo to the bottom-right.
  await page.mouse.move(g.dot.l + 16, g.dot.t + 16);
  await page.mouse.down();
  await page.mouse.move(900, 700, { steps: 8 });
  await page.mouse.up();
  await settle(page);
  g = await geo(page);
  expect(g.collapsed).toBe(false);
  expect(g.side).toBe('r');
  expect(await page.evaluate(() => window.__hitmark.instance.ui.corner)).toBe('br');
  await expect.poll(async () => ((g = await geo(page)), [Math.round(1280 - g.shell.r), Math.round(800 - g.shell.b)]), { timeout: 3000 }).toEqual([16, 16]);
  // The glyph moved to the corner end, with Point still first among the tools.
  const order = await page.evaluate(() => {
    const i = window.__hitmark.instance;
    return [i.clipEl.lastElementChild === i.dot, i.tools.firstElementChild === i.btn.point];
  });
  expect(order).toEqual([true, true]);
});
