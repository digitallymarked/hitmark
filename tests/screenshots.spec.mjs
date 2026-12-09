// Visual QA screenshots in light and dark. Output: screenshots/<scheme>-<surface>.png
import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { ui, ready, fakeCapture, pasteImage, waitThumbs, writeNote, save, center } from './helpers.mjs';

const SHOTS = new URL('../screenshots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

for (const scheme of ['light', 'dark']) {
  test(`screenshots (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:4997' });
    const page = await context.newPage();
    await page.goto('/demo/');
    await ready(page);
    await fakeCapture(page);
    const shot = (name, opts = {}) => page.screenshot({ path: `${SHOTS}${scheme}-${name}.png`, ...opts });
    const settle = () => page.waitForTimeout(450);

    // Toolbar alone.
    const tb = await ui(page, '.toolbar').boundingBox();
    await settle();
    const tbClip = { clip: { x: tb.x - 24, y: tb.y - 24, width: tb.width + 48, height: tb.height + 48 } };
    await shot('toolbar', tbClip);
    // Toolbar with each mode active.
    for (const [key, mode] of [['c', 'point'], ['s', 'element'], ['t', 'text']]) {
      await page.keyboard.press(key);
      await expect(ui(page, `.toolbar [aria-pressed=true]`)).toHaveCount(1);
      await settle();
      await shot(`toolbar-${mode}`, tbClip);
      await page.keyboard.press('Escape');
      await expect(ui(page, `.toolbar [aria-pressed=true]`)).toHaveCount(0);
    }

    // Element inspect: box-model highlight + selector chip.
    await page.keyboard.press('s');
    const up = await center(page, '[data-testid=upgrade]');
    await page.mouse.move(up.x, up.y);
    await settle();
    await shot('inspect');
    await page.keyboard.press('Escape');

    // Notes: point on the button, area over stats, point on price.
    await page.keyboard.press('c');
    await page.mouse.click(up.x - 30, up.y - 4);
    await writeNote(page, 'Make this the obvious primary action. It competes with "Compare plans".');
    await pasteImage(page, { w: 320, h: 200 });
    await ui(page, '.pop .act').filter({ hasText: 'Capture' }).click();
    await waitThumbs(page, 2);
    await save(page);
    const stats = await page.locator('.stats').boundingBox();
    await page.mouse.move(stats.x - 8, stats.y - 8);
    await page.mouse.down();
    await page.mouse.move(stats.x + stats.width + 8, stats.y + stats.height + 8, { steps: 8 });
    await page.mouse.up();
    await writeNote(page, 'More breathing room; quieter labels.');
    await save(page);
    const price = await center(page, '.price');
    await page.mouse.click(price.box.x + 20, price.y);
    await writeNote(page, 'Too heavy. 32px, align the "/ month" baseline.');
    await save(page);
    await page.keyboard.press('Escape');
    await page.mouse.move(640, 760);
    await settle();
    await shot('pins');

    // Popover open on pin 1 (with attachments).
    await ui(page, '.pin').filter({ hasText: /^1$/ }).click();
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await page.mouse.move(1000, 120);
    await settle();
    await shot('popover');
    await page.keyboard.press('Escape');

    // List panel.
    await page.keyboard.press('l');
    await settle();
    await shot('list');
    await page.keyboard.press('Escape');

    // Target menu.
    await ui(page, '.send .more').click();
    await settle();
    await shot('menu');
    await page.keyboard.press('Escape');

    // Collapsed dot.
    await page.keyboard.press('Alt+KeyD');
    await settle();
    await shot('collapsed', { clip: { x: 1280 - 120, y: 800 - 100, width: 120, height: 100 } });
    await page.keyboard.press('Alt+KeyD');

    // Round states. Copied: pins stay, quiet red with a check.
    await page.evaluate(() => window.__dialNotes.copy('chat'));
    await expect(ui(page, '.pin[data-copied]')).toHaveCount(3);
    await page.mouse.move(640, 760);
    await page.waitForTimeout(2800); // let the toast go
    await settle();
    await shot('copied');
    // Changed: the price text changes under note 3 (an HMR-style DOM edit); a removed lede would detach.
    await page.evaluate(() => (document.querySelector('.price').firstChild.textContent = '$24 '));
    await expect(ui(page, '.pin[data-changed]')).toHaveCount(1);
    await page.keyboard.press('c');
    await page.mouse.click(640, 140);
    await writeNote(page, 'New since copy.');
    await save(page);
    await page.keyboard.press('Escape');
    await page.mouse.move(640, 760);
    await settle();
    await shot('changed');
    // Resolved: note 2 resolved, list shows the Resolved section.
    await page.evaluate(() => window.__dialNotes.resolve(2));
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__dialNotes.instance.hideToast());
    await page.keyboard.press('l');
    await settle();
    await shot('resolved');
    // Complete round confirm.
    await ui(page, '.panel-foot .btn').filter({ hasText: 'Complete round' }).click();
    await settle();
    await shot('complete-round');
    await page.keyboard.press('Escape');
    await context.close();
  });

  test(`screenshots: edit text (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto('/demo/');
    await ready(page);
    const shot = (name, opts = {}) => page.screenshot({ path: `${SHOTS}${scheme}-${name}.png`, ...opts });
    const settle = () => page.waitForTimeout(450);
    const h2 = await page.locator('.plan-head h2').boundingBox();
    const card = { clip: { x: 140, y: 190, width: 560, height: 420 } };
    await page.keyboard.press('t');
    // Hover: neutral outline + "Click to edit".
    await page.mouse.move(h2.x + 20, h2.y + h2.height / 2);
    await settle();
    await shot('edit-hover', card);
    // Active editing: the word is selected, then the caret after the typed text.
    await page.mouse.click(h2.x + h2.width - 12, h2.y + h2.height / 2);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type(' (billed yearly)');
    await settle();
    await shot('edit-caret', { ...card, caret: 'initial' });
    // Committed: red marker + pin appear quietly; no popover, still in Edit text mode.
    await page.keyboard.press('Enter');
    await page.mouse.move(1000, 120);
    await settle();
    await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');
    await shot('edit-committed', card);
    // The pin opens the popover with the diff and Revert.
    const pin = await ui(page, '.pin').first().boundingBox();
    await page.mouse.click(pin.x + pin.width / 2, pin.y + pin.height / 2);
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await writeNote(page, 'Say the billing period up front.');
    await page.mouse.move(1000, 120);
    await settle();
    await shot('edit-popover', card);
    await save(page);
    await page.mouse.move(1000, 120);
    await settle();
    await shot('edit-marked', card);
    // The list with the Text edit entry.
    await page.keyboard.press('Escape');
    await page.keyboard.press('l');
    await settle();
    await shot('edit-list');
    await context.close();
  });
}
