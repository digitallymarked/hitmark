import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save, completeRound } from './helpers.mjs';

test('pins distinguish open, copied, carried and resolved notes through a round', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await page.goto('/demo/');
  await ready(page);
  await page.keyboard.press('c');
  for (const x of [180, 400]) {
    await page.mouse.click(x, 240);
    await writeNote(page, 'Check this');
    await save(page);
  }
  await page.keyboard.press('Escape');
  const pin = ui(page, '.pin').first();
  const openWithEnter = async (name) => {
    const button = page.getByRole('button', { name });
    await expect(button).toBeVisible();
    await button.press('Enter');
    await expect(ui(page, '.pop textarea')).toHaveValue('Check this');
    await page.keyboard.press('Escape');
    await expect(ui(page, '.pop')).toBeHidden();
  };
  const badge = () => pin.locator('.pin-badge').evaluate((el) => getComputedStyle(el, '::after').content);
  await expect(pin).toHaveText('1');
  await openWithEnter(/^Note 1: Check this/);
  await expect(pin).toHaveCSS('background-color', 'rgb(217, 48, 54)');
  await page.evaluate(() => window.__hitmark.copy('chat'));
  await expect(pin).toHaveAttribute('data-copied', '');
  await expect(pin).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(pin).toHaveAccessibleName(/Note 1 \(copied\).*Press R/);
  expect(await badge()).toBe('"↗"');
  await openWithEnter(/^Note 1 \(copied\)/);

  await page.keyboard.press('l');
  await completeRound(page);
  await expect(pin).toHaveAttribute('data-needs-work', '');
  await expect(pin).toHaveAccessibleName(/Note 1 \(needs work\)/);
  await expect(pin.locator('.pin-badge')).toHaveCSS('outline-style', 'dashed');
  expect(await badge()).toBe('"!"');
  await openWithEnter(/^Note 1 \(needs work\)/);
  await pin.press('r');
  await expect(pin).toHaveAttribute('data-resolved', '');
  await expect(pin).not.toHaveAttribute('data-movable', '');
  await expect(pin).toHaveText('1');
  expect(await badge()).toBe('"✓"');
  await expect(pin).toHaveAccessibleName('Note 1 (resolved): Check this. Press Enter to open and restore.');
  await openWithEnter('Note 1 (resolved): Check this. Press Enter to open and restore.');
  await expect(pin).toHaveCSS('scale', '0.85');
  await expect(pin).toHaveCSS('opacity', '1');
  await page.keyboard.press('h');
  await expect(pin).toBeHidden();
  await page.keyboard.press('h');
  await pin.click();
  await expect(ui(page, '.pop textarea')).toHaveValue('Check this');
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__hitmark.copy('chat'));
  await expect(ui(page, '.pin[data-copied]')).toHaveCount(1);
  await expect(ui(page, '.pin[data-needs-work]')).toHaveCount(0);
});

for (const mobile of [false, true]) {
  test(`edge chips navigate to the nearest unresolved note on ${mobile ? 'iPhone' : 'desktop'}`, async ({ browser }) => {
    const context = await browser.newContext(mobile ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' } : {});
    const page = await context.newPage();
    await page.route('**/tall/', (r) => r.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body style="height:6000px"><script src="/hitmark.js" defer></script>',
    }));
    await page.goto('/tall/');
    await ready(page);
    if (mobile) expect(await page.evaluate(() => [innerWidth, innerHeight])).toEqual([390, 844]);
    await page.evaluate(() => {
      const i = window.__hitmark.instance;
      for (const y of [300, 4100, 2500, 1700]) {
        const a = i.draft('point', { x: 120, y });
        delete a.draft;
        if (y === 2500) a.copiedAt = Date.now();
        if (y === 1700) a.resolved = Date.now();
        i.batch.annotations.push(a);
      }
      i.schedule();
    });
    const up = ui(page, '.edge[data-dir=above]');
    const down = ui(page, '.edge[data-dir=below]');
    await expect(up).toBeHidden();
    await expect(down).toHaveText('↓ 2');
    await expect(down).toHaveAccessibleName('2 notes below, scroll to the nearest');
    const bar = await ui(page, '.toolbar').boundingBox();
    const chip = await down.boundingBox();
    await expect(ui(page, '.toolbar')).toBeInViewport();
    expect(chip.height).toBeGreaterThanOrEqual(mobile ? 44 : 24);
    expect(chip.y + chip.height <= bar.y || chip.x + chip.width <= bar.x).toBe(true);
    await page.keyboard.press('h');
    await expect(down).toBeHidden();
    await page.keyboard.press('h');
    await page.keyboard.down('.');
    await expect(down).toBeHidden();
    await page.keyboard.up('.');
    await page.evaluate(() => window.__hitmark.instance.setCollapsed(true));
    await expect(down).toBeHidden();
    await page.evaluate(() => window.__hitmark.instance.setCollapsed(false));
    if (mobile) await down.tap();
    else await down.click();
    await expect(ui(page, '.pin[data-copied]')).toBeFocused();
    await expect(ui(page, '.pin[data-copied]')).toBeInViewport();
    await expect.poll(() => page.evaluate(() => Math.abs(2500 - scrollY - innerHeight / 2))).toBeLessThan(2);
    await expect(up).toHaveText('↑ 1');
    await expect(down).toHaveText('↓ 1');
    if (mobile) {
      await page.evaluate(() => window.__hitmark.instance.setCorner('tl'));
      const top = await ui(page, '.toolbar').boundingBox();
      expect((await up.boundingBox()).y).toBeGreaterThanOrEqual(top.y + top.height);
    }
    await up.press('Enter');
    await expect(ui(page, '.pin').first()).toBeFocused();
    await expect(up).toBeHidden();
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    await expect(up).toHaveText('↑ 3');
    await expect(down).toBeHidden();
    await context.close();
  });
}
