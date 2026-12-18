import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save, toastText } from './helpers.mjs';

async function pointNotes(page, notes) {
  await page.goto('/demo/');
  await ready(page);
  await page.keyboard.press('c');
  for (const [index, note] of notes.entries()) {
    await page.mouse.click(180 + index * 220, 240);
    await writeNote(page, note);
    await save(page);
  }
  await page.keyboard.press('Escape');
}

const secondNote = (page) => page.evaluate(() => {
  const { id, note, point, anchor, targets } = window.__hitmark.batch().annotations[1];
  return { id, note, point, anchor, targets };
});

const restoreButton = (page) => ui(page, '.pop-foot').getByRole('button', { name: 'Restore note', exact: true });

test('resolved pins retain their number and show a corner check', async ({ page }) => {
  await pointNotes(page, ['First note', 'Second note']);
  const pins = ui(page, '.pin');
  const pin = pins.nth(1);
  await pin.press('r');
  await expect(pin).toHaveAttribute('data-resolved', '');
  await expect(pin).toHaveText('2');
  await expect(pins.first()).toHaveText('1');
  await expect(pin).toHaveAttribute('title', 'Resolved');
  expect(await pin.locator('.pin-badge').evaluate((el) => getComputedStyle(el, '::after').content)).toBe('"✓"');
  await expect(pin).toHaveAccessibleName(/^Note 2 \(resolved\): Second note\. Press Enter to open and restore\.$/);
  await pin.press('r');
  await expect(pin).toHaveAttribute('data-resolved', '');
});

test('Enter opens a resolved note and restoring preserves edits and focus', async ({ page }) => {
  await pointNotes(page, ['First note', 'Second note']);
  const before = await secondNote(page);
  const pin = ui(page, `.pin[data-id="${before.id}"]`);
  await page.evaluate(() => window.__hitmark.resolve(2));
  await expect(pin).toHaveAttribute('data-resolved', '');
  await pin.press('Enter');

  const pop = ui(page, '.pop');
  const num = pop.locator('.pop-head .num');
  const resolve = pop.getByRole('button', { name: 'Resolve', exact: true });
  const restore = restoreButton(page);
  await expect(pop).toHaveAttribute('data-open', '');
  await expect(pop).toHaveAccessibleName('Note 2, resolved');
  const textarea = pop.locator('textarea');
  await expect(textarea).toHaveValue(before.note);
  await expect(num).toHaveText('2');
  await expect(num).toHaveAttribute('data-resolved', '');
  await expect(restore).toBeVisible();
  await expect(resolve).toBeHidden();
  const edited = before.note + ' edited';
  await textarea.fill(edited);
  await restore.click();

  await expect(pop).toHaveAttribute('data-open', '');
  await expect(pop).toHaveAccessibleName('Note');
  await expect(textarea).toHaveValue(edited);
  await expect(textarea).toBeFocused();
  await expect(num).toHaveText('2');
  await expect(num).not.toHaveAttribute('data-resolved', '');
  await expect(restore).toBeHidden();
  await expect(resolve).toBeVisible();
  await expect(pin).not.toHaveAttribute('data-resolved', '');
  await expect(pin).toHaveText('2');
  await save(page);
  expect(await secondNote(page)).toEqual({ ...before, note: edited });
});

test('toast Undo returns a restored note to resolved', async ({ page }) => {
  await pointNotes(page, ['First note', 'Second note']);
  const before = await secondNote(page);
  const pin = ui(page, `.pin[data-id="${before.id}"]`);
  await page.evaluate(() => window.__hitmark.resolve(2));
  await expect(pin).toHaveAttribute('data-resolved', '');
  await pin.press('Enter');
  await restoreButton(page).click();
  await expect(pin).not.toHaveAttribute('data-resolved', '');
  expect(await secondNote(page)).toEqual(before);
  await toastText(page, 'Restored note 2');
  await ui(page, '.toast .btn').filter({ hasText: 'Undo' }).click();
  await expect(pin).toHaveAttribute('data-resolved', '');
  await expect(pin).toHaveText('2');
});

test.describe('narrow touch screen', () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });

  test('tap a non-draggable resolved pin to restore its note', async ({ page }) => {
    await pointNotes(page, ['Touch note']);
    await page.evaluate(() => window.__hitmark.resolve(1));
    const pin = ui(page, '.pin');
    await expect(pin).toHaveAttribute('data-resolved', '');
    await expect(pin).not.toHaveAttribute('data-movable', '');
    await pin.tap();
    const restore = restoreButton(page);
    await expect(restore).toBeVisible();
    await restore.tap();
    await expect(pin).not.toHaveAttribute('data-resolved', '');
    await expect(pin).toHaveText('1');
    await expect(restore).toBeHidden();
    await expect(ui(page, '.pop textarea')).toHaveValue('Touch note');
  });
});
