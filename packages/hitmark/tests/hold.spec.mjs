import { test, expect } from '@playwright/test';
import { completeRoundButton, pasteImage, ready, save, toastText, ui, waitThumbs, writeNote } from './helpers.mjs';

const button = (page) => ui(page, '.panel-foot [data-fx="complete"]');
const round = (page) => page.evaluate(() => window.__hitmark.round().round);
const undo = (page) => ui(page, '.toast .btn').filter({ hasText: 'Undo' }).click();
test.beforeEach(async ({ page }) => {
  await page.goto('/demo/');
  await ready(page);
});

async function open(page, attachment = false) {
  await page.keyboard.press('c');
  await page.mouse.click(220, 180);
  await writeNote(page, 'Carry me');
  if (attachment) {
    await pasteImage(page);
    await waitThumbs(page, 1);
  }
  await save(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await expect(button(page)).toHaveAccessibleName('Complete round');
}

test('legacy preference loads with a plain Complete round button and no hold instructions', async ({ page }) => {
  await page.evaluate(() => {
    const app = window.__hitmark.instance;
    return app.store.saveUI({ ...app.ui, heldRound: true });
  });
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.__hitmark.instance.ui.heldRound)).toBe(true);
  await open(page);
  await button(page).hover();
  await expect(button(page)).toHaveClass('btn primary complete');
  await expect(button(page)).toHaveText('Complete round');
  await expect(ui(page, '.tip')).not.toContainText(/hold/i);
  await expect(ui(page, '.sr[aria-live]')).not.toContainText(/hold/i);
});

test('click archives open notes and Undo restores the entire draft and History on disk', async ({ page }) => {
  await open(page, true);
  const before = await page.evaluate(() => {
    const app = window.__hitmark.instance;
    app.batch.annotations[0].copiedAt = Date.now();
    return app.snapshot();
  });
  await completeRoundButton(page);
  await toastText(page, 'Resolved 1 note');
  expect(await round(page)).toBe(2);
  expect(await page.evaluate(() => window.__hitmark.batch().annotations.map((a) => [a.note, !!a.copiedAt]))).toEqual([]);
  await undo(page);
  await toastText(page, 'Undid: Resolve');
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.__hitmark.history())).toEqual([]);
  expect(await page.evaluate(() => window.__hitmark.instance.snapshot())).toEqual(before);
});

for (const state of ['open', 'resolved', 'other route']) test(`text edit survives Undo (${state})`, async ({ page }) => {
  const resolved = state === 'resolved';
  const title = page.locator('main > h1');
  await page.keyboard.press('t');
  const box = await title.boundingBox();
  await page.mouse.click(box.x + 20, box.y + box.height / 2);
  await page.keyboard.type('Updated');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(title).toContainText('Updated');
  if (state === 'other route') {
    await page.evaluate(() => history.pushState({}, '', '?two'));
    await expect(title).toHaveText('Billing');
    await title.evaluate((el) => { el.textContent = 'Updated'; });
  }
  if (resolved) await page.evaluate(() => window.__hitmark.resolve(1));
  else {
    await page.keyboard.press('l');
    await completeRoundButton(page);
  }
  await toastText(page, 'All notes resolved · Find them in History');
  await expect(page.getByText('Archive all instead')).toHaveCount(0);
  await expect(title).toHaveText(state === 'other route' ? 'Updated' : 'Billing');
  expect(await page.evaluate(() => [window.__hitmark.batch().annotations.length, window.__hitmark.history()[0].annotations.length])).toEqual([0, 1]);
  await undo(page);
  await toastText(page, 'Undid: Resolve');
  await expect(title).toContainText('Updated');
  expect(await page.evaluate(() => !!window.__hitmark.batch().annotations[0].resolved)).toBe(false);
});

test('release outside does not complete', async ({ page }) => {
  await open(page);
  await button(page).hover();
  await page.mouse.down();
  await page.mouse.move(10, 10);
  await page.mouse.up();
  expect(await round(page)).toBe(1);
});

test('double click and rapid reactivation archive only once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await button(page).dblclick();
  await toastText(page, 'All notes resolved · Find them in History');
  await page.keyboard.press('l');
  await button(page).evaluate((b) => b.click());
  expect(await page.evaluate(() => !!window.__hitmark.instance.archiving)).toBe(false);
  expect(await round(page)).toBe(2);
});

for (const key of ['Space', 'Enter']) test(`${key} completes once and ignores repeat`, async ({ page }) => {
  await open(page);
  await button(page).focus();
  expect(await button(page).evaluate((b, key) => b.dispatchEvent(new KeyboardEvent('keydown', {
    key, repeat: true, cancelable: true, bubbles: true, composed: true,
  })), key === 'Space' ? ' ' : key)).toBe(false);
  await page.keyboard.down(key);
  if (key === 'Enter') await expect(ui(page, '.toast .btn').first()).toBeFocused();
  await page.keyboard.down(key);
  await page.keyboard.up(key);
  await toastText(page, 'All notes resolved · Find them in History');
  expect(await round(page)).toBe(2);
});

async function flagFixed(page) {
  await page.evaluate(() => {
    const app = window.__hitmark.instance;
    app.batch.annotations[0].fixed = { level: 'fixed', at: Date.now() };
    app.updateFixPrompt();
  });
}

test('replacing the fixed-items prompt mid-press releases global shortcuts', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Escape');
  await flagFixed(page);
  const complete = ui(page, '.fixp [data-fx="resolve"]');
  await expect(complete).toBeVisible();
  await complete.hover();
  await page.mouse.down();
  await page.evaluate(() => {
    const app = window.__hitmark.instance;
    app.renderFixPrompt(app.fixState());
  });
  await page.mouse.up();
  expect(await round(page)).toBe(1);
  await complete.click();
  await toastText(page, 'All notes resolved · Find them in History');
});

test('Undo explains why it kept changes in the new round', async ({ page }) => {
  await open(page);
  await completeRoundButton(page);
  await toastText(page, 'All notes resolved · Find them in History');
  await page.evaluate(() => {
    const app = window.__hitmark.instance;
    const a = app.draft('point', { x: 120, y: 180 });
    a.note = 'Updated in Round 2';
    app.changed(a);
  });
  await undo(page);
  await toastText(page, 'Can’t undo — notes changed since');
  await toastText(page, 'Your newer work was kept. Restore from History instead.');
  expect(await page.evaluate(() => window.__hitmark.batch().annotations[0].note)).toBe('Updated in Round 2');
});

test('empty round does not archive', async ({ page }) => {
  await page.keyboard.press('l');
  await button(page).click();
  await toastText(page, 'No open notes');
  expect(await page.evaluate(() => window.__hitmark.history())).toEqual([]);
});

test('reduced motion completes immediately without progress', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await expect(button(page).locator('.hold-status, [role="progressbar"]')).toHaveCount(0);
  await completeRoundButton(page);
  await toastText(page, 'All notes resolved · Find them in History');
});

test.describe('mobile', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test('touch tap completes', async ({ page }) => {
    await open(page);
    await button(page).tap();
    await toastText(page, 'All notes resolved · Find them in History');
  });
});

test('Undo preserves work saved by another tab', async ({ page, context }) => {
  await open(page);
  await completeRoundButton(page);
  await toastText(page, 'All notes resolved · Find them in History');
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  await other.keyboard.press('c');
  await other.mouse.click(450, 320);
  await writeNote(other, 'New work');
  await save(other);
  await other.evaluate(() => window.__hitmark.instance.lastSave);
  await page.bringToFront();
  await ui(page, '.toast .btn').filter({ hasText: 'Undo' }).click();
  await expect(ui(page, '.toast')).not.toContainText('Resolved 1 note');
  await other.reload();
  await ready(other);
  expect(await other.evaluate(() => window.__hitmark.batch().annotations.map((a) => a.note))).toEqual(['New work']);
  expect(await other.evaluate(() => window.__hitmark.history().map((r) => [r.round, r.annotations.length]))).toEqual([[1, 1]]);
  await toastText(page, 'changed in another tab');
});

test('Undo respects History deleted in another tab', async ({ page, context }) => {
  await open(page);
  await completeRoundButton(page);
  await toastText(page, 'All notes resolved · Find them in History');
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  await other.evaluate(() => new Promise(resolve => {
    const req = indexedDB.open('hitmark');
    req.onsuccess = () => {
      const tx = req.result.transaction('batches', 'readwrite');
      tx.objectStore('batches').delete(window.__hitmark.history()[0].id);
      tx.oncomplete = () => { req.result.close(); resolve(); };
    };
  }));
  await page.bringToFront();
  await undo(page);
  await other.reload();
  await ready(other);
  expect(await other.evaluate(() => window.__hitmark.history())).toEqual([]);
  await toastText(page, 'changed in another tab');
});

for (const prompt of [false, true]) test(`modified keys never complete (prompt: ${prompt})`, async ({ page, context }) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await open(page);
  if (prompt) {
    await page.keyboard.press('Escape');
    await page.keyboard.press('c');
    await page.mouse.click(450, 320);
    await writeNote(page, 'Fixed');
    await save(page);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      const app = window.__hitmark.instance;
      app.batch.annotations[1].fixed = { level: 'fixed', at: Date.now() };
      app.updateFixPrompt();
    });
  }
  const b = prompt ? ui(page, '.fixp [data-fx="resolve"]') : button(page);
  await expect(b).toBeVisible();
  await b.focus();
  await page.keyboard.down('ControlOrMeta');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await page.keyboard.up('ControlOrMeta');
  await expect(ui(page, '.toast')).toContainText('Copied · Round 1');
  expect(await page.evaluate(() => window.__hitmark.batch().copies.length)).toBe(1);
  if (prompt) await flagFixed(page);
  for (const modifier of ['Shift', 'Alt', 'Control', 'Meta']) {
    await b.focus();
    await page.keyboard.press(modifier + '+Space');
    if (modifier === 'Shift' || modifier === 'Alt') await page.keyboard.press(modifier + '+Enter');
  }
  expect(await round(page)).toBe(1);
  expect(await page.evaluate(() => window.__hitmark.history())).toEqual([]);
});

test.describe('captured touch', () => {
  test.use({ hasTouch: true, reducedMotion: 'reduce' });
  for (const reason of ['route', 'list', 'prompt']) test(`cancel when hiding via ${reason}`, async ({ page, context }) => {
    await open(page);
    if (reason === 'prompt') {
      await page.keyboard.press('Escape');
      await flagFixed(page);
    }
    const b = reason === 'prompt' ? ui(page, '.fixp [data-fx="resolve"]') : button(page);
    await expect(b).toBeVisible();
    const { x, y, width, height } = await b.boundingBox();
    const session = await context.newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + width / 2, y: y + height / 2 }] });
    if (reason === 'route') await page.evaluate(() => history.pushState({}, '', '?two'));
    else await page.evaluate(() => window.__hitmark.instance.togglePanel('list'));
    await expect(b).toBeHidden();
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await round(page)).toBe(1);
    expect(await page.evaluate(() => window.__hitmark.history())).toEqual([]);
  });
});

for (const prompt of [false, true]) test(`round toast keeps keyboard focus (prompt: ${prompt})`, async ({ page }) => {
  await page.clock.install();
  await open(page);
  if (prompt) {
    await page.keyboard.press('Escape');
    await flagFixed(page);
  }
  const b = prompt ? ui(page, '.fixp [data-fx="resolve"]') : button(page);
  await b.press('Space');
  await toastText(page, 'All notes resolved · Find them in History');
  const first = ui(page, '.toast .btn').first();
  await expect(first).toHaveText('Undo');
  await expect(first).toBeFocused();
  await page.clock.fastForward(6500);
  const action = ui(page, '.toast .btn').last();
  await expect(action).toBeFocused();
  await expect(action).toBeVisible();
  await page.keyboard.press('Enter');
  await toastText(page, 'Undid: Resolve');
  await expect(page.getByRole('button', { name: /Notes & history/ })).toBeFocused();
});

test('round toast waits for hover to end before expiring', async ({ page }) => {
  await page.clock.install();
  await open(page);
  await completeRoundButton(page);
  await toastText(page, 'All notes resolved · Find them in History');
  const toast = ui(page, '.toast');
  await toast.hover();
  await page.clock.fastForward(6500);
  await expect(toast).toBeVisible();
  await page.mouse.move(10, 10);
  await page.clock.fastForward(6500);
  await expect(toast).toBeHidden();
  await expect(page.getByRole('button', { name: /Notes & history/ })).toBeFocused();
});

test('a passive round toast expires even if it appears under the pointer', async ({ page }) => {
  await page.clock.install();
  await page.keyboard.press('l');
  await button(page).click();
  await toastText(page, 'No open notes');
  const toast = ui(page, '.toast');
  await toast.hover();
  await page.clock.fastForward(6500);
  expect(await toast.getAttribute('data-open')).toBeNull();
});
