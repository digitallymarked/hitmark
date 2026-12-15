// Renders the guest review screenshots used on the home page (headless).
//   npm run web:build && node apps/web/scripts/shot-review.mjs /abs/out/dir
// Writes review-<light|dark>.png; convert for the site with
//   cwebp -q 82 review-light.png -o apps/web/public/media/review-light.webp   (same for dark)
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { serveDist } from './serve-dist.mjs';

const out = process.argv[2];
if (!out) throw new Error('Pass an output directory.');
await mkdir(out, { recursive: true });
const server = await serveDist();
const browser = await chromium.launch({ headless: true });

for (const scheme of ['light', 'dark']) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(`${server.base}/review`, { waitUntil: 'networkidle' });
  await page.locator('#mock').scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollBy(0, -40));
  await page.getByRole('button', { name: 'Add feedback' }).click();
  const identity = page.getByRole('dialog', { name: "Who's reviewing?" });
  await identity.getByLabel('Name').fill('Sam');
  await identity.getByRole('radio', { name: 'Teal' }).check();
  await identity.getByRole('button', { name: 'Continue' }).click();
  await page.keyboard.press('c');
  const box = await page.locator('#plan .mock-price strong').boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.locator('hitmark-overlay .pop[data-open] textarea').fill('Show the yearly price next to the monthly one.');
  await page.locator('hitmark-overlay .pop textarea').press('ControlOrMeta+Enter');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Share feedback' }).click();
  await page.getByRole('button', { name: 'Download feedback' }).waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(out, `review-${scheme}.png`) });
  await context.close();
}
await browser.close();
server.close();
console.log('wrote', join(out, 'review-light.png'), join(out, 'review-dark.png'));
