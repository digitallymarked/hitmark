// Copy output as the LLM reads it: areas that only partly overlap elements, ambiguous text edits,
// attachment roles. Reproduces the boxes from Mark's real paste on the demo at 1920×963.
import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save, fakeCapture, watchCapture, captureSnaps, dropImage, pasteImage, waitThumbs, clipboard } from './helpers.mjs';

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
const anns = (page) => page.evaluate(() => window.__dialNotes.batch().annotations);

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

  const md = await page.evaluate(() => window.__dialNotes.getMarkdown());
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
  const md = await page.evaluate(() => window.__dialNotes.getMarkdown());
  log(md.split('## 2.')[1]);
  expect(md).toContain(`\`${li.selector}\` ×4`);
  expect(md).toContain('"Unlimited projects"');
  expect(md).toContain('leading edge');
  expect(errors).toEqual([]);
  await context.close();
});

test('area notes get an automatic area capture (pin + outline in frame); when capture is impossible that is recorded', async ({ browser }) => {
  await test.step('headless has no tab capture: recorded as not attached, no error toast', async () => {
    const { context, page } = await open(browser);
    await markAreas(page);
    await expect.poll(async () => (await anns(page)).map((a) => a.autoCapture?.status)).toEqual(['unsupported', 'unsupported']);
    expect((await anns(page)).map((a) => a.attachments.length)).toEqual([0, 0]);
    await expect(ui(page, '.toast[data-tone=error]')).toHaveCount(0);
    const md = await page.evaluate(() => window.__dialNotes.getMarkdown());
    expect(md).toContain('Area capture: not attached (screen capture is not available in this browser');
    await context.close();
  });
  await test.step('with capture available: a cropped PNG is attached to each area, with pins and the outline in the frame', async () => {
    const { context, page } = await open(browser);
    await fakeCapture(page);
    await watchCapture(page);
    await markAreas(page);
    await expect.poll(async () => (await anns(page)).map((a) => a.autoCapture?.status)).toEqual(['ok', 'ok']);
    const a = await anns(page);
    for (const x of a) {
      const cap = x.attachments.find((t) => t.source === 'capture');
      expect(cap).toMatchObject({ type: 'image/png', role: 'capture', auto: true });
      expect(cap.width).toBeLessThan(400);
    }
    const snaps = await captureSnaps(page);
    log('capture frames:', JSON.stringify(snaps));
    expect(snaps.length).toBeGreaterThanOrEqual(2);
    for (const s of snaps) expect(s).toMatchObject({ mode: 'capture', toolbar: false, pop: false });
    expect(snaps.every((s) => s.pins >= 1 && s.marks >= 1)).toBe(true);
    const md = await page.evaluate(() => window.__dialNotes.getMarkdown());
    expect(md).toContain('area capture');
    await context.close();
  });
});

// Edit text mode: click a word (it is selected), then type around it.
async function editWord(page, sel, { prefix = '', replace = null, suffix = '' }, fx = 0.3) {
  const b = await page.locator(sel).first().boundingBox();
  await page.mouse.click(b.x + Math.min(b.width * fx, 60), b.y + b.height / 2);
  await expect(page.locator('dial-notes-edit')).toHaveCount(1);
  if (replace != null) await page.keyboard.type(replace);
  else {
    if (prefix) (await page.keyboard.press('ArrowLeft'), await page.keyboard.type(prefix));
    if (suffix) (await page.keyboard.press('End'), await page.keyboard.type(suffix));
  }
  await page.keyboard.press('Enter');
  await expect(page.locator('dial-notes-edit')).toHaveCount(0);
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

  const md = await page.evaluate(() => window.__dialNotes.getMarkdown());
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

test('attachment roles: pasted/dropped default to reference, captures to capture; chip toggle switches; copy says which is which', async ({ browser }) => {
  const { context, page, errors } = await open(browser, { viewport: { width: 1280, height: 800 } });
  await fakeCapture(page);
  await page.keyboard.press('c');
  const b = await page.locator('[data-testid=upgrade]').boundingBox();
  await page.mouse.click(b.x + 20, b.y + 10);
  await writeNote(page, 'Add icon inside');
  await pasteImage(page);
  await waitThumbs(page, 1);
  await dropImage(page);
  await waitThumbs(page, 2);
  await ui(page, '.pop .act').filter({ hasText: 'Capture' }).click();
  await waitThumbs(page, 3);
  const roles = () => page.evaluate(() => (window.__dialNotes.instance.active?.ann || window.__dialNotes.batch().annotations[0]).attachments.map((a) => [a.source, a.role]));
  expect(await roles()).toEqual([['paste', 'reference'], ['drop', 'reference'], ['capture', 'capture']]);

  await test.step('the chip shows the role and a click toggles it (keyboard reachable, labelled)', async () => {
    const chip = ui(page, '.pop .thumbs .thumb').nth(1).locator('.role');
    await expect(chip).toHaveText('Example');
    await expect(chip).toHaveAttribute('aria-label', /Reference: an example of the desired result/);
    await chip.click();
    await expect(chip).toHaveText('Capture');
    expect((await roles())[1]).toEqual(['drop', 'capture']);
    await chip.focus();
    await page.keyboard.press('Enter');
    await expect(chip).toHaveText('Example');
    expect((await roles())[1]).toEqual(['drop', 'reference']);
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  });
  await save(page);
  await page.keyboard.press('Escape');

  const md = await page.evaluate(() => window.__dialNotes.getMarkdown());
  log(md.split('## 1.')[1]);
  expect(md).toContain('pasted) — reference: example of the desired result');
  expect(md).toContain('dropped) — reference: example of the desired result');
  expect(md).toContain('area capture) — capture: shows the annotated spot');
  expect(md).toContain('"capture" attachments show the annotated spot as it is now; "reference" attachments are examples of the desired result');
  expect(md).not.toContain('Attachments show what each note points at');
  const json = JSON.parse(await page.evaluate(() => window.__dialNotes.getJSON()));
  expect(json.annotations[0].attachments.map((a) => a.role)).toEqual(['reference', 'reference', 'capture']);
  // Persisted: the role survives a reload.
  await page.evaluate(() => window.__dialNotes.instance.flush());
  await page.reload();
  await ready(page);
  expect(await page.evaluate(() => window.__dialNotes.batch().annotations[0].attachments.map((a) => a.role))).toEqual(['reference', 'reference', 'capture']);
  expect(errors).toEqual([]);
  await context.close();
});
