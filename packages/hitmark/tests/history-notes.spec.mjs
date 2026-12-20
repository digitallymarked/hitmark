import { test, expect } from '@playwright/test';
import { ready, ui, toastMessage, toastText } from './helpers.mjs';

const rows = page => ui(page, '.history-note');
const marker = page => ui(page, '.history-preview');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const point = { kind: 'point', point: { x: 180, y: 120 }, route: '/demo/', targets: [], attachments: [] };
const rounds = [
  { id: 'r_a', status: 'round', completedAt: 100, round: 1, annotations: [
    { ...point, id: 'first', note: 'First point' },
    { ...point, id: 'versioned', note: 'Older text', resolved: true, copiedAt: 90, attachments: [{ id: 'ref', name: 'draft.png' }] },
  ] },
  { id: 'r_b', status: 'round', completedAt: 200, round: 2, annotations: [
    { id: 'versioned', kind: 'area', area: { x: 90, y: 80, w: 140, h: 60 }, route: '/demo/', note: 'Updated area', targets: [], attachments: [] },
    { ...point, id: 'away', route: '/pricing', note: 'Elsewhere' },
  ] },
];

const errors = new WeakMap();
test.beforeEach(async ({ page }) => {
  const log = [];
  errors.set(page, log);
  page.on('pageerror', e => log.push(e.message));
  page.on('console', m => { if (m.type() === 'error') log.push(m.text()); });
});
test.afterEach(async ({ page }) => expect(errors.get(page)).toEqual([]));

async function archive(page, batches = rounds) {
  await page.goto('/demo/');
  await ready(page);
  await page.evaluate(data => new Promise((resolve, reject) => {
    const req = indexedDB.open('hitmark');
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('batches', 'readwrite');
      for (const batch of data) tx.objectStore('batches').put({ pageKey: location.origin, ...batch });
      tx.oncomplete = () => { req.result.close(); resolve(); };
      tx.onabort = () => reject(tx.error);
    };
  }), batches);
  await page.reload();
  await ready(page);
  await page.keyboard.press('l');
  await page.getByRole('tab', { name: 'History', exact: true }).click();
}

test('reused numbers, previews and keyboard navigation', async ({ page }) => {
  await archive(page);
  const notes = rows(page);
  await expect(notes).toHaveCount(3);
  await expect(notes.first()).toContainText('Round 2 · #1');
  await expect(notes.first()).toContainText('2 versions');
  await expect(notes.last()).toContainText('Round 1 · #1');
  const panel = ui(page, '.panel');
  await panel.evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
  const box = await panel.boundingBox();
  await notes.first().hover();
  expect(await marker(page).boundingBox()).toEqual({ x: 90, y: 80, width: 140, height: 60 });
  await page.mouse.move(1, 1);
  await expect(marker(page)).toHaveCount(0);
  await notes.last().hover();
  const pin = await marker(page).boundingBox();
  expect(pin.x + pin.width / 2).toBeCloseTo(180, 0);
  expect(pin.y + pin.height / 2).toBeCloseTo(120, 0);
  await notes.nth(1).hover();
  await expect(notes.nth(1)).toContainText('On /pricing');
  await expect(marker(page)).toHaveCount(0);
  await notes.first().focus();
  await expect(marker(page)).toBeVisible();
  expect(await panel.boundingBox()).toEqual(box);
  await page.keyboard.press('ArrowDown');
  await expect(marker(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(button(page, 'Go to /pricing')).toBeVisible();
  await button(page, 'Back').click();
  await expect(notes.nth(1)).toBeFocused();
  expect(new URL(page.url()).pathname).toBe('/demo/');
});

test('restore selected version once, keep archive intact and support undo', async ({ page }) => {
  await archive(page);
  const original = await page.evaluate(() => window.__hitmark.history());
  await rows(page).first().click();
  await expect(page.getByText('Updated area', { exact: true })).toBeVisible();
  await button(page, 'Round 1 · #2').click();
  await expect(page.getByText('Older text', { exact: true })).toBeVisible();
  await expect(page.getByText('draft.png')).toBeVisible();
  await button(page, 'Restore').click();
  await toastText(page, 'Restored as #1');
  await expect(button(page, 'Restore')).toHaveCount(0);
  await button(page, 'Back').click();
  await rows(page).first().press('Space');
  await expect(page.getByText('Already open')).toBeVisible();
  await expect(button(page, 'Focus note')).toBeVisible();
  const draft = () => page.evaluate(() => window.__hitmark.batch().annotations);
  expect(await page.evaluate(() => window.__hitmark.round().round)).toEqual(3);
  expect(await draft()).toMatchObject([{ id: 'versioned', note: 'Older text', restoredFrom: { batchId: 'r_a', round: 1 }, attachments: [{ name: 'draft.png' }] }]);
  expect((await draft())[0].resolved).toBeFalsy();
  expect(await page.evaluate(() => window.__hitmark.history())).toEqual(original);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(draft).toEqual([]);
});

test('archived point follows its moved anchor instead of stale page coordinates', async ({ page }) => {
  const anchor = { selector: '#plan', dx: 24, dy: 16 };
  await archive(page, [{ id: 'r_anchor', status: 'round', round: 1, completedAt: 100, annotations: [
    { ...point, id: 'anchored', note: 'Plan card', anchor },
  ] }]);
  const card = page.locator(anchor.selector);
  await card.evaluate(el => { el.style.transform = 'translate(70px, 40px)'; });
  await rows(page).first().hover();
  const box = await card.boundingBox();
  const pin = await marker(page).boundingBox();
  expect(pin.x + pin.width / 2).toBeCloseTo(box.x + anchor.dx, 0);
  expect(pin.y + pin.height / 2).toBeCloseTo(box.y + anchor.dy, 0);
});

test('legacy archive tolerates missing ids, numbers and geometry', async ({ page }) => {
  await archive(page, [{ id: 'legacy', status: 'copied', page: { route: '/demo/' }, copiedAt: 10, annotations: [
    { kind: 'point', note: 'Missing point' }, { kind: 'area', note: 'Missing area' }, { kind: 'element', selector: '#missing' },
  ] }]);
  await expect(rows(page)).toHaveCount(3);
  for (const row of await rows(page).all()) {
    await row.hover();
    await expect(row).toContainText('Target not found');
    await expect(marker(page)).toHaveCount(0);
  }
  await rows(page).first().click();
  await expect(page.getByText('Missing point', { exact: true })).toBeVisible();
});

test('legacy point inherits the batch route and restores only once', async ({ page }) => {
  await archive(page, [{ id: 'legacy', status: 'copied', page: { route: '/demo/' }, copiedAt: 10, annotations: [
    { kind: 'point', point: { x: 120, y: 90 }, note: 'Legacy point' },
  ] }]);
  const row = rows(page).first();
  await row.hover();
  await expect(marker(page)).toBeVisible();
  await row.click();
  await button(page, 'Restore').click();
  await toastText(page, 'Restored as #1');
  await button(page, 'Back').click();
  await row.click();
  await expect(page.getByText('Already open')).toBeVisible();
  await expect(button(page, 'Restore')).toHaveCount(0);
  expect(await page.evaluate(() => window.__hitmark.batch().annotations)).toMatchObject([
    { note: 'Legacy point', route: '/demo/' },
  ]);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('tap opens detail and Show on page highlights', async ({ page }) => {
    await archive(page);
    await rows(page).first().tap();
    await expect(button(page, 'Restore')).toBeVisible();
    await button(page, 'Show on page').tap();
    await expect(marker(page)).toBeVisible();
    await button(page, 'Back').tap();
    await expect(rows(page).first()).toBeFocused();
  });
});

test('keyboard navigation ends at the last note with no whole-round actions', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await archive(page);
  await expect(ui(page, '.history-advanced')).toHaveCount(0);
  await rows(page).last().press('ArrowDown');
  await expect(rows(page).last()).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Back')).toBeFocused();
  expect(await ui(page, '.panel-body').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await button(page, 'Back').click();
  await expect(rows(page).last()).toBeFocused();
  await page.keyboard.press('Escape');
  await ui(page, '.tb-more').click();
  await ui(page, '[data-more=history]').click();
  await expect(rows(page)).toHaveCount(3);
  await expect(ui(page, '.history-advanced')).toHaveCount(0);
});

test('legacy restore appends to the draft, survives redo once and exports its live number', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await archive(page, [{ id: 'subset', status: 'copied', copiedAt: 10, annotations: [
    { ...point, id: 'a', note: 'First live' }, { ...point, number: 8, note: 'Last live' },
  ] }]);
  const draft = () => page.evaluate(() => window.__hitmark.batch().annotations);
  await rows(page).first().click();
  await button(page, 'Restore').click();
  await button(page, 'Back').click();
  await rows(page).last().click();
  await expect(page.getByText('Restores as #2')).toBeVisible();
  await button(page, 'Restore').click();
  expect(await toastText(page, 'Restored as #2')).toContain('Was #8 · Legacy');
  await expect(page.getByText('Already open as #2')).toBeVisible();
  await expect(button(page, 'Restore')).toHaveCount(0);
  await ui(page, '.toast .btn').first().click();
  await expect.poll(draft).toHaveLength(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(draft).toHaveLength(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(draft).toHaveLength(1);
  await button(page, 'Restore').click();
  await button(page, 'Back').click();
  await rows(page).last().click();
  await expect(page.getByText('Already open as #3')).toBeVisible();
  await expect.poll(draft).toHaveLength(2);
  await page.keyboard.press('Escape');
  await ui(page, '.send .more').click();
  await ui(page, '[data-target="chat"]').click();
  await ui(page, '.send .go').click();
  await toastMessage(page, 'Copied 2 notes');
  const markdown = await page.evaluate(() => navigator.clipboard.readText());
  expect(markdown.match(/^## \d+\./gm)).toEqual(['## 1.', '## 3.']);
  expect(markdown).toContain('Last live');
});

async function restoreLegacyElement(page, selector) {
  await archive(page, [{ id: 'legacy', status: 'round', round: 1, completedAt: 10, route: '/demo/',
    annotations: [{ kind: 'element', selector }],
  }]);
  await rows(page).first().click();
  await button(page, 'Restore').click();
  await toastText(page, 'Restored as #1');
  await page.getByRole('tab', { name: 'Batch' }).click();
}

test('legacy element opens in Detached and recovers its pin when the target appears', async ({ page }) => {
  await restoreLegacyElement(page, '#missing');
  const detached = ui(page, '[data-sec="detached"]');
  await expect.soft(detached).toBeVisible();
  await ui(page, '.panel .item').click();
  await expect(ui(page, '.pop textarea')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    const el = document.createElement('button');
    el.id = 'missing';
    el.textContent = 'New target';
    document.body.prepend(el);
  });
  await expect(ui(page, '.pin:not([data-hidden])')).toBeVisible();
  await page.keyboard.press('l');
  await expect(ui(page, '.panel .item')).toBeVisible();
  await expect(detached).toHaveCount(0);
});

test('legacy element restores live target metadata when present', async ({ page }) => {
  await restoreLegacyElement(page, '#plan');
  expect(await page.evaluate(() => window.__hitmark.batch().annotations[0].targets)).toMatchObject([
    { tag: 'section', id: 'plan', classes: ['card', 'plan-card'], style: expect.any(Object) },
  ]);
  await expect(ui(page, '.pin:not([data-hidden])')).toBeVisible();
});
