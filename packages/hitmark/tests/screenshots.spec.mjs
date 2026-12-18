// Visual QA screenshots in light and dark. Output: screenshots/<scheme>-<surface>.png
import { test, expect } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { seedElementNote, ui, ready, pasteImage, dropImage, waitThumbs, writeNote, save, center } from './helpers.mjs';

// Full Chromium, not the headless shell: the shell draws page text behind backdrop-filter partly
// unblurred, so glass surfaces would look wrong in the images (design spec, chrome-tokens-spec.md).
test.use({ channel: 'chromium' });

const SHOTS = process.env.HITMARK_SCREENSHOTS_DIR ? `${process.env.HITMARK_SCREENSHOTS_DIR}/` : new URL('../screenshots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

for (const scheme of ['light', 'dark']) {
  test(`screenshots (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:4997' });
    const page = await context.newPage();
    await page.goto('/demo/');
    await ready(page);
    const shot = (name, opts = {}) => page.screenshot({ path: `${SHOTS}${scheme}-${name}.png`, ...opts });
    const settle = () => page.waitForTimeout(450);

    // Toolbar alone.
    const tb = await ui(page, '.toolbar').boundingBox();
    await settle();
    const tbClip = { clip: { x: tb.x - 24, y: tb.y - 24, width: tb.width + 48, height: tb.height + 48 } };
    await shot('toolbar', tbClip);
    // Toolbar with each mode active.
    for (const [key, mode] of [['c', 'point'], ['t', 'text']]) {
      await page.keyboard.press(key);
      await expect(ui(page, `.toolbar [aria-pressed=true]`)).toHaveCount(1);
      await settle();
      await shot(`toolbar-${mode}`, tbClip);
      await page.keyboard.press('Escape');
      await expect(ui(page, `.toolbar [aria-pressed=true]`)).toHaveCount(0);
    }

    const up = await center(page, '[data-testid=upgrade]');
    await seedElementNote(page, ['[data-testid=upgrade]'], 'Review this action.');
    await ui(page, '.pin').hover();
    await settle();
    await shot('inspect');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(ui(page, '.pin')).toHaveCount(0);

    // Notes: point on the button, area over stats, point on price.
    await page.keyboard.press('c');
    await page.mouse.click(up.x - 30, up.y - 4);
    await writeNote(page, 'Make this the obvious primary action. It competes with "Compare plans".');
    await pasteImage(page, { w: 320, h: 200 });
    await dropImage(page);
    await waitThumbs(page, 2);
    await save(page);
    const stats = await page.locator('.stats').boundingBox();
    await page.mouse.move(stats.x - 8, stats.y - 8);
    await page.mouse.down();
    await page.mouse.move(stats.x + stats.width + 8, stats.y + stats.height + 8, { steps: 8 });
    await page.mouse.up();
    await writeNote(page, 'More breathing room; quieter labels.');
    await save(page);
    const price = await center(page, '.price');
    await page.mouse.click(price.box.x + 20, price.y);
    await writeNote(page, 'Too heavy. 32px, align the "/ month" baseline.');
    await save(page);
    await page.keyboard.press('Escape');
    await page.mouse.move(640, 760);
    await settle();
    await shot('pins');

    // Popover open on pin 1 (with attachments).
    await ui(page, '.pin').filter({ hasText: /^1$/ }).click();
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await page.mouse.move(1000, 120);
    await settle();
    await shot('popover');
    await page.keyboard.press('Escape');

    // List panel.
    await page.keyboard.press('l');
    await settle();
    await shot('list');
    await page.keyboard.press('Escape');

    // Target menu.
    await ui(page, '.send .more').click();
    await settle();
    await shot('menu');
    await page.keyboard.press('Escape');

    // Collapsed dot.
    await page.keyboard.press('Alt+KeyD');
    await settle();
    await shot('collapsed', { clip: { x: 1280 - 120, y: 800 - 100, width: 120, height: 100 } });
    await page.keyboard.press('Alt+KeyD');

    // Round states. Copied: pins stay, white with a red ring and arrow.
    await page.evaluate(() => window.__hitmark.copy('chat'));
    await expect(ui(page, '.pin[data-copied]')).toHaveCount(3);
    await page.mouse.move(640, 760);
    await page.waitForTimeout(2800); // let the toast go
    await settle();
    await shot('copied');
    // Changed: the price text changes under note 3 (an HMR-style DOM edit); a removed lede would detach.
    await page.evaluate(() => (document.querySelector('.price').firstChild.textContent = '$24 '));
    await expect(ui(page, '.pin[data-changed]')).toHaveCount(1);
    await page.keyboard.press('c');
    await page.mouse.click(640, 140);
    await writeNote(page, 'New since copy.');
    await save(page);
    await page.keyboard.press('Escape');
    await page.mouse.move(640, 760);
    await settle();
    await shot('changed');
    // Resolved: note 2 resolved, list shows the Resolved section.
    await page.evaluate(() => window.__hitmark.resolve(2));
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__hitmark.instance.hideToast());
    await page.keyboard.press('l');
    await settle();
    await shot('resolved');
    await ui(page, '.panel-foot [data-fx="complete"]').hover();
    await page.mouse.down();
    await page.waitForTimeout(450);
    await shot('complete-round');
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await context.close();
  });

  test(`screenshots: edit text (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    await page.goto('/demo/');
    await ready(page);
    const shot = (name, opts = {}) => page.screenshot({ path: `${SHOTS}${scheme}-${name}.png`, ...opts });
    const settle = () => page.waitForTimeout(450);
    const h2 = await page.locator('.plan-head h2').boundingBox();
    const card = { clip: { x: 140, y: 190, width: 560, height: 420 } };
    await page.keyboard.press('t');
    // Hover: neutral outline + "Click to edit".
    await page.mouse.move(h2.x + 20, h2.y + h2.height / 2);
    await settle();
    await shot('edit-hover', card);
    // Active editing: the word is selected, then the caret after the typed text.
    await page.mouse.click(h2.x + h2.width - 12, h2.y + h2.height / 2);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type(' (billed yearly)');
    await settle();
    await shot('edit-caret', { ...card, caret: 'initial' });
    // Committed: red marker + pin appear quietly; no popover, still in Edit text mode.
    await page.keyboard.press('Enter');
    await page.mouse.move(1000, 120);
    await settle();
    await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');
    await shot('edit-committed', card);
    // The pin opens the popover with the diff and Revert.
    const pin = await ui(page, '.pin').first().boundingBox();
    await page.mouse.click(pin.x + pin.width / 2, pin.y + pin.height / 2);
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await writeNote(page, 'Say the billing period up front.');
    await page.mouse.move(1000, 120);
    await settle();
    await shot('edit-popover', card);
    await save(page);
    await page.mouse.move(1000, 120);
    await settle();
    await shot('edit-marked', card);
    // The list with the Text edit entry.
    await page.keyboard.press('Escape');
    await page.keyboard.press('l');
    await settle();
    await shot('edit-list');
    await context.close();
  });

  test(`screenshots: clear fixed items (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: scheme, viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:4997' });
    const page = await context.newPage();
    await page.goto('/demo/');
    await ready(page);
    const shot = (name, opts = {}) => page.screenshot({ path: `${SHOTS}${scheme}-${name}.png`, ...opts });
    const settle = () => page.waitForTimeout(450);
    const corner = { clip: { x: 1280 - 560, y: 800 - 150, width: 560, height: 150 } };
    const word = async (sel, fx, keys) => {
      const b = await page.locator(sel).first().boundingBox();
      await page.mouse.click(b.x + Math.min(b.width * fx, 60), b.y + b.height / 2);
      await keys();
      await page.keyboard.press('Enter');
    };
    await page.keyboard.press('t');
    await word('main > h1', 0.3, async () => (await page.keyboard.press('ArrowLeft'), await page.keyboard.type('My ')));
    await word('.stat:nth-child(3) span', 0.8, () => page.keyboard.type('taken'));
    await word('.stat:nth-child(2) b', 0.9, () => page.keyboard.type('gB'));
    await page.keyboard.press('Escape');
    await page.keyboard.press('c');
    const th = await page.locator('#usage th:nth-child(3)').boundingBox();
    const last = await page.locator('#usage tbody tr:last-child td:nth-child(3)').boundingBox();
    await page.mouse.move(th.x - 3, th.y + 8);
    await page.mouse.down();
    await page.mouse.move(th.x - 3 + th.width * 0.6, last.y + last.height, { steps: 6 });
    await page.mouse.up();
    await writeNote(page, 'Show all usage, with an All row');
    await save(page);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__hitmark.copy('chat'));
    await page.route('**/demo/', async (route) => {
      const res = await route.fetch();
      const body = (await res.text()).replace('<h1>Billing</h1>', '<h1>My Billing</h1>').replace('<span>Seats used</span>', '<span>Seats taken</span>').replace('<th>Amount</th>', '<th>Amount (USD)</th>');
      await route.fulfill({ response: res, body });
    });
    await page.reload();
    await ready(page);
    const prompt = ui(page, '.fixp');
    await expect(prompt).toHaveAttribute('data-open', '');
    await page.mouse.move(400, 760);
    await settle();
    await shot('fixed-prompt', corner);
    await shot('fixed-page');
    await prompt.locator('.btn').filter({ hasText: 'Review' }).click();
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await page.mouse.move(1000, 600);
    await settle();
    await shot('fixed-review');
    await prompt.locator('.btn').filter({ hasText: 'Resolve all' }).click();
    await expect(ui(page, '.pop .num')).toHaveText('4');
    await page.evaluate(() => window.__hitmark.instance.hideToast());
    await page.mouse.move(400, 760);
    await settle();
    await shot('fixed-review-changed');
    await ui(page, '.pop .rev .btn').filter({ hasText: 'Resolve' }).click();
    await expect(prompt.locator('.btn').filter({ hasText: 'Complete round' })).toBeVisible();
    await page.waitForTimeout(300);
    await page.evaluate(() => window.__hitmark.instance.hideToast());
    await settle();
    await shot('fixed-complete', corner);
    await context.close();
  });
}

// Inverse theme: dark chrome on the light demo, light chrome on the dark fixture (OS light in both,
// so only the page decides). Output: screenshots/theme-inverse-<page>-<surface>.png
const DARK_FIXTURE = readFileSync(new URL('./fixtures/dark/index.html', import.meta.url), 'utf8');
for (const [tone, path] of [['light-page', '/demo/'], ['dark-page', '/fixture-dark/']]) {
  test(`screenshots: theme inverse (${tone})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'light', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    if (path !== '/demo/') await page.route(`**${path}`, (r) => r.fulfill({ contentType: 'text/html', body: DARK_FIXTURE }));
    await page.goto(path);
    await ready(page);
    const shot = (name, opts = {}) => page.screenshot({ path: `${SHOTS}theme-inverse-${tone}-${name}.png`, ...opts });
    const settle = () => page.waitForTimeout(450);
    const btn = await center(page, tone === 'light-page' ? '[data-testid=upgrade]' : '[data-testid=promote]');
    const card = await page.locator(tone === 'light-page' ? '.stats' : '#deploys').boundingBox();
    // Two notes: a point on the primary button and an area over a card.
    await page.keyboard.press('c');
    await page.mouse.click(btn.x - 30, btn.y - 4);
    await writeNote(page, 'Make this the obvious primary action.');
    await save(page);
    await page.mouse.move(card.x - 8, card.y - 8);
    await page.mouse.down();
    await page.mouse.move(card.x + card.width + 8, card.y + card.height + 8, { steps: 8 });
    await page.mouse.up();
    await writeNote(page, 'More breathing room between rows.');
    await save(page);
    await page.keyboard.press('Escape');
    // Toolbar open + popover on note 1.
    await ui(page, '.pin').filter({ hasText: /^1$/ }).click();
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await page.mouse.move(1000, 120);
    await settle();
    await shot('popover');
    await page.keyboard.press('Escape');
    // Copy menu with the Theme switch.
    await ui(page, '.send .more').click();
    await settle();
    await shot('menu', { clip: { x: 1280 - 420, y: 800 - 420, width: 420, height: 420 } });
    await page.keyboard.press('Escape');
    // Collapsed circle with the badge.
    await page.keyboard.press('Alt+KeyD');
    await page.mouse.move(640, 400);
    await page.waitForTimeout(700);
    await shot('collapsed', { clip: { x: 1280 - 120, y: 800 - 100, width: 120, height: 100 } });
    await context.close();
  });
}

// Annotation visibility: the eye toggle (on / off) and the outlined count on the collapsed circle,
// in both inverse themes. Output: screenshots/visibility-<page>-<state>.png
for (const [tone, path] of [['light-page', '/demo/'], ['dark-page', '/fixture-dark/']]) {
  test(`screenshots: visibility (${tone})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'light', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    const page = await context.newPage();
    if (path !== '/demo/') await page.route(`**${path}`, (r) => r.fulfill({ contentType: 'text/html', body: DARK_FIXTURE }));
    await page.goto(path);
    await ready(page);
    const shot = (name, opts = {}) => page.screenshot({ path: `${SHOTS}visibility-${tone}-${name}.png`, ...opts });
    const btn = await center(page, tone === 'light-page' ? '[data-testid=upgrade]' : '[data-testid=promote]');
    await page.keyboard.press('c');
    await page.mouse.click(btn.x - 30, btn.y - 4);
    await writeNote(page, 'Primary action');
    await save(page);
    await page.mouse.click(btn.x + 60, btn.y - 80);
    await writeNote(page, 'Spacing');
    await save(page);
    await page.keyboard.press('Escape');
    const eye = await ui(page, '.tb[data-action=eye]').boundingBox();
    const corner = {}; // full viewport: the pins and the toolbar
    await page.mouse.move(eye.x + eye.width / 2, eye.y + eye.height / 2);
    await page.waitForTimeout(900); // tooltip
    await shot('eye-on', corner);
    await page.keyboard.press('h');
    await page.mouse.move(eye.x + eye.width / 2 + 1, eye.y + eye.height / 2);
    await page.waitForTimeout(900);
    await shot('eye-off', corner);
    await page.keyboard.press('Alt+KeyD');
    await page.mouse.move(640, 400);
    await page.waitForTimeout(700);
    await shot('hidden-badge', { clip: { x: 1280 - 120, y: 800 - 100, width: 120, height: 100 } });
    await context.close();
  });
}

// Routes: the list panel grouped by route (current first), on a light and a dark SPA.
// Output: screenshots/routes-<page>-list.png
const SPA = readFileSync(new URL('./fixtures/spa/index.html', import.meta.url), 'utf8');
const DARK_SPA = SPA.replace('</style>', 'body { background: #0f1115; color: #e6e8ec; } nav, .card { background: #15181e; border-color: #262a33; } nav a { color: #a5b4fc; }</style>');
for (const [tone, html] of [['light-page', SPA], ['dark-page', DARK_SPA]]) {
  test(`screenshots: routes list (${tone})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: 'light', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    await context.route((u) => new URL(u).pathname.startsWith('/spa/'), (r) => r.fulfill({ contentType: 'text/html', body: html }));
    const page = await context.newPage();
    await page.goto('/spa/');
    await ready(page);
    const note = async (sel, text) => {
      await expect(page.locator(sel)).toBeVisible();
      const c = await center(page, sel);
      await page.keyboard.press('c');
      await page.mouse.click(c.x, c.y);
      await writeNote(page, text);
      await save(page);
      await page.keyboard.press('Escape');
    };
    await note('#cta', 'Make the CTA say what it does');
    await note('h1', 'Warmer welcome');
    await page.locator('#nav-pricing').click();
    await note('#buy', 'Show the yearly price too');
    await page.locator('#nav-about').click();
    await note('#join', 'Link to open roles');
    await page.locator('#nav-pricing').click();
    await expect(page.locator('#buy')).toBeVisible();
    await page.keyboard.press('l');
    await page.mouse.move(640, 760);
    await page.waitForTimeout(450);
    await page.screenshot({ path: `${SHOTS}routes-${tone}-list.png` });
    await context.close();
  });
}
