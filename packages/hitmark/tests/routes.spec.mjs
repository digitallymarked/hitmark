// Multiple routes: one round per origin, notes keep their route, SPA navigation swaps the pins,
// the list groups by route, Copy groups by route (or copies this route only), and old per-route
// drafts/history are merged once.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ui, ready, writeNote, save, center, clipboard } from './helpers.mjs';

const ORIGIN = 'http://127.0.0.1:4997';
const SPA = readFileSync(new URL('./fixtures/spa/index.html', import.meta.url), 'utf8');
const MPA = (n) => readFileSync(new URL(`./fixtures/mpa/${n}`, import.meta.url), 'utf8');

async function setup(browser) {
  const context = await browser.newContext({ colorScheme: 'light' });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  await context.route((u) => new URL(u).pathname.startsWith('/spa/'), (r) => r.fulfill({ contentType: 'text/html', body: SPA }));
  await context.route((u) => new URL(u).pathname.startsWith('/mpa/'), (r) => r.fulfill({ contentType: 'text/html', body: MPA(new URL(r.request().url()).pathname.split('/').pop()) }));
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { context, page, errors };
}

const routes = (page) => page.evaluate(() => window.__hitmark.batch().annotations.map((a) => a.route));
const pinNums = (page) => ui(page, '.pin').evaluateAll((ps) => ps.filter((p) => !p.hasAttribute('data-hidden')).map((p) => p.firstChild.textContent));

async function pointNote(page, sel, text) {
  await expect(page.locator(sel)).toBeVisible();
  const c = await center(page, sel);
  await page.keyboard.press('c');
  await page.mouse.click(c.x, c.y);
  await writeNote(page, text);
  await save(page);
  await page.keyboard.press('Escape');
}

// Click an in-app link (pushState) and wait for the app to render the view.
async function spaGo(page, linkId, sel) {
  await page.locator(`#${linkId}`).click();
  await expect(page.locator(sel)).toBeVisible();
}

test('SPA: pins swap on pushState / popstate navigation and notes are saved to their route', async ({ browser }) => {
  const { context, page, errors } = await setup(browser);
  await page.goto('/spa/');
  await ready(page);
  await pointNote(page, '#cta', 'Home CTA');
  await spaGo(page, 'nav-pricing', '#buy');
  await expect.poll(() => pinNums(page)).toEqual([]);
  await pointNote(page, '#buy', 'Pricing button');
  await expect.poll(() => pinNums(page)).toEqual(['2']); // global numbering
  await spaGo(page, 'nav-about', '#join');
  await pointNote(page, '#join', 'About button');
  expect(await routes(page)).toEqual(['/spa/', '/spa/pricing', '/spa/about?tab=team']);

  await page.goBack(); // popstate
  await expect(page.locator('#buy')).toBeVisible();
  await expect.poll(() => pinNums(page)).toEqual(['2']);
  await page.goBack();
  await expect(page.locator('#cta')).toBeVisible();
  await expect.poll(() => pinNums(page)).toEqual(['1']);
  // The note on the other routes is never flagged while we're elsewhere (its target isn't here).
  expect(await page.evaluate(() => window.__hitmark.batch().annotations.map((a) => !!a.detached || !!a.changed))).toEqual([false, false, false]);

  // The host router keeps working: its own state objects and popstate handler are intact.
  expect(await page.evaluate(() => history.state)).toEqual({ app: 'boot' });
  expect(await page.evaluate(() => window.__appPops)).toBe(2);

  // Collapsed: the count covers the whole site; the tooltip splits it.
  await page.keyboard.press('Alt+KeyD');
  await expect(ui(page, '.tbar-ind .badge')).toHaveText('3');
  await expect(ui(page, '.dot')).toHaveAttribute('data-tip', '1 here · 2 on other routes · drag to move');

  // One round per site: a reload on another route shows the same round.
  await page.goto('/spa/pricing');
  await ready(page);
  await page.keyboard.press('Alt+KeyD');
  await expect.poll(() => pinNums(page)).toEqual(['2']);
  expect(await routes(page)).toHaveLength(3);
  expect(errors).toEqual([]);
  await context.close();
});

test('SPA: a route change closes the popover and waits for the new DOM before placing pins', async ({ browser }) => {
  const { context, page } = await setup(browser);
  await page.goto('/spa/pricing');
  await ready(page);
  await pointNote(page, '#buy', 'Pricing button');
  await ui(page, '.pin').first().click();
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  // Programmatic navigation (no click on the page, so nothing else closes the popover).
  await page.evaluate(() => (history.pushState({ app: '/spa/' }, '', '/spa/'), dispatchEvent(new PopStateEvent('popstate'))));
  await expect(page.locator('#cta')).toBeVisible();
  await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');
  await spaGo(page, 'nav-pricing', '#buy');
  // The pin sits on the re-rendered button (anchor resolved after the async render), not at a stale spot.
  await expect.poll(async () => {
    const b = await page.locator('#buy').boundingBox();
    // The tip dot (the pin's ::after) sits on the recorded point, the button's centre.
    const tip = await ui(page, '.pin').first().evaluate((p) => {
      const r = p.getBoundingClientRect();
      const a = getComputedStyle(p, '::after');
      return { x: r.left + parseFloat(a.left) + 3, y: r.top + parseFloat(a.top) + 3 };
    });
    return Math.abs(tip.x - (b.x + b.width / 2)) < 3 && Math.abs(tip.y - (b.y + b.height / 2)) < 3;
  }).toBe(true);
  await context.close();
});

test('Copy: all routes grouped under ## /route headings with global numbers; This route only', async ({ browser }) => {
  const { context, page } = await setup(browser);
  await page.goto('/spa/');
  await ready(page);
  await pointNote(page, '#cta', 'Home CTA');
  await spaGo(page, 'nav-pricing', '#buy');
  await pointNote(page, '#buy', 'Pricing button');
  await spaGo(page, 'nav-home', '#cta');
  await pointNote(page, 'h1', 'Home heading');

  await page.evaluate(() => window.__hitmark.copy('chat'));
  const md = (await clipboard(page))['text/plain'];
  expect(md).toContain('Routes covered: `/spa/` (2 notes) · `/spa/pricing` (1 note)');
  const order = ['## /spa/', '## 1. ', '## 3. ', '## /spa/pricing', '## 2. '].map((s) => md.indexOf(s));
  expect(order.every((i) => i >= 0)).toBe(true);
  expect([...order].sort((a, b) => a - b)).toEqual(order);
  expect(md).toContain('**Note:** Pricing button');

  // This route only: a checkbox item in the Copy menu, remembered.
  await ui(page, '.send .more').click();
  const only = ui(page, '.menu [role=menuitemcheckbox]');
  await expect(only).toContainText('This route only');
  await expect(only).toHaveAttribute('aria-checked', 'false');
  await only.click();
  await expect(only).toHaveAttribute('aria-checked', 'true');
  await expect(ui(page, '.menu')).toHaveAttribute('data-open', '');
  await page.keyboard.press('Escape');
  await spaGo(page, 'nav-pricing', '#buy');
  await page.evaluate(() => window.__hitmark.copy('chat', { scope: 'all' }));
  const one = (await clipboard(page))['text/plain'];
  expect(one).toContain('## 2. ');
  expect(one).not.toContain('## 1. ');
  expect(one).not.toContain('## /spa/');
  expect(one).toContain('**Note:** Pricing button');
  await context.close();
});

test('List: grouped by route (current first); a note on another route navigates there and opens', async ({ browser }) => {
  const { context, page } = await setup(browser);
  await page.goto('/spa/');
  await ready(page);
  await pointNote(page, '#cta', 'Home CTA');
  await spaGo(page, 'nav-pricing', '#buy');
  await pointNote(page, '#buy', 'Pricing button');
  await page.evaluate(() => (window.__sameDocument = true));
  await page.keyboard.press('l');
  const secs = ui(page, '.panel .sec[data-route]');
  await expect(secs).toHaveCount(2);
  await expect(secs.nth(0)).toHaveAttribute('data-route', '/spa/pricing');
  await expect(secs.nth(0)).toHaveAttribute('data-current', '');
  await expect(secs.nth(0)).toContainText('/spa/pricing');
  await expect(secs.nth(0)).toContainText('1');
  await expect(secs.nth(1)).toHaveAttribute('data-route', '/spa/');
  await ui(page, '.panel .item').filter({ hasText: 'Home CTA' }).click();
  await expect(page).toHaveURL(/\/spa\/$/);
  await expect(page.locator('#cta')).toBeVisible();
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  await expect(ui(page, '.pop textarea')).toHaveValue('Home CTA');
  expect(await page.evaluate(() => window.__sameDocument)).toBe(true); // History API, no reload
  await context.close();
});

test('Multi-page site: full-load navigation keeps one round; a note on another page loads it and opens', async ({ browser }) => {
  const { context, page } = await setup(browser);
  await page.goto('/mpa/a.html');
  await ready(page);
  await pointNote(page, '#a-btn', 'Button on A');
  await page.locator('#to-b').click();
  await page.waitForURL(/b\.html/);
  await ready(page);
  await expect.poll(() => pinNums(page)).toEqual([]);
  await pointNote(page, '#b-btn', 'Button on B');
  expect(await routes(page)).toEqual(['/mpa/a.html', '/mpa/b.html']);
  await page.keyboard.press('l');
  await expect(ui(page, '.panel .sec[data-route]')).toHaveCount(2);
  await ui(page, '.panel .item').filter({ hasText: 'Button on A' }).click();
  await page.waitForURL(/a\.html/);
  await ready(page);
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  await expect(ui(page, '.pop textarea')).toHaveValue('Button on A');
  await expect.poll(() => pinNums(page)).toEqual(['1']);
  await context.close();
});

test('migration: per-route drafts and history merge into one per-origin round, once', async ({ browser }) => {
  const { context, page } = await setup(browser);
  await page.goto('/mpa/a.html');
  await ready(page);
  // Old shape: one draft per route (id draft:<origin><path><query>), plus an archived round per route.
  await page.evaluate(async () => {
    const o = location.origin;
    const note = (id, created, text) => ({ id, kind: 'point', note: text, created, attachments: [], targets: [], point: { x: 10, y: 10, vx: 10, vy: 10 } });
    const rows = [
      { id: `draft:${o}/mpa/a.html`, pageKey: `${o}/mpa/a.html`, status: 'draft', round: 2, created: 1000, copiedAt: 1500, copies: [{ at: 1500, target: 'chat' }], annotations: [note('a1', 1000, 'A first'), note('a2', 3000, 'A second')] },
      { id: `draft:${o}/mpa/b.html?x=1`, pageKey: `${o}/mpa/b.html?x=1`, status: 'draft', round: 3, created: 1100, annotations: [note('b1', 2000, 'B first'), note('b2', 4000, 'B second')] },
      { id: 'hist-a', pageKey: `${o}/mpa/a.html`, status: 'completed', round: 1, created: 500, completedAt: 900, annotations: [note('h1', 600, 'Archived on A')] },
    ];
    const req = indexedDB.open('hitmark');
    await new Promise((r) => (req.onsuccess = r));
    const tx = req.result.transaction('batches', 'readwrite');
    for (const b of rows) tx.objectStore('batches').put(b);
    await new Promise((r) => (tx.oncomplete = r));
    window.__hitmark.instance.flush = () => Promise.resolve(); // don't let the live (empty) round overwrite anything before reload
  });
  await page.reload();
  await ready(page);
  const b = await page.evaluate(() => window.__hitmark.batch());
  expect(b.id).toBe(`draft:${ORIGIN}`);
  expect(b.annotations.map((a) => [a.id, a.route])).toEqual([
    ['a1', '/mpa/a.html'],
    ['b1', '/mpa/b.html?x=1'],
    ['a2', '/mpa/a.html'],
    ['b2', '/mpa/b.html?x=1'],
  ]);
  expect(b.round).toBe(3);
  expect(b.migrated.map((m) => [m.route, m.map])).toEqual([
    ['/mpa/a.html', { 1: 1, 2: 3 }],
    ['/mpa/b.html?x=1', { 1: 2, 2: 4 }],
  ]);
  const ids = await page.evaluate(async () => {
    const req = indexedDB.open('hitmark');
    await new Promise((r) => (req.onsuccess = r));
    return new Promise((r) => (req.result.transaction('batches').objectStore('batches').getAll().onsuccess = (e) => r(e.target.result.map((x) => [x.id, x.pageKey, x.annotations.map((a) => a.route)]))));
  });
  expect(ids.map((x) => x[0]).sort()).toEqual([`draft:${ORIGIN}`, 'hist-a']); // old drafts replaced
  expect(ids.find((x) => x[0] === 'hist-a')).toEqual(['hist-a', ORIGIN, ['/mpa/a.html']]);
  expect(await page.evaluate(() => window.__hitmark.history().map((h) => h.id))).toEqual(['hist-a']);
  // Once: a second load changes nothing.
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.__hitmark.batch().annotations.map((a) => a.id))).toEqual(['a1', 'b1', 'a2', 'b2']);
  await expect.poll(() => pinNums(page)).toEqual(['1', '3']);
  await context.close();
});
