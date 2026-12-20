import { test, expect } from '@playwright/test';
import { ready, ui, toastMessage, toastText } from './helpers.mjs';

const rows = page => ui(page, '.history-note');
const marker = page => ui(page, '.history-preview');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const restore = page => page.getByRole('button', { name: /^Restore as #/ });
const point = { kind: 'point', point: { x: 180, y: 120 }, route: '/demo/', targets: [], attachments: [] };
const rounds = [
  { id: 'r_a', status: 'round', completedAt: 100, round: 1, annotations: [
    { ...point, id: 'first', note: 'First point' },
    { ...point, id: 'versioned', note: 'Older text', created: 5, resolved: true, copiedAt: 90, attachments: [{ id: 'ref', name: 'draft.png' }] },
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
  await expect(notes.first()).toHaveAccessibleName(/^Updated area R2 · #1 · .+\d+:\d+/);
  await expect(notes.last()).toHaveAccessibleName(/^First point R1 · #1 · /);
  for (const row of await notes.all()) {
    await expect(row).not.toContainText(/versions|0 files|Point ·|Area ·|On this page|\/demo|\/pricing/);
  }
  const panel = ui(page, '.panel');
  await panel.evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
  const box = await panel.boundingBox();
  const firstBox = await notes.first().boundingBox();
  await notes.first().hover();
  expect(await notes.first().boundingBox()).toEqual(firstBox);
  await expect(notes.first()).toHaveCSS('cursor', 'pointer');
  await expect(marker(page)).toHaveAttribute('aria-hidden', 'true');
  await expect(marker(page)).toHaveText('R2 · #1');
  expect(await marker(page).boundingBox()).toEqual({ x: 90, y: 80, width: 140, height: 60 });
  await page.mouse.move(1, 1);
  await expect(marker(page)).toHaveCount(0);
  await notes.last().hover();
  await expect(marker(page)).toHaveText('R1 · #1');
  const pin = await marker(page).boundingBox();
  expect(pin.x + pin.width / 2).toBeCloseTo(180, 0);
  expect(pin.y + pin.height / 2).toBeCloseTo(120, 0);
  await notes.nth(1).hover();
  expect(new URL(page.url()).pathname).toBe('/demo/');
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(marker(page)).toHaveCount(0);
  await notes.first().focus();
  await expect(marker(page)).toHaveText('R2 · #1');
  expect(await marker(page).boundingBox()).toEqual({ x: 90, y: 80, width: 140, height: 60 });
  expect(await notes.first().boundingBox()).toEqual(firstBox);
  expect(await panel.boundingBox()).toEqual(box);
  await page.keyboard.press('ArrowDown');
  await expect(marker(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(ui(page, '.history-detail [role=status]')).toHaveText('On /pricing');
  await expect(marker(page)).toHaveCount(0);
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
  await expect(marker(page)).toHaveText('R2 · #1');
  await expect(button(page, 'Show on page')).toHaveCount(0);
  await expect(button(page, 'Back')).toBeFocused();
  await expect(button(page, 'Back')).toHaveText('');
  await expect(button(page, 'Back').locator('svg')).toHaveCount(1);
  await page.keyboard.press('Tab');
  await expect(button(page, 'Round 2 · #1')).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Round 1 · #2')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(marker(page)).toHaveText('R1 · #2');
  expect(await marker(page).boundingBox()).toEqual({ x: 172, y: 112, width: 16, height: 16 });
  await expect(ui(page, '.history-dates > div')).toHaveText([/^Created /, /^Archived /]);
  await expect(page.getByText('Older text', { exact: true })).toBeVisible();
  await expect(page.getByText('draft.png')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(button(page, 'Restore as #1')).toBeFocused();
  await page.keyboard.press('Enter');
  await toastText(page, 'Restored as #1');
  await expect(marker(page)).toHaveCount(0);
  await expect(page.getByText('Open as #1', { exact: true })).toBeVisible();
  await expect(restore(page)).toHaveCount(0);
  await button(page, 'Back').click();
  await rows(page).first().press('Space');
  await expect(page.getByText('Open as')).toBeVisible();
  await expect(marker(page)).toHaveCount(0);
  await expect(button(page, 'Focus note')).toBeVisible();
  const draft = () => page.evaluate(() => window.__hitmark.batch().annotations);
  expect(await page.evaluate(() => window.__hitmark.round().round)).toEqual(3);
  expect(await draft()).toMatchObject([{ id: 'versioned', note: 'Older text', restoredFrom: { batchId: 'r_a', round: 1 }, attachments: [{ name: 'draft.png' }] }]);
  expect((await draft())[0].resolved).toBeFalsy();
  expect(await page.evaluate(() => window.__hitmark.history())).toEqual(original);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(draft).toEqual([]);
  await expect(button(page, 'Restore as #2')).toBeVisible();
  await expect(button(page, 'Focus note')).toHaveCount(0);
  await expect(marker(page)).toHaveText('R2 · #1');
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
    await expect(row).not.toContainText(/Target not found|#missing/);
    await expect(marker(page)).toHaveCount(0);
  }
  await rows(page).first().click();
  await expect(page.getByText('Missing point', { exact: true })).toBeVisible();
  await expect(ui(page, '.history-status')).toHaveText('Target not found');
  await expect(restore(page)).toHaveCount(0);
  await expect(ui(page, '.history-detail')).toContainText('incomplete');
  await button(page, 'Back').click();
  await expect(rows(page).last().locator('.muted')).toHaveText('Untitled element');
});

test('legacy point inherits the batch route and restores only once', async ({ page }) => {
  await archive(page, [{ id: 'legacy', status: 'copied', page: { route: '/demo/' }, copiedAt: 10, annotations: [
    { kind: 'point', point: { x: 120, y: 90 }, note: 'Legacy point' },
  ] }]);
  const row = rows(page).first();
  await row.hover();
  await expect(marker(page)).toBeVisible();
  await row.click();
  await button(page, 'Restore as #1').click();
  await toastText(page, 'Restored as #1');
  await button(page, 'Back').click();
  await row.click();
  await expect(page.getByText('Open as')).toBeVisible();
  await expect(restore(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.__hitmark.batch().annotations)).toMatchObject([
    { note: 'Legacy point', route: '/demo/' },
  ]);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });
  test('tap opens detail with a marker and Back clears it', async ({ page }) => {
    await archive(page);
    await rows(page).first().dispatchEvent('pointermove', { pointerType: 'touch' });
    await expect(marker(page)).toHaveCount(0);
    await rows(page).first().tap();
    await expect(button(page, 'Restore as #1')).toBeVisible();
    await expect(marker(page)).toHaveText('R2 · #1');
    expect((await button(page, 'Back').boundingBox()).height).toBeGreaterThanOrEqual(44);
    await button(page, 'Back').tap();
    await expect(marker(page)).toHaveCount(0);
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
  await button(page, 'Restore as #1').click();
  await button(page, 'Back').click();
  await rows(page).last().click();
  await expect(ui(page, '.history-heading h3')).toHaveText('#8 · Legacy');
  await button(page, 'Restore as #2').click();
  expect(await toastText(page, 'Restored as #2')).toContain('Was #8 · Legacy');
  await expect(page.getByText('Open as #2')).toBeVisible();
  await expect(restore(page)).toHaveCount(0);
  await ui(page, '.toast .btn').first().click();
  await expect.poll(draft).toHaveLength(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(draft).toHaveLength(2);
  await expect(page.getByText('Open as #2')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(draft).toHaveLength(1);
  await button(page, 'Restore as #3').click();
  await button(page, 'Back').click();
  await rows(page).last().click();
  await expect(page.getByText('Open as #3')).toBeVisible();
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
  await button(page, 'Restore as #1').click();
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

test('keyboard preview, Back, Esc, tab switch and navigation clear the original marker', async ({ page }) => {
  await archive(page);
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await page.keyboard.press('Tab');
  const history = page.getByRole('tab', { name: 'History' });
  await expect(history).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(rows(page).first()).toBeFocused();
  await expect(marker(page)).toHaveText('R2 · #1');
  await page.keyboard.press('ArrowDown');
  await expect(marker(page)).toHaveCount(0);
  await page.keyboard.press('ArrowUp');
  await expect(marker(page)).toHaveText('R2 · #1');
  await page.keyboard.press('Space');
  const back = button(page, 'Back');
  await expect(back).toBeFocused();
  await expect(back).not.toHaveCSS('box-shadow', 'none');
  await expect(marker(page)).toHaveText('R2 · #1');
  await page.keyboard.press('Enter');
  await expect(rows(page).first()).toBeFocused();
  await expect(marker(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(marker(page)).toHaveText('R2 · #1');
  await page.keyboard.press('Escape');
  await expect(marker(page)).toHaveCount(0);

  const trigger = ui(page, '[data-action=history]');
  await trigger.click();
  await rows(page).last().click();
  await expect(marker(page)).toHaveText('R1 · #1');
  await page.getByRole('tab', { name: 'Batch' }).click();
  await expect(marker(page)).toHaveCount(0);
  await history.click();
  await rows(page).last().click();
  await ui(page, '.panel [data-close]').click();
  await expect(marker(page)).toHaveCount(0);
  await trigger.click();
  await rows(page).first().click();
  await expect(marker(page)).toHaveText('R2 · #1');
  await page.evaluate(() => history.pushState({}, '', '/after'));
  await expect(marker(page)).toHaveCount(0);
  await expect(ui(page, '.panel')).toBeHidden();
});

test('only opening an offscreen spot scrolls, with instant motion when requested', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await archive(page, [{ ...rounds[0], annotations: [
    { ...point, note: 'Far below', point: { x: 1100, y: 1800 } }, { ...point, note: 'Visible' },
  ] }]);
  await page.evaluate(() => {
    document.body.style.minHeight = '3000px';
    window.scrollCalls = [];
    const scroll = window.scrollBy;
    window.scrollBy = opts => { window.scrollCalls.push(opts.behavior); scroll(opts); };
  });
  const url = page.url();
  const panel = await ui(page, '.panel').boundingBox();
  await rows(page).first().hover();
  await rows(page).first().focus();
  await expect(marker(page)).toHaveText('R1 · #1');
  expect(page.url()).toBe(url);
  expect(await page.evaluate(() => [scrollY, window.scrollCalls])).toEqual([0, []]);
  await rows(page).last().click();
  await expect(marker(page)).toHaveText('R1 · #2');
  expect(await page.evaluate(() => [scrollY, window.scrollCalls])).toEqual([0, []]);
  await button(page, 'Back').click();
  await rows(page).first().click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollCalls)).toEqual(['instant']);
  await expect(marker(page)).toBeInViewport();
  expect((await marker(page).boundingBox()).y).toBeLessThan(panel.y);
  expect(await ui(page, '.panel').boundingBox()).toEqual(panel);
  await page.evaluate(() => scrollTo(0, 1500));
  await expect.poll(async () => (await marker(page).boundingBox()).y).toEqual(292);
});

test('element and text previews outline live bounds and disappear when the target is gone', async ({ page }) => {
  await archive(page, [{ ...rounds[0], route: '/demo/', annotations: [
    { kind: 'element', selector: '#plan', attachments: [{ name: 'job.png' }] },
    { kind: 'text', selector: 'h1', edit: { segment: { before: 'Billing', after: 'Plans' } } },
  ] }]);
  const element = rows(page).first();
  await expect(element).toHaveAccessibleName(/^Untitled element R1 · #1 · .+ · 1 file$/);
  await expect(element).not.toContainText('#plan');
  await element.hover();
  expect(await marker(page).boundingBox()).toEqual(await page.locator('#plan').boundingBox());
  await rows(page).last().click();
  await expect(ui(page, '.history-content')).toHaveText('“Billing” → “Plans”');
  expect(await marker(page).boundingBox()).toEqual(await page.locator('h1').boundingBox());
  await page.setViewportSize({ width: 900, height: 750 });
  await expect.poll(() => marker(page).boundingBox()).toEqual(await page.locator('h1').boundingBox());
  await page.locator('h1').evaluate(el => el.remove());
  await expect(marker(page)).toHaveCount(0);
  await expect(ui(page, '.history-status')).toHaveText('Target not found');
  await expect(ui(page, '.history-status')).toHaveAttribute('aria-live', 'polite');
});

test('a removed anchor never falls back to saved point or area coordinates', async ({ page }) => {
  const anchor = { selector: '#plan', dx: 4, dy: 8 };
  await archive(page, [{ ...rounds[0], annotations: [
    { ...point, anchor }, { ...rounds[1].annotations[0], anchor },
  ] }]);
  await rows(page).first().click();
  await expect(marker(page)).toBeVisible();
  await page.locator('#plan').evaluate(el => el.remove());
  await expect(marker(page)).toHaveCount(0);
  await expect(ui(page, '.history-status')).toHaveText('Target not found');
  await button(page, 'Back').click();
  await rows(page).last().hover();
  await expect(marker(page)).toHaveCount(0);
  await rows(page).last().click();
  await expect(ui(page, '.history-status')).toHaveText('Target not found');
  await expect(marker(page)).toHaveCount(0);
});

test('unsafe routes stay text only and safe paths navigate on explicit action', async ({ page }) => {
  const routes = ['//evil.test/x', 'javascript:alert(1)', '/pricing'];
  await archive(page, [{ ...rounds[0], annotations: routes.map(route => ({ ...point, note: 'Remote', route })) }]);
  await page.evaluate(() => history.replaceState({}, '', location.href));
  for (const [i, route] of routes.entries()) {
    await rows(page).nth(i).click();
    await expect(ui(page, '.history-status')).toHaveText('On ' + route);
    await expect(marker(page)).toHaveCount(0);
    if (i < 2) {
      await expect(page.getByRole('button', { name: /^Go to / })).toHaveCount(0);
      await button(page, 'Back').click();
    }
  }
  await button(page, 'Go to /pricing').click();
  await expect(page).toHaveURL(/\/pricing$/);
  await expect(ui(page, '.panel')).toBeHidden();
});

test('passive detail refresh keeps the original marker without scrolling or taking focus', async ({ page }) => {
  await archive(page);
  await rows(page).last().click();
  await expect(marker(page)).toHaveText('R1 · #1');
  const historyTab = page.getByRole('tab', { name: 'History' });
  await historyTab.focus();
  await page.evaluate(() => {
    document.body.style.minHeight = '2400px';
    scrollTo(0, 900);
    const app = window.__hitmark.instance;
    app.adoptNotes({ draft: app.snapshot(), history: structuredClone(app.history) });
  });
  await expect(historyTab).toBeFocused();
  await expect(marker(page)).toHaveText('R1 · #1');
  expect((await marker(page).boundingBox()).y).toBe(-788);
  expect(await page.evaluate(() => scrollY)).toBe(900);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(marker(page)).toBeInViewport();
  await button(page, 'Restore as #1').click();
  const pin = ui(page, '.pin[data-id="first"]');
  await expect(pin).toBeVisible();
  await expect(marker(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(button(page, 'Restore as #2')).toBeVisible();
  await expect(pin).toHaveCount(0);
  await expect(marker(page)).toHaveText('R1 · #1');
  await expect(marker(page)).toBeInViewport();
});

test('the open detail tracks another tab adding, restoring and deleting a note', async ({ page, context }) => {
  await archive(page);
  await rows(page).first().click();
  await expect(marker(page)).toHaveText('R2 · #1');
  await expect(button(page, 'Restore as #1')).toBeVisible();
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  await other.evaluate(() => {
    const app = window.__hitmark.instance;
    const a = app.draft('point', { x: 120, y: 180 });
    a.note = 'Another tab';
    app.changed(a);
    return app.flush();
  });
  await expect(button(page, 'Restore as #2')).toBeVisible();
  await expect(marker(page)).toHaveText('R2 · #1');
  await expect(marker(page)).toBeInViewport();
  await other.keyboard.press('l');
  await other.getByRole('tab', { name: 'History' }).click();
  await rows(other).first().click();
  await button(other, 'Restore as #2').click();
  await expect(page.getByText('Open as #2')).toBeVisible();
  await expect(marker(page)).toHaveCount(0);
  await expect(ui(page, '.pin[data-id="versioned"]')).toBeVisible();
  await expect(button(page, 'Focus note')).toBeVisible();
  await expect(restore(page)).toHaveCount(0);
  await button(other, 'Focus note').click();
  await button(other, 'Delete note 2').click();
  const dialog = other.getByRole('alertdialog', { name: 'Delete note 2?' });
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await dialog.getByRole('button', { name: 'Delete note' }).click();
  await toastMessage(other, 'Note deleted');
  await other.evaluate(() => window.__hitmark.instance.lastSave);
  await expect(button(page, 'Restore as #3')).toBeVisible();
  await expect(marker(page)).toHaveText('R2 · #1');
  await button(page, 'Restore as #3').click();
  await toastText(page, 'Restored as #3');
  expect(await page.evaluate(() => window.__hitmark.batch().annotations.map(a => [a.id, a.number]).slice(1)))
    .toEqual([['versioned', 3]]);
});

test('dark narrow list clamps long notes and preserves list scroll after Back', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  const long = 'long'.repeat(120);
  const route = '/pricing/' + long;
  const annotations = Array.from({ length: 20 }, (_, i) => ({
    ...point, note: 'Note ' + i + ' ' + long, route, attachments: [{ name: long + '.png' }],
  }));
  await archive(page, [{ ...rounds[0], annotations }]);
  const body = ui(page, '.panel-body');
  const fits = () => body.evaluate(el => el.scrollWidth <= el.clientWidth);
  await expect(ui(page, '.root')).toHaveAttribute('data-chrome', 'dark');
  await expect(rows(page).first()).toHaveCSS('color', 'rgb(237, 237, 237)');
  expect(await fits()).toBe(true);
  expect((await rows(page).first().locator('.n').boundingBox()).height).toBeLessThanOrEqual(34);
  await rows(page).last().scrollIntoViewIfNeeded();
  const top = await body.evaluate(el => el.scrollTop);
  expect(top).toBeGreaterThan(0);
  await rows(page).last().click();
  await expect(ui(page, '.history-content')).toHaveText(annotations.at(-1).note);
  await expect(button(page, 'Go to ' + route)).toHaveCount(1);
  await expect(ui(page, '.history-status')).toHaveCSS('text-overflow', 'ellipsis');
  expect(await fits()).toBe(true);
  await button(page, 'Back').click();
  await expect(rows(page).last()).toBeFocused();
  expect(await body.evaluate(el => el.scrollTop)).toBe(top);
  await expect(marker(page)).toHaveCount(0);
});

test('same-round versions stay distinguishable and keep the selected snapshot through a history refresh', async ({ page }) => {
  const versions = [
    { ...point, id: 'repeat', number: 2, note: 'First', resolved: 100 },
    { ...point, id: 'repeat', number: 2, note: 'Second', resolved: 200 },
  ];
  await archive(page, [{ id: 'round:1', status: 'round', round: 1, completedAt: 200, annotations: versions }]);
  await expect(rows(page)).toHaveCount(1);
  await rows(page).click();
  await button(page, 'Round 1 · #2 · v1').click();
  await expect(ui(page, '.history-content')).toHaveText('First');
  await expect(marker(page)).toHaveText('R1 · #2');
  await page.keyboard.press('Shift+Tab');
  await expect(button(page, 'Round 1 · #2 · v2')).toBeFocused();
  await page.evaluate(() => {
    const app = window.__hitmark.instance;
    const history = structuredClone(app.history);
    history[0].annotations.push({ ...history[0].annotations[1], resolved: 300, note: 'Third' });
    app.adoptNotes({ draft: app.snapshot(), history });
  });
  await expect(marker(page)).toHaveText('R1 · #2');
  await expect(button(page, 'Round 1 · #2 · v1')).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page, 'Round 1 · #2 · v2')).toBeFocused();
  await expect(ui(page, '.history-content')).toHaveText('First');
  await button(page, 'Round 1 · #2 · v3').click();
  await expect(ui(page, '.history-content')).toHaveText('Third');
  await expect(marker(page)).toHaveText('R1 · #2');
  expect(await page.evaluate(() => {
    const app = window.__hitmark.instance;
    window.__hitmark.destroy();
    return [app.previewAnn, app.historyPreview, app.shadow.querySelector('.history-preview')];
  })).toEqual([null, null, null]);
});

test('clipped targets reveal through nested scroll containers only on explicit open', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const anchor = { selector: '#inside', dx: 16, dy: 14 };
  await archive(page, [{ ...rounds[0], route: '/demo/', annotations: [
    { kind: 'element', selector: '#inside', note: 'Element' },
    { kind: 'text', selector: '#inside', edit: { segment: { before: 'Old', after: 'New' } } },
    { ...point, anchor, note: 'Point' },
    { ...point, kind: 'area', area: { x: 7, y: 8, w: 60, h: 24 }, anchor, note: 'Area' },
  ] }]);
  await page.evaluate(() => {
    const outer = document.createElement('div');
    outer.id = 'outer';
    outer.style.cssText = 'position:absolute;left:100px;top:170px;width:300px;height:160px;overflow:auto;border:3px solid';
    outer.innerHTML = '<div id="inner" style="margin-top:320px;width:250px;height:100px;overflow:scroll">' +
      '<div id="inside" style="margin-left:460px;width:110px;height:48px">Old</div></div>';
    document.body.append(outer);
  });
  const offsets = () => page.evaluate(() => [document.querySelector('#outer').scrollTop, document.querySelector('#inner').scrollLeft, scrollY]);
  for (const [i, row] of (await rows(page).all()).entries()) {
    await row.hover();
    await row.focus();
    await expect(marker(page)).toHaveCount(0);
    expect(await offsets()).toEqual([0, 0, 0]);
    await page.keyboard.press('Enter');
    await expect(marker(page)).toHaveText('R1 · #' + (i + 1));
    const [top, left, doc] = await offsets();
    expect(top).toBeGreaterThan(0);
    expect(left).toBeGreaterThan(0);
    expect(doc).toBe(0);
    const box = await page.locator('#inside').boundingBox();
    const spot = await marker(page).boundingBox();
    if (i < 2) expect(spot).toEqual(box);
    else {
      const radius = i === 2 ? 8 : 0;
      expect([spot.x + radius, spot.y + radius]).toEqual([box.x + anchor.dx, box.y + anchor.dy]);
    }
    await page.evaluate(() => document.querySelector('#inner').scrollLeft = 0);
    await expect(marker(page)).toHaveCount(0);
    await expect(ui(page, '.history-status')).toContainText('outside the visible area');
    await page.evaluate(x => document.querySelector('#inner').scrollLeft = x, left);
    await expect(marker(page)).toHaveText('R1 · #' + (i + 1));
    await expect(ui(page, '.history-status')).toBeEmpty();
    await button(page, 'Back').click();
    await page.evaluate(() => {
      document.querySelector('#outer').scrollTop = 0;
      document.querySelector('#inner').scrollLeft = 0;
    });
  }
});

test('missing targets retry without repeated live updates, and legacy targets follow the first visible selector', async ({ page }) => {
  const targets = ['#gone', '#hidden', '#first', '#second'].map(selector => ({ selector }));
  await archive(page, [{ ...rounds[0], route: '/demo/', annotations: [
    { id: 'legacy-group', kind: 'element', targets, note: 'Multiple targets' },
  ] }]);
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend', '<div id="hidden" hidden>Invisible</div>' +
      '<div id="second" style="position:absolute;left:200px;top:290px;width:90px;height:60px">Second</div>');
  });
  await rows(page).first().click();
  expect(await marker(page).boundingBox()).toEqual(await page.locator('#second').boundingBox());
  await page.locator('#second').evaluate(el => el.remove());
  await expect(marker(page)).toHaveCount(0);
  const status = ui(page, '.history-status');
  await expect(status).toHaveText('Target not found');
  const changes = await status.evaluate(async el => {
    const observer = new MutationObserver(() => {});
    observer.observe(el, { childList: true, characterData: true, subtree: true });
    const app = window.__hitmark.instance;
    for (let i = 0; i < 5; i++) app.layout();
    const count = observer.takeRecords().length;
    observer.disconnect();
    return count;
  });
  expect(changes).toBe(0);
  await page.evaluate(() => {
    for (const [id, left] of [['second', 200], ['first', 350]]) {
      const el = document.createElement('div');
      el.id = id;
      el.style.cssText = 'position:absolute;top:220px;width:90px;height:40px;left:' + left + 'px';
      document.body.append(el);
    }
  });
  await expect(marker(page)).toHaveText('R1 · #1');
  expect(await marker(page).boundingBox()).toEqual(await page.locator('#first').boundingBox());
  await expect(status).toBeEmpty();
  await button(page, 'Restore as #1').click();
  await expect(ui(page, '.pin[data-id="legacy-group"]')).toBeVisible();
  expect(await page.evaluate(() => window.__hitmark.history()[0].annotations[0].targets)).toEqual(targets);
});

for (const kind of ['point', 'area']) {
  test('restoring an unresolvable anchored ' + kind + ' stays detached until its anchor returns', async ({ page }) => {
    const anchor = { selector: '#lost-anchor', dx: 25, dy: 18 };
    const source = kind === 'point' ? point : rounds[1].annotations[0];
    const note = { ...source, id: 'lost', anchor, note: 'Anchor test', targets: [{ selector: '#plan' }] };
    await archive(page, [{ ...rounds[0], annotations: [note] }]);
    await rows(page).first().click();
    await expect(ui(page, '.history-status')).toHaveText('Target not found');
    await button(page, 'Restore as #1').click();
    await expect(button(page, 'Focus note')).toBeVisible();
    await expect(ui(page, '.pin, hitmark-overlay [data-mark]')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Batch' }).click();
    await expect(ui(page, '[data-sec="detached"]')).toBeVisible();
    const state = () => page.evaluate(() => {
      const app = window.__hitmark.instance;
      const a = app.batch.annotations[0];
      return [!!a.detached, a.fp.sel, a.targets[0].selector, app.geom(a)];
    });
    expect((await state()).slice(0, 3)).toEqual([true, anchor.selector, '#plan']);
    await page.evaluate(() => {
      const el = document.createElement('div');
      el.id = 'lost-anchor';
      el.style.cssText = 'position:absolute;left:350px;top:160px;width:300px;height:140px';
      document.body.append(el);
    });
    await expect(ui(page, '.pin[data-id="lost"]')).toBeVisible();
    await expect(ui(page, '[data-sec="detached"]')).toHaveCount(0);
    expect(await state()).toMatchObject([false, anchor.selector, '#plan', { x: 375, y: 178 }]);
    if (kind === 'area') expect(await ui(page, '[data-mark]').boundingBox()).toEqual({ x: 375, y: 178, width: 140, height: 60 });
  });
}

test('explicit open reveals covered spots and offscreen spots clear both the panel and toolbar', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await archive(page, [{ ...rounds[0], annotations: [400, 760, 1800].map(y => ({
    ...point, point: { x: 1100, y }, note: 'Reveal at ' + y,
  })) }]);
  await page.evaluate(() => document.body.style.minHeight = '3200px');
  const panel = await ui(page, '.panel').boundingBox();
  const toolbar = await ui(page, '.toolbar').boundingBox();
  for (const row of await rows(page).all()) {
    await row.hover();
    await row.focus();
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await expect(marker(page)).toBeInViewport({ ratio: 1 });
    const spot = await marker(page).boundingBox();
    for (const box of [panel, toolbar]) {
      expect(spot.y + spot.height <= box.y || spot.y >= box.y + box.height).toBe(true);
    }
    expect(await ui(page, '.panel').boundingBox()).toEqual(panel);
    await button(page, 'Back').click();
    await page.evaluate(() => scrollTo(0, 0));
  }
});

test('a partly visible area keeps its label inside the viewport without moving the original bounds', async ({ page }) => {
  await archive(page, [{ ...rounds[0], annotations: [
    { ...rounds[1].annotations[0], area: { x: 20, y: 30, w: 240, h: 200 } },
  ] }]);
  await page.evaluate(() => {
    Object.assign(document.body.style, { width: '2100px', height: '2400px' });
    scrollTo(155, 110);
  });
  await rows(page).first().click();
  expect(await marker(page).boundingBox()).toEqual({ x: -135, y: -80, width: 240, height: 200 });
  await expect(marker(page).locator('.num')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => [scrollX, scrollY])).toEqual([155, 110]);
});

test('keyboard version change keeps the selected control visible inside a long detail', async ({ page }) => {
  const versions = structuredClone(rounds);
  versions[0].annotations[1].note = 'Longer version\n'.repeat(60);
  await archive(page, versions);
  await rows(page).first().press('Enter');
  const older = button(page, 'Round 1 · #2');
  await older.press('Enter');
  await expect(older).toBeFocused();
  await expect(older).toBeInViewport({ ratio: 1 });
  const body = ui(page, '.panel-body');
  expect(await body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  const clip = await body.boundingBox();
  const control = await older.boundingBox();
  expect(control.y).toBeGreaterThanOrEqual(clip.y);
  expect(control.y + control.height).toBeLessThanOrEqual(clip.y + clip.height);
  expect(await page.evaluate(() => scrollY)).toBe(0);
});

test('a passive list refresh preserves focus and preview by group key, including a cleared preview after Back', async ({ page }) => {
  await archive(page);
  const row = rows(page).filter({ hasText: 'First point' });
  await row.focus();
  await expect(marker(page)).toHaveText('R1 · #1');
  const sync = () => page.evaluate(() => {
    const app = window.__hitmark.instance;
    const history = structuredClone(app.history);
    history.unshift({ ...history[0], id: 'sync-' + history.length, completedAt: Date.now(),
      annotations: [{ ...history[0].annotations[0], id: 'new-' + history.length, note: 'New addition' }] });
    app.adoptNotes({ draft: app.snapshot(), history });
  });
  await sync();
  await expect(rows(page)).toHaveCount(4);
  await expect(row).toBeFocused();
  await expect(marker(page)).toHaveText('R1 · #1');
  await page.keyboard.press('Enter');
  await button(page, 'Back').press('Enter');
  await sync();
  await expect(row).toBeFocused();
  await expect(marker(page)).toHaveCount(0);
  await page.keyboard.press('ArrowUp');
  await expect(rows(page).filter({ hasText: 'Elsewhere' })).toBeFocused();
});

test('goToNote rejects invalid off-route paths before either type of navigation', async ({ page }) => {
  await archive(page);
  const url = page.url();
  const result = await page.evaluate(() => {
    const app = window.__hitmark.instance;
    for (const historyUsed of [true, false]) {
      app.historyUsed = historyUsed;
      for (const route of ['//evil.test/x', '.invalid/other', 'javascript:alert(1)']) app.goToNote({ route, id: 'unsafe' });
    }
    return [app.panel, app.pendingOpen ?? null, sessionStorage.getItem(app.store.openKey)];
  });
  expect(result).toEqual(['list', null, null]);
  expect(page.url()).toBe(url);
});

test('an edit with a note leads with the note and uses its own resolution time in list and detail', async ({ page }) => {
  const resolved = Date.UTC(2026, 11, 12, 12, 30);
  const edit = { segment: { before: 'Billing', after: 'Plans' } };
  await archive(page, [{ id: 'old-format', status: 'round', completedAt: Date.UTC(2026, 11, 20, 12), round: 1, route: '/demo/',
    annotations: ['Check this wording', '  '].map(note => ({ kind: 'text', selector: 'h1', note, edit, created: resolved - 60000, resolved })),
  }]);
  const date = await page.evaluate(t => new Date(t).toLocaleString(undefined,
    { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }), resolved);
  await expect(rows(page).first().locator('.n')).toHaveText('Check this wording');
  await expect(rows(page).first().locator('.when')).toContainText(date);
  await expect(rows(page).last().locator('.n')).toHaveText('“Billing” → “Plans”');
  await rows(page).first().click();
  await expect(ui(page, '.history-content')).toHaveText('“Billing” → “Plans” Check this wording');
  await expect(ui(page, '.history-dates > div')).toHaveText([/^Created /, 'Resolved ' + date]);
});

test('pressed muted text and metadata meet 4.5:1 on dark chrome', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await archive(page, [{ ...rounds[0], annotations: [{ ...point, note: '' }] }]);
  await expect(ui(page, '.root')).toHaveAttribute('data-chrome', 'dark');
  const row = rows(page).first();
  await row.hover();
  await page.mouse.down();
  try {
    const color = await row.locator('b').evaluate(el => getComputedStyle(el).color);
    for (const part of ['.muted', '.when']) await expect(row.locator(part)).toHaveCSS('color', color);
    // Sample the composited pressed fill in the left padding, clear of the text and rim.
    const box = await row.boundingBox();
    const png = await page.screenshot({ clip: { x: Math.round(box.x + 4), y: Math.round(box.y + box.height / 2), width: 3, height: 3 } });
    const bg = await page.evaluate(async data => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + data;
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(img, 0, 0);
      return [...ctx.getImageData(1, 1, 1, 1).data];
    }, png.toString('base64'));
    const lum = ([r, g, b]) => {
      const lin = c => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    expect((lum(color.match(/\d+/g).map(Number)) + 0.05) / (lum(bg) + 0.05)).toBeGreaterThanOrEqual(4.5);
  } finally {
    await page.mouse.up();
  }
});
