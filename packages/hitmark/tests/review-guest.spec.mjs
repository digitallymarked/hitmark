import { test as base, expect } from '@playwright/test';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startDemo } from '../bin/review.mjs';
import { parseHitmark } from '../src/review-packet.js';
import { encodeQR } from '../src/qr.js';
import { reviewShot as shot, pasteImage, save, waitThumbs, writeNote } from './helpers.mjs';

const guard = { 'Sec-Fetch-Site': 'same-origin', 'X-Hitmark-Review': 'local' };
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' });
const prompt = page => page.getByRole('dialog', { name: "Who's reviewing?" });
const pin = page => page.locator('hitmark-review .pin');
const test = base.extend({
  demo: async ({ browser }, use) => {
    const parent = await realpath(process.env.HITMARK_REVIEW_TEST_SCRATCH ?? tmpdir());
    const spoolRoot = await mkdtemp(join(parent, 'hitmark-guest-'));
    const demo = await startDemo({ spoolRoot, guestPort: 0, ownerPort: 0, receiverPort: 0 });
    const pages = [];
    async function open(url, config = {}) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, ...config });
      pages.push(page);
      await page.route('**/review-client.js', async route => {
        const response = await route.fetch();
        const body = (await response.text()).replace(/mount(GuestReview|ReviewInbox)\(\{/g, '$& pollMs: 200,');
        await route.fulfill({ response, body });
      });
      await page.goto(url);
      if (url !== demo.owner) await expect(button(page, 'Add feedback')).toBeEnabled();
      return page;
    }
    const post = async (path, body) => {
      const result = await fetch(demo.owner + 'api/review-links' + path, { method: 'POST', headers: guard, body: JSON.stringify(body) });
      expect(result.ok).toBeTruthy();
      return result.json();
    };
    try {
      const link = await post('', { name: 'Dana R.', color: 'blue' });
      await use({ ...demo, open, link, revoke: () => post('/' + link.lid + '/revoke') });
    } finally {
      await Promise.all(pages.map(page => page.close()));
      await demo.close();
      await rm(spoolRoot, { recursive: true, force: true });
    }
  },
});

async function start(page, typed = false) {
  await button(page, 'Add feedback').click();
  if (typed) {
    await expect(prompt(page)).toBeVisible();
    await prompt(page).getByLabel('Name').fill('Sam K.');
    await prompt(page).getByRole('radio', { name: 'Teal' }).check();
    await button(page, 'Continue').click();
  }
  await expect(prompt(page)).toHaveCount(0);
}

async function compose(page, note, x = 270, y = 310) {
  await page.keyboard.press('c');
  await page.mouse.click(x, y);
  await writeNote(page, note);
}

async function share(page) {
  await save(page);
  await page.keyboard.press('Escape');
  await button(page, 'Share feedback').click();
}

async function send(page) {
  await button(page, 'Send feedback').click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Feedback sent', { timeout: 15000 });
  await button(page.getByRole('dialog', { name: 'Share feedback' }), 'Close').click();
}

async function download(page) {
  const wait = page.waitForEvent('download');
  await button(page, 'Download feedback').click();
  const file = await wait;
  const { packet } = await parseHitmark(await readFile(await file.path()));
  expect(file.suggestedFilename()).toBe('billing-' + packet.submissionId.slice(0, 8) + '.hitmark');
  return packet;
}

test('first launch, typed phone handoff and remembered identity', async ({ demo }) => {
  const page = await demo.open(demo.guest);
  await button(page, 'Add feedback').press('Enter');
  await expect(prompt(page).getByRole('radio')).toHaveCount(8);
  await shot(page, 'first-launch-prompt');
  await prompt(page).getByLabel('Name').fill('Zoë K.');
  await prompt(page).getByRole('radio', { name: 'Pink' }).check();
  await button(page, 'Continue').click();
  await page.reload();
  await start(page);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await button(page, 'Continue on phone').click();
  await button(page, 'Copy link instead').click();
  await expect(page.getByText('Link copied.')).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  expect(url.startsWith(demo.guest + '#i=')).toBeTruthy();
  const phone = await demo.open(url);
  await expect(phone).toHaveURL(demo.guest);
  await start(phone);
  await expect(button(phone, 'Reviewing as Zoë K.')).toBeVisible();
  const identity = page => page.evaluate(() => JSON.parse(localStorage.getItem('hitmark:reviewer:["acme","billing"]')));
  expect(await identity(phone)).toEqual(await identity(page));
  expect(await identity(phone)).toMatchObject({ via: 'typed', color: 'pink' });
});

test('personal QR and two devices merge under one reviewer with a single colour', async ({ demo }) => {
  const owner = await demo.open(demo.owner);
  const a = await demo.open(demo.link.url);
  await expect(a).toHaveURL(demo.guest);
  await expect(button(a, 'Reviewing as Dana R.')).toBeVisible();
  await button(a, 'Continue on phone').click();
  const svg = a.locator('hitmark-review dialog svg');
  await expect(svg).toBeVisible();
  const decoded = await svg.evaluate(async svg => {
    if (!('BarcodeDetector' in window)) return null;
    const image = new Image();
    image.src = 'data:image/svg+xml,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = svg.viewBox.baseVal.width * 8;
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    return (await new BarcodeDetector({ formats: ['qr_code'] }).detect(canvas))[0]?.rawValue;
  });
  if (decoded !== null) expect(decoded).toBe(demo.link.url);
  else {
    const matrix = encodeQR(demo.link.url);
    const path = await svg.locator('path').getAttribute('d');
    const actual = matrix.map(row => row.map(() => 0));
    for (const [, x, y] of path.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) actual[y - 4][x - 4] = 1;
    expect(actual).toEqual(matrix);
  }
  await a.keyboard.press('Escape');
  await start(a);
  await compose(a, 'Check price');
  await share(a);
  await send(a);
  const b = await demo.open(demo.link.url, { userAgent: 'Mobile Safari' });
  await start(b);
  await compose(b, 'Explain usage', 830, 320);
  await share(b);
  await send(b);
  await expect(pin(owner)).toHaveCount(2);
  await button(owner, /^hitmark ·/).click();
  await expect(owner.getByRole('checkbox', { name: /Dana R.*2/ })).toHaveCount(1);
  for (const label of ['phone · Safari · 1', 'desktop · Chrome · 1']) await expect(owner.getByText(label)).toBeVisible();
  for (const mark of await pin(owner).all()) await expect(mark).toHaveCSS('background-color', 'rgb(29, 78, 216)');
  const c = await demo.open(demo.guest);
  await start(c, true);
  await compose(c, 'Clarify the plan', 510, 235);
  await share(c);
  await send(c);
  await expect(button(owner, /by Sam K/)).toHaveCSS('background-color', 'rgb(15, 118, 110)');
  await shot(owner, 'owner-two-reviewers');
});

test('reaction counts are public, names are owner-only, resolved pins disappear', async ({ demo }) => {
  const owner = await demo.open(demo.owner);
  const sam = await demo.open(demo.guest);
  await start(sam, true);
  await compose(sam, 'Explain pricing');
  await share(sam);
  await send(sam);
  const dana = await demo.open(demo.link.url);
  await pin(dana).click();
  await button(dana, 'Add reaction').click();
  await button(dana, 'Thumbs up').click();
  await expect(button(dana, 'Thumbs up, 1, you reacted')).toHaveAttribute('aria-pressed', 'true');
  await pin(owner).click();
  await expect(button(owner, 'Thumbs up, 1')).toBeVisible();
  await button(dana, 'More…').click();
  await dana.getByLabel('Search emoji').fill('rocket');
  await dana.getByLabel('Search emoji').press('Enter');
  await expect(button(owner, 'Rocket, 1')).toBeVisible();
  await button(dana, 'Rocket, 1, you reacted').click();
  await expect(button(owner, 'Rocket, 1')).toHaveCount(0);
  await button(owner, 'Thumbs up, 1').click();
  await button(owner, 'Thumbs up, 2, you reacted').hover();
  await expect(owner.getByRole('tooltip')).toHaveText('Dana R., you');
  await shot(owner, 'reaction-popover');
  await expect(pin(sam)).toHaveCount(0);
  await sam.locator('hitmark-overlay .pin').click();
  const reactions = button(sam, /Reactions .*2/);
  await reactions.click();
  await button(sam, 'Add reaction').click();
  await sam.keyboard.press('Escape');
  await expect(reactions).toBeFocused();
  await sam.reload();
  await pin(sam).click();
  await expect(button(sam, 'Thumbs up, 2')).toBeVisible();
  expect(await sam.locator('hitmark-review').evaluate(host => host.shadowRoot.textContent)).not.toContain('Dana R.');
  const state = await sam.evaluate(async () => (await fetch('/api/review-state', { headers: {
    'X-Hitmark-Review': 'local', 'X-Hitmark-Reviewer': JSON.parse(localStorage.getItem('hitmark:reviewer:["acme","billing"]')).id,
  } })).json());
  expect(JSON.stringify(state)).not.toContain('Dana R.');
  expect(JSON.stringify(state)).not.toContain(demo.link.rid);
  expect(state.reactions[state.notes[0].ref]).toEqual([{ emoji: '👍', count: 2, mine: false }]);
  await button(owner, 'Resolve').click();
  await expect(pin(sam)).toHaveCount(0);
  await expect(pin(dana)).toHaveCount(0);
});

test('large attachments reach owner previews, unchecked file stays private', async ({ demo }) => {
  const owner = await demo.open(demo.owner);
  const page = await demo.open(demo.link.url);
  await start(page);
  await compose(page, 'See the recording and design notes');
  await pasteImage(page, { name: 'private.png' });
  await waitThumbs(page, 1);
  const chooser = page.waitForEvent('filechooser');
  await button(page, 'Attach').click();
  await (await chooser).setFiles([['flow.webm', 'video/webm'], ['design.pdf', 'application/pdf'], ['notes.md', 'text/markdown']]
    .map(([name, mimeType], i) => {
      const buffer = Buffer.alloc(6 * 1048576, 65 + i);
      buffer.write(['\x1a\x45\xdf\xa3', '%PDF-1.7\n', '# Notes'][i], 'latin1');
      return { name, mimeType, buffer };
    }));
  await waitThumbs(page, 4);
  await shot(page, 'reviewer-attachments');
  await share(page);
  await expect(page.getByText('18.0 MB of 250 MB')).toBeVisible();
  await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(4);
  await page.getByLabel('Include private.png').uncheck();
  await send(page);
  await pin(owner).click();
  await expect(owner.locator('hitmark-review video')).toBeVisible();
  await expect(owner.getByRole('link', { name: 'Open' })).toBeVisible();
  await expect(button(owner, 'Show text')).toBeVisible();
  await expect(owner.locator('hitmark-review .attachments .card')).toHaveCount(3);
  await expect(owner.getByText('private.png')).toHaveCount(0);
});

test('link edits retain attribution, revoke blocks send but allows download and a fresh identity', async ({ demo }) => {
  const page = await demo.open(demo.link.url);
  await start(page);
  await compose(page, 'Check price');
  await share(page);
  await button(page, 'Edit name and colour').click();
  await page.getByRole('textbox', { name: 'Name' }).fill('Edited');
  await page.getByRole('radio', { name: 'Green' }).check();
  await button(page, 'Save changes').click();
  await demo.revoke();
  await button(page, 'Send feedback').click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('revoked');
  const packet = await download(page);
  expect(packet.reviewer).toEqual({ name: 'Edited', id: demo.link.rid, via: 'link', color: 'green' });
  await button(page.getByRole('dialog', { name: 'Share feedback' }), 'Not you?').click();
  await expect(prompt(page)).toBeVisible();
  const other = await demo.open(demo.link.url);
  await expect(other).toHaveURL(demo.guest);
  await expect(prompt(other)).toContainText('revoked');
});

test('failed reactions roll back and file-only reactions travel without drafts', async ({ demo }) => {
  const author = await demo.open(demo.guest);
  await start(author, true);
  await compose(author, 'Check this');
  await share(author);
  await send(author);
  const page = await demo.open(demo.link.url);
  await demo.revoke();
  await pin(page).click();
  await button(page, 'Add reaction').click();
  await button(page, 'Thumbs up').click();
  await expect(page.getByText(/Reaction not sent/)).toBeVisible();
  await expect(button(page, 'Thumbs up')).toHaveAttribute('aria-pressed', 'false');
  await expect(button(page, /Thumbs up, 1/)).toHaveCount(0);

  const offline = await demo.open(demo.guest);
  await offline.route('**/api/review-capability', route => route.fulfill({ status: 503 }));
  await offline.reload();
  await start(offline, true);
  await pin(offline).press('Enter');
  await button(offline, 'Add reaction').click();
  await button(offline, 'Thumbs up').click();
  await offline.keyboard.press('Escape');
  await expect(pin(offline)).toBeFocused();
  await button(offline, 'Share feedback').click();
  const packet = await download(offline);
  expect(packet.notes).toEqual([]);
  expect(packet.reactions).toEqual([{ note: expect.stringMatching(/^[a-f0-9]{32}:/), emoji: '👍', op: 'add', at: expect.any(String) }]);
});

test('leaving a link identity puts text suggestions back to sleep', async ({ demo }) => {
  const page = await demo.open(demo.link.url);
  await start(page);
  const title = page.locator('h1');
  const box = await title.boundingBox();
  await page.keyboard.press('t');
  await page.mouse.click(box.x + 5, box.y + box.height / 2);
  await page.keyboard.insertText('Account');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(title).toContainText('Account');
  await button(page, 'Not you?').click();
  await expect(prompt(page)).toBeVisible();
  await expect(title).toHaveText('Billing page');
});
