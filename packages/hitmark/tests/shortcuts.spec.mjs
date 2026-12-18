import { test, expect } from '@playwright/test';
import { ui, ready, center, writeNote, save, clipboard, toastMessage } from './helpers.mjs';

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
    await toastMessage(page, 'Copied 1 note');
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

for (const surface of ['menu', 'popover']) test(`${surface} blocks global copy and export`, async ({ page, context }) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await note(page);
  await page.evaluate(() => navigator.clipboard.writeText('untouched'));
  const downloads = [];
  page.on('download', (file) => downloads.push(file));
  if (surface === 'menu') {
    await ui(page, '.more').click();
    await page.keyboard.press('ArrowDown');
    await expect(ui(page, '[data-target="zip"]')).toBeFocused();
  } else {
    await ui(page, '.pin').click();
    await writeNote(page, 'Edited');
    await ui(page, '[data-action="history"]').focus();
  }
  for (const key of ['ControlOrMeta+Enter', 'Shift+C', 'e', 'Meta+e']) await page.keyboard.press(key);
  await page.waitForFunction(() => !window.__hitmark.instance.busy);
  expect(await page.evaluate(() => window.__hitmark.round().copied)).toBe(false);
  await expect(ui(page, surface === 'menu' ? '.menu' : '.pop')).toHaveAttribute('data-open', '');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('untouched');
  expect(downloads).toHaveLength(0);
  if (surface === 'menu') {
    await page.keyboard.press('Enter');
    await expect(ui(page, '.send .go')).toHaveText('Export .zip');
    expect(downloads).toHaveLength(0);
    const download = page.waitForEvent('download');
    await ui(page, '.send .go').press('Enter');
    expect((await download).suggestedFilename()).toMatch(/\.zip$/);
  } else {
    await save(page);
    expect(await page.evaluate(() => window.__hitmark.batch().annotations[0].note)).toBe('Edited');
  }
});

test('IME composition keeps the note open until committed', async ({ page, context }) => {
  await note(page);
  await ui(page, '.pin').click();
  await writeNote(page, '');
  const session = await context.newCDPSession(page);
  await session.send('Input.imeSetComposition', { text: 'かな', selectionStart: 2, selectionEnd: 2 });
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  await session.send('Input.insertText', { text: 'かな' });
  await ui(page, '.pop textarea').dispatchEvent('keydown', { key: 'Enter', keyCode: 229, ctrlKey: true });
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  await save(page);
  expect(await page.evaluate(() => window.__hitmark.batch().annotations[0].note)).toBe('かな');
});

for (const ime of [{ isComposing: true }, { keyCode: 229 }]) test(`IME ${Object.keys(ime)[0]} suppresses shortcuts`, async ({ page, context }) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await note(page);
  await page.evaluate(() => navigator.clipboard.writeText('unchanged'));
  await page.locator('body').dispatchEvent('keydown', { ...ime, code: 'KeyC', key: 'C', shiftKey: true });
  await page.waitForFunction(() => !window.__hitmark.instance.busy);
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('unchanged');
});

test('holding bare E exports once per press', async ({ page }) => {
  await note(page);
  const downloads = [];
  page.on('download', (file) => downloads.push(file));
  for (const count of [1, 2]) {
    const download = page.waitForEvent('download');
    await page.keyboard.down('e');
    await download;
    for (let i = 0; i < 2; i++) {
      await page.keyboard.down('e');
      await page.waitForFunction(() => !window.__hitmark.instance.busy);
    }
    await page.keyboard.up('e');
    expect(downloads).toHaveLength(count);
  }
});
