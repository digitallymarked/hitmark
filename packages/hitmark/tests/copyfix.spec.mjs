// Copy output as the LLM reads it: areas that only partly overlap elements, ambiguous text edits,
// attachments (all references; old capture attachments still copy). Reproduces the boxes from Mark's real paste on the demo at 1920×963.
import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save, dropImage, pasteImage, waitThumbs, clipboard } from './helpers.mjs';

const ORIGIN = 'http://127.0.0.1:4997';
const log = (...a) => console.log('   ', ...a);

async function open(browser, opts = {}) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 963 }, ...opts });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/demo/');
  await ready(page);
  return { context, page, errors };
}

async function drag(page, r) {
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2, { steps: 4 });
  await page.mouse.move(r.x + r.w, r.y + r.h, { steps: 4 });
  await page.mouse.up();
}

// Mark's two boxes (page coordinates at 1920×963, scrolled to the top).
const AMOUNT = { x: 1286, y: 318, w: 78, h: 165 };
const BULLETS = { x: 489, y: 368, w: 31, h: 127 };
const anns = (page) => page.evaluate(() => window.__hitmark.batch().annotations);

async function markAreas(page, { dropRef = false } = {}) {
  await page.keyboard.press('c');
  await drag(page, AMOUNT);
  await writeNote(page, 'Make it so it shows amounts and show all the usage with an all');
  await save(page);
  await drag(page, BULLETS);
  await writeNote(page, 'Add icon inside');
  if (dropRef) {
    await dropImage(page);
    await waitThumbs(page, 1);
  }
  await save(page);
  await page.keyboard.press('Escape');
}

test('area over a table column: falls back to the cells it overlaps, collapsed into one pattern', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await markAreas(page);
  const [col] = await anns(page);
  log('overlaps:', JSON.stringify(col.overlaps));
  log('common:', col.common?.selector);
  const cells = col.overlaps.find((o) => /td:nth-child\(3\)$/.test(o.selector));
  expect(cells, 'a td:nth-child(3) pattern').toBeTruthy();
  expect(cells).toMatchObject({ count: 3, samples: ['$140.00', '$140.00', '$120.00'] });
  expect(await page.evaluate((s) => document.querySelectorAll(s).length, cells.selector)).toBe(3);
  expect(col.common.selector).toMatch(/table$/);
  expect(col.targets.length).toBeGreaterThanOrEqual(3);

  const md = await page.evaluate(() => window.__hitmark.getMarkdown());
  expect(md).not.toContain('Covers 0 elements');
  expect(md).toContain(`\`${cells.selector}\` ×3`);
  expect(md).toContain('"$140.00", "$140.00", "$120.00"');
  expect(md).toContain(`Nearest common container: \`${col.common.selector}\``);
  expect(errors).toEqual([]);
  await context.close();
});

test('area over list bullets: li pattern with first text and a leading-edge / bullet hint', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await markAreas(page);
  const [, bul] = await anns(page);
  log('overlaps:', JSON.stringify(bul.overlaps));
  expect(bul.overlaps).toHaveLength(1);
  const [li] = bul.overlaps;
  expect(li.selector).toMatch(/ul\.features > li$/);
  expect(li.count).toBe(4);
  expect(li.samples[0]).toBe('Unlimited projects');
  expect(li.hint).toMatch(/leading edge/);
  expect(li.hint).toMatch(/bullet/);
  expect(await page.evaluate((s) => document.querySelectorAll(s).length, li.selector)).toBe(4);
  expect(bul.common.selector).toBe('#plan > ul.features');
  const md = await page.evaluate(() => window.__hitmark.getMarkdown());
  log(md.split('## 2.')[1]);
  expect(md).toContain(`\`${li.selector}\` ×4`);
  expect(md).toContain('"Unlimited projects"');
  expect(md).toContain('leading edge');
  expect(errors).toEqual([]);
  await context.close();
});

test('saving an area attaches nothing on its own and the copy never mentions capture', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  // If anything still asked for a tab share, this counts it.
  await page.evaluate(() => {
    window.__gdm = 0;
    if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = async () => (window.__gdm++, Promise.reject(new DOMException('no', 'NotAllowedError')));
  });
  await markAreas(page, { dropRef: true });
  await page.waitForTimeout(400);
  const a = await anns(page);
  expect(a.map((x) => x.attachments.map((t) => t.source))).toEqual([[], ['drop']]);
  expect(a.every((x) => !('autoCapture' in x))).toBe(true);
  expect(await page.evaluate(() => window.__gdm)).toBe(0);
  await expect(ui(page, '.toast[data-tone=error]')).toHaveCount(0);
  const md = await page.evaluate(() => window.__hitmark.getMarkdown());
  log(md.split('## 2.')[1]);
  expect(md).toContain('dropped) — reference: example of the desired result');
  expect(md).not.toMatch(/captur|screenshot|recording/i);
  expect(errors).toEqual([]);
  await context.close();
});

// Edit text mode: click a word (it is selected), then type around it.
async function editWord(page, sel, { prefix = '', replace = null, suffix = '' }, fx = 0.3) {
  const b = await page.locator(sel).first().boundingBox();
  await page.mouse.click(b.x + Math.min(b.width * fx, 60), b.y + b.height / 2);
  await expect(page.locator('hitmark-edit')).toHaveCount(1);
  if (replace != null) await page.keyboard.type(replace);
  else {
    if (prefix) (await page.keyboard.press('ArrowLeft'), await page.keyboard.type(prefix));
    if (suffix) (await page.keyboard.press('End'), await page.keyboard.type(suffix));
  }
  await page.keyboard.press('Enter');
  await expect(page.locator('hitmark-edit')).toHaveCount(0);
}

test('text edits carry the element snippet and parent; an ambiguous before string gets an occurrence warning', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await page.keyboard.press('t');
  await editWord(page, 'main > h1', { prefix: 'My ' });
  await editWord(page, '.stat:nth-child(3) span', { replace: 'taken' }, 0.8);
  await page.keyboard.press('Escape');
  const [h1, seats] = (await anns(page)).map((a) => a.edit);
  log('h1 edit:', JSON.stringify({ html: h1.html, parent: h1.parent, occurrences: h1.occurrences }));
  log('seats edit:', JSON.stringify({ html: seats.html, parent: seats.parent, occurrences: seats.occurrences }));
  expect(h1.segment).toEqual({ before: 'Billing', after: 'My Billing' });
  expect(h1.html).toBe('<h1>Billing</h1>');
  expect(h1.parent).toEqual({ tag: 'main', selector: 'main' });
  // Visible text nodes only: the nav link and the h1 (the <title> is not page text).
  expect(h1.occurrences).toMatchObject({ visible: 2, title: true });
  expect(seats.segment).toEqual({ before: 'Seats used', after: 'Seats taken' });
  expect(seats.html).toBe('<span>Seats used</span>');
  expect(seats.parent.tag).toBe('div');
  expect(seats.occurrences).toMatchObject({ visible: 1, title: false });

  const md = await page.evaluate(() => window.__hitmark.getMarkdown());
  log(md.split('## 1.')[1].split('## 3.')[0]);
  expect(md).toContain('find the element by its selector and HTML snippet');
  expect(md).toContain('HTML before the edit: `<h1>Billing</h1>`');
  expect(md).toContain('Parent: `main` (<main>)');
  expect(md).toContain('Note: "Billing" appears 2 times on this page; change only the one matching the selector/snippet above.');
  expect(md.split('## 2.')[1]).not.toContain('appears');
  expect(errors).toEqual([]);
  await context.close();
});

test('element snippets collapse children and truncate long markup to ~200 chars', async ({ browser }) => {
  const { context, page } = await open(browser);
  await page.evaluate(() => {
    const p = document.createElement('p');
    p.className = 'fixture';
    p.innerHTML = 'Read the <a href="/terms" class="link">terms <b>now</b></a> before ' + 'you continue with the upgrade, '.repeat(10);
    document.querySelector('main').prepend(p);
  });
  await page.keyboard.press('t');
  await editWord(page, 'p.fixture', { replace: 'Skim' }, 0.02);
  const [a] = await anns(page);
  log('snippet:', a.edit.html);
  expect(a.edit.html.startsWith('<p class="fixture">Read the <a href="/terms" class="link">…</a> before you continue')).toBe(true);
  expect(a.edit.html.length).toBeLessThanOrEqual(210);
  expect(a.edit.html.endsWith('…</p>')).toBe(true);
  await context.close();
});

test('attachments are all references (no role chip); attachments stored as captures by older builds still render and copy', async ({ browser }) => {
  const { context, page, errors } = await open(browser, { viewport: { width: 1280, height: 800 } });
  await page.keyboard.press('c');
  const b = await page.locator('[data-testid=upgrade]').boundingBox();
  await page.mouse.click(b.x + 20, b.y + 10);
  await writeNote(page, 'Add icon inside');
  await pasteImage(page);
  await waitThumbs(page, 1);
  await dropImage(page);
  await waitThumbs(page, 2);
  await expect(ui(page, '.pop .thumb .role')).toHaveCount(0);
  await expect(ui(page, '.pop .thumb .kind')).toHaveText(['PNG', 'JPEG']);
  await save(page);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => window.__hitmark.batch().annotations[0].attachments.map((a) => [a.source, a.role]))).toEqual([['paste', undefined], ['drop', undefined]]);

  // An older build's draft: an area capture (role 'capture', auto), a screen recording, a capture
  // status on an area note, and a batch-level annotated screenshot.
  await page.evaluate(() => window.__hitmark.instance.flush());
  await page.evaluate(async () => {
    const png = await new Promise((r) => {
      const c = document.createElement('canvas');
      c.width = 120;
      c.height = 80;
      c.getContext('2d').fillRect(0, 0, 120, 80);
      c.toBlob(r, 'image/png');
    });
    const webm = new Blob([new Uint8Array(64)], { type: 'video/webm' });
    const r = indexedDB.open('hitmark');
    await new Promise((res) => (r.onsuccess = res));
    const d = r.result;
    const key = location.origin; // one round per site (draft:<origin>)
    const batch = await new Promise((res) => (d.transaction('batches').objectStore('batches').get('draft:' + key).onsuccess = (e) => res(e.target.result)));
    batch.annotations[0].attachments.push(
      { id: 'oldcap', type: 'image/png', size: png.size, width: 120, height: 80, source: 'capture', role: 'capture', auto: true },
      { id: 'oldclip', type: 'video/webm', size: webm.size, width: 120, height: 80, duration: 2.5, source: 'clip', role: 'capture' },
    );
    batch.annotations[0].autoCapture = { status: 'denied', reason: 'Capture cancelled' };
    batch.screenshot = { id: 'oldshot', type: 'image/png', size: png.size, width: 120, height: 80, source: 'screenshot' };
    const tx = d.transaction(['batches', 'blobs'], 'readwrite');
    tx.objectStore('batches').put(batch);
    tx.objectStore('blobs').put(png, 'oldcap');
    tx.objectStore('blobs').put(webm, 'oldclip');
    tx.objectStore('blobs').put(png, 'oldshot');
    await new Promise((res) => (tx.oncomplete = res));
  });
  await page.reload();
  await ready(page);

  await test.step('the old attachments render as normal thumbnails, no chip, no capture wording', async () => {
    await ui(page, '.pin').filter({ hasText: /^1$/ }).click();
    await waitThumbs(page, 4);
    await expect(ui(page, '.pop .thumb .role')).toHaveCount(0);
    await expect.poll(() => ui(page, '.pop .thumb img').evaluateAll((els) => els.map((e) => e.naturalWidth > 0))).toEqual([true, true, true]);
    await expect(ui(page, '.pop')).not.toContainText(/capture|screenshot/i);
    await page.keyboard.press('Escape');
    await page.keyboard.press('l');
    await expect(ui(page, '.panel')).not.toContainText(/capture|screenshot/i);
    await page.keyboard.press('Escape');
  });

  const md = await page.evaluate(() => window.__hitmark.getMarkdown());
  log(md.split('## 1.')[1]);
  expect(md).toContain('pasted) — reference: example of the desired result');
  expect(md).toContain('dropped) — reference: example of the desired result');
  expect(md).toContain('`attachments/01-c.png` (image/png, 120×80, area capture) — reference: example of the desired result');
  expect(md).toContain('`attachments/01-d.webm` (video/webm, 120×80, 2.5s, screen recording) — reference: example of the desired result');
  expect(md).toContain('Open the attachments before editing: they are references the user supplied');
  // 'area capture' as an old attachment's source label is the only mention left.
  expect(md.replace(/area capture\)/g, '')).not.toMatch(/captur|screenshot/i);
  const json = JSON.parse(await page.evaluate(() => window.__hitmark.getJSON()));
  expect(json.annotations[0].attachments.map((a) => a.file)).toEqual(['attachments/01-a.png', 'attachments/01-b.jpg', 'attachments/01-c.png', 'attachments/01-d.webm']);
  expect(json.annotations[0].attachments.some((a) => 'role' in a)).toBe(false);
  expect('screenshot' in json).toBe(false);

  await test.step('Copy for chat carries all four files; Clear keeps the blobs for undo, leaving the page frees them', async () => {
    await page.evaluate(() => (window.__hitmark.instance.companionUrl = 'http://127.0.0.1:9'));
    await page.evaluate(() => window.__hitmark.copy('chat'));
    const clip = await clipboard(page);
    expect(clip['text/plain']).toContain('`attachments/01-d.webm`');
    expect((clip['text/html'].match(/<img src="data:image\/(png|jpeg);base64,/g) || []).length).toBe(3);
    const blobKeys = () => page.evaluate(async () => {
      const r = indexedDB.open('hitmark');
      await new Promise((res) => (r.onsuccess = res));
      return new Promise((res) => (r.result.transaction('blobs').objectStore('blobs').getAllKeys().onsuccess = (e) => res(e.target.result.sort())));
    });
    await page.evaluate(() => window.__hitmark.instance.clearBatch());
    await page.evaluate(() => window.__hitmark.instance.hideToast());
    // The legacy batch screenshot is unreachable and goes now; the note's four files wait for a possible undo.
    await expect.poll(async () => (await blobKeys()).length).toBe(4);
    expect(await blobKeys()).toEqual(expect.arrayContaining(['oldcap', 'oldclip']));
    await page.evaluate(() => window.__hitmark.instance.undo());
    await expect(ui(page, '.pin')).toHaveCount(1);
    await ui(page, '.pin').filter({ hasText: /^1$/ }).click();
    await waitThumbs(page, 4);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__hitmark.instance.clearBatch());
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await expect.poll(async () => (await blobKeys()).length).toBe(0);
  });
  expect(errors).toEqual([]);
  await context.close();
});
