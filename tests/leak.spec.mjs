// Style isolation, both directions:
//  - host -> overlay: a page with hostile global CSS must not change how hitmark renders.
//  - overlay -> host: injecting and using hitmark must not change any host element's computed style.
import { test, expect } from '@playwright/test';
import { readFileSync, mkdirSync } from 'node:fs';
import { ui, ready } from './helpers.mjs';

const DIST = new URL('../dist/hitmark.js', import.meta.url).pathname;
const SHOTS = process.env.HITMARK_SCREENSHOTS_DIR ? `${process.env.HITMARK_SCREENSHOTS_DIR}/` : new URL('../screenshots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const log = (...a) => console.log('   ', ...a);

const PROPS = ['display', 'position', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'color', 'background-color', 'margin-top', 'margin-left', 'padding-top', 'padding-left', 'border-top-width', 'width', 'height', 'box-sizing', 'transition-property', 'z-index', 'opacity', 'cursor'];

async function snapshot(page, limit = 600, props = PROPS) {
  return page.evaluate(
    ({ props, limit }) => {
      const els = [...document.querySelectorAll('html, body, body *')].filter((e) => e.localName !== 'hitmark-overlay' && !e.closest('hitmark-overlay') && e.localName !== 'script').slice(0, limit);
      return {
        count: els.length,
        attrs: els.map((e) => `${e.getAttribute('style') || ''}§${e.getAttribute('class') || ''}`),
        styles: els.map((e) => {
          const cs = getComputedStyle(e);
          return `${e.localName}|` + props.map((p) => cs.getPropertyValue(p)).join('|');
        }),
        sheets: document.styleSheets.length,
        head: document.head ? [...document.head.children].filter((c) => c.localName !== 'script').length : 0,
        htmlAttrs: [...document.documentElement.attributes].map((a) => `${a.name}=${a.value}`).join(' '),
        bodyAttrs: document.body ? [...document.body.attributes].map((a) => `${a.name}=${a.value}`).join(' ') : '',
        scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
      };
    },
    { props, limit },
  );
}

// `volatile`: indices that changed between two overlay-free snapshots (live animations); ignored.
function diff(a, b, volatile = new Set()) {
  const out = [];
  for (let i = 0; i < Math.max(a.styles.length, b.styles.length); i++) if (!volatile.has(i) && a.attrs[i] === b.attrs[i] && a.styles[i] !== b.styles[i]) out.push(`#${i}\n  before ${a.styles[i]}\n  after  ${b.styles[i]}`);
  for (const k of ['count', 'sheets', 'head', 'htmlAttrs', 'bodyAttrs']) if (a[k] !== b[k]) out.push(`${k}: ${a[k]} -> ${b[k]}`);
  if (a.scroll.join() !== b.scroll.join()) out.push(`scroll size: ${a.scroll} -> ${b.scroll}`);
  return out;
}

// Exercise the UI so every overlay surface is mounted and styled while we measure.
async function exercise(page) {
  await page.keyboard.press('c');
  await page.mouse.move(400, 300);
  await page.mouse.click(400, 300);
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  await ui(page, '.pop textarea').fill('Leak check note');
  await ui(page, '.pop textarea').press('ControlOrMeta+Enter');
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await expect(ui(page, '.panel[aria-label=Annotations]')).toHaveAttribute('data-open', '');
}

test('demo page: no host style changes after injecting and using the overlay', async ({ page }) => {
  await page.route('**/hitmark.js', (r) => r.abort());
  await page.goto('/demo/');
  const before = await snapshot(page);
  await page.unroute('**/hitmark.js');
  await page.addScriptTag({ path: DIST });
  await ready(page);
  await exercise(page);
  const after = await snapshot(page);
  const d = diff(before, after);
  log(`compared ${before.count} elements × ${PROPS.length} properties; differences: ${d.length}`);
  expect(d, d.join('\n')).toEqual([]);
});

test('hostile CSS page: overlay renders identically, page unchanged', async ({ page, browser }) => {
  // Reference geometry from the clean demo page.
  const ref = await browser.newPage();
  await ref.goto('/demo/');
  await ready(ref);
  const measure = (p) =>
    p.evaluate(() => {
      const root = document.querySelector('hitmark-overlay').shadowRoot;
      const tb = root.querySelector('.toolbar').getBoundingClientRect();
      const cs = getComputedStyle(root.querySelector('.toolbar'));
      const btn = getComputedStyle(root.querySelector('.tb'));
      const host = getComputedStyle(document.querySelector('hitmark-overlay'));
      return { w: Math.round(tb.width), h: Math.round(tb.height), font: cs.fontFamily, size: cs.fontSize, ls: cs.letterSpacing, btnBg: btn.backgroundColor, btnPad: btn.padding, btnBorder: btn.borderTopWidth, hostDisplay: host.display, hostOpacity: host.opacity, hostTransform: host.transform, hostFilter: host.filter };
    });
  const expected = await measure(ref);
  await ref.close();

  await page.route('**/hitmark.js', (r) => r.abort());
  await page.goto('/demo/stress.html');
  const before = await snapshot(page);
  await page.unroute('**/hitmark.js');
  await page.addScriptTag({ path: DIST });
  await ready(page);
  const got = await measure(page);
  log('clean :', JSON.stringify(expected));
  log('hostile:', JSON.stringify(got));
  expect(got).toEqual(expected);
  await exercise(page);
  await page.waitForTimeout(400); // let the open transition finish before capturing
  await page.screenshot({ path: `${SHOTS}stress-hostile-css.png` });
  const after = await snapshot(page);
  const d = diff(before, after);
  log(`hostile page: compared ${before.count} elements; differences: ${d.length}`);
  expect(d, d.join('\n')).toEqual([]);
});

test('real-world page (tailwindcss.com, live): no leakage either way', async ({ browser }) => {
  const context = await browser.newContext({ bypassCSP: true, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  try {
    await page.goto('https://tailwindcss.com/', { waitUntil: 'load', timeout: 30_000 });
  } catch (e) {
    test.skip(true, `network unavailable: ${e.message.split('\n')[0]}`);
  }
  await page.waitForTimeout(1500); // let hydration and fonts settle
  // A live third-party page re-lays itself out (carousels, lazy content), so width/height are
  // excluded here; they are still compared on the two local pages above. Everything a leaking
  // stylesheet could change (fonts, colours, spacing, display, box-sizing...) is still compared.
  const LIVE_PROPS = PROPS.filter((p) => p !== 'width' && p !== 'height');
  const before = await snapshot(page, 1500, LIVE_PROPS);
  await page.waitForTimeout(700);
  const before2 = await snapshot(page, 1500, LIVE_PROPS);
  const volatile = new Set(before.styles.map((s, i) => (s !== before2.styles[i] ? i : -1)).filter((i) => i >= 0));
  log(`tailwindcss.com: ${volatile.size} elements animate on their own (excluded)`);
  await page.addScriptTag({ content: readFileSync(DIST, 'utf8') });
  await ready(page);
  await exercise(page);
  await page.waitForTimeout(300);
  const after = await snapshot(page, 1500, LIVE_PROPS);
  // The page's own scripts animate (typewriter spans, carousels) by rewriting style/class attributes.
  // A leak from our stylesheet would change computed style WITHOUT touching attributes, so only those count.
  const scripted = before2.attrs.filter((a, i) => a !== after.attrs[i]).length;
  log(`tailwindcss.com: ${scripted} elements had style/class rewritten by the page's own scripts (excluded)`);
  const d = diff(before2, after, volatile);
  log(`tailwindcss.com: compared ${before.count} elements × ${LIVE_PROPS.length} properties; differences: ${d.length}`);
  if (d.length) log(d.slice(0, 10).join('\n'));
  const fontInside = await page.evaluate(() => getComputedStyle(document.querySelector('hitmark-overlay').shadowRoot.querySelector('.toolbar')).fontFamily);
  log('overlay font inside shadow:', fontInside);
  expect(fontInside).toContain('Geist');
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}realworld-tailwindcss.png` });
  expect(d, d.join('\n')).toEqual([]);
  await context.close();
});
