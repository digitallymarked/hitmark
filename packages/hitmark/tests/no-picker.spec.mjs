import { test, expect } from '@playwright/test';
import { ready, save, seedElementNote, toastText, ui, writeNote } from './helpers.mjs';

for (const width of [1280, 320]) test(`no element picker or S/V mode at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 720 });
  await page.goto('/demo/');
  await ready(page);
  if (width === 320) await ui(page, '.tb-more').click();
  await expect(ui(page, '[data-action=element], [aria-label*="Pick elements"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  for (const key of ['s', 'v']) {
    await page.keyboard.press(key);
    await page.mouse.move(120, 150);
    expect(await page.evaluate(() => window.__hitmark.instance.mode)).toBeNull();
    await expect(ui(page, '.root [data-on].chip, .root .hl[data-on]')).toHaveCount(0);
  }
});

test('saved element note opens by click and Enter, edits, copies its selector and resolves', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await page.goto('/demo/');
  await ready(page);
  await seedElementNote(page, ['[data-testid=upgrade]'], 'Existing');
  await page.reload();
  await ready(page);
  const pin = ui(page, '.pin');
  await pin.click();
  await expect(ui(page, '.outline')).toBeVisible();
  await expect(ui(page, '.pop textarea')).toHaveValue('Existing');
  await writeNote(page, 'Saved edit');
  await save(page);
  await pin.press('Enter');
  await expect(ui(page, '.pop textarea')).toHaveValue('Saved edit');
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+Enter');
  await toastText(page, 'Copied · Round 1');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Saved edit');
  expect(text).toContain(await page.evaluate(() => window.__hitmark.batch().annotations[0].targets[0].selector));
  await pin.press('r');
  await expect(pin).toHaveAttribute('data-resolved', '');
  expect(await page.evaluate(() => window.__hitmark.batch().annotations[0].resolved)).toBeTruthy();
});

test('dragging a saved element pin and undoing restores both anchors', async ({ page }) => {
  await page.goto('/demo/');
  await ready(page);
  await seedElementNote(page, ['.nav li:first-child a', '.nav li:nth-child(3) a'], 'Nav');
  const selectors = () => page.evaluate(() => window.__hitmark.batch().annotations[0].targets.map((t) => t.selector));
  const before = await selectors();
  expect(before).toHaveLength(2);
  await ui(page, '.pin').dragTo(page.locator('main > h1'));
  await expect.poll(selectors).toHaveLength(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(selectors).toEqual(before);
});
