import { test, expect } from '@playwright/test';
import { completeRoundButton, ready, save, toastText, ui, writeNote } from './helpers.mjs';

test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false, permissions: ['clipboard-write', 'clipboard-read'] });

test('crowded pins through archive, preview, restore, failed copy and round undo', async ({ page }) => {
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
    await page.getByRole('menuitem', { name: 'Copy for chat & resolve', exact: true }).click();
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
  // Overlapping grips share the cluster centre. Drag the one actually hit there.
  const id = await page.evaluate(({ x, y }) => {
    const hit = document.querySelector('hitmark-overlay').shadowRoot.elementFromPoint(x, y);
    return hit.closest('.grip')?.previousElementSibling.dataset.id;
  }, { x, y });
  const index = points.findIndex(a => a.id === id);
  expect(index).toBeGreaterThanOrEqual(0);
  const { vx, vy } = points[index].point;
  await drag(x, y, 305 + x - vx, 155 + y - vy);
  await expect(numbered[index]).toHaveText(String(index + 1));
  await expect.poll(async () => (await draft())[index]).toMatchObject({ id, point: { vx: 305, vy: 155 } });

  await copyResolve();
  await toastText(page, 'Copied and resolved 5 notes · Round 1 archived');
  const markdown = await page.evaluate(() => navigator.clipboard.readText());
  expect(markdown.match(/^## \d+\./gm)).toEqual(['## 1.', '## 2.', '## 3.', '## 4.', '## 5.']);
  await page.keyboard.press('l');
  await page.getByRole('tab', { name: 'History', exact: true }).click();
  const rows = ui(page, '.history-note');
  await expect(rows.locator('b')).toHaveText([1, 2, 3, 4, 5].map(n => '#' + n + ' · Round 1'));
  await expect(ui(page, '.history-advanced')).toHaveJSProperty('open', false);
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
  const restore = detail.getByRole('button', { name: 'Restore', exact: true });
  const back = detail.getByRole('button', { name: 'Back' });
  for (const [i, n] of [[index, 1], [4, 2]]) {
    await rows.nth(i).click();
    await restore.click();
    await toastText(page, 'Restored as #' + n);
    await back.click();
    await rows.nth(i).click();
    await expect(detail).toContainText('Already in this round as #' + n);
    await expect(restore).toHaveCount(0);
    await back.click();
  }
  expect(await draft()).toHaveLength(2);
  await page.keyboard.press('Escape');
  const pin = numbered[index];
  await pin.click();
  const foot = ui(page, '.pop-foot');
  await foot.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(pin).toHaveAttribute('data-resolved', '');
  await expect(pin).toHaveText('1');
  expect(await pin.locator('.pin-badge').evaluate(el => getComputedStyle(el, '::after').content)).toBe('"✓"');
  await pin.click();
  await foot.getByRole('button', { name: 'Restore note', exact: true }).click();
  await expect(pin).not.toHaveAttribute('data-resolved', '');
  await page.keyboard.press('Escape');

  const before = await draft();
  expect(before.every(a => !a.resolved)).toBe(true);
  await page.evaluate(() => {
    navigator.clipboard.write = navigator.clipboard.writeText = async () => { throw Error('Denied'); };
    document.execCommand = () => false;
  });
  await copyResolve();
  await toastText(page, 'Copy for chat failed');
  expect(await draft()).toEqual(before);
  expect(await rounds()).toEqual([1]);
  await page.keyboard.press('l');
  await ui(page, '.tabs button').first().click();
  await completeRoundButton(page);
  await toastText(page, 'Round 2 archived');
  await ui(page, '.toast .btn').first().click();
  await toastText(page, 'Round 2 restored');
  expect(await draft()).toEqual(before);
  expect(await rounds()).toEqual([1]);
});
