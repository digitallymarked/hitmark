import { test, expect } from '@playwright/test';
import { idbSummary, pasteImage, ready, save, toastText, waitThumbs, writeNote } from './helpers.mjs';

async function archiveRound(page, choice) {
  await page.keyboard.press('l');
  await page.getByRole('button', { name: 'Complete round', exact: true }).click();
  await page.getByRole('button', { name: choice, exact: true }).click();
  await toastText(page, 'archived');
}

async function showHistory(page) {
  await page.keyboard.press('l');
  await page.getByRole('tab', { name: 'History', exact: true }).click();
}

async function addNoteWithReference(page) {
  await page.goto('/demo/');
  await ready(page);
  await page.keyboard.press('c');
  await page.mouse.click(220, 180);
  await writeNote(page, 'Note with a carried reference');
  await pasteImage(page);
  await waitThumbs(page, 1);
  await save(page);
  await page.keyboard.press('Escape');
}

test('deleting a History round persists after reload and keeps its carried attachment', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await addNoteWithReference(page);
  await archiveRound(page, 'Carry unresolved into next round');
  const before = await idbSummary(page);
  expect(before.blobKeys).toHaveLength(1);
  expect(before.batches.map(({ status, atts }) => [status, atts])).toEqual([['draft', 1], ['round', 1]]);

  await showHistory(page);
  await page.getByRole('button', { name: 'Delete from history' }).click();
  await expect.poll(async () => ({ errors, archived: (await idbSummary(page)).batches.filter(({ status }) => status === 'round').length }))
    .toEqual({ errors: [], archived: 0 });
  await expect(page.getByText('No completed rounds yet')).toBeVisible();
  await page.reload();
  await ready(page);
  await showHistory(page);
  await expect(page.getByText('No completed rounds yet')).toBeVisible();
  const after = await idbSummary(page);
  expect(after.batches.map(({ status, atts }) => [status, atts])).toEqual([['draft', 1]]);
  expect(after.blobKeys).toEqual(before.blobKeys);
  expect(after.blobs).toEqual(before.blobs);
  expect(errors).toEqual([]);
});

test('a failed archive preserves the draft and lets the user retry with carried attachments', async ({ page }) => {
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
  const choice = 'Carry unresolved into next round';
  await page.keyboard.press('l');
  await page.getByRole('button', { name: 'Complete round', exact: true }).click();
  await page.getByRole('button', { name: choice, exact: true }).click();
  await toastText(page, 'Could not archive Round 1');
  expect(await idbSummary(page)).toEqual(before);
  expect(await page.evaluate(() => [window.__hitmark.round().round, window.__hitmark.history().length])).toEqual([1, 0]);
  await archiveRound(page, choice);
  const after = await idbSummary(page);
  expect(after.batches.map(({ status, atts }) => [status, atts])).toEqual([['draft', 1], ['round', 1]]);
  expect(after.blobKeys).toEqual(before.blobKeys);
  expect(errors).toEqual([]);
});

test('a failed History deletion leaves the round and its attachment available to retry', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await addNoteWithReference(page);
  await archiveRound(page, 'Archive all');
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
  await showHistory(page);
  const remove = page.getByRole('button', { name: 'Delete from history' });
  await remove.click();
  await toastText(page, 'Could not delete the round from History');
  await expect(remove).toBeEnabled();
  expect(await idbSummary(page)).toEqual(before);
  await remove.click();
  await expect(page.getByText('No completed rounds yet')).toBeVisible();
  await expect.poll(async () => (await idbSummary(page)).blobKeys).toEqual([]);
  expect(errors).toEqual([]);
});
