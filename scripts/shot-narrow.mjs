// Screenshots of the compact toolbar at 375px (light and dark chrome): open, More menu, collapsed.
// Needs a companion serving /demo/ (default http://127.0.0.1:4999). Usage: node scripts/shot-narrow.mjs [baseURL]
import { chromium } from '@playwright/test';
const base = process.argv[2] || 'http://127.0.0.1:4999';
const b = await chromium.launch({ channel: 'chromium' });
const out = [];
for (const theme of ['light', 'dark']) {
  const ctx = await b.newContext({ viewport: { width: 375, height: 740 }, deviceScaleFactor: 2, hasTouch: true });
  const p = await ctx.newPage();
  await p.addInitScript((t) => localStorage.setItem('hitmark:v2:ui', JSON.stringify({ corner: 'br', collapsed: false, target: 'chat', theme: t })), theme);
  await p.goto(`${base}/demo/`);
  await p.waitForFunction(() => window.__hitmark?.instance);
  await p.evaluate(() => window.__hitmark.ready);
  await p.waitForTimeout(500);
  const f = (n) => `screenshots/narrow-375-${theme}-${n}.png`;
  await p.screenshot({ path: f('toolbar') }), out.push(f('toolbar'));
  const m = await p.locator('hitmark-overlay .tb-more').boundingBox();
  await p.mouse.click(m.x + m.width / 2, m.y + m.height / 2);
  await p.waitForTimeout(500);
  await p.screenshot({ path: f('more') }), out.push(f('more'));
  await p.keyboard.press('Escape');
  await p.keyboard.press('Alt+KeyD');
  await p.waitForTimeout(500);
  await p.screenshot({ path: f('collapsed') }), out.push(f('collapsed'));
  await ctx.close();
}
await b.close();
console.log(out.join('\n'));
