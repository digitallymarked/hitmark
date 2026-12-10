// Show / hide: ⌥⇧D hides everything (persisted per origin, events untouched while hidden),
// H / the eye button hides only the annotations, holding '.' peeks under them.
import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save, center } from './helpers.mjs';

// Two notes (a point and an area) and one text edit on the demo.
async function seed(page) {
  await page.goto('/demo/');
  await ready(page);
  const up = await center(page, '[data-testid=upgrade]');
  await page.keyboard.press('c');
  await page.mouse.click(up.x - 30, up.y - 4);
  await writeNote(page, 'Point note');
  await save(page);
  const stats = await page.locator('.stats').boundingBox();
  await page.mouse.move(stats.x - 8, stats.y - 8);
  await page.mouse.down();
  await page.mouse.move(stats.x + stats.width + 8, stats.y + stats.height + 8, { steps: 6 });
  await page.mouse.up();
  await writeNote(page, 'Area note');
  await save(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('t');
  const h2 = await page.locator('.plan-head h2').boundingBox();
  await page.mouse.click(h2.x + h2.width - 12, h2.y + h2.height / 2);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type(' yearly');
  await page.keyboard.press('Enter');
  await expect(page.locator('hitmark-edit')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(ui(page, '.pin')).toHaveCount(3);
  await expect(ui(page, '.emarks .emark')).toHaveCount(1);
}

const shown = (page, sel) => ui(page, sel).evaluateAll((els) => els.filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).length);
const marksShown = async (page) => [await shown(page, '.pin'), await shown(page, '.marks .outline'), await shown(page, '.emarks .emark')];

// A page-side probe: counts keydowns and clicks the page itself receives.
const pageProbe = (page) =>
  page.evaluate(() => {
    window.__probe = { keys: [], clicks: 0 };
    addEventListener('keydown', (e) => window.__probe.keys.push(e.key));
    document.querySelector('[data-testid=upgrade]').addEventListener('click', () => window.__probe.clicks++);
  });

test('⌥⇧D hides everything, persists across reloads, and leaves every event to the page', async ({ page }) => {
  await seed(page);
  await page.keyboard.press('Alt+Shift+KeyD');
  await expect(ui(page, '.toolbar')).toBeHidden();
  await expect.poll(() => marksShown(page)).toEqual([0, 0, 0]);
  expect(await page.locator('.plan-head h2').textContent()).toContain('yearly'); // text edits stay applied

  await page.reload();
  await ready(page);
  await expect(ui(page, '.toolbar')).toBeHidden();
  await expect.poll(() => marksShown(page)).toEqual([0, 0, 0]);

  await pageProbe(page);
  for (const k of ['c', 'l', 't', 'h', 'Escape']) await page.keyboard.press(k);
  await page.keyboard.press('Alt+KeyD');
  await page.keyboard.press('ControlOrMeta+z');
  expect(await page.evaluate(() => window.__probe.keys.length)).toBe(9); // nothing swallowed (Alt+D and Cmd+Z are two keydowns each)
  expect(await page.evaluate(() => window.__hitmark.instance.mode)).toBe(null);
  await expect(ui(page, '.toolbar')).toBeHidden();
  const up = await center(page, '[data-testid=upgrade]');
  await page.mouse.click(up.x, up.y);
  expect(await page.evaluate(() => window.__probe.clicks)).toBe(1);

  await page.keyboard.press('Alt+Shift+KeyD');
  await expect(ui(page, '.toolbar')).toBeVisible();
  await expect.poll(() => marksShown(page)).toEqual([3, 1, 1]);
});

test('window.__hitmark.toggle() (the bookmarklet) shows hitmark when it is hidden', async ({ page }) => {
  await page.goto('/demo/');
  await ready(page);
  await page.keyboard.press('Alt+Shift+KeyD');
  await expect(ui(page, '.toolbar')).toBeHidden();
  await page.evaluate(() => window.__hitmark.toggle());
  await expect(ui(page, '.toolbar')).toBeVisible();
  await expect(ui(page, '.toolbar')).not.toHaveAttribute('data-collapsed', '');
  await page.reload();
  await ready(page);
  await expect(ui(page, '.toolbar')).toBeVisible();
});

test('H and the eye button hide annotations only; persisted; badge shows a hidden state; a new note shows them', async ({ page }) => {
  await seed(page);
  const eye = ui(page, '.tb[data-action=eye]');
  await expect(eye).toHaveAttribute('aria-label', 'Hide annotations');
  await page.keyboard.press('h');
  await expect(eye).toHaveAttribute('aria-label', 'Show annotations');
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => marksShown(page)).toEqual([0, 0, 0]);
  await expect(ui(page, '.toolbar')).toBeVisible();
  expect(await page.locator('.plan-head h2').textContent()).toContain('yearly');
  // Hidden area marks don't catch clicks: the page underneath gets them.
  await pageProbe(page);
  const stats = await page.locator('.stats').boundingBox();
  const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.localName, [stats.x + 4, stats.y + 4]);
  expect(hit).not.toBe('hitmark-overlay');

  await page.reload();
  await ready(page);
  await expect(eye).toHaveAttribute('aria-label', 'Show annotations');
  await expect.poll(() => marksShown(page)).toEqual([0, 0, 0]);

  // Collapsed: the count still shows, outlined instead of filled.
  await page.keyboard.press('Alt+KeyD');
  const badge = ui(page, '.tbar-ind .badge');
  await expect(badge).toHaveText('3');
  await expect(ui(page, '.tbar-ind')).toHaveAttribute('data-muted', '');
  expect(await badge.evaluate((el) => getComputedStyle(el).backgroundColor)).not.toBe('rgb(217, 48, 54)');
  await page.keyboard.press('Alt+KeyD');

  // The eye button shows them again; H hides; a new note brings them back.
  await eye.click();
  await expect.poll(() => marksShown(page)).toEqual([3, 1, 1]);
  await page.keyboard.press('h');
  await expect.poll(() => marksShown(page)).toEqual([0, 0, 0]);
  await page.keyboard.press('c');
  await page.mouse.click(640, 140);
  await expect(eye).toHaveAttribute('aria-label', 'Hide annotations');
  await writeNote(page, 'New note');
  await save(page);
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await marksShown(page))[0]).toBe(4);
});

test("holding '.' peeks under the annotations; ignored while typing", async ({ page }) => {
  await seed(page);
  await page.keyboard.down('.');
  await expect.poll(() => marksShown(page)).toEqual([0, 0, 0]);
  await expect(ui(page, '.toolbar')).toBeVisible();
  await page.keyboard.up('.');
  await expect.poll(() => marksShown(page)).toEqual([3, 1, 1]);
  await expect(ui(page, '.tb[data-action=eye]')).toHaveAttribute('aria-label', 'Hide annotations'); // peek is not the toggle

  // Not while typing: the note box, a page input.
  await ui(page, '.pin').first().click();
  await ui(page, '.pop textarea').focus();
  await page.keyboard.down('.');
  await page.waitForTimeout(200);
  await expect.poll(() => marksShown(page)).toEqual([3, 1, 1]);
  await page.keyboard.up('.');
  await page.keyboard.type('h');
  await expect(ui(page, '.tb[data-action=eye]')).toHaveAttribute('aria-label', 'Hide annotations');
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.querySelector('main').insertAdjacentHTML('afterbegin', '<input id="probe-input">'));
  await page.locator('#probe-input').focus();
  await page.keyboard.down('.');
  await page.waitForTimeout(200);
  await expect.poll(() => marksShown(page)).toEqual([3, 1, 1]);
  await page.keyboard.up('.');
  await page.keyboard.type('h.');
  await expect(page.locator('#probe-input')).toHaveValue('.h.');
  await expect(ui(page, '.tb[data-action=eye]')).toHaveAttribute('aria-label', 'Hide annotations');
});

test('peek and the annotation toggle are instant under reduced motion, a quick fade otherwise', async ({ browser }) => {
  for (const reducedMotion of ['reduce', 'no-preference']) {
    const ctx = await browser.newContext({ reducedMotion });
    const page = await ctx.newPage();
    await page.goto('/demo/');
    await ready(page);
    await page.keyboard.press('c');
    await page.mouse.click(640, 140);
    await writeNote(page, 'x');
    await save(page);
    await page.keyboard.press('Escape');
    const dur = await ui(page, '.pins').evaluate((el) => getComputedStyle(el).transitionDuration);
    const ms = Math.max(...dur.split(',').map((d) => parseFloat(d) * (d.trim().endsWith('ms') ? 1 : 1000)));
    if (reducedMotion === 'reduce') expect(ms).toBe(0);
    else expect(ms).toBeGreaterThan(0), expect(ms).toBeLessThanOrEqual(120);
    await ctx.close();
  }
});
