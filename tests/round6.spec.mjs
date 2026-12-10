// Fixes from Mark's sixth real round on the demo (1920×963): any file as an attachment, a point
// on a container's gap, notes without a description, the area-capture permission flow, and notes
// made with an older version (backfilled from the live DOM on Copy).
import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { ui, ready, writeNote, save, clipboard, toastText, waitThumbs } from './helpers.mjs';

const ORIGIN = 'http://127.0.0.1:4997';
const FILES = '/Users/markmarkov/.hermes/cache/scratch/dial-notes-testfiles';
const log = (...a) => console.log('   ', ...a);
const anns = (page) => page.evaluate(() => window.__dialNotes.batch().annotations);
const md = (page) => page.evaluate(() => window.__dialNotes.getMarkdown());

async function open(browser, { init } = {}) {
  const context = await browser.newContext({ viewport: { width: 1920, height: 963 } });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  if (init) await page.addInitScript(init);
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

const fileSpec = (name, type) => ({ name, type, b64: readFileSync(join(FILES, name)).toString('base64') });

// Drop real files (or a synthetic one of a given size) onto the open note.
async function dropFiles(page, files) {
  await page.evaluate(async (files) => {
    const dt = new DataTransfer();
    for (const f of files) {
      const data = f.b64 ? Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)) : new Uint8Array(f.size);
      dt.items.add(new File([data], f.name, { type: f.type }));
    }
    const pop = document.querySelector('dial-notes').shadowRoot.querySelector('.pop');
    pop.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
    pop.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
  }, files);
}

test('any file type attaches: PDF and Markdown as file cards (reference), inline text, page count, saved by the companion; >50 MB is refused with a toast', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await page.keyboard.press('c');
  await page.mouse.click(1500, 760);
  await writeNote(page, 'Follow the brief and the copy spec');
  await dropFiles(page, [fileSpec('billing-brief.pdf', 'application/pdf'), fileSpec('billing-copy-spec.md', 'text/markdown'), fileSpec('test-clip.mp4', 'video/mp4')]);
  await waitThumbs(page, 3);

  await test.step('documents show as compact file cards: icon, name, extension and size', async () => {
    const cards = ui(page, '.pop .thumbs .thumb[data-file]');
    await expect(cards).toHaveCount(2);
    await expect(cards.nth(0)).toContainText('billing-brief.pdf');
    await expect(cards.nth(0)).toContainText('PDF · 100 KB');
    await expect(cards.nth(1)).toContainText('billing-copy-spec.md');
    await expect(cards.nth(1)).toContainText('MD · 614 B');
    await expect(cards.nth(0).locator(':scope > .ic svg')).toHaveCount(1);
    await expect(ui(page, '.pop .thumbs .thumb video')).toHaveCount(1);
  });
  const [a] = (await anns(page)).length ? await anns(page) : [await page.evaluate(() => window.__dialNotes.instance.active.ann)];
  expect(a.attachments.map((x) => [x.name, x.role])).toEqual([['billing-brief.pdf', 'reference'], ['billing-copy-spec.md', 'reference'], ['test-clip.mp4', 'reference']]);
  expect(a.attachments[0].pages).toBe(2);

  await test.step('a file over 50 MB is not attached and says so', async () => {
    await dropFiles(page, [{ name: 'huge-export.zip', type: 'application/zip', size: 51 * 1024 * 1024 }]);
    await toastText(page, 'huge-export.zip is over 50 MB');
    await waitThumbs(page, 3);
  });
  await save(page);
  await page.keyboard.press('Escape');

  const m = await md(page);
  log(m.split('## 1.')[1]);
  expect(m).toMatch(/`attachments\/01-a\.pdf` \(billing-brief\.pdf, application\/pdf, 100 KB, 2 pages, dropped\)/);
  expect(m).toMatch(/`attachments\/01-b\.md` \(billing-copy-spec\.md, text\/markdown, 614 B, dropped\)/);
  expect(m).toContain('```md\n# Billing page: copy spec (test file)');
  expect(m).toContain('- [ ] Icons for the feature list (green check, 16px)\n```');
  expect(m).not.toMatch(/```pdf/);

  await test.step('Copy for chat with the companion saves every file and lists absolute paths', async () => {
    await page.evaluate(() => window.__dialNotes.copy('chat'));
    await toastText(page, 'Copied · Round 1');
    const text = (await clipboard(page))['text/plain'];
    const dir = /Saved batch: `(.+)\/notes\.md`/.exec(text)[1];
    expect(readdirSync(join(dir, 'attachments')).sort()).toEqual(['01-a.pdf', '01-b.md', '01-c.mp4']);
    expect(readFileSync(join(dir, 'attachments', '01-b.md'), 'utf8')).toBe(readFileSync(join(FILES, 'billing-copy-spec.md'), 'utf8'));
    expect(text).toContain(`\`${dir}/attachments/01-a.pdf\` (billing-brief.pdf, application/pdf, 100 KB, 2 pages, dropped)`);
  });
  expect(errors).toEqual([]);
  await context.close();
});

test('point in a container gap (Mark: #plan at 510,493): nearest element and insertion context between siblings', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await page.keyboard.press('c');
  await page.mouse.click(510, 493);
  await writeNote(page, 'Add payment methods here');
  await save(page);
  await page.keyboard.press('Escape');
  const [a] = await anns(page);
  log('insertion:', JSON.stringify(a.insertion), 'nearest:', a.nearest?.selector, a.nearest?.distance);
  expect(a.targets[0].selector).toBe('#plan');
  expect(a.nearest).toBeTruthy();
  expect(a.insertion).toMatchObject({ container: '#plan', axis: 'y', prev: { selector: '#plan > ul.features', gap: 8 }, next: { selector: '#plan > div.actions', gap: 16 } });
  const m = await md(page);
  log(m.split('## 1.')[1]);
  expect(m).toContain('Insertion point: inside `#plan`, between `#plan > ul.features` (ends 8px above) and `#plan > div.actions` (starts 16px below)');
  expect(m).toMatch(/Nearest element \(\d+px away\)/);
  expect(m).toContain('Text (container, truncated)');
  expect(m).not.toContain('Seats used');
  expect(errors).toEqual([]);
  await context.close();
});

test('notes without a description: an attachment counts as content, so Copy goes straight through; markdown says none, see attachments; areas list what they contain', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await page.keyboard.press('c');
  await drag(page, { x: 1274, y: 317, w: 87, h: 164 });
  await writeNote(page, 'Needs a breakdown of the amount becuse this is the total');
  await save(page);
  await drag(page, { x: 823, y: 561, w: 176, h: 113 });
  await dropFiles(page, [fileSpec('test-clip.mp4', 'video/mp4')]);
  await waitThumbs(page, 1);
  await save(page);
  await page.keyboard.press('Escape');

  await test.step('Copy copies directly: no "no description" warning for a note with an attachment', async () => {
    await page.evaluate(() => navigator.clipboard.writeText('untouched'));
    await page.keyboard.press('ControlOrMeta+Shift+C');
    await toastText(page, 'Copied · Round 1');
    await expect(ui(page, '.toast')).not.toContainText('no description');
    const text = (await clipboard(page))['text/plain'];
    expect(text).not.toBe('untouched');
    expect(text).toContain('**Note:** (none, see attachments)');
  });
  const m = await md(page);
  log(m.split('## 1.')[1]);
  expect(m.split('## 2.')[1]).toContain('**Note:** (none, see attachments)');
  expect(m).not.toContain('Fully contains only');
  // Mark's area 5 fully holds the 'Seats used' stat: it is named as what the box covers, and its own
  // children are not listed again as partial overlaps.
  const s2 = m.split('## 2.')[1];
  expect(s2).toContain('`#plan > div.stats > div.stat:nth-of-type(3)` "7 Seats used"');
  expect(s2).not.toContain('div.stat:nth-of-type(3) > b');
  expect(errors).toEqual([]);
  await context.close();
});

test('a note with no description and no attachments: Copy warns (Add / Copy anyway)', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await page.keyboard.press('c');
  await drag(page, { x: 1274, y: 317, w: 87, h: 164 });
  await writeNote(page, 'Needs a breakdown of the amount becuse this is the total');
  await save(page);
  await drag(page, { x: 823, y: 561, w: 176, h: 113 });
  await dropFiles(page, [fileSpec('test-clip.mp4', 'video/mp4')]);
  await waitThumbs(page, 1);
  await save(page);
  await page.keyboard.press('Escape');
  // Reopen note 2 and remove its only attachment: it stays in the round with nothing in it.
  await page.evaluate(() => window.__dialNotes.instance.focusAnn(window.__dialNotes.instance.batch.annotations[1]));
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  await ui(page, '.pop .thumb button[aria-label="Remove attachment"]').click();
  await waitThumbs(page, 0);
  await page.keyboard.press('Escape');
  await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');
  const list = await anns(page);
  expect(list.map((a) => [a.note, a.attachments.length])).toEqual([['Needs a breakdown of the amount becuse this is the total', 0], ['', 0]]);

  await test.step('Copy shows a non-blocking warning instead of copying', async () => {
    await page.evaluate(() => navigator.clipboard.writeText('untouched'));
    await page.keyboard.press('ControlOrMeta+Shift+C');
    const t = await toastText(page, '1 note has no description');
    expect(t).toContain('Add');
    expect(t).toContain('Copy anyway');
    expect((await clipboard(page))['text/plain']).toBe('untouched');
  });
  await test.step('Add opens that note', async () => {
    await ui(page, '.toast .btn').filter({ hasText: 'Add' }).click();
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await expect(ui(page, '.pop .num')).toHaveText('2');
    await page.keyboard.press('Escape');
  });
  await test.step('Copy anyway copies', async () => {
    await page.keyboard.press('ControlOrMeta+Shift+C');
    await toastText(page, '1 note has no description');
    await ui(page, '.toast .btn').filter({ hasText: 'Copy anyway' }).click();
    await toastText(page, 'Copied · Round 1');
  });
  expect((await md(page)).split('## 2.')[1]).toContain('**Note:** _(none)_');
  expect(errors).toEqual([]);
  await context.close();
});

test('nearest element is the smallest true edge distance (Mark: 510,493 in #plan after his text edits): the last feature li at ~9px, not the Upgrade button', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  // Mark's round had two text edits applied first: h1 "Billing page" and a longer lede.
  const word = async (sel, keys) => {
    const b = await page.locator(sel).first().boundingBox();
    await page.mouse.click(b.x + Math.min(b.width * 0.2, 60), b.y + b.height / 2);
    await page.locator('dial-notes-edit').waitFor();
    await keys();
    await page.keyboard.press('Enter');
    await page.locator('dial-notes-edit').waitFor({ state: 'detached' });
  };
  await page.keyboard.press('t');
  await word('main > h1', async () => (await page.keyboard.press('End'), await page.keyboard.type(' page')));
  await word('.lede', async () => (await page.keyboard.press('ControlOrMeta+a'), await page.keyboard.type('Your plan, seats and invoices in one place.')));
  await page.keyboard.press('Escape');
  expect(await page.locator('main > h1').innerText()).toBe('Billing page');
  expect(await page.locator('.lede').innerText()).toBe('Your plan, seats and invoices in one place.');

  // The geometry that misled the old metric: the li's text run sits ~16px away (inset by its
  // ::before bullet and line box), the button box exactly 16px, the li box itself ~8px.
  const geo = await page.evaluate(([x, y]) => {
    const d = (r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    const li = document.querySelector('#plan > ul.features > li:nth-of-type(4)');
    const range = document.createRange();
    range.selectNodeContents(li.firstChild);
    return { li: d(li.getBoundingClientRect()), run: d(range.getClientRects()[0]), button: d(document.querySelector('[data-testid="upgrade"]').getBoundingClientRect()) };
  }, [510, 493]);
  log('distances:', JSON.stringify(geo));
  expect(geo.run).toBeGreaterThan(geo.button);
  expect(geo.li).toBeLessThan(geo.button);

  await page.keyboard.press('c');
  await page.mouse.click(510, 493);
  await writeNote(page, 'Add payment methods here');
  await save(page);
  await page.keyboard.press('Escape');
  const a = (await anns(page)).find((x) => x.kind === 'point');
  log('nearest:', a.nearest?.selector, a.nearest?.distance, 'insertion prev gap:', a.insertion?.prev?.gap);
  expect(a.targets[0].selector).toBe('#plan');
  expect(a.nearest.selector).toBe('#plan > ul.features > li:nth-of-type(4)');
  expect(a.nearest.distance).toBeGreaterThanOrEqual(8);
  expect(a.nearest.distance).toBeLessThanOrEqual(9);
  expect(a.nearest.distance).toBe(a.insertion.prev.gap);
  const m = (await md(page)).split(/## \d+\. /).find((s) => s.includes('Add payment methods here'));
  log(m);
  expect(m).toMatch(/- Nearest element \((8|9)px away\):\n\s+- Selector: `#plan > ul\.features > li:nth-of-type\(4\)`/);
  expect(m).not.toContain('Upgrade to Team');
  expect(m).toContain('near li "Email support within 24h"');
  expect(errors).toEqual([]);
  await context.close();
});

test('an area that fully holds one element and partly overlaps another lists both, by name', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await page.evaluate(() => {
    const d = document.createElement('div');
    d.className = 'fx';
    d.style.cssText = 'display:flex;gap:8px;width:600px;margin:8px 0';
    d.innerHTML = '<button class="fx-btn" style="width:60px;height:30px;padding:0;margin:0">Go</button><p class="fx-p" style="margin:0;width:400px;height:30px">A long paragraph that the box only partly covers</p>';
    document.querySelector('main').prepend(d);
  });
  const b = await page.locator('.fx-btn').boundingBox();
  await page.keyboard.press('c');
  await drag(page, { x: Math.round(b.x) - 1, y: Math.round(b.y) - 1, w: 60 + 8 + 150 + 1, h: 32 });
  await writeNote(page, 'Make these one row');
  await save(page);
  await page.keyboard.press('Escape');
  const m = await md(page);
  log(m.split('## 1.')[1]);
  expect(m).toMatch(/- Contains \(fully inside the box\):\n  - `[^`]*button\.fx-btn` "Go"\n- Also overlaps parts of \(most specific elements under the box; repeated ones collapsed into one selector\):\n  - `[^`]*p\.fx-p` "A long paragraph/);
  expect(m).not.toContain('Fully contains only');
  expect(errors).toEqual([]);
  await context.close();
});

test('area capture asks once per page session, explains first, uses a one-click current-tab share, and offers Enable after a refusal', async ({ browser }) => {
  const { context, page, errors } = await open(browser, {
    init: () => {
      window.__gdm = [];
      if (navigator.mediaDevices) navigator.mediaDevices.getDisplayMedia = async (opts) => {
        window.__gdm.push(JSON.parse(JSON.stringify(opts)));
        throw new DOMException('Permission denied', 'NotAllowedError');
      };
    },
  });
  await page.keyboard.press('c');
  await drag(page, { x: 1274, y: 317, w: 87, h: 164 });
  await test.step('the first area explains what Save will ask for', async () => {
    await expect(ui(page, '.pop .caphint')).toBeVisible();
    await expect(ui(page, '.pop .caphint')).toContainText('Allow tab capture so areas include a screenshot');
  });
  await writeNote(page, 'First area');
  await save(page);
  await expect.poll(async () => (await anns(page))[0]?.autoCapture?.status).toBe('denied');
  const opts = await page.evaluate(() => window.__gdm);
  log('getDisplayMedia options:', JSON.stringify(opts));
  expect(opts).toHaveLength(1);
  expect(opts[0]).toMatchObject({ preferCurrentTab: true, selfBrowserSurface: 'include', video: { displaySurface: 'browser' }, audio: false });

  await test.step('after a refusal: no second prompt, no hint, the area says capture is off', async () => {
    await drag(page, { x: 823, y: 561, w: 176, h: 113 });
    await expect(ui(page, '.pop .caphint')).toBeHidden();
    await writeNote(page, 'Second area');
    await save(page);
    await expect.poll(async () => (await anns(page))[1]?.autoCapture?.status).toBe('off');
    expect(await page.evaluate(() => window.__gdm.length)).toBe(1);
    await page.keyboard.press('Escape');
  });
  const m = await md(page);
  expect(m).toContain('Area capture: not attached (tab capture was declined: the share prompt was dismissed or blocked).');
  expect(m).toContain('Area capture: not attached (tab capture is off for this session).');

  await test.step('Capture off · Enable shows in the list and in the toolbar menu', async () => {
    await page.keyboard.press('l');
    await expect(ui(page, '.panel .capoff')).toContainText('Capture off');
    await expect(ui(page, '.panel .capoff button')).toHaveText('Enable');
    await page.keyboard.press('Escape');
    await ui(page, '.more').click();
    await expect(ui(page, '.menu .capoff')).toContainText('Capture off');
    await page.keyboard.press('Escape');
  });
  await test.step('a reload in the same tab keeps it off (no prompt)', async () => {
    await page.reload();
    await ready(page);
    await page.keyboard.press('c');
    await drag(page, { x: 600, y: 600, w: 120, h: 40 });
    await expect(ui(page, '.pop .caphint')).toBeHidden();
    await writeNote(page, 'Third area');
    await save(page);
    await expect.poll(async () => (await anns(page))[2]?.autoCapture?.status).toBe('off');
    expect(await page.evaluate(() => window.__gdm.length)).toBe(0);
    await page.keyboard.press('Escape');
  });
  await test.step('Enable asks again (a click), turns capture on and fills in the visible areas', async () => {
    await page.evaluate(() => {
      window.__dialNotes.setStreamProvider(async () => {
        window.__gdm.push('enable');
        const c = document.createElement('canvas');
        c.width = innerWidth;
        c.height = innerHeight;
        const g = c.getContext('2d');
        (function draw() {
          g.fillStyle = '#ccc';
          g.fillRect(0, 0, c.width, c.height);
          requestAnimationFrame(draw);
        })();
        return c.captureStream(30);
      });
    });
    await page.keyboard.press('l');
    await ui(page, '.panel .capoff button').click();
    await expect.poll(async () => (await anns(page)).map((a) => a.autoCapture?.status), { timeout: 15_000 }).toEqual(['ok', 'ok', 'ok']);
    expect(await page.evaluate(() => window.__gdm)).toEqual(['enable']);
    await expect(ui(page, '.panel .capoff')).toHaveCount(0);
  });
  expect(errors).toEqual([]);
  await context.close();
});

test('notes made with an older version: Copy backfills from the live DOM, or says the details are unavailable', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  // Old shape: no schema version, no snippet/parent/occurrences on text edits, no autoCapture/overlaps on areas.
  await page.evaluate(async () => {
    const key = location.origin + location.pathname + location.search;
    const now = Date.now();
    const desc = (sel) => ({ selector: sel, tag: sel.split(' ').pop().replace(/[.#[].*/, ''), id: '', classes: [], attrs: {}, text: '', component: null, box: { x: 0, y: 0, w: 0, h: 0 } });
    const batch = {
      id: 'draft:' + key,
      pageKey: key,
      status: 'draft',
      round: 3,
      created: now,
      screenshot: null,
      annotations: [
        { id: 'old1', kind: 'text', note: '', created: now, attachments: [], targets: [desc('main > h1')], edit: { attr: null, textIndex: 0, before: 'Billing', after: 'Billing page', nodeBefore: 'Billing', nodeAfter: 'Billing page', segment: { before: 'Billing', after: 'Billing page' } } },
        { id: 'old2', kind: 'text', note: '', created: now, attachments: [], targets: [desc('main > h2.gone')], edit: { attr: null, textIndex: 0, before: 'Old heading', after: 'New heading', nodeBefore: 'Old heading', nodeAfter: 'New heading', segment: { before: 'Old heading', after: 'New heading' } } },
        { id: 'old3', kind: 'area', note: 'Bullets need icons', created: now, attachments: [], area: { x: 489, y: 368, w: 31, h: 127, vx: 489, vy: 368 }, anchor: { selector: '#plan', dx: 17, dy: 167 }, container: desc('#plan'), targets: [] },
      ],
    };
    await new Promise((res, rej) => {
      const r = indexedDB.open('dial-notes');
      r.onsuccess = () => {
        const tx = r.result.transaction('batches', 'readwrite');
        tx.objectStore('batches').put(batch);
        tx.oncomplete = res;
        tx.onerror = () => rej(tx.error);
      };
    });
  });
  await page.reload();
  await ready(page);
  expect(await page.locator('main > h1').innerText()).toBe('Billing page');
  await page.evaluate(() => window.__dialNotes.copy('chat'));
  await toastText(page, 'Copied · Round 3');
  const text = (await clipboard(page))['text/plain'];
  log(text.split('## 1.')[1]);
  const s1 = text.split('## 1.')[1].split('## 2.')[0];
  const s2 = text.split('## 2.')[1].split('## 3.')[0];
  const s3 = text.split('## 3.')[1];
  expect(s1).toContain('HTML before the edit: `<h1>Billing</h1>`');
  expect(s1).toContain('Parent: `main` (<main>)');
  expect(s1).toContain('"Billing" appears 2 times on this page');
  expect(s2).toContain('Details unavailable (note made with an older version)');
  expect(s2).not.toContain('HTML before the edit');
  expect(s3).toMatch(/`#plan > ul\.features > li` ×4/);
  expect(s3).toContain('Area capture: not attached (note made with an older version).');
  const saved = await anns(page);
  expect(saved[0].edit.html).toBe('<h1>Billing</h1>');
  expect(saved.every((a) => a.v >= 2)).toBe(true);
  expect(errors).toEqual([]);
  await context.close();
});
