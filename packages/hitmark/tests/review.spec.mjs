import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { seedElementNote, pasteImage, save, writeNote, waitThumbs } from './helpers.mjs';

const scope = { projectKey: 'acme', reviewId: 'billing', buildId: 'test-1' };
const moduleURL = '/review-source/review.js';

test('review is an SSR-safe package subpath at SDK version 0.5.0-rc.1', async ({ page }) => {
  const { mountGuestReview, mountReviewInbox } = await import('hitmark/review');
  expect(typeof mountGuestReview).toBe('function');
  expect(typeof mountReviewInbox).toBe('function');
  await openPage(page);
  const result = await page.evaluate(async () => {
    const root = await import('/review-source/index.js');
    const cold = !document.querySelector('hitmark-overlay, hitmark-review');
    const handle = root.mountHitmark();
    await handle.ready;
    return { cold, version: handle.version, review: !!document.querySelector('hitmark-review') };
  });
  expect(result).toEqual({ cold: true, version: '0.5.0-rc.1', review: false });
});

async function openPage(page, url = '/billing?private=SECRET#anchor') {
  await page.route(/\/review-source\/.+\.js$/, (route) => {
    const path = new URL(route.request().url()).pathname.slice('/review-source/'.length);
    return route.fulfill({ path: fileURLToPath(new URL(`../src/${path}`, import.meta.url)), contentType: 'text/javascript' });
  });
  await page.route((url) => url.pathname.startsWith('/billing'), (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Review fixture</title><main><h1 data-secret="hidden-field">Billing page heading</h1><input value="private form text"><p>Payment settings</p><p>https://example.test/?access=secret-label</p></main>' }));
  await page.goto(url);
}

async function mount(page, mode, options = {}) {
  await page.evaluate(async ({ moduleURL, mode, scope, options }) => {
    const review = await import(moduleURL);
    const { inbox, ...config } = options;
    if (inbox) config.loadPackets = async () => window.inbox;
    const { Hitmark } = await import('/review-source/app.js');
    const load = Hitmark.prototype.load;
    Hitmark.prototype.load = function () {
      window.guestInstance = this;
      return load.call(this);
    };
    try {
      window.handle = review[mode]({ ...scope, ...config });
    } finally {
      Hitmark.prototype.load = load;
    }
    await window.handle.ready;
  }, { moduleURL, mode, scope, options });
}

async function point(page, note, x = 100) {
  await page.keyboard.press('c');
  await page.mouse.click(x, 25);
  await writeNote(page, note);
  await save(page);
  await page.keyboard.press('Escape');
}

async function downloadPacket(page) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download feedback' }).click();
  const download = await pending;
  expect(download.suggestedFilename()).toMatch(/\.hitmark$/);
  return JSON.parse(await readFile(await download.path(), 'utf8'));
}

async function shot(page, name) {
  if (process.env.HITMARK_SCREENSHOTS_DIR) await page.screenshot({ path: join(process.env.HITMARK_SCREENSHOTS_DIR, `review-${name}.png`) });
}

test('guest drafts survive reload and only export a previewed, pathname-only packet', async ({ page }) => {
  await openPage(page);
  const guest = () => mount(page, 'mountGuestReview');
  await guest();
  await page.getByRole('button', { name: 'Add feedback' }).press('Enter');
  await point(page, 'Please clarify this heading');
  await page.reload();
  await guest();
  await page.getByRole('button', { name: 'Add feedback' }).click();
  const downloads = [];
  page.on('download', (d) => downloads.push(d.suggestedFilename()));
  await page.keyboard.press('e');
  await expect(page.getByRole('button', { name: 'Choose copy target' })).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect(page.getByRole('dialog', { name: 'Share feedback' })).toBeVisible();
  await expect(page.getByText('Please clarify this heading', { exact: true })).toBeVisible();
  await page.getByLabel('Name (optional)').fill('Morgan');
  await shot(page, 'guest-share');
  const packet = await downloadPacket(page);
  expect(downloads).toEqual([expect.stringMatching(/\.hitmark$/)]);
  expect(packet).toMatchObject({ version: 1, ...scope, name: 'Morgan', notes: [{ kind: 'point', route: '/billing', note: 'Please clarify this heading', viewport: { width: 1280, height: 800 }, point: { x: 100, y: 25 }, attachments: [] }] });
  expect(JSON.stringify(packet)).not.toMatch(/SECRET|anchor|hidden-field|Billing page heading|http/);
  expect((await downloadPacket(page)).submissionId).toBe(packet.submissionId);
  await page.evaluate(() => { window.handle.destroy(); window.handle.destroy(); });
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('hitmark-overlay')).toHaveCount(0);
});

test('guest text suggestions stay dormant until Add feedback and restore on destroy', async ({ page }) => {
  await openPage(page);
  const guest = () => mount(page, 'mountGuestReview');
  const launch = page.getByRole('button', { name: 'Add feedback' });
  const heading = page.locator('h1');
  await guest();
  await launch.click();
  await page.keyboard.press('t');
  await page.mouse.click(26, 39);
  await page.keyboard.insertText('Account');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(heading).toHaveText('Account page heading');
  await page.reload();
  await guest();
  await expect(launch).toBeEnabled();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await heading.textContent()).toBe('Billing page heading');
  await launch.click();
  await expect(heading).toHaveText('Account page heading');
  await page.getByRole('button', { name: 'Share feedback' }).click();
  expect((await downloadPacket(page)).notes[0].edit).toEqual({ before: 'Billing page heading', after: 'Account page heading' });
  await page.evaluate(() => window.handle.destroy());
  await expect(heading).toHaveText('Billing page heading');
});

test('owner imports read-only feedback, reports conflicts, and remembers resolution', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openPage(page, '/billing');
  const packet = { version: 1, ...scope, guestId: 'guest-1', submissionId: 'submission-1', name: 'Taylor <img src=nope>', notes: [
    { id: 'text-1', kind: 'text', route: '/billing', note: '<script>never run</script>', viewport: { width: 1280, height: 800 },
      selector: 'html > body > main > h1', edit: { before: 'Billing page heading', after: 'New heading' }, attachments: [] },
  ] };
  const owner = () => mount(page, 'mountReviewInbox', { inbox: true });
  await owner();
  const openFile = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open feedback file' }).press('Enter');
  await (await openFile).setFiles({ name: 'notes.hitmark', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(packet)) });
  await expect(page.getByText('Taylor <img src=nope>', { exact: true })).toBeVisible();
  await expect(page.getByText('<script>never run</script>', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'View on page' }).press('Enter');
  await expect(page.locator('hitmark-review .mark')).toBeVisible();
  await expect(page.locator('h1')).toHaveText('Billing page heading');
  await shot(page, 'owner-replay');
  await page.getByRole('button', { name: 'Copy for agent' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('New heading');
  await page.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(page.locator('hitmark-review .mark')).toBeHidden();
  await page.reload();
  await owner();
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await page.evaluate((packet) => { window.inbox = [packet, { ...packet, name: 'Conflicting reviewer' }, { ...packet, submissionId: 'other', projectKey: 'other' }, { ...packet, buildId: 'old-build', name: 'Earlier reviewer' }, { ...packet, submissionId: 'route', name: 'Other page reviewer', notes: [{ ...packet.notes[0], id: 'text-2', route: '/elsewhere', note: 'Other page note' }] }]; }, packet);
  await page.getByRole('button', { name: 'Check inbox' }).click();
  await expect(page.getByRole('status')).toContainText('1 already imported');
  await expect(page.getByRole('status')).toContainText('1 conflict');
  await expect(page.getByRole('status')).toContainText('1 rejected');
  await expect(page.getByText('Different build', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'View on page' })).toHaveCount(0);
  await expect(page.getByText('Open /elsewhere in the app to view this mark.')).toBeVisible();
  await expect(page).toHaveURL(/\/billing$/);
  await page.getByRole('button', { name: 'Reopen' }).click();
  await expect(page.getByRole('button', { name: 'View on page' })).toHaveCount(1);
  await page.evaluate(() => { window.handle.destroy(); window.handle.destroy(); });
  await expect(page.locator('hitmark-review')).toHaveCount(0);
});

test('extended guest sends keep the original note resolved across inbox checks and reloads', async ({ page, browser }) => {
  const receiver = { url: 'http://127.0.0.1:4997/review-upload', token: 'test-bearer-token' };
  const packets = [];
  await page.route(receiver.url, async (route) => {
    packets.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { ok: true, receipt: 'receipt' } });
  });
  const owner = await browser.newPage({ baseURL: 'http://127.0.0.1:4997' });
  const mountOwner = () => mount(owner, 'mountReviewInbox', { inbox: true });
  const check = async () => {
    await owner.evaluate((packets) => { window.inbox = packets; }, packets);
    await owner.getByRole('button', { name: 'Check inbox' }).click();
    await expect(owner.getByRole('status')).toContainText('rejected');
  };
  const send = async (text, name, x) => {
    await point(page, text, x);
    await page.getByRole('button', { name: 'Share feedback' }).click();
    await page.getByLabel('Name (optional)').fill(name);
    await page.getByRole('button', { name: 'Send feedback' }).click();
    await expect(page.getByRole('dialog').getByRole('status')).toContainText('Feedback sent');
  };
  await openPage(owner, '/billing');
  await mountOwner();
  await openPage(page, '/billing');
  await mount(page, 'mountGuestReview', { receiver });
  await page.getByRole('button', { name: 'Add feedback' }).click();
  await send('First guest note', 'Morgan');
  await check();
  await owner.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(owner.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.reload();
  await mount(page, 'mountGuestReview', { receiver });
  await page.getByRole('button', { name: 'Add feedback' }).click();
  await send('Second guest note', 'New display name', 200);
  expect(packets[1].notes).toHaveLength(2);
  expect(packets[1].notes[0]).toEqual(packets[0].notes[0]);
  expect(packets[1].submissionId).not.toBe(packets[0].submissionId);
  const assertCards = async () => {
    const first = owner.getByRole('listitem').filter({ hasText: 'First guest note' });
    const second = owner.getByRole('listitem').filter({ hasText: 'Second guest note' });
    await expect(first).toHaveCount(1);
    await expect(first.getByRole('button', { name: 'Reopen' })).toBeVisible();
    await expect(second).toHaveCount(1);
    await expect(second.getByRole('button', { name: 'Resolve', exact: true })).toBeVisible();
  };
  await check();
  await assertCards();
  await check();
  await assertCards();
  await owner.reload();
  await mountOwner();
  await assertCards();
});

const inboxNote = (id, note) => ({ id, note, kind: 'point', route: '/billing', viewport: { width: 1280, height: 800 }, point: { x: 100, y: 25 }, attachments: [] });
const inboxPacket = (submissionId, notes) => ({ version: 1, ...scope, guestId: 'guest-1', submissionId, name: 'Morgan', notes });

async function openPacket(page, packet) {
  const pending = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Open feedback file' }).click();
  await (await pending).setFiles({ name: 'notes.hitmark', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(packet)) });
}

test('amended submissions report changed notes without replacing the original or blocking new notes', async ({ page }) => {
  await openPage(page, '/billing');
  const owner = () => mount(page, 'mountReviewInbox', { inbox: true });
  await owner();
  const original = inboxNote('a', 'Original feedback');
  const packet = inboxPacket('z-first', [original]);
  const amended = inboxPacket('a-amended', [{ ...original, note: 'Changed feedback' }, inboxNote('b', 'New feedback')]);
  const status = page.getByRole('status');
  const originalCard = page.getByRole('listitem').filter({ hasText: 'Original feedback' });
  await openPacket(page, packet);
  await originalCard.getByRole('button', { name: 'Resolve', exact: true }).click();
  await expect(originalCard.getByRole('button', { name: 'Reopen' })).toBeVisible();

  await openPacket(page, amended);
  await expect(status).toContainText('Note conflict');
  await expect(page.getByText('Changed feedback', { exact: true })).toHaveCount(0);
  await expect(page.getByText('New feedback', { exact: true })).toHaveCount(1);
  await expect(originalCard.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await openPacket(page, amended);
  await expect(status).toContainText('already imported');
  await openPacket(page, { ...amended, notes: [...amended.notes, inboxNote('c', 'Conflicting submission note')] });
  await expect(status).toContainText('Submission conflict');
  await expect(page.getByText('Conflicting submission note', { exact: true })).toHaveCount(0);

  const fromAnotherGuest = { ...packet, guestId: 'guest-2', notes: [{ ...original, note: 'Another guest’s feedback' }] };
  const anotherAmendment = inboxPacket('b-amended', [{ ...original, note: 'Other changed feedback' }, inboxNote('d', 'New inbox feedback')]);
  await page.evaluate((packets) => { window.inbox = packets; }, [fromAnotherGuest, anotherAmendment]);
  await page.getByRole('button', { name: 'Check inbox' }).click();
  await expect(status).toContainText('1 conflict');
  await expect(page.getByText('Another guest’s feedback', { exact: true })).toBeVisible();
  await expect(page.getByText('New inbox feedback', { exact: true })).toBeVisible();
  await page.reload();
  await owner();
  await expect(originalCard.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await expect(page.getByText(/^Note conflict:/)).toHaveCount(2);
  await expect(page.getByRole('listitem').filter({ hasText: /changed feedback/i })).toHaveCount(0);
  await expect(page.getByRole('listitem')).toHaveCount(4);
});

test('older inboxes collapse repeated notes without losing resolutions or hiding conflicts', async ({ page }) => {
  await openPage(page, '/billing');
  const original = inboxNote('a', 'Original legacy note');
  const first = inboxPacket('z-first', [original]);
  const extended = inboxPacket('a-extended', [original, inboxNote('b', 'Another legacy note')]);
  const amended = inboxPacket('b-amended', [{ ...original, note: 'Changed legacy note' }]);
  await page.evaluate(({ packets, scope }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(`hitmark:inbox:${JSON.stringify([scope.projectKey, scope.reviewId])}`, 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('submissions', { keyPath: 'key' });
      for (const [packet, resolved] of packets) {
        const key = JSON.stringify([packet.buildId, packet.guestId, packet.submissionId]);
        store.put({ key, packet, resolved, conflicts: 0 });
      }
    };
    request.onsuccess = () => { request.result.close(); resolve(); };
    request.onerror = () => reject(request.error);
  }), { scope, packets: [[first, ['a']], [extended, []], [amended, []]] });

  const owner = () => mount(page, 'mountReviewInbox');
  const card = page.getByRole('listitem').filter({ hasText: 'Original legacy note' });
  await owner();
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await expect(page.getByText('Another legacy note', { exact: true })).toBeVisible();
  await expect(page.getByText('Changed legacy note', { exact: true })).toHaveCount(0);
  await expect(page.getByText(/^Note conflict:/)).toHaveCount(1);
  await openPacket(page, extended);
  await expect(page.getByRole('status')).toContainText('already imported');
  await card.getByRole('button', { name: 'Reopen' }).click();
  await expect(card.getByRole('button', { name: 'Resolve', exact: true })).toBeVisible();
  await page.reload();
  await owner();
  await expect(card).toHaveCount(1);
  await expect(card.getByRole('button', { name: 'Resolve', exact: true })).toBeVisible();
  await expect(page.getByRole('listitem')).toHaveCount(2);
});

test('only an explicit send includes opted-in images and requires a receipt', async ({ page }) => {
  await openPage(page);
  const receiver = { url: 'http://127.0.0.1:4997/review-upload', token: 'test-bearer-token' };
  const requests = [];
  await page.context().addCookies([{ name: 'auth', value: 'do-not-send', url: receiver.url }]);
  await page.route(receiver.url, async (route) => {
    const request = route.request();
    requests.push({ ...await request.allHeaders(), packet: request.postDataJSON() });
    if (requests.length === 1) return route.fulfill({ status: 201, body: 'not a receipt' });
    if (requests.length === 2) return route.fulfill({ status: 410, json: { ok: false } });
    return route.fulfill({ status: 201, json: { ok: true, receipt: 'receipt-1' } });
  });
  await mount(page, 'mountGuestReview', { receiver });
  await page.getByRole('button', { name: 'Add feedback' }).click();
  await page.keyboard.press('c');
  await page.mouse.click(100, 25);
  await writeNote(page, 'With reference');
  await pasteImage(page, { name: 'private-original-filename.png' });
  await waitThumbs(page, 1);
  await save(page);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Share feedback' }).click();
  const withoutImage = await downloadPacket(page);
  expect(withoutImage.notes[0].attachments).toEqual([]);
  expect(requests).toEqual([]);
  await page.getByRole('checkbox', { name: 'Include reference 1 (PNG)' }).check();
  const send = page.getByRole('button', { name: 'Send feedback' });
  await send.press('Enter');
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('did not confirm delivery');
  await send.click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('expired or been revoked');
  const withImage = await downloadPacket(page);
  expect(withImage.submissionId).not.toBe(withoutImage.submissionId);
  expect(withImage.notes[0].attachments[0]).toMatchObject({ name: 'reference-1.png', type: 'image/png', data: expect.stringMatching(/^iVBOR/) });
  await send.click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Feedback sent');
  expect(requests).toHaveLength(3);
  for (const request of requests) {
    expect(request.authorization).toBe('Bearer test-bearer-token');
    expect(request['content-type']).toBe('application/json');
    expect(request.cookie).toBeUndefined();
    expect(request.referer).toBeUndefined();
    expect(request.packet).toEqual(withImage);
    expect(JSON.stringify(request.packet)).not.toMatch(/test-bearer-token|private-original|SECRET/);
  }
});

test('narrow guest can share an area, element and text suggestion without exporting page text outside the edit', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await openPage(page, '/billing');
  await mount(page, 'mountGuestReview');
  await page.getByRole('button', { name: 'Add feedback' }).click();
  await page.keyboard.press('c');
  await page.mouse.move(20, 200);
  await page.mouse.down();
  await page.mouse.move(120, 260, { steps: 6 });
  await page.mouse.up();
  await writeNote(page, 'Area feedback');
  await save(page);
  await page.keyboard.press('Escape');
  await seedElementNote(page, ['main p'], 'Element feedback');
  await page.keyboard.press('t');
  await page.mouse.click(26, 39);
  await page.keyboard.insertText('Account');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  const share = page.getByRole('button', { name: 'Share feedback' });
  const preview = page.getByRole('dialog', { name: 'Share feedback' });
  await share.press('Enter');
  await expect(preview).toBeVisible();
  await expect(preview.getByText('Billing page heading', { exact: true })).toBeVisible();
  await expect(preview.getByText('Account page heading', { exact: true })).toBeVisible();
  await shot(page, 'guest-narrow');
  const packet = await downloadPacket(page);
  expect(packet.notes.map(({ kind }) => kind)).toEqual(['area', 'element', 'text']);
  expect(packet.notes[0].area).toEqual({ x: 20, y: 200, w: 100, h: 60 });
  expect(packet.notes[1].selector).toBe('html > body > main > p:nth-of-type(1)');
  expect(JSON.stringify(packet)).not.toMatch(/hidden-field|private form text|Payment settings|secret-label/);
  await page.keyboard.press('Escape');
  await expect(share).toBeFocused();
  await page.keyboard.press('t');
  await page.mouse.click(22, 150);
  await page.keyboard.insertText('Replaced');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await share.click();
  await expect(preview.getByRole('status')).toContainText('Remove the link text suggestion');
  await expect(page.getByRole('button', { name: 'Download feedback' })).toHaveCount(0);
});

test('guest element notes on matching selectors keep their own routes', async ({ page }) => {
  await openPage(page, '/billing');
  for (const [route, text] of [['/billing', 'Billing note'], ['/billing/history', 'History note']]) {
    if (route !== '/billing') await page.goto(route);
    await mount(page, 'mountGuestReview');
    await page.getByRole('button', { name: 'Add feedback' }).click();
    await seedElementNote(page, ['main h1'], text);
  }
  await page.getByRole('button', { name: 'Share feedback' }).click();
  const { notes } = await downloadPacket(page);
  expect(notes.map(({ route, note }) => [route, note])).toEqual([['/billing', 'Billing note'], ['/billing/history', 'History note']]);
});

test('guest retains a note on an unsupported encoded pathname without sharing it', async ({ page }) => {
  await openPage(page, '/billing%2Ftest');
  await mount(page, 'mountGuestReview');
  await page.getByRole('button', { name: 'Add feedback' }).click();
  await point(page, 'Still here locally');
  await page.getByRole('button', { name: 'Share feedback' }).click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('relative pathname');
  await expect(page.getByRole('button', { name: 'Download feedback' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('l');
  await expect(page.getByText('Still here locally', { exact: true })).toBeVisible();
});

test('guest has no element picker and can open Share feedback in Point mode', async ({ page }) => {
  await openPage(page);
  await mount(page, 'mountGuestReview');
  await page.getByRole('button', { name: 'Add feedback' }).press('Enter');
  await point(page, 'First note');
  await expect(page.locator('hitmark-overlay [data-action=element], hitmark-overlay [data-action=copy-resolve]')).toHaveCount(0);
  for (const key of ['s', 'v']) {
    await page.keyboard.press(key);
    await expect(page.locator('hitmark-overlay .catcher')).not.toHaveAttribute('data-on', '');
  }
  await page.keyboard.press('c');
  await page.mouse.move(30, 120);
  await expect(page.locator('hitmark-overlay .chip')).toHaveAttribute('data-on', '');
  await page.getByRole('button', { name: 'Share feedback' }).press('Enter');
  await expect(page.getByRole('dialog', { name: 'Share feedback' })).toBeVisible();
});

test('guest resolves locally and shares only notes still open after reload', async ({ page }) => {
  await openPage(page);
  const guest = async () => {
    await mount(page, 'mountGuestReview');
    await page.getByRole('button', { name: 'Add feedback' }).click();
  };
  await guest();
  await point(page, 'Keep local');
  await point(page, 'Share this', 240);
  await page.locator('hitmark-overlay .pin').first().press('r');
  await expect(page.locator('hitmark-overlay .pin')).toHaveText(['2']);
  await page.reload();
  await guest();
  expect(await page.evaluate(() => window.guestInstance.history[0].annotations[0].note)).toBe('Keep local');
  await page.keyboard.press('ControlOrMeta+Enter');
  expect((await downloadPacket(page)).notes.map(a => a.note)).toEqual(['Share this']);
});

test('guest area dragged to the page edge and resized stays shareable', async ({ page }) => {
  await openPage(page, '/billing');
  await mount(page, 'mountGuestReview');
  await page.getByRole('button', { name: 'Add feedback' }).click();
  await page.keyboard.press('c');
  const drag = async (x, y, toX, toY) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(toX, toY, { steps: 4 });
    await page.mouse.up();
  };
  await drag(60, 200, 220, 320);
  await writeNote(page, 'Adjust the margins');
  await save(page);
  await drag(150, 260, 20, 300);
  await expect.poll(() => page.evaluate(() => window.guestInstance.batch.annotations[0].area.x), { timeout: 1500 }).toBe(0);
  await drag(160, 360, 185, 375);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Share feedback' }).click();
  const packet = await downloadPacket(page);
  expect(packet.notes.map(n => n.area)).toEqual([{ x: 0, y: 240, w: 185, h: 135 }]);
});
