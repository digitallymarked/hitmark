// Narrow viewports: the toolbar always fits, popovers fit, coarse pointers get
// 44px hit areas, and the desktop toolbar stays anchored.
import { test, expect, devices } from '@playwright/test';
import { ui, ready, seedElementNote, writeNote } from './helpers.mjs';

const KEY = 'hitmark:v2:ui';
const DESKTOP_W = 334.71875;

async function open(page, { corner = 'br', collapsed = false, ui: extra = {} } = {}) {
  await page.addInitScript(([k, v]) => sessionStorage.getItem('seeded') || (localStorage.setItem(k, v), sessionStorage.setItem('seeded', '1')), [KEY, JSON.stringify({ corner, collapsed, target: 'chat', ...extra })]);
  await page.goto('/demo/');
  await ready(page);
}

const rect = (b) => ({ l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height });

// Toolbar box, visible shape and every rendered control with whether a click at its centre reaches it.
const bar = (page) =>
  page.evaluate(() => {
    const i = window.__hitmark.instance;
    const r = (b) => ({ l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height });
    const controls = [...i.clipEl.querySelectorAll('button')]
      .filter((b) => b.offsetWidth > 0 && !b.closest('[inert]'))
      .map((b) => {
        const q = r(b.getBoundingClientRect());
        const hit = i.shadow.elementFromPoint(q.l + q.w / 2, q.t + q.h / 2);
        return { label: b.getAttribute('aria-label'), action: b.dataset.action || b.className, ...q, hit: !!hit && b.contains(hit) };
      });
    const tier = i.toolbar.hasAttribute('data-icons') ? 'icons' : i.toolbar.hasAttribute('data-compact') ? 'compact' : 'full';
    return { box: r(i.toolbar.getBoundingClientRect()), shell: r(i.shell.getBoundingClientRect()), tier, controls, gap: i.toolbar.style.getPropertyValue('--hm-gap') };
  });

const inside = (q, vw, vh, m = 8) => {
  expect(q.l).toBeGreaterThanOrEqual(m - 0.5);
  expect(q.t).toBeGreaterThanOrEqual(m - 0.5);
  expect(q.r).toBeLessThanOrEqual(vw - m + 0.5);
  expect(q.b).toBeLessThanOrEqual(vh - m + 0.5);
};

const ESSENTIAL = ['dot', 'point', 'text', 'go'];
const has = (controls, key) => controls.find((c) => c.action === key || c.action.split(' ').includes(key));

for (const [width, tier] of [[320, 'compact'], [360, 'icons'], [375, 'full'], [414, 'full'], [768, 'full']]) {
  for (const corner of ['br', 'tl']) {
    test(`fits at ${width}px (${corner}): open and collapsed inside the viewport, essentials visible and clickable`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 });
      await open(page, { corner });
      const o = await bar(page);
      expect(o.tier).toBe(tier);
      inside(o.box, width, 720);
      for (const key of ESSENTIAL) {
        const c = has(o.controls, key);
        expect(c, key).toBeTruthy();
        inside(c, width, 720);
        expect(c.hit, `${key} receives the click`).toBe(true);
      }
      if (tier === 'compact') {
        expect(has(o.controls, 'overflow')?.hit).toBe(true);
        for (const gone of ['history', 'resolve-all', 'eye', 'clear']) expect(has(o.controls, gone), gone).toBeFalsy();
        expect(o.box.w).toBe(180);
      } else {
        for (const key of ['eye', 'history', 'more']) expect(has(o.controls, key)?.hit, key).toBe(true);
        expect(has(o.controls, 'overflow')).toBeFalsy();
      }
      if (tier !== 'full') {
        await expect(ui(page, '.go .tname')).toBeHidden();
        await expect(ui(page, '.go')).toHaveAttribute('aria-label', /^Copy \((⌘↩|Ctrl\+Enter)\)$/);
      }
      // A real click on Point (essential) toggles the mode.
      const p = has(o.controls, 'point');
      await page.mouse.click(p.l + p.w / 2, p.t + p.h / 2);
      await expect(ui(page, '[data-action=point]')).toHaveAttribute('aria-pressed', 'true');
      await page.keyboard.press('Escape');

      // Collapse with the logo, then check the circle and box.
      const col = has(o.controls, 'dot');
      await page.mouse.click(col.l + col.w / 2, col.t + col.h / 2);
      await expect(ui(page, '.toolbar')).toHaveAttribute('data-collapsed', '');
      await page.waitForTimeout(450);
      const c = await bar(page);
      inside(c.box, width, 720);
      inside(c.shell, width, 720);
      expect(c.shell.w).toBe(36);
      expect(c.box).toEqual(o.box); // the layout box never moves on collapse
      // Expand again from the circle.
      await page.mouse.click(c.shell.l + 18, c.shell.t + 18);
      await expect(ui(page, '.toolbar')).not.toHaveAttribute('data-collapsed', '');
    });
  }
}

test('desktop 1440: full toolbar, width and placement', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const o = await bar(page);
  expect(o.tier).toBe('full');
  expect(Math.abs(o.box.w - DESKTOP_W)).toBeLessThan(0.5);
  expect(o.box.l).toBe(Math.round(1440 - 16 - DESKTOP_W)); // x is rounded to whole px, as before
  expect(o.box.b).toBe(900 - 16);
  for (const key of [...ESSENTIAL, 'history', 'eye', 'more']) expect(has(o.controls, key)?.hit, key).toBe(true);
  expect(has(o.controls, 'overflow')).toBeFalsy();
  await expect(ui(page, '.go .tname')).toHaveText('Copy');
});

test('resize: desktop -> 320 -> desktop refits at once, nothing travels, More closes when it is no longer needed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const d = await bar(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await expect.poll(async () => (await bar(page)).tier).toBe('compact');
  await page.waitForTimeout(200);
  const m = await bar(page);
  inside(m.box, 320, 700);
  expect(await ui(page, '.toolbar').evaluate((el) => [el.hasAttribute('data-snapping'), getComputedStyle(el).transitionDuration])).toEqual([false, '0s']);
  const more = has(m.controls, 'overflow');
  await page.mouse.click(more.l + more.w / 2, more.t + more.h / 2);
  await expect(ui(page, '.omenu')).toHaveAttribute('data-open', '');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(async () => (await bar(page)).tier).toBe('full');
  await page.waitForTimeout(200);
  expect((await bar(page)).box).toEqual(d.box);
  await expect(ui(page, '.omenu')).not.toHaveAttribute('data-open', '');
  // The theme row is back in the Copy menu.
  expect(await page.evaluate(() => window.__hitmark.instance.menu.contains(window.__hitmark.instance.themeSwitch))).toBe(true);
});

test('More menu (320): holds history, annotation visibility, copy targets and theme; actions work', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await open(page, { corner: 'bl' });
  // One note, so the list has something and the More badge counts it.
  await page.keyboard.press('c');
  await page.mouse.click(180, 220);
  await writeNote(page, 'narrow note');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter');
  await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');
  await page.keyboard.press('Escape');
  await expect(ui(page, '.tb-more .badge')).toHaveText('1');

  const openMore = async () => {
    const b = await ui(page, '.tb-more').boundingBox();
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await expect(ui(page, '.omenu')).toHaveAttribute('data-open', '');
    await expect(ui(page, '.tb-more')).toHaveAttribute('aria-expanded', 'true');
    await page.waitForTimeout(350);
    const r = rect(await ui(page, '.omenu').evaluate((el) => el.getBoundingClientRect()));
    inside(r, 320, 720);
  };
  await openMore();
  await expect(ui(page, '.omenu [data-more]')).toHaveText([/Hide annotations/, /Batch and History/, /Copy or export/]);
  await expect(ui(page, '.omenu .theme-row')).toBeVisible();
  await expect(ui(page, '.omenu [data-more=eye]')).toBeFocused();

  // Toggle annotations from More.
  await ui(page, '.omenu [data-more=eye]').click();
  await expect(ui(page, '.root')).toHaveAttribute('data-marks-hidden', '');
  await expect(ui(page, '.omenu')).not.toHaveAttribute('data-open', '');
  await openMore();
  await expect(ui(page, '.omenu [data-more=eye]')).toHaveAttribute('aria-checked', 'true');
  await ui(page, '.omenu [data-more=eye]').click();
  await expect(ui(page, '.root')).not.toHaveAttribute('data-marks-hidden', '');

  // Keyboard: arrows move, Esc closes and returns focus to More.
  await openMore();
  await page.keyboard.press('ArrowDown');
  await expect(ui(page, '.omenu [data-more=history]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(ui(page, '.omenu')).not.toHaveAttribute('data-open', '');
  await expect(ui(page, '.tb-more')).toBeFocused();

  // Theme override from More.
  await openMore();
  await ui(page, '.omenu .seg [data-theme=light]').click();
  await expect(ui(page, '.root')).toHaveAttribute('data-chrome', 'light');
  await ui(page, '.omenu .seg [data-theme=auto]').click();

  // Batch and History opens the list panel, inside the viewport.
  await ui(page, '.omenu [data-more=history]').click();
  await expect(ui(page, '.panel')).toHaveAttribute('data-open', '');
  await page.waitForTimeout(350);
  inside(rect(await ui(page, '.panel').evaluate((el) => el.getBoundingClientRect())), 320, 720);
  await page.keyboard.press('Escape');
  await expect(ui(page, '.tb-more')).toBeFocused(); // the list trigger is hidden: focus goes back to More

  // Copy or export opens the copy-target menu (Export lives there), inside the viewport.
  await openMore();
  await ui(page, '.omenu [data-more=targets]').click();
  await expect(ui(page, '.menu')).toHaveAttribute('data-open', '');
  await expect(page.getByRole('menuitemradio', { name: 'Export', exact: true })).toBeVisible();
  await page.waitForTimeout(350);
  inside(rect(await ui(page, '.menu').evaluate((el) => el.getBoundingClientRect())), 320, 720);
  await page.keyboard.press('Escape');
  await openMore();
  await expect(ui(page, '.omenu [data-more=clear]')).toHaveCount(0);
  await ui(page, '.omenu [data-more=history]').click();
  await expect(page.getByRole('tab', { name: 'Batch' })).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('button', { name: 'Clear open notes' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete 1 note' }).click();
  await expect(ui(page, '.panel')).not.toHaveAttribute('data-open', '');
  expect(await page.evaluate(() => window.__hitmark.batch().annotations)).toHaveLength(0);
});

for (const width of [320, 360]) {
  test(`popovers fit at ${width}px: note popover, list and copy choices`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 });
    await open(page);
    const check = async (sel) => {
      await expect(ui(page, sel)).toHaveAttribute('data-open', '');
      await page.waitForTimeout(350);
      inside(rect(await ui(page, sel).evaluate((el) => el.getBoundingClientRect())), width, 640);
    };
    await page.keyboard.press('c');
    await page.mouse.click(width - 20, 120); // near the right edge: the popover must still fit
    await check('.pop');
    await writeNote(page, 'edge');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await page.keyboard.press('l');
    await check('.panel');
    await page.keyboard.press('Escape');
    if (width === 320) {
      await ui(page, '.tb-more').click();
      await check('.omenu');
      await ui(page, '.omenu [data-more=targets]').click();
    } else await ui(page, '.send .more').click();
    await check('.menu');
  });
}

test.describe('coarse pointer', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  for (const [width, height, tier] of [
    [320, 720, 'compact'], [375, 812, 'icons'], [390, 844, 'icons'], [414, 896, 'icons'],
    [667, 375, 'full'], [844, 390, 'full'], [768, 1024, 'full'],
  ]) {
    test(`${tier} at ${width}×${height} has 44px hit areas`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page);
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
      const o = await bar(page);
      expect(o.tier).toBe(tier);
      inside(o.box, width, height, tier === 'full' ? 16 : 8);
      const extra = tier === 'compact' ? ['overflow'] : ['eye', 'history', 'more'];
      expect(o.controls).toHaveLength(ESSENTIAL.length + extra.length);
      for (const key of [...ESSENTIAL, ...extra]) expect(has(o.controls, key)?.hit, key).toBe(true);
      if (tier === 'compact') expect(o.box.w).toBe(220);
      if (tier === 'icons') {
        expect(o.gap).toBe('');
        await expect(ui(page, '.go .tname')).toBeHidden();
        await expect(ui(page, '.send .more')).toHaveCSS('width', '44px');
      }
      if (tier === 'full') await expect(ui(page, '.go .tname')).toBeVisible();
      // Probe the hit area of every control: points ±(min/2 - 0.5) px from its centre must still hit it.
      const min = await page.evaluate(() => {
        const i = window.__hitmark.instance;
        const btns = [...i.clipEl.querySelectorAll('button')].filter((b) => b.offsetWidth > 0);
        const span = (b, axis) => {
          const r = b.getBoundingClientRect();
          const cx = r.left + r.width / 2;
          const cy = r.top + r.height / 2;
          let lo = 0;
          let hi = 0;
          const hits = (x, y) => {
            const el = i.shadow.elementFromPoint(x, y);
            return !!el && b.contains(el);
          };
          while (hits(axis === 'x' ? cx - lo - 0.5 : cx, axis === 'y' ? cy - lo - 0.5 : cy) && lo < 40) lo += 0.5;
          while (hits(axis === 'x' ? cx + hi + 0.5 : cx, axis === 'y' ? cy + hi + 0.5 : cy) && hi < 40) hi += 0.5;
          return lo + hi + 1;
        };
        return { w: Math.min(...btns.map((b) => span(b, 'x'))), h: Math.min(...btns.map((b) => span(b, 'y'))) };
      });
      expect(min.h).toBeGreaterThanOrEqual(44);
      expect(min.w).toBeGreaterThanOrEqual(44);
    });
  }

  test('icon toolbar keeps the current copy choice, theme, badge and keyboard focus', async ({ page }) => {
    await open(page);
    expect((await bar(page)).tier).toBe('icons');
    const history = ui(page, '[data-action=history]');
    const eye = ui(page, '[data-action=eye]');
    const caret = ui(page, '.send .more');
    const go = ui(page, '.send .go');
    await seedElementNote(page, ['main > h1'], 'Heading');
    await expect(history.locator('.badge')).toHaveText('1');
    await eye.tap();
    await expect(eye).toHaveAccessibleName('Show annotations');
    await expect(eye).toHaveAttribute('data-tip', 'Show annotations');
    await eye.tap();
    await history.press('Enter');
    await expect(history).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('tab', { name: 'Batch' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await expect(history).toBeFocused();
    await expect(history).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('ArrowRight');
    await expect(go).toBeFocused();
    await expect(go).toHaveAccessibleName(/^Copy \((⌘↩|Ctrl\+Enter)\)$/);
    await expect(go).toHaveAttribute('data-tip', /clipboard/);
    await page.keyboard.press('ArrowRight');
    await expect(caret).toBeFocused();
    await expect(caret).toHaveAccessibleName('Choose copy target');
    await expect(caret).toHaveAttribute('data-tip', 'Choose copy target');
    await caret.press('Enter');
    await expect(caret).toHaveAttribute('aria-expanded', 'true');
    await expect(ui(page, '.menu .theme-row')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(caret).toBeFocused();
    await expect(caret).toHaveAttribute('aria-expanded', 'false');
    await caret.tap();
    await page.getByRole('menuitemradio', { name: 'Export', exact: true }).tap();
    await expect(caret).toBeFocused();
    await expect(go).toHaveAccessibleName(/^Export \((⌘↩|Ctrl\+Enter)\)$/);
    await expect(go).toHaveAttribute('data-tip', /ZIP/);
    await expect(go.locator('.tname')).toBeHidden();
  });

  test('rotation refits open menus and panels and returns focus to visible triggers', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await open(page);
    const resize = async (width, height, tier) => {
      await page.setViewportSize({ width, height });
      await expect.poll(async () => (await bar(page)).tier).toBe(tier);
      inside((await bar(page)).box, width, height);
      await expect(ui(page, '.toolbar')).toHaveCSS('transition-duration', '0s');
    };
    const overflow = ui(page, '.tb-more');
    const history = ui(page, '[data-action=history]');
    const caret = ui(page, '.send .more');
    await overflow.press('Enter');
    await expect(overflow).toHaveAttribute('aria-expanded', 'true');
    await resize(390, 844, 'icons');
    await expect(ui(page, '.omenu')).not.toHaveAttribute('data-open', '');
    await expect(overflow).toHaveAttribute('aria-expanded', 'false');
    await expect(history).toBeFocused();
    await caret.press('Enter');
    await resize(844, 390, 'full');
    await expect(ui(page, '.menu')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(caret).toBeFocused();
    await history.press('Enter');
    await resize(390, 844, 'icons');
    await expect(ui(page, '.panel')).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    await expect(history).toBeFocused();
    await caret.press('Enter');
    await page.keyboard.press('Tab');
    await expect(ui(page, '.menu [data-theme=auto]')).toBeFocused();
    await resize(320, 720, 'compact');
    await expect(ui(page, '.menu')).not.toHaveAttribute('data-open', '');
    await expect(overflow).toBeFocused();
    await overflow.press('Enter');
    await expect(ui(page, '.omenu .theme-row')).toBeVisible();
    await ui(page, '[data-more=history]').press('Enter');
    await resize(375, 812, 'icons');
    await page.keyboard.press('Escape');
    await expect(history).toBeFocused();
    await resize(320, 720, 'compact');
    await expect(overflow).toBeFocused();
  });

  test('safe-area insets leave exactly enough room for icons or force compact without squeezing', async ({ page }) => {
    await open(page);
    const icons = await bar(page);
    expect(icons.tier).toBe('icons');
    const left = 390 - 16 - 12 - icons.box.w;
    const inset = async (l) => {
      await page.evaluate(left => {
        const i = window.__hitmark.instance;
        i.safeEl.style.padding = `20px 12px 24px ${left}px`;
        i.placeToolbar();
      }, l);
      return bar(page);
    };
    const exact = await inset(left);
    expect(exact.tier).toBe('icons');
    expect(exact.box.l).toBe(left + 8);
    expect(exact.box.r).toBe(390 - 12 - 8);
    expect(exact.box.b).toBe(844 - 24 - 8);
    const smaller = await inset(left + 1);
    expect(smaller.tier).toBe('compact');
    expect(smaller.box.l).toBeGreaterThanOrEqual(left + 1 + 8);
    expect((await inset(0)).gap).toBe('');
  });
});

test('real demo fits the iPhone 13 viewport on load', async ({ browser }) => {
  const page = await browser.newPage({ ...devices['iPhone 13'] });
  await page.route('**/live-demo/', (route) => route.fulfill({ path: 'demo/index.html' }));
  await page.goto('/live-demo/');
  await ready(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const bar = await ui(page, '.toolbar').boundingBox();
  expect(bar.x).toBeGreaterThanOrEqual(0);
  expect(bar.y).toBeGreaterThanOrEqual(0);
  expect(bar.x + bar.width).toBeLessThanOrEqual(390);
  expect(bar.y + bar.height).toBeLessThanOrEqual(844);
  await page.close();
});
