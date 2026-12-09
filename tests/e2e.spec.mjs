// End-to-end, headless: script-tag + bookmarklet injection, point/area/element notes,
// attachments (paste, drop, fake tab capture, fake recording), IndexedDB persistence,
// and the copy targets: chat (1), paths (2), files (3, macOS), image (4), zip (5).
import { test, expect } from '@playwright/test';
import http from 'node:http';
import { readFile, mkdir, rm } from 'node:fs/promises';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { platform } from 'node:os';
import { ui, ready, fakeCapture, watchCapture, captureSnaps, pasteImage, dropImage, waitThumbs, writeNote, save, center, clipboard, toastText, idbSummary } from './helpers.mjs';

const COMPANION = 'http://127.0.0.1:4997';
const TEST_HOME = process.env.DIAL_NOTES_TEST_HOME;
const OUT = join(TEST_HOME, 'test-output');
const log = (...a) => console.log('   ', ...a);

test.beforeAll(async () => {
  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
});

test('script tag: point, area and element notes with attachments; copy targets 1-5', async ({ browser }) => {
  const context = await browser.newContext({ acceptDownloads: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: COMPANION });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  // A stale "Pins in capture: Off" from an older build must not hide pins any more.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded-ui')) return;
    sessionStorage.setItem('seeded-ui', '1');
    localStorage.setItem('dial-notes:v2:ui', JSON.stringify({ capturePins: false }));
  });
  await page.goto('/demo/');
  await ready(page);

  await test.step('shadow root exists and is open', async () => {
    const info = await page.evaluate(() => {
      const host = document.querySelector('dial-notes');
      return { host: !!host, shadow: !!host?.shadowRoot, mode: host?.shadowRoot?.mode, parent: host?.parentElement?.tagName, styles: host?.shadowRoot?.querySelectorAll('style').length };
    });
    log('shadow:', JSON.stringify(info));
    expect(info).toEqual({ host: true, shadow: true, mode: 'open', parent: 'HTML', styles: 1 });
  });

  await fakeCapture(page);
  await watchCapture(page);
  const up = await center(page, '[data-testid=upgrade]');
  const price = await center(page, '.price');
  const p1 = { x: up.x - 30, y: up.y - 4 };
  const p2 = { x: Math.round(price.box.x + 20), y: price.y };

  await test.step('point 1 on the upgrade button: note + pasted image + tab capture', async () => {
    await page.keyboard.press('c');
    await expect(ui(page, '.tb[data-action=point]')).toHaveAttribute('aria-pressed', 'true');
    await page.mouse.click(p1.x, p1.y);
    await writeNote(page, 'Make "Upgrade to Team" the obvious primary action; it competes with Compare plans.');
    await pasteImage(page);
    await waitThumbs(page, 1);
    await test.step('no "Pins in capture" control: pins are always captured', async () => {
      await expect(ui(page, '.pop [role=radiogroup]')).toHaveCount(0);
      await expect(ui(page, '[aria-label="Pins in capture"]')).toHaveCount(0);
      await expect(ui(page, '.pop')).not.toContainText(/pins in capture/i);
    });
    await ui(page, '.pop .act').filter({ hasText: 'Capture' }).click();
    await waitThumbs(page, 2);
    const snaps = await captureSnaps(page);
    log('capture frame:', JSON.stringify(snaps));
    expect(snaps[0]).toMatchObject({ mode: 'capture', pins: 1, toolbar: false, pop: false, panel: false });
    await save(page);
  });

  await test.step('point 2 on the price: note + dropped image', async () => {
    await page.mouse.click(p2.x, p2.y);
    await writeNote(page, 'Price is too heavy, drop it to 32px and align the "/ month" baseline.');
    await dropImage(page);
    await waitThumbs(page, 1);
    await save(page);
  });

  const stats = (await page.locator('.stats').boundingBox());
  const area = { x: Math.round(stats.x - 8), y: Math.round(stats.y - 8), w: Math.round(stats.width + 16), h: Math.round(stats.height + 16) };
  await test.step('area drag around the stats row', async () => {
    await page.mouse.move(area.x, area.y);
    await page.mouse.down();
    await page.mouse.move(area.x + area.w / 2, area.y + area.h / 2, { steps: 6 });
    await page.mouse.move(area.x + area.w, area.y + area.h, { steps: 6 });
    await page.mouse.up();
    await writeNote(page, 'These stats need more breathing room and a quieter label colour.');
    await save(page);
    await page.keyboard.press('Escape');
    await expect(ui(page, '.tb[data-action=point]')).toHaveAttribute('aria-pressed', 'false');
    // Saving an area attaches an area capture on its own: pins + the area outline in frame, no chrome.
    await expect.poll(() => page.evaluate(() => window.__dialNotes.batch().annotations[2].autoCapture?.status)).toBe('ok');
    const snaps = await captureSnaps(page);
    log('auto area capture frame:', JSON.stringify(snaps));
    expect(snaps[0]).toMatchObject({ mode: 'capture', pins: 3, marks: 1, toolbar: false, pop: false, panel: false });
  });

  await test.step('record a clip on the area note (fake stream, cropped)', async () => {
    await ui(page, '.pin').filter({ hasText: /^3$/ }).click();
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await ui(page, '.pop .act').filter({ hasText: 'Record' }).click();
    await expect(ui(page, '.toolbar')).toHaveAttribute('data-recording', '');
    await page.waitForTimeout(1500);
    const snaps = await captureSnaps(page);
    log('record frame:', JSON.stringify(snaps));
    expect(snaps[0]).toMatchObject({ mode: 'record', pins: 3, marks: 1, pop: false });
    await ui(page, '.recbar button').click();
    await waitThumbs(page, 2);
    await save(page);
  });

  await test.step('element pick (multi-select with Shift) on the nav', async () => {
    await page.keyboard.press('s');
    // Catcher covers the page in pick mode, so click by coordinates (as a user would).
    const a0 = await page.locator('.nav ul a').nth(0).boundingBox();
    const a2 = await page.locator('.nav ul a').nth(2).boundingBox();
    await page.keyboard.down('Shift');
    await page.mouse.click(a0.x + a0.width / 2, a0.y + a0.height / 2);
    await page.keyboard.up('Shift');
    await page.mouse.click(a2.x + a2.width / 2, a2.y + a2.height / 2);
    await writeNote(page, 'Nav items need a visible focus ring and more horizontal padding.');
    await save(page);
    await page.keyboard.press('Escape');
  });

  await test.step('annotated screenshot from the list panel', async () => {
    await page.keyboard.press('l');
    await expect(ui(page, '.panel[aria-label=Annotations]')).toHaveAttribute('data-open', '');
    await expect(ui(page, '.panel .item')).toHaveCount(4);
    await ui(page, '.panel-foot .btn').filter({ hasText: 'Screenshot' }).click();
    await page.waitForFunction(() => !!window.__dialNotes.batch().screenshot);
    // All four pins plus the area outline and the element note's box are in the frame; chrome is not.
    const snaps = await captureSnaps(page);
    log('screenshot frame:', JSON.stringify(snaps));
    expect(snaps[0]).toMatchObject({ mode: 'capture', pins: 4, marks: 2, toolbar: false, pop: false, panel: false });
  });

  await test.step('IndexedDB holds the draft batch and every blob; reload restores pins', async () => {
    await page.evaluate(() => window.__dialNotes.instance.flush());
    const idb = await idbSummary(page);
    log('IndexedDB:', JSON.stringify({ batches: idb.batches, blobs: idb.blobs }));
    const draft = idb.batches.find((b) => b.status === 'draft');
    expect(draft).toMatchObject({ n: 4, atts: 5, screenshot: true });
    expect(idb.blobs.length).toBe(6);
    expect(idb.blobs.map((b) => b.type).sort()).toEqual(['image/jpeg', 'image/png', 'image/png', 'image/png', 'image/png', 'video/webm']);
    await page.reload();
    await ready(page);
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(4);
  });

  let md = '';
  await test.step('target 1: Copy for chat (companion on: saves, absolute paths in text/plain, images inline in text/html)', async () => {
    await ui(page, '.send .go').click();
    const text = await toastText(page, 'Files saved to');
    log('toast:', text);
    expect(text).toContain('Copied · Round 1');
    expect(text).not.toContain('Keep editing');
    const clip = await clipboard(page);
    md = clip['text/plain'];
    expect(Object.keys(clip).sort()).toEqual(['text/html', 'text/plain']);
    // Every attachment path in the plain text is absolute and exists in the test inbox.
    const abs = [...md.matchAll(/`([^`]+\/attachments\/[\w.-]+)`/g)].map((m) => m[1]);
    log('absolute paths in text/plain:', abs.length);
    expect(abs.length).toBe(6);
    for (const p of abs) {
      expect(p.startsWith(join(TEST_HOME, 'inbox')), p).toBe(true);
      expect(existsSync(p), p).toBe(true);
    }
    expect(md).not.toMatch(/`attachments\//);
    expect(md).not.toContain('Attachments not included');
    expect(md).toMatch(/^- Page: `http:\/\/127\.0\.0\.1:4997\/demo\/`$/m);
    expect(md).toMatch(/Computed style: color #[0-9a-f]{6} · background #[0-9a-f]{6}/);
    expect(clip['text/html']).toContain(`${dirname(dirname(abs[0]))}/attachments/`);
    for (const s of [
      'Route: `/demo/`',
      'Viewport: 1280×800',
      `Where: page (${p1.x}, ${p1.y}) · viewport (${p1.x}, ${p1.y})`,
      'Selector: `button[data-testid="upgrade"]`',
      'Make "Upgrade to Team" the obvious primary action',
      `Where: page (${p2.x}, ${p2.y})`,
      'Price is too heavy',
      `Where: page x=${area.x} y=${area.y} w=${area.w} h=${area.h}`,
      '`#plan > div.stats`',
      'These stats need more breathing room',
      'Nav items need a visible focus ring',
      'Selector: `nav[data-testid="top-nav"] > ul > li:nth-of-type(1) > a`',
      'Text: "Overview"',
      'Text: "Billing"',
      'attachments/01-a.png',
      'attachments/01-b.png',
      'attachments/02-a.jpg',
      'attachments/03-a.png',
      'attachments/03-b.webm',
      'attachments/annotated-screenshot.png',
    ])
      expect(md, s).toContain(s);
    const imgs = (clip['text/html'].match(/<img src="data:image\/(png|jpeg);base64,/g) || []).length;
    log(`html flavour: ${clip['text/html'].length} chars, ${imgs} inline images`);
    expect(imgs).toBe(5);
    // Copy never clears: all four pins stay, now in the quiet copied style.
    expect(await page.evaluate(() => window.__dialNotes.history().length)).toBe(0);
    expect(await page.evaluate(() => window.__dialNotes.batch().annotations.length)).toBe(4);
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(4);
    await expect(ui(page, '.pin[data-copied]')).toHaveCount(4);
    expect(await page.evaluate(() => window.__dialNotes.round())).toEqual({ round: 1, copied: true, copies: 1 });
  });

  await test.step('target 5: Export .zip (E) is a valid archive', async () => {
    const dl = page.waitForEvent('download');
    await page.keyboard.press('e');
    const download = await dl;
    const zipPath = join(OUT, download.suggestedFilename());
    await download.saveAs(zipPath);
    const listing = execFileSync('unzip', ['-l', zipPath], { encoding: 'utf8' });
    log('unzip -l:\n' + listing.split('\n').map((l) => '      ' + l).join('\n'));
    for (const n of ['notes.md', 'batch.json', 'attachments/01-a.png', 'attachments/01-b.png', 'attachments/02-a.jpg', 'attachments/03-a.png', 'attachments/03-b.webm', 'attachments/annotated-screenshot.png']) expect(listing).toContain(n);
    execFileSync('unzip', ['-tq', zipPath]); // CRC check; throws on corruption
    const notes = execFileSync('unzip', ['-p', zipPath, 'notes.md'], { encoding: 'utf8' });
    expect(notes).toContain('These stats need more breathing room');
  });

  await test.step('target 4: Copy image (annotated screenshot as PNG, keeps the batch)', async () => {
    await ui(page, '.send .more').click();
    await ui(page, '.mi[data-target=image]').click();
    await toastText(page, 'Copied image');
    const clip = await clipboard(page);
    log('image clipboard:', JSON.stringify(clip));
    expect(clip['image/png'].size).toBeGreaterThan(1000);
    expect(await page.evaluate(() => window.__dialNotes.batch().annotations.length)).toBe(4);
  });

  await test.step('target 2: Copy with file paths (companion saves to the inbox)', async () => {
    await ui(page, '.send .more').click();
    await expect(ui(page, '.mi[data-target=paths]')).toBeEnabled();
    await ui(page, '.mi[data-target=paths]').click();
    log('toast:', await toastText(page, 'copied paths'));
    const clip = await clipboard(page);
    const text = clip['text/plain'];
    const paths = [...text.matchAll(/`(\/[^`]+\/attachments\/[\w.-]+)`/g)].map((m) => m[1]);
    log('absolute attachment paths:', paths.length);
    expect(paths.length).toBeGreaterThanOrEqual(5);
    for (const p of paths) expect(existsSync(p), p).toBe(true);
    const dir = dirname(dirname(paths[0]));
    expect(dir.startsWith(join(TEST_HOME, 'inbox'))).toBe(true);
    for (const f of ['notes.md', 'batch.json']) expect(existsSync(join(dir, f))).toBe(true);
    const notes = readFileSync(join(dir, 'notes.md'), 'utf8');
    // notes.md on disk uses relative paths that resolve from its folder
    for (const m of notes.matchAll(/`(attachments\/[\w.-]+)`/g)) expect(existsSync(join(dir, m[1])), m[1]).toBe(true);
    log('inbox dir:', dir);
  });

  await test.step('target 3: Copy files (macOS pasteboard file URLs, read back)', async () => {
    test.skip(platform() !== 'darwin', 'macOS only');
    let before = null;
    try {
      before = execFileSync('pbpaste', { encoding: 'utf8' });
    } catch {}
    try {
      await ui(page, '.send .more').click();
      await ui(page, '.mi[data-target=files]').click();
      log('toast:', await toastText(page, 'to the pasteboard'));
      const result = await page.evaluate(() => window.__dialNotes.lastResult);
      expect(result.target).toBe('files');
      // Independent read-back from Node, not from the companion.
      const read = execFileSync(
        'osascript',
        ['-l', 'JavaScript', '-e', `ObjC.import('AppKit'); const r = $.NSPasteboard.generalPasteboard.readObjectsForClassesOptions($.NSArray.arrayWithObject($.NSURL), $.NSDictionary.dictionary); const o = []; for (let i = 0; i < r.count; i++) o.push(ObjC.unwrap(r.objectAtIndex(i).path)); JSON.stringify(o)`],
        { encoding: 'utf8' },
      );
      const files = JSON.parse(read);
      log('pasteboard file URLs:', files.map((f) => f.replace(TEST_HOME, '$TEST_HOME')).join(', '));
      expect(files[0].endsWith('/notes.md')).toBe(true);
      expect(files.length).toBe(7); // notes.md + 6 attachments (incl. the automatic area capture)
      for (const f of files) expect(statSync(f).size).toBeGreaterThan(0);
    } finally {
      if (before != null) execFileSync('pbcopy', { input: before }); // restore the user's text clipboard
    }
  });

  await test.step('complete round (archive all) moves it to History; empty round asks before copying', async () => {
    await page.keyboard.press('l');
    await ui(page, '.panel-foot .btn').filter({ hasText: 'Complete round' }).click();
    await expect(ui(page, '.confirm')).toHaveAttribute('data-open', '');
    await ui(page, '.confirm .btn').filter({ hasText: 'Archive all' }).click();
    await toastText(page, 'Round 1 archived · Round 2 started');
    expect(await page.evaluate(() => window.__dialNotes.round().round)).toBe(2);
    await page.keyboard.press('l');
    await ui(page, '.tabs button').filter({ hasText: 'History' }).click();
    await expect(ui(page, '.panel .item')).toHaveCount(1);
    log('history item:', (await ui(page, '.panel .item').first().innerText()).replace(/\s+/g, ' '));
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
      window.__dialNotes.instance.ui.target = 'chat';
      window.__dialNotes.instance.renderGo();
    });
    await ui(page, '.send .go').click();
    expect(await toastText(page, 'This round has nothing to copy.')).toContain('Copy anyway');
  });

  await context.close();
  expect(errors, errors.join('\n')).toEqual([]);
  // Keep the exact copied Markdown for the report / README.
  await (await import('node:fs/promises')).writeFile(join(OUT, 'copied-for-chat.md'), md);
});

test('companion offline shows a clear error and Copy for chat still works', async ({ browser }) => {
  const context = await browser.newContext();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: COMPANION });
  const page = await context.newPage();
  await page.goto('/demo/');
  await ready(page);
  await page.evaluate(() => (window.__dialNotes.instance.companionUrl = 'http://127.0.0.1:9'));
  await page.keyboard.press('c');
  const t = await center(page, 'h1');
  await page.mouse.click(t.x, t.y);
  await writeNote(page, 'Heading is fine, just checking offline handling.');
  await save(page);
  await page.keyboard.press('Escape');
  await ui(page, '.send .more').click();
  await expect(ui(page, '.mi[data-target=paths]')).toBeDisabled();
  await expect(ui(page, '.mi[data-target=paths] .d')).toHaveText('Companion offline · npm run serve');
  await page.keyboard.press('Escape');
  await page.evaluate(() => {
    window.__dialNotes.instance.ui.target = 'paths';
    window.__dialNotes.instance.renderGo();
  });
  await ui(page, '.send .go').click();
  const msg = await toastText(page, 'Companion not running');
  log('offline toast:', msg);
  expect(msg).toContain('Companion not running at http://127.0.0.1:9');
  expect(await page.evaluate(() => window.__dialNotes.batch().annotations.length)).toBe(1); // nothing archived
  await page.evaluate(() => window.__dialNotes.copy('chat'));
  expect((await clipboard(page))['text/plain']).toContain('Heading is fine');
  expect((await clipboard(page))['text/plain']).not.toContain('Attachments not included'); // nothing attached

  // With an image attached, the offline plain text keeps relative paths and says so; the toast hints.
  await ui(page, '.pin').filter({ hasText: /^1$/ }).click();
  await pasteImage(page);
  await waitThumbs(page, 1);
  await save(page);
  await page.evaluate(() => window.__dialNotes.copy('chat'));
  const toast = await toastText(page, 'Image not included in plain-text paste - start companion or use Copy image/Export');
  log('offline chat toast:', toast);
  const clip = await clipboard(page);
  expect(clip['text/plain']).toContain('**Attachments not included:**');
  expect(clip['text/plain']).toContain('`attachments/01-a.png`');
  expect(clip['text/plain']).not.toMatch(/`\/[^`]*attachments\//);
  expect((clip['text/html'].match(/<img src="data:image\/png;base64,/g) || []).length).toBe(1);
  await context.close();
});

test("Mark's round: usage table area, footer links area, point on the background", async ({ browser }) => {
  const context = await browser.newContext();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: COMPANION });
  const page = await context.newPage();
  await page.goto('/demo/');
  await ready(page);
  const drag = async (r) => {
    await page.mouse.move(r.x, r.y);
    await page.mouse.down();
    await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2, { steps: 5 });
    await page.mouse.move(r.x + r.w, r.y + r.h, { steps: 5 });
    await page.mouse.up();
  };
  await page.keyboard.press('c');
  const t = await page.locator('#usage table').boundingBox();
  await drag({ x: Math.round(t.x - 6), y: Math.round(t.y - 6), w: Math.round(t.width + 12), h: Math.round(t.height + 12) });
  await writeNote(page, 'Table rows feel cramped.');
  await save(page);
  await page.locator('footer').scrollIntoViewIfNeeded();
  const a = await page.locator('footer a').nth(0).boundingBox();
  const b = await page.locator('footer a').nth(1).boundingBox();
  await drag({ x: Math.round(a.x - 4), y: Math.round(Math.min(a.y, b.y) - 4), w: Math.round(b.x + b.width - a.x + 8), h: Math.round(Math.max(a.height, b.height) + 8) });
  await writeNote(page, 'Links need more contrast.');
  await save(page);
  await page.evaluate(() => scrollTo(0, 0));
  await page.mouse.click(81, 100);
  await writeNote(page, 'This color and these fonts');
  await pasteImage(page);
  await waitThumbs(page, 1);
  await save(page);
  await page.keyboard.press('Escape');

  const anns = await page.evaluate(() => window.__dialNotes.batch().annotations);
  // Footer links: parallel, anchored selectors.
  expect(anns[1].targets.map((x) => x.selector)).toEqual(['footer > a:nth-of-type(1)', 'footer > a:nth-of-type(2)']);
  // Every selector in the batch is anchored and matches exactly one element.
  const sels = anns.flatMap((x) => [...x.targets, ...(x.nearest ? [x.nearest] : []), ...(x.container ? [x.container] : [])].map((t) => t.selector));
  const counts = await page.evaluate((ss) => ss.map((s) => document.querySelectorAll(s).length), sels);
  log('selectors:', sels.join(' | '));
  expect(counts.every((n) => n === 1), JSON.stringify(counts)).toBe(true);
  for (const s of sels) expect(s, s).toMatch(/^(#|body|html|footer|nav|main|aside|header|section|form|[a-z0-9-]+\[data-)/);
  // Point on the background: container target, nearest meaningful element, computed style.
  const p = anns[2];
  expect(p.targets[0]).toMatchObject({ tag: 'body', container: true });
  expect(p.targets[0].text.length).toBeLessThanOrEqual(60);
  expect(p.targets[0].style).toMatchObject({ background: '#fafafa', bgFrom: null, color: '#111111', fontSize: '15px' });
  expect(p.nearest).toBeTruthy();
  log('nearest:', p.nearest.selector, p.nearest.distance + 'px', JSON.stringify(p.nearest.style));
  // Nearest text here is the nav logo; its transparent background resolves to the nav's.
  expect(p.nearest.distance).toBeLessThanOrEqual(160);
  expect(p.nearest.style.bgFrom).toBeTruthy();
  expect(p.nearest.style.background).toMatch(/^#[0-9a-f]{6}$/);

  const md = await page.evaluate(() => window.__dialNotes.getMarkdown());
  expect(md).toContain('Text (container, truncated):');
  expect(md).toContain('Nearest element (');
  expect(md).toContain(`(from \`${p.nearest.style.bgFrom}\`)`);
  expect(md).toContain('`footer > a:nth-of-type(2)` "Privacy"');
  await context.close();
});

test('selector generator: siblings get parallel paths anchored on a stable ancestor', async ({ page }) => {
  await page.goto('/demo/');
  await ready(page);
  const out = await page.evaluate(() => {
    const sel = window.__dialNotes.selectorFor;
    const one = [...document.querySelectorAll('footer a')].map(sel);
    // A second footer makes `footer` ambiguous: both must re-anchor on <main> and stay parallel.
    const f = document.createElement('footer');
    f.innerHTML = '<div><p><a href="#a">One</a> <a href="#b">Two</a></p></div>';
    document.querySelector('main').append(f);
    const all = [...document.querySelectorAll('footer a')];
    const two = all.map(sel);
    return { one, two, unique: two.map((s, i) => document.querySelectorAll(s).length === 1 && document.querySelector(s) === all[i]) };
  });
  log('one footer:', out.one.join(' | '));
  log('two footers:', out.two.join(' | '));
  expect(out.one).toEqual(['footer > a:nth-of-type(1)', 'footer > a:nth-of-type(2)']);
  expect(out.two).toEqual([
    'main > footer:nth-of-type(1) > a:nth-of-type(1)',
    'main > footer:nth-of-type(1) > a:nth-of-type(2)',
    'main > footer:nth-of-type(2) > div > p > a:nth-of-type(1)',
    'main > footer:nth-of-type(2) > div > p > a:nth-of-type(2)',
  ]);
  expect(out.unique).toEqual([true, true, true, true]);
});

test('bookmarklet injection into another localhost origin (CORS to companion)', async ({ browser, request }) => {
  // A separate "app" server on another port, serving the demo WITHOUT the script tag.
  const html = (await readFile(new URL('../demo/index.html', import.meta.url), 'utf8')).replace(/<script src="\/dial-notes\.js"[^>]*><\/script>/, '');
  expect(html).not.toContain('dial-notes.js');
  const app = http.createServer((req, res) => res.writeHead(200, { 'Content-Type': 'text/html' }).end(html));
  await new Promise((r) => app.listen(4996, '127.0.0.1', r));
  try {
    const index = await (await request.get('/')).text();
    const href = index.match(/<a class="bm" href="([^"]+)"/)[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    expect(href.startsWith('javascript:')).toBe(true);
    log('bookmarklet:', href);

    const context = await browser.newContext();
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://127.0.0.1:4996' });
    const page = await context.newPage();
    await page.goto('http://127.0.0.1:4996/');
    expect(await page.evaluate(() => !!window.__dialNotes)).toBe(false);
    await page.evaluate(href.slice('javascript:'.length)); // same code a bookmark click runs
    await ready(page);
    expect(await page.evaluate(() => !!document.querySelector('dial-notes').shadowRoot)).toBe(true);
    expect(await page.evaluate(() => window.__dialNotes.instance.companionUrl)).toBe(COMPANION);

    await page.keyboard.press('c');
    const b = await center(page, '[data-testid=upgrade]');
    await page.mouse.click(b.x, b.y);
    await writeNote(page, 'Injected via bookmarklet.');
    await save(page);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__dialNotes.copy('paths')); // cross-origin multipart POST
    const res = await page.evaluate(() => window.__dialNotes.lastResult);
    log('cross-origin save:', JSON.stringify(res));
    expect(res.target).toBe('paths');
    expect(existsSync(join(res.detail, 'notes.md'))).toBe(true);
    expect((await clipboard(page))['text/plain']).toContain('Injected via bookmarklet.');

    // Clicking the bookmark again toggles instead of mounting twice.
    await page.evaluate(href.slice('javascript:'.length));
    expect(await page.evaluate(() => document.querySelectorAll('dial-notes').length)).toBe(1);
    await expect(ui(page, '.toolbar')).toHaveAttribute('data-collapsed', '');
    await context.close();
  } finally {
    app.close();
  }
});

test('companion rejects non-localhost origins', async ({ request }) => {
  const bad = await request.post('/api/save', { headers: { Origin: 'https://evil.example' }, multipart: { batch: '{"annotations":[]}' } });
  expect(bad.status()).toBe(403);
  const ok = await request.get('/api/health', { headers: { Origin: 'http://localhost:3000' } });
  expect(ok.headers()['access-control-allow-origin']).toBe('http://localhost:3000');
  log('evil origin ->', bad.status(), '| localhost:3000 ACAO ->', ok.headers()['access-control-allow-origin']);
});

test('round lifecycle: copy keeps pins, new-since-copy, changed + detached, resolve/undo, complete + carry, reloads', async ({ browser }) => {
  const context = await browser.newContext();
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: COMPANION });
  const page = await context.newPage();
  await page.goto('/demo/');
  await ready(page);
  const note = async (sel, text, dx = 0) => {
    const c = await center(page, sel);
    await page.mouse.click(c.x + dx, c.y);
    await writeNote(page, text);
    await save(page);
  };
  await page.keyboard.press('c');
  await note('h1', 'Heading weight.');
  await note('.lede', 'Lede copy.');
  await note('[data-testid=upgrade]', 'Button label.');
  await page.keyboard.press('Escape');

  await test.step('copy keeps every pin and marks them copied', async () => {
    await page.evaluate(() => window.__dialNotes.copy('chat'));
    expect(await toastText(page, 'Copied · Round 1')).not.toContain('Keep editing');
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(3);
    await expect(ui(page, '.pin[data-copied]')).toHaveCount(3);
    await page.keyboard.press('l');
    await expect(ui(page, '.panel-title span')).toContainText('Round 1 · copied');
    await page.keyboard.press('Escape');
  });

  await test.step('a note added after the copy is "new since copy"; next copy offers only new / all', async () => {
    await page.keyboard.press('c');
    await note('.price', 'Price weight, new after copy.');
    await page.keyboard.press('Escape');
    await expect(ui(page, '.pin[data-new]')).toHaveCount(1);
    await ui(page, '.send .go').click();
    await expect(ui(page, '.confirm')).toHaveAttribute('data-open', '');
    await expect(ui(page, '.confirm .btn.primary')).toHaveText('Copy only new (1)');
    await ui(page, '.confirm .btn.primary').click();
    await toastText(page, 'Copied · Round 1');
    const md = (await clipboard(page))['text/plain'];
    expect(md).toContain('Price weight, new after copy.');
    expect(md).not.toContain('Heading weight.');
    expect(md).toContain('## 4. ');
    expect(md).toContain('only notes added since the last copy');
    await expect(ui(page, '.pin[data-copied]')).toHaveCount(4);
  });

  await test.step('DOM mutation flags the changed target; a removed target detaches (never cleared)', async () => {
    await page.evaluate(() => (document.querySelector('h1').textContent = 'Billing & plans'));
    await expect(ui(page, '.pin[data-changed]')).toHaveCount(1, { timeout: 3000 });
    await page.evaluate(() => document.querySelector('.lede').remove());
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(3, { timeout: 3000 });
    const anns = await page.evaluate(() => window.__dialNotes.batch().annotations.map((a) => ({ changed: !!a.changed, detached: !!a.detached })));
    expect(anns).toEqual([{ changed: true, detached: false }, { changed: false, detached: true }, { changed: false, detached: false }, { changed: false, detached: false }]);
    await page.keyboard.press('l');
    await expect(ui(page, '.sec[data-sec=detached]')).toContainText('Detached');
    await expect(ui(page, '.irow').filter({ hasText: 'Lede copy.' })).toHaveCount(1);
    await expect(ui(page, '.irow').filter({ hasText: 'Heading weight.' }).locator('.tag[data-tone=changed]')).toHaveText('Changed, check it');
    await page.keyboard.press('Escape');
  });

  await test.step('resolve from the popover, undo, and R on a focused pin', async () => {
    await ui(page, '.pin').filter({ hasText: /^3/ }).click();
    await ui(page, '.pop .btn').filter({ hasText: 'Resolve' }).click();
    await toastText(page, 'Resolved note 3');
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(2);
    await ui(page, '.toast .btn').filter({ hasText: 'Undo' }).click();
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(3);
    await ui(page, '.pin').filter({ hasText: /^4/ }).focus();
    await page.keyboard.press('r');
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(2);
    await page.keyboard.press('l');
    await expect(ui(page, '.sec[data-sec=resolved]')).toContainText('Resolved (1)');
    await page.keyboard.press('Escape');
  });

  await test.step('rounds persist across reloads', async () => {
    await page.evaluate(() => window.__dialNotes.instance.flush());
    await page.reload();
    await ready(page);
    expect(await page.evaluate(() => window.__dialNotes.round())).toEqual({ round: 1, copied: true, copies: 2 });
    const st = await page.evaluate(() => window.__dialNotes.batch().annotations.map((a) => [!!a.resolved, !!a.copiedAt]));
    expect(st).toEqual([[false, true], [false, true], [false, true], [true, true]]);
    // The reload restored the removed .lede, so it re-attaches; the h1 "changed" flag is sticky.
    await expect(ui(page, '.pin[data-copied]:not([data-hidden])')).toHaveCount(3);
    await expect(ui(page, '.pin[data-changed]')).toHaveCount(1);
  });

  await test.step('complete round with unresolved notes: carry them into Round 2 (default)', async () => {
    await page.keyboard.press('l');
    await ui(page, '.panel-foot .btn').filter({ hasText: 'Complete round' }).click();
    await expect(ui(page, '.confirm b')).toHaveText('Complete Round 1?');
    await expect(ui(page, '.confirm .btn.primary')).toHaveText('Carry unresolved into next round');
    await expect(ui(page, '.confirm .btn.primary')).toBeFocused();
    await page.keyboard.press('Enter');
    await toastText(page, 'Round 1 archived · Round 2 started');
    expect(await page.evaluate(() => window.__dialNotes.round())).toEqual({ round: 2, copied: false, copies: 0 });
    const carried = await page.evaluate(() => window.__dialNotes.batch().annotations.map((a) => a.note));
    expect(carried).toEqual(['Heading weight.', 'Lede copy.', 'Button label.']);
    expect(await page.evaluate(() => window.__dialNotes.history().map((h) => [h.round, h.status, h.annotations.length, h.carried]))).toEqual([[1, 'round', 4, 3]]);
    await page.reload();
    await ready(page);
    expect(await page.evaluate(() => window.__dialNotes.round().round)).toBe(2);
    expect(await page.evaluate(() => window.__dialNotes.history().length)).toBe(1);
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(3);
    await expect(ui(page, '.pin[data-copied]')).toHaveCount(0);
  });
  await context.close();
});
