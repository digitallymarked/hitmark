import { test, expect } from '@playwright/test';
import { idbSummary, pasteImage, ready, save, toastMessage, toastText, ui, waitThumbs, writeNote } from './helpers.mjs';

async function resolveBatch(page) {
  await ui(page, '.panel-foot .resolve-all').click();
  await expect(ui(page, '.toast[data-open] .msg small')).toHaveText('Moved to History');
}

async function showHistory(page) {
  await page.getByRole('tab', { name: 'History', exact: true }).click();
}

async function addNoteWithReference(page) {
  await page.goto('/demo/');
  await ready(page);
  await page.keyboard.press('c');
  await page.mouse.click(220, 180);
  await writeNote(page, 'Note with a shared reference');
  await pasteImage(page);
  await waitThumbs(page, 1);
  await save(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
}

test('deleting a restored note keeps its archived attachment after reload', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await addNoteWithReference(page);
  await resolveBatch(page);
  const before = await idbSummary(page);
  expect(before.blobKeys).toHaveLength(1);
  expect(before.batches.map(({ status, atts }) => [status, atts])).toEqual([['draft', 0], ['round', 1]]);

  await showHistory(page);
  await ui(page, '.history-note').click();
  await page.getByRole('button', { name: 'Restore as #1', exact: true }).click();
  await toastText(page, 'Restored as #1');
  await page.getByRole('tab', { name: 'Batch' }).click();
  await ui(page, '.panel .item').press('Delete');
  const dialog = page.getByRole('alertdialog', { name: 'Delete note 1?' });
  await expect(dialog).toHaveAccessibleDescription('This removes the note and 1 file from this batch. You can undo right away.');
  await dialog.getByRole('button', { name: 'Delete note' }).click();
  await toastMessage(page, 'Note deleted');
  await page.evaluate(() => window.__hitmark.instance.lastSave);
  await showHistory(page);
  await ui(page, '.history-note').click();
  await expect(page.getByRole('button', { name: 'Restore as #2', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Focus note' })).toHaveCount(0);
  await page.reload();
  await ready(page);
  await page.keyboard.press('l');
  await showHistory(page);
  await expect(ui(page, '.history-note')).toHaveCount(1);
  const after = await idbSummary(page);
  expect(after.batches).toEqual(before.batches);
  expect(after.blobKeys).toEqual(before.blobKeys);
  expect(after.blobs).toEqual(before.blobs);
  expect(errors).toEqual([]);
});

test('a failed archive preserves the draft and lets the user retry with shared attachments', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await addNoteWithReference(page);
  await expect.poll(async () => (await idbSummary(page)).batches.map(({ status, atts }) => [status, atts]))
    .toEqual([['draft', 1]]);
  const before = await idbSummary(page);
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (batch, ...args) {
      const request = put.call(this, batch, ...args);
      if (this.name === 'batches' && batch.status === 'draft' && batch.round === 2) {
        IDBObjectStore.prototype.put = put;
        request.addEventListener('success', () => this.transaction.abort(), { once: true });
      }
      return request;
    };
  });
  await ui(page, '.panel-foot .resolve-all').click();
  await toastMessage(page, 'Could not resolve note — it is still open');
  expect(await idbSummary(page)).toEqual(before);
  expect(await page.evaluate(() => [window.__hitmark.round().round, window.__hitmark.history().length])).toEqual([1, 0]);
  await resolveBatch(page);
  const after = await idbSummary(page);
  expect(after.batches.map(({ status, atts }) => [status, atts])).toEqual([['draft', 0], ['round', 1]]);
  expect(after.blobKeys).toEqual(before.blobKeys);
  expect(errors).toEqual([]);
});

test('a failed undo of resolution leaves the round and its attachment available to retry', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await addNoteWithReference(page);
  await resolveBatch(page);
  const before = await idbSummary(page);
  const { id } = before.batches.find(({ status }) => status === 'round');
  await page.evaluate((id) => {
    const remove = IDBObjectStore.prototype.delete;
    IDBObjectStore.prototype.delete = function (key) {
      const request = remove.call(this, key);
      if (this.name === 'batches' && key === id) {
        IDBObjectStore.prototype.delete = remove;
        this.transaction.abort();
      }
      return request;
    };
  }, id);
  await page.evaluate(() => window.__hitmark.instance.undo());
  await toastText(page, 'Could not update notes');
  expect(await idbSummary(page)).toEqual(before);
  await page.evaluate(() => window.__hitmark.instance.undo());
  await toastText(page, 'Undid: Resolve 1 note');
  await showHistory(page);
  await expect(page.getByText('No notes in History yet')).toBeVisible();
  expect((await idbSummary(page)).blobKeys).toEqual(before.blobKeys);
  expect(errors).toEqual([]);
});
