import { test as base, expect } from '@playwright/test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { reviewShot as shot } from './helpers.mjs';
import { startDemo } from '../bin/review.mjs';
import { buildHitmark, sha256 } from '../src/review-packet.js';

const scope = { projectKey: 'acme', reviewId: 'billing', buildId: 'demo-1' };
const dana = { id: 'a'.repeat(32), name: 'Dana R.', color: 'blue', via: 'typed' };
const sam = { id: 'b'.repeat(32), name: 'Sam K.', color: 'teal', via: 'typed' };
const note = (id, selector = '.price') => ({ id, selector, kind: 'element', note: 'Check the ' + id, route: '/',
  viewport: { width: 1280, height: 800 }, attachments: [] });
const packet = (submissionId, reviewer = dana, notes = [note('price')]) => ({
  ...scope, version: 2, reviewer, submissionId, notes, sentAt: new Date().toISOString(), reactions: [],
});
const guard = { 'Sec-Fetch-Site': 'same-origin', 'X-Hitmark-Review': 'local' };
const test = base.extend({
  demo: async ({ page }, use) => {
    const parent = await realpath(process.env.HITMARK_REVIEW_TEST_SCRATCH ?? tmpdir());
    const spoolRoot = await mkdtemp(join(parent, 'hitmark-owner-'));
    const demo = await startDemo({ spoolRoot, guestPort: 0, ownerPort: 0, receiverPort: 0 });
    try {
      const { token } = await (await fetch(demo.guest + 'api/review-capability', { headers: guard, method: 'POST' })).json();
      const send = async (value, files) => {
        const response = await fetch(demo.upload, { method: 'POST', headers: {
          Origin: new URL(demo.guest).origin, Authorization: 'Bearer ' + token, 'Content-Type': 'application/zip',
        }, body: await buildHitmark(value, files) });
        expect(response.status).toBe(201);
      };
      const state = async () => (await fetch(demo.guest + 'api/review-state', {
        headers: { ...guard, 'X-Hitmark-Reviewer': sam.id },
      })).json();
      await page.route('**/review-client.js', async route => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace('mountReviewInbox({', 'mountReviewInbox({ pollMs: 100,') });
      });
      await page.goto(demo.owner);
      await expect(page.getByText('hitmark · No feedback yet')).toBeVisible();
      await use({ send, state });
    } finally {
      await demo.close();
      await rm(spoolRoot, { recursive: true, force: true });
    }
  },
});
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const toolbar = page => button(page, /^hitmark ·/);
const pin = page => page.locator('hitmark-review .pin');
test('poll lays out arrivals, merges devices and filters by reviewer', async ({ page, demo }) => {
  await demo.send({ ...packet('first'), device: 'desktop · Chrome' });
  await expect(page.getByText('Dana R. sent 1 note')).toBeVisible();
  await expect(button(page, /^Note 1 of 1 by Dana R/)).toHaveText('DR');
  await expect(button(page, 'Check inbox')).toHaveCount(0);
  await demo.send({ ...packet('second', dana, [note('upgrade', '.btn-primary')]), device: 'phone · Safari' });
  await demo.send(packet('third', sam, [note('usage', '#usage h2')]));
  await expect(pin(page)).toHaveCount(3);
  await expect(button(page, /by Sam K/)).toHaveText('SK');
  await expect(button(page, /by Sam K/)).toHaveCSS('background-color', 'rgb(15, 118, 110)');
  await expect(button(page, /by Dana R/).first()).toHaveCSS('background-color', 'rgb(29, 78, 216)');
  await toolbar(page).click();
  const danaRow = page.getByRole('checkbox', { name: /Dana R.*2/ });
  await expect(danaRow).toHaveCount(1);
  await expect(page.getByText('phone · Safari · 1')).toBeVisible();
  await shot(page, 'owner-two-reviewers');
  await danaRow.uncheck();
  await expect(pin(page)).toHaveCount(1);
  await expect(pin(page)).toHaveText('SK');
});

test('resolution, Undo, keyboard navigation, hidden pins and receipt persistence', async ({ page, demo }) => {
  let reads = 0;
  page.on('request', request => { if (request.url().includes('/review-inbox/')) reads++; });
  await demo.send(packet('first', dana, [note('price'), note('title', 'h1')]));
  await expect(pin(page)).toHaveCount(2);
  await page.keyboard.press('j');
  await expect(page.getByText('Check the title')).toBeVisible();
  await page.keyboard.press('j');
  await page.keyboard.press('Escape');
  await expect(button(page, /by Dana R.*price/)).toBeFocused();
  await page.keyboard.press('Enter');
  await button(page, 'Resolve').click();
  await expect(pin(page)).toHaveCount(1);
  await expect(pin(page)).toBeFocused();
  await expect.poll(async () => (await demo.state()).resolved.length).toBe(1);
  await button(page, 'Undo').click();
  await expect(pin(page)).toHaveCount(2);
  await pin(page).first().click();
  await button(page, 'Resolve').click();
  await expect(pin(page)).toHaveCount(1);
  await page.reload();
  await toolbar(page).click();
  await page.getByLabel('Show resolved (1)').check();
  await expect(button(page, /\(resolved\)/)).toHaveText('✓');
  await page.keyboard.press('h');
  await expect(pin(page)).toHaveCount(0);
  await page.reload();
  await expect(toolbar(page)).toContainText('Pins hidden');
  await page.keyboard.press('h');
  await expect(pin(page)).toHaveCount(1);
  expect(reads).toBe(1);
});

test('owner reactions merge alias votes, toggle, publish and persist', async ({ page, demo }) => {
  await demo.send(packet('first'));
  await pin(page).click();
  const [{ ref }] = (await demo.state()).notes;
  await demo.send({ ...packet('vote', sam, []), reactions: [{ note: ref, emoji: '👍', op: 'add', at: new Date().toISOString() }] });
  await expect(button(page, 'Thumbs up, 1')).toBeVisible();
  await button(page, 'Add reaction').click();
  await button(page, 'Thumbs up').click();
  const chip = button(page, 'Thumbs up, 2, you reacted');
  await expect(chip).toHaveAttribute('aria-pressed', 'true');
  await chip.hover();
  await expect(page.getByRole('tooltip')).toHaveText('Sam K., you');
  await shot(page, 'reaction-popover');
  await expect.poll(async () => (await demo.state()).reactions[ref][0].count).toBe(2);
  await chip.click();
  await expect.poll(async () => (await demo.state()).reactions[ref][0].count).toBe(1);
  await button(page, 'More…').click();
  await page.getByLabel('Search emoji').fill('rocket');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Rocket, 1, you reacted')).toBeVisible();
  await button(page, 'More…').click();
  await page.keyboard.press('Escape');
  await expect(button(page, 'More…')).toBeFocused();
  await page.reload();
  await pin(page).click();
  await expect(button(page, 'Rocket, 1, you reacted')).toBeVisible();
});

test('v1 drop and keyboard file picker decode PNG and deduplicate', async ({ page, demo }) => {
  const legacy = { ...scope, version: 1, guestId: 'old', name: 'Pat B.', submissionId: 'first',
    notes: [{ ...note('logo'), attachments: [{ name: 'logo.png', type: 'image/png',
      data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=' }] }] };
  await page.evaluate(value => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([JSON.stringify(value)], 'old.hitmark'));
    for (const type of ['dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true }));
  }, legacy);
  await expect(pin(page)).toHaveCSS('background-color', 'rgb(220, 38, 38)');
  await page.reload();
  await pin(page).click();
  await page.locator('hitmark-review .thumbnail').click();
  await expect(page.locator('.viewer img')).toBeVisible();
  await page.keyboard.press('Escape');
  await button(page, 'More options').click();
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Open feedback file…').press('Enter');
  await (await chooser).setFiles({ name: 'old.hitmark', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)) });
  await expect(page.getByText('Already on this page. 0 new notes.')).toBeVisible();
  await expect(pin(page)).toHaveCount(1);
  await button(page, 'More options').click();
  const another = page.waitForEvent('filechooser');
  await button(page, 'Open feedback file…').click();
  const next = { ...legacy, submissionId: 'second', notes: [{ ...legacy.notes[0], id: 'second', selector: 'h1' }] };
  await (await another).setFiles({ name: 'more.hitmark', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(next)) });
  await expect(pin(page)).toHaveCount(2);
});

async function trackBlobs(page) {
  await page.evaluate(() => {
    window.blobs = new Map();
    const revoke = URL.revokeObjectURL;
    URL.revokeObjectURL = url => {
      window.blobs.delete(url);
      revoke(url);
    };
    const create = URL.createObjectURL;
    URL.createObjectURL = blob => {
      const url = create(blob);
      window.blobs.set(url, blob);
      return url;
    };
  });
}

test('large media, sandboxed PDF, inert Markdown and download-only HTML and SVG', async ({ page, demo }) => {
  await trackBlobs(page);
  const value = packet('files');
  const files = new Map();
  for (const [name, type, content] of [
    ['video.mp4', 'video/mp4', '\0\0\0\x18ftypisom'], ['video.webm', 'video/webm', '\x1a\x45\xdf\xa3'],
    ['pages.pdf', 'application/pdf', '%PDF-1.4\n/Type /Page\n'], ['notes.md', 'text/markdown', '# Title <img>'],
    ['bad.svg', 'image/svg+xml', '<svg onload="alert(1)"/>'], ['bad.html', 'text/html', '<iframe srcdoc="hi"></iframe>'],
  ]) {
    const bytes = Buffer.from(content.padEnd(6 * 1024 * 1024), 'latin1');
    const hash = await sha256(bytes);
    files.set(hash, bytes);
    value.notes[0].attachments.push({ name, type, size: bytes.length, sha256: hash });
  }
  await demo.send(value, files);
  await pin(page).click();
  await expect(page.locator('video[controls][playsinline]')).toHaveCount(2);
  await expect(page.locator('iframe[sandbox]')).toHaveAttribute('sandbox', '');
  await expect(page.getByRole('link', { name: 'Open' })).toHaveAttribute('href', /^blob:/);
  const open = page.getByRole('link', { name: 'Open' });
  await expect(open).toHaveAttribute('rel', 'noopener noreferrer');
  expect(await open.evaluate(async el => {
    const blob = window.blobs.get(el.href);
    return [blob.type, await blob.slice(0, 8).text()];
  })).toEqual(['application/pdf', '%PDF-1.4']);
  await button(page, 'Show text').click();
  await expect(page.locator('pre')).toContainText('# Title <img>');
  await expect(page.locator('hitmark-review svg, iframe[srcdoc], hitmark-review img, object, embed')).toHaveCount(0);
  const links = page.getByRole('link', { name: 'Download' });
  await expect(links).toHaveCount(6);
  for (const i of [4, 5]) {
    expect(await links.nth(i).evaluate(el => window.blobs.get(el.href).type)).toBe('application/octet-stream');
  }
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.blobs.size)).toBe(0);
});

test('disguised HTML and SVG get only binary downloads, including the PDF fallback', async ({ page, demo }) => {
  await trackBlobs(page);
  const value = packet('disguised');
  const files = new Map();
  for (const [name, type, content] of [
    ['report.pdf', 'application/pdf', '<script>alert(1)</script>'],
    ['drawing.bin', 'application/pdf', '<svg onload="alert(1)"/>\n%PDF-1.7\n'],
    ['broken.pdf', 'application/pdf', '%PDF-<script>alert(1)</script>'],
    ['logo.png', 'image/png', '<svg onload="alert(1)"/>'],
    ['clip.webm', 'video/webm', '<html><script>alert(1)</script></html>'],
    ['active.svg', 'application/pdf', '%PDF-1.7\n<svg/>'],
  ]) {
    const bytes = Buffer.from(content);
    const hash = await sha256(bytes);
    files.set(hash, bytes);
    value.notes[0].attachments.push({ name, type, size: bytes.length, sha256: hash });
  }
  await demo.send(value, files);
  await pin(page).click();
  const cards = page.locator('hitmark-review .attachments');
  const downloads = cards.locator('a[download]');
  await expect(downloads).toHaveCount(files.size);
  await expect(cards.locator('a:not([download]), iframe, object, embed, img, video, svg, script')).toHaveCount(0);
  expect(await downloads.evaluateAll(links => links.map(el => window.blobs.get(el.href).type))).toEqual(Array(files.size).fill('application/octet-stream'));
});

test('other routes, missing anchors and different builds stay in their trays', async ({ page, demo }) => {
  await demo.send(packet('first', dana, [{ ...note('route'), route: '/other' }, note('missing', '#missing')]));
  await page.locator('hitmark-review input[type=file]').setInputFiles({
    name: 'stale.hitmark', mimeType: 'application/zip',
    buffer: Buffer.from(await (await buildHitmark({ ...packet('old'), buildId: 'earlier' })).arrayBuffer()),
  });
  await expect(toolbar(page)).toContainText('2 open notes');
  await toolbar(page).click();
  await page.getByText('Other pages (1)', { exact: false }).click();
  await expect(page.getByRole('link', { name: 'Open /other' })).toBeVisible();
  await button(page, /Back/).click();
  await page.getByText("Couldn't place (1)").click();
  await expect(page.getByText('Missing anchor.')).toBeVisible();
  await button(page, /Back/).click();
  await page.getByText('Different build (1)').click();
  await expect(page.getByText(/Build earlier/)).toBeVisible();
  await expect(pin(page)).toHaveCount(0);
});

test('owner creates, displays and revokes a personal link', async ({ page, demo }) => {
  await button(page, 'More options').click();
  await button(page, /Reviewers & links/).click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Dana R.');
  await page.getByRole('radio', { name: 'Blue' }).check();
  await button(page, 'Add personal link').click();
  await expect(page.getByText('Not opened yet')).toBeVisible();
  await button(page, 'Show QR').click();
  await expect(page.locator('hitmark-review dialog svg')).toBeVisible();
  await button(page, 'Done').click();
  await button(page, 'Revoke').click();
  await expect(page.getByText('Revoked')).toBeVisible();
});

test('area outline, reduced motion and mismatched viewport recovery', async ({ page, demo }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await demo.send(packet('area', dana, [{ ...note('area'), kind: 'area', area: { x: 200, y: 200, w: 200, h: 120 } }]));
  const outline = page.locator('hitmark-review .outline');
  await expect(outline).toHaveCSS('border-style', 'dashed');
  expect(await pin(page).evaluate(el => getComputedStyle(el, '::after').animationName)).toBe('none');
  await page.setViewportSize({ width: 900, height: 800 });
  await expect(pin(page)).toHaveCount(0);
  await toolbar(page).click();
  await page.getByText("Couldn't place (1)").click();
  await expect(page.getByText(/Resize to 1280 × 800/)).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(outline).toBeVisible();
});

test('offline error is dismissible once per outage and polling recovers', async ({ page, demo }) => {
  let failed = 0;
  await page.route('**/api/review-inbox', route => {
    failed++;
    return route.fulfill({ status: 503 });
  });
  const offline = page.getByText("Can't reach the review inbox. Files still work.");
  await expect(offline).toBeVisible();
  await button(page, 'Hide').click();
  await expect.poll(() => failed).toBeGreaterThan(3);
  await expect(offline).toHaveCount(0);
  await page.unroute('**/api/review-inbox');
  await demo.send(packet('back'));
  await expect(pin(page)).toBeVisible();
  await page.route('**/api/review-inbox', route => route.fulfill({ status: 503 }));
  await expect(offline).toBeVisible();
});
