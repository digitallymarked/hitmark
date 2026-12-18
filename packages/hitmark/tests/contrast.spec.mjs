// Chrome text contrast on the RENDERED surfaces: --fg2 / --fg3 against the panel and a hovered row as
// actually composited (surface alpha over the backdrop-filtered page), over white, black and #808080
// pages, in both chrome themes (Auto/inverse plus each override, so dark chrome over white and light
// chrome over black, the worst cases, are always covered). Pixels come from a real screenshot.
//
// Browser: the default headless shell (chromium_headless_shell 1255). Probed against full Chromium
// (channel 'chromium'): identical pixels on these flat pages (dark chrome over white: panel #232323,
// hover #333333; light over black: #efefef / #e2e2e2, matching the design spec's model within 1/255).
// The shell's known backdrop-filter flaw (page TEXT behind the surface drawn partly unblurred) needs
// content behind the surface, which these pages don't have; screenshots use full Chromium for that.
import { test, expect } from '@playwright/test';
import { ui, ready } from './helpers.mjs';

const page0 = (bg) =>
  `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:${bg}}</style></head><body><script src="/hitmark.js" defer></script></body></html>`;

const lum = ([r, g, b]) => {
  const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const rgb = (s) => s.match(/[\d.]+/g).slice(0, 3).map(Number);

// Median colour of a small viewport rect from a real screenshot (decoded in the page).
async function sample(page, { x, y, w = 6, h = 4 }) {
  const png = await page.screenshot({ clip: { x, y, width: w, height: h } });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const px = [];
    for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2]]);
    px.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
    return px[px.length >> 1];
  }, png.toString('base64'));
}

const results = [];
for (const [name, bg] of [['white', '#ffffff'], ['black', '#000000'], ['grey', '#808080']]) {
  for (const pref of ['auto', 'light', 'dark']) {
    test(`--fg2/--fg3 >= 4.5:1 on the rendered menu panel and hover row: ${name} page, chrome ${pref}`, async ({ page }) => {
      await page.route('**/contrast/', (r) => r.fulfill({ contentType: 'text/html', body: page0(bg) }));
      await page.goto('/contrast/');
      await ready(page);
      await page.evaluate((p) => window.__hitmark.instance.setThemePref(p), pref);
      await ui(page, '.more').click();
      await expect(ui(page, '.menu')).toHaveAttribute('data-open', '');
      // Hover the first row, then make the menu's text and icons transparent (layout kept) so only fills are sampled.
      const row = ui(page, '.menu .mi').first();
      await expect(row).toBeVisible(); // items render after the companion check
      await page.waitForTimeout(300); // let the menu's entry scale settle before measuring
      const rb = await row.boundingBox();
      await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
      await page.evaluate(() => {
        const s = document.createElement('style');
        s.textContent = '.menu, .menu * { color: transparent !important; text-shadow: none !important; } .menu svg, .menu kbd, .menu .tag { visibility: hidden !important; }';
        document.querySelector('hitmark-overlay').shadowRoot.append(s);
      });
      await page.waitForTimeout(400); // entry + hover fill transitions settle
      const tok = await ui(page, '.menu').evaluate((m) => {
        const cs = getComputedStyle(m);
        return { fg2: cs.getPropertyValue('--fg2').trim(), fg3: cs.getPropertyValue('--fg3').trim(), chrome: m.closest('.root').dataset.chrome };
      });
      const toRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      const mb = await ui(page, '.menu').boundingBox();
      const panel = await sample(page, { x: mb.x + mb.width - 30, y: mb.y + 4 }); // right of the label, clear of the rim and corner
      const hover = await sample(page, { x: rb.x + rb.width / 2 - 3, y: rb.y + rb.height / 2 - 2 });
      for (const [fg, hex] of [['fg2', tok.fg2], ['fg3', tok.fg3]]) {
        for (const [surf, px] of [['panel', panel], ['hover row', hover]]) {
          const r = ratio(toRgb(hex), px);
          results.push(`${name} page · ${tok.chrome} chrome (${pref}) · --${fg} ${hex} on ${surf} rgb(${px.join(',')}) = ${r.toFixed(2)}:1`);
          console.log(results[results.length - 1]);
          expect(r, `${name}/${pref}: --${fg} on ${surf}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }
}

test('the tone-filter fallback is in the stylesheet: near-opaque surfaces when brightness() is unsupported', async ({ page }) => {
  await page.goto('/demo/');
  await ready(page);
  const rules = await page.evaluate(() => {
    const root = document.querySelector('hitmark-overlay').shadowRoot;
    const sheets = [...root.styleSheets, ...(root.adoptedStyleSheets || [])];
    const out = [];
    for (const sh of sheets) for (const r of sh.cssRules) if (r instanceof CSSSupportsRule) out.push({ cond: r.conditionText, text: r.cssText });
    return out;
  });
  const fb = rules.find((r) => /not\s*\(\(backdrop-filter: brightness\(0\.4\)\) or \(-webkit-backdrop-filter: brightness\(0\.4\)\)\)/.test(r.cond));
  expect(fb, JSON.stringify(rules.map((r) => r.cond))).toBeTruthy();
  expect(fb.text).toContain('rgba(255, 255, 255, 0.96)');
  expect(fb.text).toContain('rgba(24, 24, 24, 0.94)');
  // This Chromium supports the tone filter, so the fallback is inactive and the glass alphas apply.
  expect(await page.evaluate(() => CSS.supports('backdrop-filter', 'brightness(0.4)'))).toBe(true);
});

for (const bg of ['#fff', '#111']) {
  test(`pin fills and copied ring contrast against white and the ${bg} page`, async ({ page }) => {
    await page.route('**/contrast/', (r) => r.fulfill({ contentType: 'text/html', body: page0(bg) }));
    await page.goto('/contrast/');
    await ready(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.evaluate(() => {
      const i = window.__hitmark.instance;
      i.batch.round = 2;
      for (const [j, state] of [{}, { copiedAt: 1 }, { changed: 1 }, { restoredFrom: { round: 1 } }].entries()) {
        i.batch.annotations.push({ ...i.draft('point', { x: 100 + j * 100, y: 200 }), draft: false, number: j + 1, ...state });
      }
      i.schedule();
    });
    const pins = ui(page, '.pin');
    await expect(pins).toHaveCount(4);
    const colors = await pins.evaluateAll((els) => els.map((el) => {
      const s = getComputedStyle(el);
      return { fg: s.color, fill: s.backgroundColor, shadow: s.boxShadow };
    }));
    const white = [255, 255, 255];
    const pageColor = rgb(await page.locator('body').evaluate((el) => getComputedStyle(el).backgroundColor));
    for (const [j, { fg, fill, shadow }] of colors.entries()) {
      const ink = rgb(j === 1 ? fg : fill);
      if (j === 1) expect(shadow).toContain(`${fg} 0px 0px 0px 2px inset`);
      expect(shadow).toContain('rgb(255, 255, 255) 0px 0px 0px 2px');
      expect(ratio(rgb(fg), rgb(fill))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(ink, white)).toBeGreaterThanOrEqual(4.5);
      expect(ratio(ink, pageColor)).toBeGreaterThanOrEqual(3);
    }
  });
}
