import { test, expect } from '@playwright/test';
import { ready, save, toastMessage, toastText, ui, writeNote } from './helpers.mjs';

test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, permissions: ['clipboard-write', 'clipboard-read'] });

test('crowded pins through archive, preview, restore, failed copy and undoing Resolve all', async ({ page }) => {
  await page.goto('/demo/');
  await ready(page);
  const draft = () => page.evaluate(() => window.__hitmark.batch().annotations);
  const rounds = () => page.evaluate(() => window.__hitmark.history().map(b => b.round));
  const noPicker = async () => {
    for (const role of ['button', 'menuitem', 'menuitemradio', 'menuitemcheckbox'])
      await expect(page.getByRole(role, { name: /pick element/i, includeHidden: true })).toHaveCount(0);
  };
  const copyResolve = async () => {
    await ui(page, '.send .more').click();
    await noPicker();
    await page.getByRole('menuitemradio', { name: 'Copy & Resolve', exact: true }).click();
    await ui(page, '.send .go').click();
  };
  const drag = async (x, y, endX, endY) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(endX, endY, { steps: 6 });
    await page.mouse.up();
  };
  await noPicker();
  await page.keyboard.press('e');
  expect(await page.evaluate(() => window.__hitmark.instance.mode)).toBeNull();

  await page.keyboard.press('c');
  const box = await page.locator('.actions .btn:not(.btn-primary)').first().boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + box.height / 2);
  for (const [i, [dx, dy]] of [[0, 0], [6, 2], [-5, 4], [3, -4]].entries()) {
    await page.mouse.click(x + dx, y + dy);
    await writeNote(page, 'Cluster ' + (i + 1));
    await save(page);
  }
  await drag(90, 490, 230, 550);
  await writeNote(page, 'Area');
  await save(page);
  await page.keyboard.press('Escape');

  const pins = ui(page, '.pin:not([data-hidden])');
  await expect(pins).toHaveText(['1', '2', '3', '4', '5']);
  const points = (await draft()).slice(0, 4);
  const numbered = points.map(a => ui(page, `.pin[data-id="${a.id}"]`));
  for (const pin of numbered) await pin.click({ trial: true });
  const boxes = await Promise.all(numbered.map(p => p.boundingBox()));
  for (const [i, a] of boxes.entries()) {
    for (const b of boxes.slice(i + 1)) {
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.width - 1);
    }
  }
  // The first note owns the centre even when a later grip covers it.
  const index = points.findIndex(a => a.point.vx === x && a.point.vy === y);
  expect(index).toBe(0);
  const { id } = points[index];
  await drag(x, y, 305, 155);
  await expect(numbered[index]).toHaveText(String(index + 1));
  await expect.poll(async () => (await draft())[index]).toMatchObject({ id, point: { vx: 305, vy: 155 } });

  await copyResolve();
  await toastText(page, 'Copied and resolved 5 notes');
  const markdown = await page.evaluate(() => navigator.clipboard.readText());
  expect(markdown.match(/^## \d+\./gm)).toEqual(['## 1.', '## 2.', '## 3.', '## 4.', '## 5.']);
  await page.keyboard.press('l');
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  const rows = ui(page, '.history-note');
  await expect(rows.locator('b')).toHaveText([1, 2, 3, 4, 5].map(n => 'R1 · #' + n));
  await expect(ui(page, '.history-advanced')).toHaveCount(0);
  await expect(ui(page, '.panel .item:visible')).toHaveCount(0);

  const marker = ui(page, '.history-preview');
  for (const [i, geometry] of [
    [index, { x: 297, y: 147, width: 16, height: 16 }],
    [4, { x: 90, y: 490, width: 140, height: 60 }],
  ]) {
    await rows.nth(i).hover();
    await expect.poll(() => marker.boundingBox()).toEqual(geometry);
    await page.mouse.move(1, 1);
    await expect(marker).toHaveCount(0);
    const step = i ? 'ArrowDown' : 'ArrowUp';
    await rows.nth(i ? i - 1 : 1).press(step);
    await expect(rows.nth(i)).toBeFocused();
    await expect.poll(() => marker.boundingBox()).toEqual(geometry);
    await page.getByRole('tab', { name: 'History', exact: true }).focus();
    await expect(marker).toHaveCount(0);
  }

  const detail = ui(page, '.history-detail');
  const restore = detail.getByRole('button', { name: /^Restore as #/ });
  const back = detail.getByRole('button', { name: 'Back' });
  for (const [i, n] of [[index, 1], [4, 2]]) {
    await rows.nth(i).click();
    await expect(restore).toHaveAccessibleName('Restore as #' + n);
    await restore.click();
    await toastText(page, 'Restored as #' + n);
    await back.click();
    await rows.nth(i).click();
    await expect(detail).toContainText('Open as #' + n);
    await expect(restore).toHaveCount(0);
    await back.click();
  }
  expect(await draft()).toHaveLength(2);
  await page.keyboard.press('Escape');
  const pin = numbered[index];
  await pin.click();
  const foot = ui(page, '.pop-foot');
  await foot.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(pin).toHaveCount(0);
  expect(await rounds()).toEqual([2, 1]);
  await ui(page, '.toast .btn').first().click();
  await expect(pin).toHaveText('1');

  const before = await draft();
  expect(before.every(a => !a.resolved)).toBe(true);
  await page.evaluate(() => {
    navigator.clipboard.write = navigator.clipboard.writeText = async () => { throw Error('Denied'); };
    document.execCommand = () => false;
  });
  await copyResolve();
  await toastText(page, 'Copy failed');
  expect(await draft()).toEqual(before);
  expect(await rounds()).toEqual([1]);
  await ui(page, '[data-action=history]').click();
  await ui(page, '.panel-foot .resolve-all').click();
  await toastMessage(page, 'Resolved 2 notes');
  await expect(ui(page, '.toast[data-open] .msg small')).toHaveText('Moved to History');
  await ui(page, '.toast .btn').first().click();
  await toastText(page, 'Undid: Resolve 2 notes');
  expect(await draft()).toEqual(before);
  expect(await rounds()).toEqual([1]);
});
