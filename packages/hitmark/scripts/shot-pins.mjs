// Pin placement screenshots on the frozen demo (light page) and the dark fixture.
//
//   node scripts/shot-pins.mjs [suffix]   (needs dist/ built; own companion on 4996, throwaway home)
//
// Output: screenshots/pins-<light|dark>-page[-popover]<suffix>.png. Points on button labels and text
// lines, a crowded cluster, a point at the viewport edge, an element pin and an area.
import { seedElementNote } from '../tests/helpers.mjs';
import { chromium } from '@playwright/test';
import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFixtureCompanion } from './fixture-companion.mjs';

const suffix = process.argv[2] ? `-${process.argv[2]}` : '';
const FIX = await startFixtureCompanion(4996, { HITMARK_HOME: mkdtempSync(join(tmpdir(), 'hm-pins-')) });
process.on('exit', () => FIX.stop());
const DARK = readFileSync(new URL('../tests/fixtures/dark/index.html', import.meta.url), 'utf8');
const browser = await chromium.launch({ channel: 'chromium' }); // full Chromium: correct backdrop-filter
const ui = (page, sel) => page.locator(`hitmark-overlay ${sel}`);

async function note(page, x, y, text) {
  await page.mouse.click(x, y);
  await ui(page, '.pop[data-open]').waitFor();
  await ui(page, '.pop textarea').fill(text);
  await ui(page, '.pop textarea').press('ControlOrMeta+Enter');
  await page.waitForTimeout(80);
}
// A point on the element's own text (first line), `fx` of the way along it.
const at = (page, sel, fx = 0.3) =>
  page.locator(sel).first().evaluate((el, fx) => {
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let n = tw.nextNode();
    while (n && !n.data.trim()) n = tw.nextNode();
    const range = document.createRange();
    range.selectNodeContents(n);
    const r = range.getClientRects()[0];
    return [Math.round(r.left + r.width * fx), Math.round(r.top + r.height / 2)];
  }, fx);

for (const [tone, path] of [['light', '/demo/'], ['dark', '/fixture-dark/']]) {
  const context = await browser.newContext({ colorScheme: 'light', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
  const page = await context.newPage();
  if (tone === 'dark') await page.route(`**${path}`, (r) => r.fulfill({ contentType: 'text/html', body: DARK }));
  await page.goto(FIX.origin + path);
  await page.waitForFunction(() => window.__hitmark && window.__hitmark.instance);
  await page.evaluate(() => window.__hitmark.ready);
  await page.keyboard.press('c');
  if (tone === 'light') {
    await note(page, ...(await at(page, '[data-testid=upgrade]', 0.3)), 'Make this the obvious primary action.');
    await note(page, ...(await at(page, '.lede', 0.25)), 'Tighter copy.');
    await note(page, ...(await at(page, '.features li:nth-child(2)', 0.5)), 'Seats: say 10 included.');
    const [cx, cy] = await at(page, 'button:has-text("Compare plans")', 0.5);
    for (const [dx, dy, t] of [[0, 0, 'Cluster A'], [6, 2, 'Cluster B'], [-5, 4, 'Cluster C'], [3, -4, 'Cluster D']]) await note(page, cx + dx, cy + dy, t);
    await note(page, 1272, 30, 'Edge: avatar.');
    // An area over the stats row, then an element pin on the 'Current' badge.
    const st = await page.locator('.stats').boundingBox();
    await page.mouse.move(st.x - 6, st.y - 6);
    await page.mouse.down();
    await page.mouse.move(st.x + st.width / 2, st.y + st.height / 2, { steps: 4 });
    await page.mouse.move(st.x + st.width + 6, st.y + st.height + 6, { steps: 4 });
    await page.mouse.up();
    await ui(page, '.pop[data-open]').waitFor();
    await ui(page, '.pop textarea').fill('Stats row.');
    await ui(page, '.pop textarea').press('ControlOrMeta+Enter');
    await page.waitForTimeout(1200); // area auto-capture hides the chrome
    await seedElementNote(page, ['.badge'], 'Element: badge.');
  } else {
    await note(page, ...(await at(page, '[data-testid=promote]', 0.3)), 'Promote needs a confirm step.');
    await note(page, ...(await at(page, '.lede', 0.3)), 'Say which five.');
    await note(page, ...(await at(page, 'h1', 0.5)), 'Bigger.');
    const [cx, cy] = await at(page, '[data-testid=promote]', 0.7);
    for (const [dx, dy, t] of [[0, 0, 'Cluster A'], [6, 2, 'Cluster B'], [-5, 4, 'Cluster C']]) await note(page, cx + dx, cy + dy, t);
    await note(page, 1272, 300, 'Edge: right edge.');
  }
  await page.keyboard.press('Escape');
  await page.mouse.move(640, 790);
  await page.waitForTimeout(450);
  await page.screenshot({ path: `screenshots/pins-${tone}-page${suffix}.png` });
  const p = await ui(page, '.pin').first().boundingBox();
  await page.mouse.click(p.x + p.width / 2, p.y + p.height / 2);
  await page.mouse.move(640, 790);
  await page.waitForTimeout(450);
  await page.screenshot({ path: `screenshots/pins-${tone}-page-popover${suffix}.png` });
  console.log(`pins-${tone}-page${suffix}.png, pins-${tone}-page-popover${suffix}.png`);
  await context.close();
}
await browser.close();
FIX.stop();
process.exit(0);
