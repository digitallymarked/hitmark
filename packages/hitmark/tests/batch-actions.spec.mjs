import { test, expect } from '@playwright/test';
import { pasteImage, ready, save, seedElementNote, toastMessage, ui, waitThumbs, writeNote } from './helpers.mjs';
import { ratio, rgb } from './contrast.mjs';

const trigger = page => ui(page, '[data-action=history]');
const batch = page => page.getByRole('tab', { name: 'Batch' });
const history = page => page.getByRole('tab', { name: 'History' });
const resolve = page => ui(page, '.panel-foot .resolve-all');
const clear = page => page.getByRole('button', { name: 'Clear open notes' });
const dialog = page => page.getByRole('alertdialog');
const undo = page => ui(page, '.toast .btn').filter({ hasText: 'Undo' });
const rows = page => ui(page, '.panel .item');

test.beforeEach(async ({ page }) => {
  await page.goto('/demo/');
  await ready(page);
});

async function addWithFile(page) {
  await page.keyboard.press('c');
  await page.mouse.click(125, 180);
  await writeNote(page, 'Check this icon');
  await pasteImage(page);
  await waitThumbs(page, 1);
  await save(page);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__hitmark.instance.lastSave);
}

// Read the actual blob from IndexedDB, independent of the cached thumbnail URL.
const snapshot = page => page.evaluate(async () => {
  const api = window.__hitmark;
  const notes = api.instance.snapshot().annotations;
  const bytes = await Promise.all(notes.flatMap(a => a.attachments).map(async file =>
    Array.from(new Uint8Array(await (await api.getBlob(file.id)).arrayBuffer()))));
  return { notes, bytes };
});

test('the toolbar opens History when empty and Batch with open notes. Resolve all archives without copying or asking', async ({ page }) => {
  await expect(ui(page, '[data-action=resolve-all]')).toHaveCount(0);
  await trigger(page).click();
  await expect(history(page)).toHaveAttribute('aria-selected', 'true');
  await expect(ui(page, '.panel-foot')).toBeHidden();
  await page.keyboard.press('l');
  await expect(resolve(page)).toBeDisabled();
  await page.keyboard.press('Escape');

  await seedElementNote(page, ['main > h1'], 'Change the heading');
  await seedElementNote(page, ['.stat:nth-child(2) b'], 'Update usage');
  await trigger(page).click();
  await expect(batch(page)).toHaveAttribute('aria-selected', 'true');
  await expect(resolve(page)).toHaveAccessibleName('Resolve all 2 notes');
  await expect(ui(page, '.confirm')).toHaveCount(0);
  await page.evaluate(() => {
    const app = window.__hitmark.instance;
    window.calls = [];
    navigator.clipboard.writeText = navigator.clipboard.write = async () => window.calls.push('clipboard');
    document.execCommand = cmd => window.calls.push(cmd);
    window.confirm = () => window.calls.push('confirm');
    const observer = new MutationObserver(records => window.calls.push(...records.map(r => r.target.className)));
    for (const el of [app.menu, app.omenu]) observer.observe(el, { attributeFilter: ['data-open'] });
    observer.observe(app.list, { subtree: true, attributeFilter: ['open'] });
  });
  await resolve(page).click();
  await toastMessage(page, 'Resolved 2 notes');
  await expect(dialog(page)).toHaveCount(0);
  await expect(ui(page, '.confirm')).toHaveCount(0);
  await expect(batch(page)).toBeFocused();
  await expect(ui(page, '.panel .empty')).toBeVisible();
  await expect(resolve(page)).toBeDisabled();
  await expect(resolve(page)).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(async () => {
    const app = window.__hitmark.instance;
    const { history, draft } = await app.store.loadDraft();
    return [window.calls, draft.round, draft.annotations, history.map(b => b.annotations.map(a => [a.number, !!a.resolved]))];
  })).toEqual([[], 2, [], [[[1, true], [2, true]]]]);
  await history(page).click();
  await expect(ui(page, '.history-note')).toHaveCount(2);
  await expect(resolve(page)).toBeHidden();
  await batch(page).click();
  await undo(page).click();
  await toastMessage(page, 'Undid: Resolve 2 notes');
  await expect(trigger(page).locator('.badge')).toHaveText('2');
  await expect(resolve(page)).toBeEnabled();
});

test('opening Batch keeps the footer and an existing Undo toast clickable', async ({ page }) => {
  await seedElementNote(page, ['main > h1'], 'Change the heading');
  await seedElementNote(page, ['.stat:nth-child(2) b'], 'Update usage');
  await page.evaluate(() => window.__hitmark.resolve(1));
  await trigger(page).click();
  await resolve(page).click({ trial: true, timeout: 2000 });
  await undo(page).click();
  await expect(rows(page)).toHaveCount(2);
});

async function checkCancel(page, button, title, surface) {
  const before = await snapshot(page);
  for (const via of ['Cancel', 'Escape', 'outside']) {
    await button.click();
    await expect(ui(page, surface + ' [role=alertdialog]')).toBeVisible();
    await expect(ui(page, '.confirm')).toHaveCount(0);
    await expect(dialog(page)).toHaveAccessibleName(title);
    await expect(dialog(page)).toHaveAccessibleDescription(/batch.*undo/i);
    const cancel = dialog(page).getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeFocused();
    if (via === 'Cancel') await cancel.click();
    if (via === 'Escape') await page.keyboard.press('Escape');
    if (via === 'outside') await page.mouse.click(12, 12);
    await expect(dialog(page)).toHaveCount(0);
    await expect(button).toBeFocused();
    await expect(ui(page, surface)).toHaveAttribute('data-open', '');
    expect(await snapshot(page)).toEqual(before);
  }
  expect(before.bytes[0].length).toBeGreaterThan(0);
  return before;
}

test('Batch trash confirms the note and file counts. Undo restores both notes and the original file', async ({ page }) => {
  await addWithFile(page);
  await seedElementNote(page, ['main > h1'], 'Second note');
  await trigger(page).click();
  const before = await checkCancel(page, clear(page), 'Delete 2 open notes and 1 file?', '.panel');
  await clear(page).click();
  await dialog(page).getByRole('button', { name: 'Delete 2 notes' }).click();
  await toastMessage(page, 'Cleared 2 notes');
  expect((await snapshot(page)).notes).toEqual([]);
  await undo(page).click();
  await toastMessage(page, 'Undid: Clear open notes');
  expect(await snapshot(page)).toEqual(before);
});

test('popover Delete stays local, cancels safely and supports Undo with the original file', async ({ page }) => {
  await addWithFile(page);
  await ui(page, '.pin').click();
  const button = page.getByRole('button', { name: 'Delete note 1', exact: true });
  const before = await checkCancel(page, button, 'Delete note 1?', '.pop');
  await button.click();
  await expect(dialog(page)).toHaveAccessibleDescription(/1 file/);
  await dialog(page).getByRole('button', { name: 'Delete note' }).click();
  await toastMessage(page, 'Note deleted');
  expect((await snapshot(page)).notes).toEqual([]);
  await undo(page).click();
  await toastMessage(page, 'Undid: Delete note 1');
  expect(await snapshot(page)).toEqual(before);
});

test('keyboard deletion cancels to the same row, then moves to its neighbour or Batch. Shortcut Undo restores the file', async ({ page }) => {
  await addWithFile(page);
  await seedElementNote(page, ['main > h1'], 'Keep me');
  const before = await snapshot(page);
  const press = key => page.keyboard.press(key);
  await press('l');
  await press('ArrowDown');
  for (const key of ['Delete', 'Meta+Backspace', 'Control+Backspace']) {
    await press(key);
    await expect(dialog(page)).toHaveAccessibleName('Delete note 2?');
    await expect(dialog(page).getByText('Cancel')).toBeFocused();
    await press(key === 'Delete' ? 'Escape' : 'Enter');
    await expect(rows(page).nth(1)).toBeFocused();
    await expect(rows(page)).toHaveCount(2);
  }
  const confirm = async key => {
    await press(key);
    await press('Tab');
    await expect(dialog(page).getByText('Delete note', { exact: true })).toBeFocused();
    await press('Enter');
  };
  await confirm('ControlOrMeta+Backspace');
  await expect(rows(page)).toHaveText([/Check this icon/]);
  await expect(rows(page)).toBeFocused();
  await confirm('Delete');
  await expect(batch(page)).toBeFocused();
  await expect(rows(page)).toHaveCount(0);
  for (const number of [1, 2]) {
    await press('ControlOrMeta+z');
    await toastMessage(page, 'Undid: Delete note ' + number);
  }
  expect(await snapshot(page)).toEqual(before);
});

test('cancelling still focuses the same note when a page change reorders the rows', async ({ page }) => {
  await seedElementNote(page, ['main > h1'], 'Heading');
  await seedElementNote(page, ['.stat:nth-child(2) b'], 'Usage');
  await page.keyboard.press('l');
  await page.keyboard.press('Delete');
  await expect(dialog(page)).toHaveAccessibleName('Delete note 1?');
  await page.evaluate(() => {
    document.querySelector('main > h1').remove();
    window.__hitmark.checkTargets();
  });
  await expect(rows(page)).toHaveText([/Usage/, /Heading/]);
  await page.keyboard.press('Escape');
  await expect(rows(page).last()).toBeFocused();
});

for (const theme of ['light', 'dark']) test.describe(theme + ' touch', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test('More opens the matching tab and both confirmations fit, with readable text and 44px actions', async ({ page }) => {
    await page.evaluate(pref => window.__hitmark.instance.setThemePref(pref), theme);
    const open = async () => {
      await ui(page, '.tb-more').tap();
      await expect(ui(page, '[data-more=resolve-all]')).toHaveCount(0);
      await ui(page, '[data-more=history]').tap();
    };
    await open();
    await expect(history(page)).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await seedElementNote(page, ['main > h1'], 'Check the title');
    await open();
    await expect(batch(page)).toHaveAttribute('aria-selected', 'true');
    await ui(page, '.panel').evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
    for (const button of [clear(page), resolve(page)]) {
      const { width, height } = await button.boundingBox();
      expect(Math.min(width, height)).toBeGreaterThanOrEqual(44);
    }
    for (const surface of ['.panel', '.pop']) {
      const button = surface === '.panel' ? clear(page) : ui(page, '.pop-foot .danger');
      await button.tap();
      await expect(dialog(page)).toBeInViewport({ ratio: 1 });
      const box = await ui(page, surface).boundingBox();
      const prompt = await dialog(page).boundingBox();
      expect(prompt.x).toBeGreaterThanOrEqual(box.x);
      expect(prompt.y).toBeGreaterThanOrEqual(box.y);
      expect(prompt.x + prompt.width).toBeLessThanOrEqual(box.x + box.width);
      expect(prompt.y + prompt.height).toBeLessThanOrEqual(box.y + box.height);
      const { bg, text, buttons, fits } = await dialog(page).evaluate(el => ({
        bg: getComputedStyle(el).backgroundColor,
        text: [...el.querySelectorAll('b, p, button')].map(node => getComputedStyle(node).color),
        buttons: [...el.querySelectorAll('button')].map(node => Math.min(node.offsetWidth, node.offsetHeight)),
        fits: el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
      }));
      expect(fits).toBe(true);
      for (const fg of text) expect(ratio(rgb(fg), rgb(bg))).toBeGreaterThanOrEqual(4.5);
      for (const size of buttons) expect(size).toBeGreaterThanOrEqual(44);
      if (surface === '.panel') {
        await page.touchscreen.tap(12, 12);
        await expect(button).toBeFocused();
        await rows(page).tap();
      } else {
        await dialog(page).getByRole('button', { name: 'Delete note' }).tap();
        await toastMessage(page, 'Note deleted');
        await undo(page).tap();
        await expect(ui(page, '.pin')).toHaveCount(1);
      }
    }
  });
});
