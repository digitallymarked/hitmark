// hitmark's chrome is the INVERSE of the host page's theme (dark chrome on a light page, light chrome
// on a dark page), detected from the page itself, not from prefers-color-scheme.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ui, ready } from './helpers.mjs';

const DARK_FIXTURE = readFileSync(new URL('./fixtures/dark/index.html', import.meta.url), 'utf8');

// Relative luminance (WCAG) of a computed CSS colour, ignoring alpha.
const lumOf = (page, sel, prop = 'backgroundColor') =>
  ui(page, sel).first().evaluate((el, prop) => {
    const [r, g, b] = getComputedStyle(el)[prop].match(/[\d.]+/g).map(Number);
    const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }, prop);

// The chrome's tone, read from three surfaces: the toolbar shell, a floating panel and the text colour.
async function chrome(page) {
  const [shell, panel, text] = [await lumOf(page, '.tbar-shell'), await lumOf(page, '.panel'), await lumOf(page, '.root', 'color')];
  if (shell < 0.5 && panel < 0.5 && text > 0.5) return 'dark';
  if (shell > 0.5 && panel > 0.5 && text < 0.5) return 'light';
  return `mixed shell=${shell.toFixed(2)} panel=${panel.toFixed(2)} text=${text.toFixed(2)}`;
}

async function open(page, path, html) {
  if (html) await page.route(`**${path}`, (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto(path);
  await ready(page);
}

const page0 = (head, body = '<p>Plain page</p>', attrs = '') =>
  `<!doctype html><html${attrs}><head><meta charset="utf-8"><style>body{margin:0;font:15px sans-serif}${head}</style></head><body>${body}<script src="/hitmark.js" defer></script></body></html>`;

// The fixed pages below don't follow the OS, so each runs under both OS settings: the result must not move.
for (const os of ['light', 'dark']) {
  test.describe(`chrome theme is the inverse of the page (OS ${os})`, () => {
    const ctxPage = async (browser) => {
      const ctx = await browser.newContext({ colorScheme: os });
      return [ctx, await ctx.newPage()];
    };

    test('demo page (follows the OS) → opposite chrome', async ({ browser }) => {
      const [ctx, page] = await ctxPage(browser);
      await open(page, '/demo/');
      expect(await chrome(page)).toBe(os === 'light' ? 'dark' : 'light');
      await ctx.close();
    });

    test('dark fixture page → light chrome', async ({ browser }) => {
      const [ctx, page] = await ctxPage(browser);
      await open(page, '/fixture-dark/', DARK_FIXTURE);
      expect(await chrome(page)).toBe('light');
      await ctx.close();
    });

    test('transparent body over a dark html background is detected as dark', async ({ browser }) => {
      const [ctx, page] = await ctxPage(browser);
      await open(page, '/t-transparent/', page0('html{background:#121212;color:#eee} body{background:transparent}'));
      expect(await chrome(page)).toBe('light');
      await ctx.close();
    });

    test('no painted background: explicit signals decide (class, data-theme, color-scheme)', async ({ browser }) => {
      const [ctx, page] = await ctxPage(browser);
      await open(page, '/t-class/', page0('', '<p>Tailwind-style dark class, background on an inner wrapper</p>', ' class="dark"'));
      expect(await chrome(page)).toBe('light');
      await open(page, '/t-data/', page0('', '<p>data-theme</p>', ' data-theme="dark"'));
      expect(await chrome(page)).toBe('light');
      await open(page, '/t-scheme/', page0(':root{color-scheme:dark}'));
      expect(await chrome(page)).toBe('light'); // dark canvas default
      await open(page, '/t-none/', page0(''));
      expect(await chrome(page)).toBe('dark'); // white canvas default
      await ctx.close();
    });

    test('a painted background outranks a contradicting class', async ({ browser }) => {
      const [ctx, page] = await ctxPage(browser);
      await open(page, '/t-conflict/', page0('body{background:#ffffff}', '<p>white page, stale dark class</p>', ' class="dark"'));
      expect(await chrome(page)).toBe('dark');
      await open(page, '/t-conflict2/', page0('body{background:#101010;color:#eee}', '<p>dark page, stale light class</p>', ' class="light" data-theme="light"'));
      expect(await chrome(page)).toBe('light');
      await ctx.close();
    });
  });
}

// Every animation frame for `ms`, an element's background colour. A theme switch must go
// straight from one value to the other (no transition frames) and only once (no flicker).
const sampleBg = (page, sel, ms) =>
  ui(page, sel).first().evaluate(
    (el, ms) =>
      new Promise((res) => {
        const seen = [];
        const t0 = performance.now();
        const tick = () => {
          const c = getComputedStyle(el).backgroundColor;
          if (seen[seen.length - 1] !== c) seen.push(c);
          performance.now() - t0 < ms ? requestAnimationFrame(tick) : res(seen);
        };
        tick();
      }),
    ms,
  );

test.describe('live re-detection', () => {
  const LIVE = page0('html.dark{background:#111;color:#eee;color-scheme:dark} body{transition:background-color 300ms}', '<p>Theme toggles live</p>');

  test('toggling a dark class on html flips the chrome once, without transition frames', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'light' });
    const page = await ctx.newPage();
    await open(page, '/t-live/', LIVE);
    expect(await chrome(page)).toBe('dark');
    const shell = sampleBg(page, '.tbar-shell', 900);
    const button = sampleBg(page, '.panel-foot .btn.primary', 900); // .btn transitions background-color
    await page.evaluate(() => document.documentElement.classList.add('dark'));
    expect(await shell).toEqual(['rgba(23, 23, 23, 0.72)', 'rgba(255, 255, 255, 0.8)']); // toolbar glass (--bg-bar)
    expect(await button).toEqual(['rgb(237, 237, 237)', 'rgb(23, 23, 23)']);
    expect(await chrome(page)).toBe('light');
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    await expect.poll(() => chrome(page), { timeout: 600 }).toBe('dark');
    await ctx.close();
  });

  test('a body background that transitions over 300ms flips the chrome once', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'light' });
    const page = await ctx.newPage();
    await open(page, '/t-live2/', LIVE);
    const samples = sampleBg(page, '.tbar-shell', 1000);
    await page.evaluate(() => (document.body.style.backgroundColor = '#0d0d0d'));
    expect(await samples).toEqual(['rgba(23, 23, 23, 0.72)', 'rgba(255, 255, 255, 0.8)']); // toolbar glass (--bg-bar)
    await ctx.close();
  });

  test('a page that follows the OS flips with prefers-color-scheme', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'light' });
    const page = await ctx.newPage();
    await open(page, '/demo/');
    expect(await chrome(page)).toBe('dark');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => chrome(page), { timeout: 600 }).toBe('light');
    await page.emulateMedia({ colorScheme: 'light' });
    await expect.poll(() => chrome(page), { timeout: 600 }).toBe('dark');
    await ctx.close();
  });

  test('prefers-color-scheme alone does not flip it when the page background does not change', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'light' });
    const page = await ctx.newPage();
    await open(page, '/fixture-dark/', DARK_FIXTURE);
    expect(await chrome(page)).toBe('light');
    for (const scheme of ['dark', 'light', 'dark']) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.waitForTimeout(600);
      expect(await chrome(page)).toBe('light');
    }
    await ctx.close();
  });

  test('a stylesheet edit (no DOM mutation) is picked up on visibilitychange', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'light' });
    const page = await ctx.newPage();
    await open(page, '/t-vis/', page0('', '<p>CSSOM edit</p>'));
    expect(await chrome(page)).toBe('dark');
    await page.evaluate(() => document.styleSheets[0].insertRule('body { background: #141414 }'));
    await page.waitForTimeout(600);
    expect(await chrome(page)).toBe('dark'); // nothing observable changed yet
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => chrome(page), { timeout: 600 }).toBe('light');
    await ctx.close();
  });
});

test.describe('theme override', () => {
  const themeRadio = (page, name) => ui(page, '.menu [role=radiogroup] [role=radio]').filter({ hasText: name });

  test('Theme: Auto (inverse) · Light · Dark in the Copy menu, persisted, Auto by default', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'light' });
    const page = await ctx.newPage();
    await open(page, '/demo/');
    await ui(page, '.send .more').click();
    await expect(ui(page, '.menu')).toHaveAttribute('data-open', '');
    await expect(themeRadio(page, 'Auto (inverse)')).toHaveAttribute('aria-checked', 'true');
    await themeRadio(page, 'Light').click();
    await expect(themeRadio(page, 'Light')).toHaveAttribute('aria-checked', 'true');
    await expect(ui(page, '.menu')).toHaveAttribute('data-open', ''); // choosing a theme keeps the menu open
    expect(await chrome(page)).toBe('light'); // light chrome on the light page, as asked
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('hitmark:v2:ui'))).theme).toBe('light');

    await page.reload();
    await ready(page);
    expect(await chrome(page)).toBe('light');
    // The page's own theme still drives marks drawn on it: the text-edit outline stays the light-page gray.
    await page.keyboard.press('t');
    const h1 = await page.locator('main > h1').boundingBox();
    await page.mouse.move(h1.x + 10, h1.y + h1.height / 2);
    await expect.poll(() => ui(page, '.ehl').evaluate((el) => getComputedStyle(el).outlineColor)).toBe('rgb(115, 115, 115)');
    await page.keyboard.press('Escape');

    // Keyboard: arrows move the selection inside the radio group.
    await ui(page, '.send .more').click();
    await themeRadio(page, 'Light').focus();
    await page.keyboard.press('ArrowRight');
    await expect(themeRadio(page, 'Dark')).toHaveAttribute('aria-checked', 'true');
    await expect(themeRadio(page, 'Dark')).toBeFocused();
    expect(await chrome(page)).toBe('dark');
    await page.keyboard.press('ArrowRight');
    await expect(themeRadio(page, 'Auto (inverse)')).toHaveAttribute('aria-checked', 'true');
    expect(await chrome(page)).toBe('dark'); // auto on a light page
    await page.reload();
    await ready(page);
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('hitmark:v2:ui'))).theme).toBe('auto');
    await ctx.close();
  });

  test('a fixed override ignores page changes', async ({ browser }) => {
    const ctx = await browser.newContext({ colorScheme: 'light' });
    await ctx.addInitScript(() => localStorage.setItem('hitmark:v2:ui', JSON.stringify({ theme: 'dark' })));
    const page = await ctx.newPage();
    await open(page, '/fixture-dark/', DARK_FIXTURE);
    expect(await chrome(page)).toBe('dark');
    await ctx.close();
  });
});

// WCAG non-text contrast (>= 3:1) of marks drawn on the page, measured against the page's painted
// background, whatever theme the chrome uses (Auto, or an override that matches the page).
test.describe('marks on the page contrast with the page, not the chrome', () => {
  const contrastOf = (page) =>
    page.evaluate(() => {
      const root = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.root');
      const probe = document.createElement('div');
      root.append(probe);
      const rgb = (css) => css.match(/[\d.]+/g).map(Number);
      const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      const L = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
      const bg = rgb(getComputedStyle(document.body).backgroundColor);
      const out = {};
      for (const t of ['--hm-annotation', '--hl-line', '--edit-line', '--hm-annotation-fill', '--page-ring']) {
        probe.style.color = `var(${t})`;
        const [r, g, b, a = 1] = rgb(getComputedStyle(probe).color);
        const fg = [r, g, b].map((v, i) => v * a + bg[i] * (1 - a));
        const [hi, lo] = [L(fg), L(bg)].sort((x, y) => y - x);
        out[t] = Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
      }
      probe.remove();
      return out;
    });

  for (const [name, path, html, pref] of [
    ['light demo, Auto', '/demo/', null, 'auto'],
    ['light demo, override Light', '/demo/', null, 'light'],
    ['dark fixture, Auto', '/fixture-dark/', DARK_FIXTURE, 'auto'],
    ['dark fixture, override Dark', '/fixture-dark/', DARK_FIXTURE, 'dark'],
  ]) {
    test(name, async ({ browser }) => {
      const ctx = await browser.newContext({ colorScheme: 'light' });
      await ctx.addInitScript((theme) => localStorage.setItem('hitmark:v2:ui', JSON.stringify({ theme })), pref);
      const page = await ctx.newPage();
      await open(page, path, html);
      const c = await contrastOf(page);
      for (const [token, ratio] of Object.entries(c)) expect(ratio, `${token} on the page background`).toBeGreaterThanOrEqual(3);
      await ctx.close();
    });
  }
});
