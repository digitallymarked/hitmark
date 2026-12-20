// Hosted pages that can never reach the companion: data-companion="off" (or
// window.HITMARK_COMPANION = 'off' / false) makes hitmark send no companion requests at all,
// rejects companion targets through the API, and keeps Copy / Export working.
// Also pins down the default offline behaviour: no polling, one cached health check per 5 s.
import { test, expect } from '@playwright/test';
import { ui, ready, pasteImage, waitThumbs, writeNote, save, center, clipboard, toastText } from './helpers.mjs';

const ORIGIN = 'http://127.0.0.1:4997';

function watch(page) {
  const api = [];
  const errors = [];
  page.on('request', (r) => {
    if (/\/api\//.test(r.url()) || /:9\//.test(r.url())) api.push(r.url());
  });
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  return { api, errors };
}

async function pin(page, note) {
  await page.keyboard.press('c');
  const t = await center(page, 'h1');
  await page.mouse.click(t.x, t.y);
  await writeNote(page, note);
  await save(page);
  await page.keyboard.press('Escape');
}

test('companion off (global): no requests, targets unavailable, Copy works', async ({ browser }) => {
  const context = await browser.newContext();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const page = await context.newPage();
  // A previously chosen companion target must not stick on a page without one.
  await page.addInitScript(() => {
    window.HITMARK_COMPANION = 'off';
    localStorage.setItem('hitmark:v2:ui', JSON.stringify({ target: 'paths' }));
  });
  const { api, errors } = watch(page);
  await page.goto('/demo/');
  await ready(page);
  expect(await page.evaluate(() => window.__hitmark.instance.companionUrl)).toBeNull();
  expect(await page.evaluate(() => window.__hitmark.instance.ui.target)).toBe('chat');

  await pin(page, 'Hosted page, no companion.');
  for (let i = 0; i < 3; i++) {
    await ui(page, '.send .more').click();
    await expect(ui(page, '.menu .mi .t')).toHaveText(['Copy', 'Export', 'Copy & Resolve']);
    await expect(ui(page, '.mi[data-target=chat]')).toBeEnabled();
    await expect(ui(page, '.mi[data-target=zip]')).toBeEnabled();
    await page.keyboard.press('Escape');
  }

  await ui(page, '.send .go').click();
  await toastText(page, 'Copied');
  expect((await clipboard(page))['text/plain']).toContain('Hosted page, no companion.');

  // With an image: the hint drops "start companion".
  await ui(page, '.pin').filter({ hasText: /^1$/ }).click();
  await pasteImage(page);
  await waitThumbs(page, 1);
  await save(page);
  await page.evaluate(() => window.__hitmark.copy('chat', { scope: 'all' }));
  const toast = await toastText(page, 'Image not included in plain-text paste - use Export');
  expect(toast).not.toContain('start companion');

  // Calling a companion target directly fails with a clear message and no request.
  await page.evaluate(() => window.__hitmark.copy('paths', { scope: 'all' }));
  expect(await toastText(page, 'Copy with file paths is unavailable here')).toContain('Use Copy or Export.');

  await page.waitForTimeout(6000); // no polling while idle
  expect(api, api.join('\n')).toEqual([]);
  expect(errors, errors.join('\n')).toEqual([]);
  await context.close();
});

test('companion off (script attribute data-companion="off")', async ({ page }) => {
  const { api, errors } = watch(page);
  await page.route('**/hosted.html', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><html><body style="margin:0;background:#fff"><h1>Hosted</h1><script src="/hitmark.js" data-companion="off"></script></body></html>',
    }),
  );
  await page.goto('/hosted.html');
  await ready(page);
  expect(await page.evaluate(() => window.__hitmark.instance.companionUrl)).toBeNull();
  await ui(page, '.send .more').click();
  await expect(ui(page, '.menu .mi .t')).toHaveText(['Copy', 'Export', 'Copy & Resolve']);
  await page.keyboard.press('Escape');
  expect(api).toEqual([]);
  expect(errors).toEqual([]);
});

test('no polling, only custom companion targets trigger cached menu checks', async ({ page }) => {
  const { api } = watch(page);
  await page.goto('/demo/');
  await ready(page);
  await page.evaluate(() => (window.__hitmark.instance.companionUrl = 'http://127.0.0.1:9'));
  await page.waitForTimeout(6000);
  await ui(page, '.send .more').click();
  await page.keyboard.press('Escape');
  expect(api.filter((u) => u.includes(':9/'))).toEqual([]);
  await page.evaluate(() => window.__hitmark.registerTarget({ id: 'local', label: 'Save locally', requires: 'companion', run() {} }));
  for (let i = 0; i < 4; i++) {
    await ui(page, '.send .more').click();
    await expect(ui(page, '.mi[data-target=local] .d')).toHaveText('Companion offline · npm run serve');
    await page.keyboard.press('Escape');
  }
  expect(api.filter((u) => u.includes(':9/')).length).toBe(1);
});
