// Headless smoke test for the built site (apps/web/dist). No windows open.
//   npm run web:test            (from the repo root: builds the SDK + site, then runs this)
//   SHOTS_DIR=/abs/dir node scripts/smoke.mjs   (also writes full-page screenshots there)
//
// Checks: every route answers 200 with its title; no console errors or page errors; no
// horizontal overflow at 1440/375/320 in light and dark; the live hitmark overlay mounts;
// a pin can be placed and shows up in getMarkdown(); "Ship a change" flags it; hostile CSS
// leaves the toolbar untouched; guest review mounts on /review.
import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from '@playwright/test';
import { parseHitmark } from '../../../packages/hitmark/src/review-packet.js';
import { serveDist } from './serve-dist.mjs';

const SHOTS = process.env.SHOTS_DIR;
const server = await serveDist();
const BASE = server.base;

let failures = 0;
const check = (ok, label, detail = '') => {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` · ${detail}` : ''}`);
};

const browser = await chromium.launch({ headless: true });
if (SHOTS) await mkdir(SHOTS, { recursive: true });

async function open(path, { width = 1440, height = 900, scheme = 'light' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));
  const response = await page.goto(BASE + path, { waitUntil: 'networkidle' });
  return { context, page, errors, response };
}

const overlay = (page, sel) => page.locator(`hitmark-overlay ${sel}`);
async function overlayReady(page) {
  await page.waitForFunction(() => document.querySelector('hitmark-overlay')?.shadowRoot?.querySelector('[role="toolbar"]'), null, { timeout: 15_000 });
}
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function checkHeader(page, width, label) {
  const nav = page.getByRole('navigation', { name: 'Primary' });
  const github = nav.getByRole('link', { name: 'GitHub', exact: true });
  const visible = await github.count() === 1 && await github.isVisible();
  check(visible && (await github.innerText()).trim() === 'GitHub' &&
    await github.getAttribute('href') === 'https://github.com/digitallymarked/hitmark' &&
    [null, '', '_self'].includes(await github.getAttribute('target')),
    `${label}: visible GitHub link to the repository in the same tab`);

  if (width > 640) return;
  const items = [
    page.getByRole('link', { name: 'hitmark home', exact: true }),
    nav.getByRole('link', { name: 'Agent', exact: true }),
    github,
    page.getByRole('group', { name: 'Theme', exact: true }),
  ];
  const boxes = await Promise.all(items.map(async (item) => await item.isVisible() ? item.boundingBox() : null));
  const fits = boxes.every((box, i) => box && box.x >= 0 && box.x + box.width <= width &&
    boxes.slice(0, i).every((other) =>
      box.x >= other.x + other.width || other.x >= box.x + box.width ||
      box.y >= other.y + other.height || other.y >= box.y + box.height));
  check(fits, `${label}: brand, Agent, GitHub and theme fit without overlap`, fits ? '' : JSON.stringify(boxes));
}

// 1. Routes and titles.
for (const [path, title] of [['/', 'hitmark: point at your UI'], ['/agent', 'hitmark: agent guide'], ['/review', 'hitmark: guest review demo']]) {
  const { context, page, response } = await open(path);
  const t = await page.title();
  check(response.status() === 200 && t.startsWith(title), `GET ${path}`, `${response.status()} "${t}"`);
  await context.close();
}
{
  const r = await fetch(`${BASE}/llms.txt`);
  const body = await r.text();
  check(r.status === 200 && body.startsWith('# hitmark'), 'GET /llms.txt', `${r.status} ${body.length} bytes`);
}

// 2. Layout, console and the live overlay at each width and scheme.
for (const scheme of ['light', 'dark']) {
  for (const width of [1440, 375, 320]) {
    for (const path of ['/', '/agent', '/review']) {
      const { context, page, errors } = await open(path, { width, height: width > 800 ? 900 : 812, scheme });
      if (path === '/review') await page.waitForFunction(() => document.querySelector('hitmark-review')?.shadowRoot, null, { timeout: 15_000 });
      else await overlayReady(page);
      await checkHeader(page, width, `${path} ${width}px ${scheme}`);
      const over = await overflow(page);
      check(over <= 0, `${path} ${width}px ${scheme}: no horizontal overflow`, `${over}px`);
      check(errors.length === 0, `${path} ${width}px ${scheme}: no console errors`, errors.join(' | '));
      if (SHOTS && path === '/' && width !== 320) {
        // Lazy images only load near the viewport: walk the page first, then shoot from the top.
        await page.evaluate(async () => {
          for (let y = 0; y < document.documentElement.scrollHeight; y += innerHeight / 2) {
            scrollTo(0, y);
            await new Promise((r) => setTimeout(r, 60));
          }
          await Promise.all([...document.images].filter((i) => i.checkVisibility()).map((i) => i.decode().catch(() => {})));
          scrollTo(0, 0);
        });
        const file = join(SHOTS, `home-${width}-${scheme}.png`);
        await page.screenshot({ path: file, fullPage: true });
        console.log(`     screenshot ${file}`);
      }
      if (SHOTS && path !== '/' && width === 375 && scheme === 'light') {
        const file = join(SHOTS, `${path.slice(1)}-${width}-${scheme}.png`);
        await page.screenshot({ path: file, fullPage: true });
        console.log(`     screenshot ${file}`);
      }
      await context.close();
    }
  }
}

// 3. Dogfooding: place a pin on the fake product, read it back, ship a change.
{
  const { context, page, errors } = await open('/#try');
  await overlayReady(page);
  const target = page.locator('#plan h3');
  await target.scrollIntoViewIfNeeded();
  await page.keyboard.press('c');
  const box = await target.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await overlay(page, '.pop[data-open] textarea').fill('Say the billing period up front.');
  await overlay(page, '.pop textarea').press('ControlOrMeta+Enter');
  await page.waitForFunction(() => document.querySelector('hitmark-overlay').shadowRoot.querySelectorAll('.pin').length === 1, null, { timeout: 5000 });
  check(true, 'pin placed on the fake product (1 .pin in the overlay)');
  await page.keyboard.press('Escape');

  await page.locator('[data-preview]').click();
  const md = await page.locator('[data-preview-code]').textContent();
  check(md.includes('Say the billing period up front.') && md.includes('Team plan'), 'getMarkdown() shows the note and its target', md.split('\n').find((l) => l.startsWith('## ')) ?? '');

  await page.locator('[data-ship]').click();
  let flagged = false;
  try {
    await page.waitForFunction(() => document.querySelector('hitmark-overlay').shadowRoot.querySelectorAll('.pin[data-changed]').length === 1, null, { timeout: 5000 });
    flagged = true;
  } catch {}
  check(flagged, 'Ship a change flags the pin as changed');

  // Hostile CSS: the toolbar must not move or restyle.
  const bar = overlay(page, '[role="toolbar"]');
  const before = await bar.evaluate((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return JSON.stringify([r.x, r.y, r.width, r.height, s.fontFamily, s.backgroundColor]); });
  await page.locator('[data-hostile]').click();
  await page.waitForTimeout(300);
  const visible = await page.evaluate(() => getComputedStyle(document.querySelector('hitmark-overlay')).display !== 'none');
  const after = await bar.evaluate((el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return JSON.stringify([r.x, r.y, r.width, r.height, s.fontFamily, s.backgroundColor]); });
  check(before === after && visible, 'hostile page CSS leaves the toolbar unchanged', after);
  await page.locator('[data-hostile]').click();

  // Theme flip: the chrome inverts with the page.
  const chrome = () => overlay(page, '[data-chrome]').first().getAttribute('data-chrome');
  const first = await chrome();
  await page.locator('[data-flip-theme]').click();
  await page.waitForTimeout(900);
  const second = await chrome();
  check(first === 'dark' && second === 'light', 'flipping the site theme flips the toolbar chrome', `${first} -> ${second}`);
  check(errors.length === 0, 'interaction run: no console errors', errors.join(' | '));
  await context.close();
}

// 4. Guest review: a reviewer's .hitmark file opens in the owner inbox on the same page.
{
  const { context, page, errors } = await open('/review?source=smoke#old');
  await page.getByRole('button', { name: 'Add feedback' }).click();
  const identity = page.getByRole('dialog', { name: "Who's reviewing?" });
  await identity.getByLabel('Name').fill('Sam');
  await identity.getByRole('radio', { name: 'Teal' }).check();
  await identity.getByRole('button', { name: 'Continue' }).click();
  await page.evaluate(() => {
    navigator.clipboard.writeText = async (text) => {
      const url = new URL(text);
      window.validHandoff = url.origin === location.origin && url.pathname === '/review' &&
        !url.search && /^#i=[A-Za-z0-9_-]+$/.test(url.hash);
    };
  });
  await page.getByRole('button', { name: 'Continue on phone' }).click();
  const phone = page.getByRole('dialog', { name: 'Continue on phone' });
  await phone.getByRole('button', { name: 'Copy link instead' }).click();
  check(await page.evaluate(() => window.validHandoff),
    'guest review: copied phone link keeps /review with only the typed identity fragment');
  await phone.getByRole('button', { name: 'Cancel' }).click();

  const price = page.locator('#plan .mock-price strong');
  await price.scrollIntoViewIfNeeded();
  await page.keyboard.press('c');
  const box = await price.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await overlay(page, '.pop[data-open] textarea').fill('Show the yearly price too.');
  await overlay(page, '.pop textarea').press('ControlOrMeta+Enter');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Share feedback' }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download feedback' }).click();
  const download = await pending;
  const buffer = await readFile(await download.path());
  const { packet } = await parseHitmark(buffer);
  check(download.suggestedFilename().endsWith('.hitmark') && buffer.readUInt32LE(0) === 0x04034b50 &&
    packet.version === 2 && packet.reviewer.name === 'Sam' && packet.reviewer.color === 'teal',
    'guest review: v2 ZIP preserves the reviewer name and colour');
  check(packet.notes?.length === 1 && packet.notes[0].route === '/review', 'guest review: Download feedback writes a .hitmark packet', `${packet.notes?.length} note on ${packet.notes?.[0]?.route}`);

  await page.goto(`${BASE}/review?as=owner`, { waitUntil: 'networkidle' });
  await page.locator('#plan .mock-price strong').scrollIntoViewIfNeeded();
  await page.getByRole('button', { name: 'More options' }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open feedback file…' }).click();
  await (await chooser).setFiles({ name: download.suggestedFilename(), mimeType: 'application/zip', buffer });
  let shown = false;
  try {
    await page.getByRole('button', { name: 'Note 1 of 1 by Sam: Show the yearly price too.' }).click({ timeout: 5000 });
    await page.getByText('Show the yearly price too.', { exact: true }).waitFor({ timeout: 5000 });
    shown = true;
  } catch {}
  check(shown, 'guest review: the owner imports the file and opens the note from its pin');
  check(errors.length === 0, 'guest review run: no console errors', errors.join(' | '));
  await context.close();
}

await browser.close();
server.close();
console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
