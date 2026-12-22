import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { ready, seedElementNote, toastMessage, ui } from './helpers.mjs';

const resolve = (page) => ui(page, '.panel-foot .resolve-all');
const history = (page) => ui(page, '[data-action=history]');
const add = (page) => seedElementNote(page, ['main > h1'], 'Change the heading');

async function open(page) {
  await page.goto('/demo/');
  await ready(page);
}

test('desktop post-divider order, open count and disabled state', async ({ page }) => {
  await open(page);
  const items = await ui(page, '.tbar-tools > .sep ~ *:visible').evaluateAll((els) =>
    els.map((el) => ({ name: el.dataset.action || el.className, x: el.getBoundingClientRect().x })));
  expect(items.map((i) => i.name)).toEqual(['eye', 'history', 'send']);
  for (let i = 1; i < items.length; i++) expect(items[i].x).toBeGreaterThan(items[i - 1].x);
  await expect(ui(page, '[data-action=list]')).toHaveCount(0);
  await expect(ui(page, '[data-action=resolve-all]')).toHaveCount(0);
  await page.keyboard.press('l');
  await expect(resolve(page)).toBeDisabled();
  await expect(resolve(page)).toHaveJSProperty('disabled', true);
  await expect(resolve(page)).toHaveAccessibleName('Resolve all 0 notes');
  await page.keyboard.press('Escape');
  await history(page).press('ArrowRight');
  await expect(ui(page, '.go')).toBeFocused();
  await add(page);
  await expect(history(page).locator('.badge')).toHaveText('1');
  await history(page).press('ArrowRight');
  await expect(ui(page, '.go')).toBeFocused();
  await history(page).click();
  await expect(resolve(page)).toBeEnabled();
  await expect(resolve(page)).toHaveAccessibleName('Resolve all 1 note');
  await ui(page, '.irow [data-resolve]').click();
  await toastMessage(page, 'Resolved note 1');
  await expect(resolve(page)).toBeDisabled();
});

test('one click in Batch archives all notes without copying or opening a menu, Undo restores them', async ({ page }) => {
  await open(page);
  await add(page);
  await seedElementNote(page, ['.stat:nth-child(2) b'], 'Update usage');
  await history(page).click();
  await expect(page.getByRole('tab', { name: 'Batch' })).toHaveAttribute('aria-selected', 'true');
  const before = await page.evaluate(() => {
    const app = window.__hitmark.instance;
    window.calls = [];
    navigator.clipboard.writeText = navigator.clipboard.write = async () => window.calls.push('clipboard');
    document.execCommand = (cmd) => window.calls.push(cmd);
    const observer = new MutationObserver((records) => window.calls.push(...records.map((r) => r.target.className)));
    for (const el of [app.menu, app.omenu]) observer.observe(el, { attributeFilter: ['data-open'] });
    observer.observe(app.list, { subtree: true, attributeFilter: ['open'] });
    return app.history.length;
  });
  await resolve(page).click();
  await toastMessage(page, 'Resolved 2 notes');
  expect(await page.evaluate(async () => {
    const app = window.__hitmark.instance;
    const { history: saved } = await app.store.loadDraft();
    return [window.calls, app.panel, app.history.length, saved.length, saved[0].annotations.map((a) => !!a.resolved),
      app.batch.annotations.length];
  })).toEqual([[], 'list', before + 1, before + 1, [true, true], 0]);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect(resolve(page)).toBeDisabled();
  await ui(page, '.toast .btn').filter({ hasText: 'Undo' }).click();
  await toastMessage(page, 'Undid: Resolve 2 notes');
  await expect(history(page).locator('.badge')).toHaveText('2');
  await expect(ui(page, '.panel .item')).toHaveText([/Change the heading/, /Update usage/]);
  await expect(resolve(page)).toBeEnabled();
});

test('keyboard navigation from the toolbar through Batch to Resolve all and History', async ({ page }) => {
  await open(page);
  await add(page);
  await history(page).press('Enter');
  await expect(ui(page, '.panel .item')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(ui(page, '.irow [data-resolve]')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Clear open notes' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(resolve(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await toastMessage(page, 'Resolved 1 note');
  await expect(page.getByRole('tab', { name: 'Batch' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('tab', { name: 'History' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
  await expect(ui(page, '.history-note b')).toHaveText('R1 · #1');
  await page.keyboard.press('Escape');
  await add(page);
  expect(await page.evaluate(() => window.__hitmark.batch().annotations.map(a => a.number))).toEqual([1]);
});

test('archive failure disables resolve during save and leaves the draft available for retry', async ({ page }) => {
  await open(page);
  await add(page);
  await page.evaluate(() => {
    window.__hitmark.instance.store.commitDraft = () => new Promise((_, reject) => { window.failSave = reject; });
  });
  await history(page).click();
  await resolve(page).click();
  await expect(resolve(page)).toHaveJSProperty('disabled', true);
  await page.evaluate(() => window.failSave(new Error('offline')));
  await toastMessage(page, 'Could not resolve note — it is still open');
  await expect(resolve(page)).toBeEnabled();
  await expect(history(page).locator('.badge')).toHaveText('1');
});

test('Batch and History toggles the panel, Escape returns focus and L selects Batch', async ({ page }) => {
  await open(page);
  const button = history(page);
  await expect(button).toHaveAccessibleName('Batch and History');
  await expect(button).toHaveAttribute('data-tip', 'Batch and History');
  await expect(button).toHaveAttribute('data-keys', 'L');
  const state = async (on) => {
    await expect(button).toHaveAttribute('aria-pressed', String(on));
    await expect(button).toHaveAttribute('aria-expanded', String(on));
    await expect(ui(page, '.panel[data-open]')).toHaveCount(on ? 1 : 0);
    if (!on) await expect(button).toBeFocused();
  };
  await button.click();
  await state(true);
  await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
  await button.click();
  await state(false);
  await button.click();
  await page.keyboard.press('Escape');
  await state(false);
  await button.click();
  await page.keyboard.press('l');
  await expect(page.getByRole('tab', { name: 'Batch' })).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Escape');
  await state(false);
});

async function openGuest(page, viewport) {
  await page.route('**/guest-test', (route) => route.fulfill({ contentType: 'text/html', body: '<main>Review</main>' }));
  await page.route(/\/review-source\/.+\.js$/, (route) => {
    const file = new URL(route.request().url()).pathname.slice('/review-source/'.length);
    return route.fulfill({ path: fileURLToPath(new URL('../src/' + file, import.meta.url)), contentType: 'text/javascript' });
  });
  await page.goto('/guest-test');
  await page.evaluate(async () => {
    const { mountGuestReview } = await import('/review-source/review.js');
    await mountGuestReview({ projectKey: 'acme', reviewId: 'billing', buildId: 'test-1' }).ready;
  });
  if (viewport) {
    await page.setViewportSize(viewport);
    await page.waitForTimeout(200);
  }
  await page.getByRole('button', { name: 'Add feedback' }).click();
}

async function checkTouchTargets(page, width, count) {
  const bar = ui(page, '.toolbar');
  const box = await bar.boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(8);
  expect(box.x + box.width).toBeLessThanOrEqual(width - 8);
  const controls = await bar.locator('button:visible').evaluateAll((els) => els.map((el) => {
    const r = el.getBoundingClientRect();
    const hit = getComputedStyle(el, el.matches('.dot') ? '::after' : '::before');
    const target = el.getRootNode().elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { left: r.left + parseFloat(hit.left), right: r.right - parseFloat(hit.right),
      height: r.height - parseFloat(hit.top) - parseFloat(hit.bottom), hit: el.contains(target) };
  }));
  expect(controls).toHaveLength(count);
  for (const [i, r] of controls.entries()) {
    expect(r.hit).toBe(true);
    expect(r.height).toBeGreaterThanOrEqual(44);
    expect(r.right - r.left).toBeGreaterThanOrEqual(44);
    expect(r.left).toBeGreaterThanOrEqual(i ? controls[i - 1].right : box.x);
    expect(r.right).toBeLessThanOrEqual(box.x + box.width);
  }
}

for (const width of [320, 375, 390, 414]) test.describe(`touch at ${width}px`, () => {
  test.use({ hasTouch: true, viewport: { width, height: 844 } });
  test('toolbar hit areas fit without overlap, History or Batch opens', async ({ page }) => {
    await open(page);
    const compact = width === 320;
    await checkTouchTargets(page, width, compact ? 5 : 7);
    const openNotes = async () => {
      if (!compact) return history(page).tap();
      await ui(page, '.tb-more').tap();
      await expect(ui(page, '.omenu .t')).toHaveText(['Hide annotations', 'Batch and History', 'Copy or export']);
      await expect(ui(page, '[data-more=resolve-all]')).toHaveCount(0);
      await ui(page, '[data-more=history]').press('ArrowDown');
      await expect(ui(page, '[data-more=targets]')).toBeFocused();
      await ui(page, '[data-more=history]').tap();
    };
    await openNotes();
    await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Escape');
    await add(page);
    await openNotes();
    await expect(page.getByRole('tab', { name: 'Batch' })).toHaveAttribute('aria-selected', 'true');
    await resolve(page).tap();
    await toastMessage(page, 'Resolved 1 note');
  });

  if (width === 375 || width === 390) test('guest keeps a labelled Share feedback and More without a caret', async ({ page }) => {
    await openGuest(page);
    await expect(ui(page, '.send .more')).toHaveCount(0);
    await expect(ui(page, '.go')).toHaveAccessibleName('Share feedback');
    await expect(ui(page, '.go .tname')).toBeVisible();
    await checkTouchTargets(page, width, 5);
    await ui(page, '.tb-more').tap();
    await expect(ui(page, '.omenu .theme-row')).toBeVisible();
    await expect(ui(page, '[data-more=share]')).toBeVisible();
    await page.keyboard.press('Escape');
    await ui(page, '.go').tap();
    await expect(page.getByRole('dialog', { name: 'Share feedback' })).toBeVisible();
  });
});

test.describe('guest rotation', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });
  test('measures at launch after rotation while idle', async ({ page }) => {
    await openGuest(page, { width: 390, height: 844 });
    await checkTouchTargets(page, 390, 5);
    await expect(ui(page, '.go .tname')).toBeVisible();
  });
});

test('guest review keeps Share feedback and omits Resolve all', async ({ page }) => {
  await openGuest(page);
  await expect(ui(page, '.go')).toHaveAccessibleName('Share feedback');
  await page.keyboard.press('l');
  await expect(ui(page, '.panel-foot')).toBeVisible();
  await expect(resolve(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 320, height: 720 });
  await ui(page, '.tb-more').click();
  await expect(ui(page, '[data-more=share]')).toBeVisible();
  await expect(ui(page, '[data-more=resolve-all]')).toHaveCount(0);
});
