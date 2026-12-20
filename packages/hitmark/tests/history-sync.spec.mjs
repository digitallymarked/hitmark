import { test, expect } from '@playwright/test';
import { ready, save, toastMessage, ui, writeNote } from './helpers.mjs';

async function openDemo(page) {
  await page.goto('/demo/');
  await ready(page);
}

async function addPoint(page, text, x = 120) {
  await page.keyboard.press('c');
  await page.mouse.click(x, 180);
  await writeNote(page, text);
  await save(page);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__hitmark.instance.lastSave);
}

async function resolveBatch(page) {
  await page.keyboard.press('l');
  await ui(page, '.panel-foot .resolve-all').click();
  await toastMessage(page, 'Resolved 1 note');
  await page.keyboard.press('Escape');
}

for (const fails of [true, false]) {
  test(`History catches up with another tab when a pending Copy ${fails ? 'fails' : 'succeeds'}`, async ({ page, context }) => {
    await openDemo(page);
    await addPoint(page, 'Archived');
    await resolveBatch(page);
    await addPoint(page, 'Open');
    await page.keyboard.press('l');
    await page.getByRole('tab', { name: 'History' }).click();
    await ui(page, '.history-note').click();
    const restore = page.getByRole('button', { name: /^Restore as #/ });
    await expect(restore).toHaveText('Restore as #2');

    const other = await context.newPage();
    await openDemo(other);
    await page.evaluate(() => {
      navigator.clipboard.write = () => new Promise((resolve, reject) => {
        window.finishCopy = fail => fail ? reject(new Error('Denied')) : resolve();
      });
      navigator.clipboard.writeText = async () => { throw new Error('Denied'); };
      document.execCommand = () => false;
      // Observe the actual notification before settling Copy. Switching tabs can itself refresh notes.
      const channel = new BroadcastChannel('hitmark:v2');
      window.notified = new Promise(resolve => {
        channel.onmessage = () => { channel.close(); resolve(); };
      });
    });
    await ui(page, '.send .go').click();
    await expect(ui(page, '.send')).toHaveAttribute('data-busy', '');
    await addPoint(other, 'Added in the other tab', 280);
    await page.evaluate(() => window.notified);
    await expect(restore).toHaveText('Restore as #2');
    await page.evaluate(fail => window.finishCopy(fail), fails);
    await toastMessage(page, fails ? 'Copy failed' : 'Copied 1 note');
    await expect(restore).toHaveText('Restore as #3');
    await expect(ui(page, '.history-detail')).toContainText('Archived');
    await expect(ui(page, '.pin')).toHaveText(['1', '2']);
  });
}

for (const touch of [false, true]) test.describe(touch ? '390px touch' : 'desktop', () => {
  test.use({ hasTouch: touch, viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 } });

  for (const tab of ['History', 'Batch']) {
    test(`empty ${tab} stays in the viewport when the first row syncs`, async ({ page, context }) => {
      await openDemo(page);
      const other = await context.newPage();
      await openDemo(other);
      if (touch) {
        await ui(page, '.tb-more').tap();
        await ui(page, '[data-more=history]').tap();
      } else await ui(page, '[data-action=history]').click();
      if (tab === 'Batch') await page.getByRole('tab', { name: 'Batch' }).click();
      await expect(page.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
      const panel = ui(page, '.panel');
      await expect(panel.locator('.empty')).toBeVisible();
      await panel.evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
      await expect(panel).toBeInViewport({ ratio: 1 });
      const before = await panel.boundingBox();

      await addPoint(other, 'First synced note');
      if (tab === 'History') await resolveBatch(other);
      await expect(panel.locator(tab === 'History' ? '.history-note' : '.item')).toContainText('First synced note');
      await expect(panel).toBeInViewport({ ratio: 1 });
      const after = await panel.boundingBox();
      expect(Math.abs(after.y + after.height - (before.y + before.height))).toBeLessThan(1);
    });
  }
});
