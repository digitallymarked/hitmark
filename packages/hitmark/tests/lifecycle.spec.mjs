import { test, expect } from '@playwright/test';
import { ready, ui, toastText } from './helpers.mjs';

const add = (page, ...texts) => page.evaluate(texts => {
  const app = window.__hitmark.instance;
  for (const note of texts) {
    const a = app.draft('point', { x: 120 * app.batch.nextNumber, y: 180 });
    a.note = note;
    app.changed(a);
  }
  return app.flush();
}, texts);
const state = page => page.evaluate(() => {
  const h = window.__hitmark;
  return [h.batch().round, h.batch().nextNumber, h.batch().annotations.map(a => a.number),
    h.history().map(b => b.annotations.map(a => a.number))];
});

test.beforeEach(async ({ page }) => {
  await page.goto('/demo/');
  await ready(page);
});

test('R removes #2, moves focus and leaves stable numbers in the list and partial History', async ({ page }) => {
  await add(page, 'first', 'second', 'third');
  const pins = ui(page, '.pin');
  await pins.nth(1).press('r');
  await expect(pins).toHaveText(['1', '3']);
  await expect(pins.last()).toBeFocused();
  await expect(ui(page, '[data-action=list] .badge')).toHaveAttribute('data-n', '2');
  await page.keyboard.press('l');
  await expect(ui(page, '.item .num')).toHaveText(['1', '3']);
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(ui(page, '.history-note')).toContainText('#2 · Round 1');
  await ui(page, '.history-note').hover();
  await expect(ui(page, '.history-preview')).toBeVisible();
  await page.keyboard.press('Escape');
  await add(page, 'fourth');
  expect(await state(page)).toEqual([1, 5, [1, 3, 4], [[2]]]);
  await page.evaluate(() => window.__hitmark.resolve(3));
  expect(await state(page)).toEqual([1, 5, [1, 4], [[2, 3]]]);
  expect(await page.evaluate(() => window.__hitmark.resolveAll())).toBe(2);
  await add(page, 'new');
  expect(await state(page)).toEqual([2, 2, [1], [[2, 3, 1, 4]]]);
});

test('resolveAll spans routes without copying and empty calls are harmless', async ({ page }) => {
  await add(page, 'here');
  await page.evaluate(() => {
    navigator.clipboard.write = navigator.clipboard.writeText = () => { window.wrote = true; };
    history.pushState({}, '', '?other');
  });
  await add(page, 'there');
  expect(await page.evaluate(() => window.__hitmark.resolveAll())).toBe(2);
  expect(await page.evaluate(() => window.__hitmark.resolveAll())).toBe(0);
  await toastText(page, 'No open notes');
  expect(await page.evaluate(() => [!!window.wrote, window.__hitmark.history()[0].annotations.map(a => a.route)]))
    .toEqual([false, ['/demo/', '/demo/?other']]);
});

test('signature matching ignores edits and additions and can be undone and redone', async ({ page }) => {
  await add(page, 'unchanged', 'edit');
  await page.evaluate(() => {
    const h = window.__hitmark;
    window.signatures = new Map(h.batch().annotations.map(a => [a.id, h.copySignature(a)]));
    h.batch().annotations[1].note = 'changed';
  });
  await add(page, 'new');
  expect(await page.evaluate(() => window.__hitmark.resolveCopied(new Map()))).toBe(0);
  expect(await page.evaluate(() => window.__hitmark.resolveCopied(window.signatures))).toBe(1);
  expect(await page.evaluate(() => window.__hitmark.resolveCopied(window.signatures))).toBe(0);
  expect(await state(page)).toEqual([1, 4, [2, 3], [[1]]]);
  await page.evaluate(() => window.__hitmark.instance.undo());
  expect(await state(page)).toEqual([1, 4, [1, 2, 3], []]);
  await page.evaluate(() => window.__hitmark.instance.redo());
  expect(await state(page)).toEqual([1, 4, [2, 3], [[1]]]);
});

test('undo rolls back only an untouched new round and preserves prior history', async ({ page }) => {
  await add(page, 'first', 'last');
  await page.evaluate(() => window.__hitmark.resolve(1));
  await page.evaluate(() => window.__hitmark.resolve(2));
  await expect(ui(page, '.sr[aria-live]')).toContainText('All notes resolved');
  await page.evaluate(() => window.__hitmark.instance.undo());
  expect(await state(page)).toEqual([1, 3, [2], [[1]]]);
  await page.evaluate(() => window.__hitmark.instance.redo());
  await add(page, 'new');
  await page.evaluate(() => window.__hitmark.instance.undo());
  await page.evaluate(() => window.__hitmark.instance.undo());
  await toastText(page, 'Can’t undo — notes changed since');
  await toastText(page, 'Your newer work was kept. Restore from History instead.');
  expect(await state(page)).toEqual([2, 2, [], [[1, 2]]]);
  await page.evaluate(() => window.__hitmark.instance.redo());
  expect(await state(page)).toEqual([2, 2, [1], [[1, 2]]]);
});

test('clear preserves the counter and delete after partial resolution rolls on creation', async ({ page }) => {
  await add(page, 'one');
  await page.evaluate(() => window.__hitmark.instance.clearBatch());
  await page.reload();
  await ready(page);
  await add(page, 'two', 'three');
  expect(await state(page)).toEqual([1, 4, [2, 3], []]);
  await page.evaluate(() => window.__hitmark.resolve(2));
  await page.evaluate(() => window.__hitmark.instance.deleteAnn(window.__hitmark.batch().annotations[0]));
  expect(await state(page)).toEqual([1, 4, [], [[2]]]);
  await add(page, 'new');
  expect(await state(page)).toEqual([2, 2, [1], [[2]]]);
});

test('stale recovery cannot resurrect a partial resolve and a stale tab cannot overwrite it', async ({ page, context }) => {
  await disableBroadcast(page);
  await add(page, 'first', 'second');
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  const old = await page.evaluate(() => window.__hitmark.instance.snapshot());
  await other.evaluate(() => window.__hitmark.resolve(1));
  expect(await page.evaluate(() => window.__hitmark.resolve(2))).toBe(0);
  await toastText(page, 'Notes changed in another tab');
  expect(await state(page)).toEqual([1, 3, [2], [[1]]]);
  await page.evaluate(batch => localStorage.setItem('hitmark:v2:pending:' + batch.id, JSON.stringify({ batch })), old);
  await page.reload();
  await ready(page);
  expect(await state(page)).toEqual([1, 3, [2], [[1]]]);
});

test('legacy resolved drafts migrate once alongside immutable legacy history', async ({ page }) => {
  await add(page, 'first', 'second', 'third');
  await page.evaluate(() => new Promise(resolve => {
    const batch = window.__hitmark.instance.snapshot();
    delete batch.nextNumber;
    batch.annotations.forEach(a => delete a.number);
    batch.annotations[1].resolved = 200;
    batch.migrated = [{ map: { 1: 3 } }];
    const req = indexedDB.open('hitmark');
    req.onsuccess = () => {
      const tx = req.result.transaction('batches', 'readwrite');
      const store = tx.objectStore('batches');
      store.put(batch);
      store.put({ id: 'r_old', status: 'round', pageKey: location.origin, completedAt: 100,
        annotations: [{ ...batch.annotations[0], note: 'old', id: 'old' }] });
      tx.oncomplete = () => { req.result.close(); resolve(); };
    };
  }));
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await ready(page);
    expect(await state(page)).toEqual([1, 4, [1, 3], [[2], [undefined]]]);
    expect(await page.evaluate(() => window.__hitmark.batch().migrated)).toEqual([{ map: { 1: 3 } }]);
  }
  await page.keyboard.press('l');
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  await expect(ui(page, '.history-note').last()).toContainText('#1 · Legacy');
});

test('list resolution removes area, moves focus and restores the same identity across rounds', async ({ page }) => {
  await add(page, 'first');
  await page.evaluate(() => {
    const app = window.__hitmark.instance;
    const a = app.draft('area', { rect: { left: 80, top: 100, w: 200, h: 90 } });
    a.note = 'area';
    app.changed(a);
  });
  await add(page, 'third');
  const mark = ui(page, '.marks [data-mark]');
  await expect(mark).toHaveCount(1);
  await page.keyboard.press('l');
  await page.getByRole('button', { name: 'Resolve note 2', exact: true }).press('Enter');
  await expect(mark).toHaveCount(0);
  await expect(ui(page, '.item').last()).toBeFocused();
  const original = await page.evaluate(() => window.__hitmark.history()[0].annotations[0]);
  const restore = async number => {
    await page.getByRole('tab', { name: 'History', exact: true }).click();
    const row = ui(page, '.history-note').filter({ hasText: 'area' }).first();
    await row.focus();
    await expect(ui(page, '.history-preview[data-kind=area]')).toBeVisible();
    await row.click();
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
    await toastText(page, 'Restored as #' + number);
    await expect(page.getByText('Already open as #' + number)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Restore', exact: true })).toHaveCount(0);
    await expect(mark).toHaveAttribute('data-id', original.id);
    await page.keyboard.press('Escape');
  };
  await restore(2);
  await page.evaluate(() => window.__hitmark.resolveAll());
  await add(page, 'one', 'two');
  await page.keyboard.press('l');
  await restore(3);
  expect(await state(page)).toEqual([2, 4, [1, 2, 3], [[2, 1, 2, 3]]]);
  expect(await page.evaluate(() => window.__hitmark.history()[0].annotations[0])).toEqual(original);
});

async function disableBroadcast(page) {
  await page.addInitScript(() => { window.BroadcastChannel = undefined; });
  await page.reload();
  await ready(page);
}

async function secondTab(context) {
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  return other;
}

const notes = page => page.evaluate(() => window.__hitmark.batch().annotations.map(a => [a.number, a.note]));

test('concurrent additions merge and retain unique numbers after both tabs reload', async ({ page, context }) => {
  await disableBroadcast(page);
  const other = await secondTab(context);
  await add(other, 'theirs');
  await add(page, 'mine');
  await toastText(page, 'Notes changed in another tab — merged');
  await toastText(page, 'Your note #1 is now #2');
  await expect.poll(async () => (await ui(page, '.pin').allTextContents()).sort()).toEqual(['1', '2']);
  for (const tab of [other, page]) {
    await tab.reload();
    await ready(tab);
    expect(await notes(tab)).toEqual([[1, 'theirs'], [2, 'mine']]);
  }
});

test('a stale edit survives another tab archiving a different note', async ({ page, context }) => {
  await disableBroadcast(page);
  await add(page, 'archive', 'edit');
  const other = await secondTab(context);
  await other.evaluate(() => window.__hitmark.resolve(1));
  await ui(page, '.pin').last().click();
  await ui(page, '.pop textarea').fill('my edit');
  await ui(page, '.pop textarea').press('ControlOrMeta+Enter');
  await page.evaluate(() => window.__hitmark.instance.lastSave);
  await expect(ui(page, '.pin')).toHaveText(['2']);
  await page.reload();
  await ready(page);
  expect(await notes(page)).toEqual([[2, 'my edit']]);
  expect(await state(page)).toEqual([1, 3, [2], [[1]]]);
});

test('a rejected resolve refreshes the tab and permits an immediate retry', async ({ page, context }) => {
  await disableBroadcast(page);
  await add(page, 'first', 'second');
  const other = await secondTab(context);
  await other.evaluate(() => window.__hitmark.resolve(1));
  expect(await page.evaluate(() => window.__hitmark.resolve(2))).toBe(0);
  await toastText(page, 'Notes changed in another tab');
  expect(await state(page)).toEqual([1, 3, [2], [[1]]]);
  expect(await page.evaluate(() => window.__hitmark.resolve(2))).toBe(1);
  expect(await state(page)).toEqual([2, 1, [], [[1, 2]]]);
});

test('clean tabs follow resolutions via broadcast without reload', async ({ page, context }) => {
  await add(page, 'first', 'second');
  await page.keyboard.press('l');
  const other = await secondTab(context);
  await other.evaluate(() => window.__hitmark.resolve(1));
  await expect(ui(page, '.pin')).toHaveText(['2']);
  await expect(ui(page, '.item .num')).toHaveText(['2']);
  expect(await state(page)).toEqual([1, 3, [2], [[1]]]);
});

test('visibility refresh works without BroadcastChannel', async ({ page, context }) => {
  await disableBroadcast(page);
  await add(page, 'archive');
  const other = await secondTab(context);
  await other.evaluate(() => window.__hitmark.resolveAll());
  await page.bringToFront();
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => state(page)).toEqual([2, 1, [], [[1]]]);
});

test('an aborted stale save keeps recovery until the edit merges on reload', async ({ page, context }) => {
  await disableBroadcast(page);
  await add(page, 'archive', 'edit');
  const other = await secondTab(context);
  await other.evaluate(() => window.__hitmark.resolve(1));
  const pending = await page.evaluate(async () => {
    const app = window.__hitmark.instance;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () { this.transaction.abort(); };
    app.batch.annotations[1].note = 'recovered';
    await app.flush();
    IDBObjectStore.prototype.put = put;
    return 'hitmark:v2:pending:' + app.batch.id;
  });
  expect(await page.evaluate(key => !!localStorage.getItem(key), pending)).toBe(true);
  await page.reload();
  await ready(page);
  expect(await notes(page)).toEqual([[2, 'recovered']]);
  expect(await state(page)).toEqual([1, 3, [2], [[1]]]);
  expect(await page.evaluate(key => localStorage.getItem(key), pending)).toBeNull();
});
