// Reproduce Mark's real round on the demo at 1920×963 and print the Copy for chat text/plain.
//
//   node scripts/repro-mark-round.mjs [url] [out]   (default: the frozen fixture tests/fixtures/demo via its own companion on 4998 with your HITMARK_HOME (default ~/.hitmark); needs dist/ built)
//
// Round 6: two text edits (h1, lede), a point in #plan's gap, two areas (one with no note and a
// dropped video), and a note with a PDF brief and a Markdown spec attached.
//
// Headless Chromium has no tab capture, so the area captures are fed by a stand-in stream: each
// frame is a Playwright page.screenshot() of the same page, taken while the overlay hides its chrome
// (the same seam the tests use, setStreamProvider). The pixels are the real page, pins and outline.
import { chromium } from '@playwright/test';
import { startFixtureCompanion } from './fixture-companion.mjs';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const FIXTURE = process.argv[2] ? null : await startFixtureCompanion(4998, {});
const URL_ = process.argv[2] || FIXTURE.url;
const OUT = process.argv[3] || null;
const FILES = process.env.HITMARK_TESTFILES || '/Users/markmarkov/.hermes/cache/scratch/dial-notes-testfiles';
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1920, height: 963 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(URL_).origin });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.exposeBinding('__dnShot', async ({ page }) => (await page.screenshot({ type: 'png' })).toString('base64'));
await page.goto(URL_);
await page.waitForFunction(() => window.__hitmark && window.__hitmark.instance);
await page.evaluate(() => window.__hitmark.ready);
await page.evaluate(() =>
  window.__hitmark.setStreamProvider(async () => {
    const c = document.createElement('canvas');
    c.width = innerWidth;
    c.height = innerHeight;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    const root = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.root');
    const stream = c.captureStream(30);
    let live = true;
    stream.getVideoTracks()[0].addEventListener('ended', () => (live = false));
    (async () => {
      while (live) {
        if (!root.hasAttribute('data-capturing')) {
          await new Promise((r) => setTimeout(r, 20));
          continue;
        }
        const img = new Image();
        img.src = 'data:image/png;base64,' + (await window.__dnShot());
        await img.decode();
        g.drawImage(img, 0, 0, c.width, c.height);
      }
    })();
    return stream;
  }),
);

const word = async (sel, fx, keys) => {
  const b = await page.locator(sel).first().boundingBox();
  await page.mouse.click(b.x + Math.min(b.width * fx, 60), b.y + b.height / 2);
  await page.locator('hitmark-edit').waitFor();
  await keys();
  await page.keyboard.press('Enter');
  await page.locator('hitmark-edit').waitFor({ state: 'detached' });
};
const drag = async (r) => {
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2, { steps: 4 });
  await page.mouse.move(r.x + r.w, r.y + r.h, { steps: 4 });
  await page.mouse.up();
};
const pop = (s) => page.locator(`hitmark .pop ${s}`);
const saveNote = async () => {
  await pop('textarea').press('ControlOrMeta+Enter');
  await page.waitForFunction(() => !document.querySelector('hitmark-overlay').shadowRoot.querySelector('.pop').hasAttribute('data-open'), null, { timeout: 5000 }).catch(async (e) => {
    console.error(await page.evaluate(() => { const i = window.__hitmark.instance; return JSON.stringify({ active: i.active && i.active.ann.kind, note: i.popNote.value, n: i.batch.annotations.length, focus: i.shadow.activeElement && i.shadow.activeElement.className, toast: i.toast.innerText }); }));
    throw e;
  });
};
// Let an area's automatic capture finish first: while it grabs a frame the overlay hides its chrome.
const captured = () => page.waitForFunction(() => window.__hitmark.batch().annotations.every((a) => a.kind !== 'area' || (a.autoCapture && a.autoCapture.status !== 'pending')), null, { timeout: 15_000 });
const dropFiles = async (specs) => {
  const files = specs.map(([name, type]) => ({ name, type, b64: readFileSync(join(FILES, name)).toString('base64') }));
  await page.evaluate(async (files) => {
    const dt = new DataTransfer();
    for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
    const el = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.pop');
    el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
    el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
  }, files);
  await page.waitForFunction((n) => document.querySelector('hitmark-overlay').shadowRoot.querySelectorAll('.pop .thumbs .thumb').length >= n, files.length);
};

// Text edits: h1 Billing → "Billing page", and the lede.
await page.keyboard.press('t');
await word('main > h1', 0.3, async () => (await page.keyboard.press('End'), await page.keyboard.type(' page')));
await word('.lede', 0.2, async () => (await page.keyboard.press('ControlOrMeta+a'), await page.keyboard.type('Your plan, seats and invoices in one place.')));
await page.keyboard.press('Escape');

await page.keyboard.press('c');
// A point in #plan's gap, between the feature list and the actions.
await page.mouse.click(510, 493);
await pop('textarea').fill('Add payment methods here');
await saveNote();
// Area over the Amount column.
await drag({ x: 1274, y: 317, w: 87, h: 164 });
await pop('textarea').fill('Needs a breakdown of the amount becuse this is the total');
await saveNote();
await captured();
// Area with no note, only a dropped reference video.
await drag({ x: 823, y: 561, w: 176, h: 113 });
await dropFiles([['test-clip.mp4', 'video/mp4']]);
await saveNote();
await captured();
// A note with a PDF brief and a Markdown spec.
await page.mouse.click(1500, 760);
await pop('textarea').fill('Follow the brief and the copy spec for the billing page');
await dropFiles([['billing-brief.pdf', 'application/pdf'], ['billing-copy-spec.md', 'text/markdown']]);
await saveNote();
await page.keyboard.press('Escape');
await page.waitForFunction(() => window.__hitmark.batch().annotations.filter((a) => a.kind === 'area').every((a) => a.autoCapture && a.autoCapture.status !== 'pending'), null, { timeout: 15_000 });

const goBtn = async () => {
  const b = await page.locator('hitmark-overlay .send .go').boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
};
await page.mouse.click(...(await goBtn()));
// One note has no description: the copy flow warns first (Add / Copy anyway).
const warn = page.locator('hitmark-overlay .toast').filter({ hasText: 'no description' });
await warn.waitFor({ timeout: 5_000 });
console.error('copy warning:', (await warn.innerText()).replace(/\s+/g, ' '));
const anyway = page.locator('hitmark-overlay .toast .btn').filter({ hasText: 'Copy anyway' });
const ab = await anyway.boundingBox();
await page.mouse.click(ab.x + ab.width / 2, ab.y + ab.height / 2);
await page.locator('hitmark-overlay .toast').filter({ hasText: 'Copied · Round' }).waitFor({ timeout: 15_000 });
const text = await page.evaluate(async () => {
  for (const it of await navigator.clipboard.read()) if (it.types.includes('text/plain')) return (await it.getType('text/plain')).text();
  return '';
});
const caps = await page.evaluate(() => window.__hitmark.batch().annotations.filter((a) => a.kind === 'area').map((a) => a.autoCapture));
console.error('area captures:', JSON.stringify(caps), errors.length ? `page errors: ${errors}` : 'no page errors');
if (OUT) writeFileSync(OUT, text);
process.stdout.write(text);
await browser.close();
FIXTURE?.stop();
