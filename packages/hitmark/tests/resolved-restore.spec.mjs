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

async function showSecond(page) {
  await page.keyboard.press('l');
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(ui(page, '.history-note b')).toHaveText('R1 · #2');
  await ui(page, '.history-note').press('Enter');
  await expect(ui(page, '.history-heading h3')).toHaveText('Round 1 · #2');
  await expect(ui(page, '.history-preview')).toHaveText('R1 · #2');
  return page.getByRole('button', { name: 'Restore as #2', exact: true });
}

test('resolving the last pin by number returns focus to Batch and History', async ({ page }) => {
  await pointNotes(page, ['First note', 'Second note']);
  const pins = ui(page, '.pin');
  await pins.nth(1).press('r');
  await expect(pins).toHaveCount(1);
  await expect(pins).toHaveText('1');
  await expect(page.getByRole('button', { name: 'Batch and History', exact: true })).toBeFocused();
  await expect(ui(page, '.sr[aria-live]')).toContainText('Note 2 resolved');
});

test('restore from History keeps geometry, focus action opens an editable note', async ({ page }) => {
  await pointNotes(page, ['First note', 'Second note']);
  const before = await secondNote(page);
  await page.evaluate(() => window.__hitmark.resolve(2));
  await (await showSecond(page)).press('Enter');
  await expect(page.getByText('Open as #2')).toBeVisible();
  await page.getByRole('button', { name: 'Focus note' }).click();
  await expect(ui(page, '.pop textarea')).toHaveValue(before.note);
  await expect(ui(page, '.pop .num')).toHaveText('2');
  await writeNote(page, 'Edited');
  await save(page);
  expect(await secondNote(page)).toEqual({ ...before, note: 'Edited' });
  expect(await page.evaluate(() => window.__hitmark.history()[0].annotations[0].note)).toBe(before.note);
});

test('toast Undo removes only the restored note', async ({ page }) => {
  await pointNotes(page, ['First note', 'Second note']);
  const before = await secondNote(page);
  await page.evaluate(() => window.__hitmark.resolve(2));
  await (await showSecond(page)).click();
  await toastText(page, 'Restored as #2');
  expect(await secondNote(page)).toEqual(before);
  await ui(page, '.toast .btn').filter({ hasText: 'Undo' }).click();
  await expect(ui(page, '.pin')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Restore as #2', exact: true })).toBeVisible();
});

test.describe('narrow touch screen', () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  test('tap a History note to restore its pin', async ({ page }) => {
    await page.route('**/demo/', route => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><main style="height:600px">Touch</main><script src="/hitmark.js" defer></script>',
    }));
    await pointNotes(page, ['Touch note']);
    await page.evaluate(() => window.__hitmark.resolve(1));
    await expect(ui(page, '.pin')).toHaveCount(0);
    await ui(page, '.tb-more').tap();
    await ui(page, '[data-more=history]').tap();
    await expect(page.getByRole('tab', { name: 'History', exact: true })).toHaveAttribute('aria-selected', 'true');
    await ui(page, '.history-note').tap();
    await page.getByRole('button', { name: 'Restore as #1', exact: true }).tap();
    await expect(ui(page, '.pin')).toHaveText('1');
    await page.getByRole('button', { name: 'Focus note' }).tap();
    await expect(ui(page, '.pop textarea')).toHaveValue('Touch note');
  });
});
