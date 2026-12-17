import { test, expect } from '@playwright/test';
import { holdComplete, pasteImage, ready, save, toastText, ui, waitThumbs, writeNote } from './helpers.mjs';

const button = (page) => ui(page, '.panel-foot .hold');
const round = (page) => page.evaluate(() => window.__hitmark.round().round);
const undo = (page) => ui(page, '.toast .btn').filter({ hasText: 'Undo' }).click();
const progress = (page) => button(page).evaluate((b) => parseFloat(b.style.getPropertyValue('--progress')));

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
  await expect(button(page)).toHaveAccessibleName('Complete round, press and hold');
}

test('short press rewinds and hints without completing', async ({ page }) => {
  await open(page);
  await button(page).hover();
  await expect(ui(page, '.tip')).toHaveText('Hold to complete');
  await page.mouse.down();
  await page.waitForTimeout(200);
  expect(await progress(page)).toBeGreaterThan(0);
  await page.mouse.up();
  await toastText(page, 'Hold to complete');
  await expect.poll(() => progress(page)).toBe(0);
  expect(await round(page)).toBe(1);
});

test('release carries open notes and Undo restores the entire draft and History on disk', async ({ page }) => {
  await open(page, true);
  const before = await page.evaluate(() => {
    const app = window.__hitmark.instance;
    app.batch.annotations[0].copiedAt = Date.now();
    return app.snapshot();
  });
  await button(page).hover();
  await page.mouse.down();
  await page.waitForTimeout(900);
  expect(await round(page)).toBe(1);
  await expect(button(page).locator('.hold-status')).toHaveText('Release ✓');
  await page.mouse.up();
  await toastText(page, '1 unresolved note carried over');
  expect(await round(page)).toBe(2);
  expect(await page.evaluate(() => window.__hitmark.batch().annotations.map((a) => [a.note, !!a.copiedAt]))).toEqual([['Carry me', false]]);
  await undo(page);
  await toastText(page, 'Round 1 restored');
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.__hitmark.history())).toEqual([]);
  expect(await page.evaluate(() => window.__hitmark.instance.snapshot())).toEqual(before);
  expect(await page.evaluate(() => window.__hitmark.instance.ui.heldRound)).toBe(true);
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
  if (resolved) await page.evaluate(() => window.__hitmark.resolve(1));
  await page.keyboard.press('l');
  await holdComplete(page);
  await toastText(page, 'Round 1 archived');
  const archive = page.getByText('Archive all instead');
  if (resolved) await expect(archive).toHaveCount(0);
  else {
    await expect(title).toContainText('Updated');
    if (state === 'other route') {
      await page.evaluate(() => history.pushState({}, '', '?two'));
      await expect(title).toHaveText('Billing');
      await title.evaluate((el) => { el.textContent = 'Updated'; });
    }
    await archive.click();
    await toastText(page, 'Find it under History');
  }
  await expect(title).toHaveText(state === 'other route' ? 'Updated' : 'Billing');
  expect(await page.evaluate(() => [window.__hitmark.batch().annotations.length, window.__hitmark.history()[0].carried])).toEqual([0, 0]);
  await undo(page);
  await toastText(page, 'Round 1 restored');
  await expect(title).toContainText('Updated');
  expect(await page.evaluate(() => !!window.__hitmark.batch().annotations[0].resolved)).toBe(resolved);
});

for (const reason of ['movement', 'Escape', 'blur', 'pointercancel', 'lostpointercapture']) test(`${reason} cancels the hold`, async ({ page }) => {
  await open(page);
  const b = button(page);
  await b.hover();
  await page.mouse.down();
  await page.waitForTimeout(150);
  if (reason === 'movement') {
    const box = await b.boundingBox();
    await page.mouse.move(box.x + box.width / 2 + 15, box.y + box.height / 2);
  } else if (reason === 'Escape') await page.keyboard.press('Escape');
  else if (reason === 'blur') await b.blur();
  else await b.evaluate((el, type) => el.dispatchEvent(new PointerEvent(type, { pointerId: 1 })), reason);
  await page.waitForTimeout(750);
  await page.mouse.up();
  await expect(b).toBeVisible();
  expect(await progress(page)).toBe(0);
  expect(await round(page)).toBe(1);
});

for (const key of ['Space', 'Enter']) test(`${key} repeat does not restart the hold`, async ({ page }) => {
  await open(page);
  await button(page).focus();
  await page.keyboard.down(key);
  await page.waitForTimeout(500);
  await page.keyboard.down(key);
  await page.waitForTimeout(400);
  await page.keyboard.up(key);
  await toastText(page, 'Round 1 archived');
  expect(await round(page)).toBe(2);
});

test('replacing the fixed-items prompt mid-hold releases global shortcuts', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__hitmark.resolve(1));
  const complete = ui(page, '.fixp .hold');
  await expect(complete).toBeVisible();
  // A touch hold need not focus the button, so removal may produce no blur.
  await complete.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 7, button: 0 });
  await expect(complete).toHaveAttribute('data-holding', '');
  await page.evaluate(() => {
    const app = window.__hitmark.instance;
    app.renderFixPrompt(app.fixState());
  });
  await page.keyboard.press('c');
  await expect(ui(page, '.catcher')).toHaveAttribute('data-on', '');
  expect(await round(page)).toBe(1);
});

test('Undo explains why it kept changes in the new round', async ({ page }) => {
  await open(page);
  await holdComplete(page);
  await toastText(page, 'Round 1 archived');
  await page.evaluate(() => {
    const app = window.__hitmark.instance;
    app.batch.annotations[0].note = 'Updated in Round 2';
    app.persist();
  });
  await undo(page);
  await toastText(page, 'Round 2 already has changes');
  expect(await page.evaluate(() => window.__hitmark.batch().annotations[0].note)).toBe('Updated in Round 2');
});

test('empty round does not start filling', async ({ page }) => {
  await page.keyboard.press('l');
  await button(page).click();
  await toastText(page, 'Nothing in this round yet');
  await expect(button(page)).not.toHaveAttribute('data-variant');
});

test('reduced motion uses static text for the same duration', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await button(page).hover();
  await page.mouse.down();
  await expect(button(page).locator('.hold-status')).toHaveText('Keep holding…');
  await expect(button(page)).toHaveAttribute('data-variant', 'still');
  await page.waitForTimeout(900);
  await page.mouse.up();
  await toastText(page, 'Round 1 archived');
});

test.describe('mobile', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test('touch uses an outside ring and commits on release', async ({ page }) => {
    await open(page);
    const b = button(page);
    const pointer = { pointerType: 'touch', pointerId: 13, button: 0 };
    await b.dispatchEvent('pointerdown', pointer);
    await expect(b).toHaveAttribute('data-variant', 'ring');
    expect(await b.evaluate((el) => getComputedStyle(el, '::before').backgroundImage)).toContain('conic-gradient');
    await page.waitForTimeout(900);
    await b.dispatchEvent('pointerup', pointer);
    await toastText(page, 'Round 1 archived');
  });
});

for (const action of ['Undo', 'Archive all instead']) test(`${action} preserves work saved by another tab`, async ({ page, context }) => {
  await open(page);
  await holdComplete(page);
  await toastText(page, 'Round 1 archived');
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  await other.keyboard.press('c');
  await other.mouse.click(450, 320);
  await writeNote(other, 'New work');
  await save(other);
  await other.evaluate(() => window.__hitmark.instance.lastSave);
  await page.bringToFront();
  await ui(page, '.toast .btn').filter({ hasText: action }).click();
  await expect(ui(page, '.toast')).not.toContainText('1 unresolved note carried over');
  await other.reload();
  await ready(other);
  expect(await other.evaluate(() => window.__hitmark.batch().annotations.map((a) => a.note))).toEqual(['Carry me', 'New work']);
  expect(await other.evaluate(() => window.__hitmark.history().map((r) => [r.round, r.carried]))).toEqual([[1, 1]]);
  await toastText(page, 'changed in another tab');
});

test('Archive all respects History deleted in another tab', async ({ page, context }) => {
  await open(page);
  await holdComplete(page);
  await toastText(page, 'Round 1 archived');
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  await other.keyboard.press('l');
  await other.getByRole('tab', { name: 'History', exact: true }).click();
  await other.getByRole('button', { name: 'Delete from history' }).click();
  await expect(other.getByText('No completed rounds yet')).toBeVisible();
  await page.bringToFront();
  await page.getByText('Archive all instead').click();
  await expect(ui(page, '.toast')).not.toContainText('1 unresolved note carried over');
  await other.reload();
  await ready(other);
  expect(await other.evaluate(() => window.__hitmark.history())).toEqual([]);
  await toastText(page, 'changed in another tab');
});

for (const prompt of [false, true]) test(`modified keys never hold Complete (prompt: ${prompt})`, async ({ page, context }) => {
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
      window.__hitmark.resolve(2);
    });
  }
  const b = prompt ? ui(page, '.fixp .hold') : button(page);
  await expect(b).toBeVisible();
  await b.focus();
  await page.keyboard.down('ControlOrMeta');
  await page.keyboard.down('Enter');
  await page.waitForTimeout(900);
  await page.keyboard.up('Enter');
  await page.keyboard.up('ControlOrMeta');
  await expect(ui(page, '.toast')).toContainText('Copied · Round 1');
  expect(await page.evaluate(() => window.__hitmark.batch().copies.length)).toBe(1);
  for (const modifier of ['Shift', 'Alt', 'Control', 'Meta']) {
    await b.focus();
    await page.keyboard.down(modifier);
    await page.keyboard.down('Space');
    await expect(b).not.toHaveAttribute('data-holding', '');
    await page.keyboard.up('Space');
    await page.keyboard.up(modifier);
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
      await page.evaluate(() => window.__hitmark.resolve(1));
    }
    const b = reason === 'prompt' ? ui(page, '.fixp .hold') : button(page);
    await expect(b).toBeVisible();
    const { x, y, width, height } = await b.boundingBox();
    const session = await context.newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + width / 2, y: y + height / 2 }] });
    await expect(b).toHaveAttribute('data-holding', '');
    if (reason === 'route') await page.evaluate(() => history.pushState({}, '', '?two'));
    else await page.evaluate(() => window.__hitmark.instance.togglePanel('list'));
    await expect(b).toBeHidden();
    await page.waitForTimeout(900);
    const armed = await b.evaluate((el) => el.hasAttribute('data-holding'));
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(armed).toBe(false);
    expect(await round(page)).toBe(1);
    expect(await page.evaluate(() => window.__hitmark.history())).toEqual([]);
  });
});

for (const prompt of [false, true]) test(`round toast keeps keyboard focus (prompt: ${prompt})`, async ({ page }) => {
  await page.clock.install();
  await open(page);
  if (prompt) {
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__hitmark.resolve(1));
  }
  const b = prompt ? ui(page, '.fixp .hold') : button(page);
  await b.press('Space', { delay: 900 });
  await toastText(page, 'Round 1 archived');
  const first = ui(page, '.toast .btn').first();
  await expect(first).toHaveText('Undo');
  await expect(first).toBeFocused();
  if (!prompt) await page.keyboard.press('Tab');
  await page.clock.fastForward(6500);
  const action = ui(page, '.toast .btn').last();
  await expect(action).toBeFocused();
  await expect(action).toBeVisible();
  await page.keyboard.press('Enter');
  await toastText(page, prompt ? 'Round 1 restored' : 'Find it under History');
  await expect(page.getByRole('button', { name: /Notes & history/ })).toBeFocused();
});

test('round toast waits for hover to end before expiring', async ({ page }) => {
  await page.clock.install();
  await open(page);
  await holdComplete(page);
  await toastText(page, 'Round 1 archived');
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
  await toastText(page, 'Nothing in this round yet');
  const toast = ui(page, '.toast');
  await toast.hover();
  await page.clock.fastForward(6500);
  expect(await toast.getAttribute('data-open')).toBeNull();
});
