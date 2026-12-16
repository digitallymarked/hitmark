import { test, expect } from '@playwright/test';
import { ui, ready, center, writeNote, save, clipboard, toastText } from './helpers.mjs';

async function note(page) {
  await page.goto('/demo/');
  await ready(page);
  await page.keyboard.press('c');
  const t = await center(page, 'h1');
  await page.mouse.click(t.x, t.y);
  await writeNote(page, 'Clarify the heading.');
  await save(page);
  await page.keyboard.press('Escape');
}

for (const key of ['ControlOrMeta+Enter', 'Shift+C']) {
  test(`${key} copies the round`, async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await note(page);
    await page.keyboard.press(key);
    await toastText(page, 'Copied · Round 1');
    expect((await clipboard(page))['text/plain']).toContain('Clarify the heading.');
    expect(await page.evaluate(() => window.__hitmark.round().copied)).toBe(true);
  });
}

test('ControlOrMeta+Shift+C stays with the browser', async ({ page }) => {
  await note(page);
  await page.evaluate(() => document.addEventListener('keydown', (e) => {
    if (e.code === 'KeyC') window.prevented = e.defaultPrevented;
  }));
  await page.keyboard.press('ControlOrMeta+Shift+C');
  expect(await page.evaluate(() => window.prevented)).toBe(false);
  await expect(ui(page, '.toast')).not.toContainText('Copied');
  expect(await page.evaluate(() => window.__hitmark.round().copied)).toBe(false);
});

test('ControlOrMeta+Enter in the note saves without copying', async ({ page }) => {
  await note(page);
  expect(await page.evaluate(() => window.__hitmark.batch().annotations.map((a) => a.note))).toEqual(['Clarify the heading.']);
  await expect(ui(page, '.toast')).not.toContainText('Copied');
  expect(await page.evaluate(() => window.__hitmark.round().copied)).toBe(false);
});

for (const [platform, key] of [['Windows', 'e'], ['macOS', 'Meta+e']]) {
  test(`${key} exports a zip on ${platform}`, async ({ page }) => {
    await page.addInitScript((platform) => {
      Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => ({ platform }) });
    }, platform);
    await note(page);
    if (platform === 'Windows') {
      await page.keyboard.press('Control+e');
      expect(await page.evaluate(() => window.__hitmark.round().copied)).toBe(false);
    }
    const download = page.waitForEvent('download');
    await page.keyboard.press(key);
    expect((await download).suggestedFilename()).toMatch(/^hitmark-.*\.zip$/);
  });
}
