// Reproduce Mark's real round on the demo at 1920×963 and print the Copy for chat text/plain.
//
//   node scripts/repro-mark-round.mjs [url]     (default http://127.0.0.1:4999/demo/, companion running)
//
// Headless Chromium has no tab capture, so the area captures are fed by a stand-in stream: each
// frame is a Playwright page.screenshot() of the same page, taken while the overlay hides its chrome
// (the same seam the tests use, setStreamProvider). The pixels are the real page, pins and outline.
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const URL_ = process.argv[2] || 'http://127.0.0.1:4999/demo/';
const OUT = process.argv[3] || null;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 1920, height: 963 } });
await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(URL_).origin });
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.exposeBinding('__dnShot', async ({ page }) => (await page.screenshot({ type: 'png' })).toString('base64'));
await page.goto(URL_);
await page.waitForFunction(() => window.__dialNotes && window.__dialNotes.instance);
await page.evaluate(() => window.__dialNotes.ready);
await page.evaluate(() =>
  window.__dialNotes.setStreamProvider(async () => {
    const c = document.createElement('canvas');
    c.width = innerWidth;
    c.height = innerHeight;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    const root = document.querySelector('dial-notes').shadowRoot.querySelector('.root');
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
  await page.locator('dial-notes-edit').waitFor();
  await keys();
  await page.keyboard.press('Enter');
  await page.locator('dial-notes-edit').waitFor({ state: 'detached' });
};
const drag = async (r) => {
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w / 2, r.y + r.h / 2, { steps: 4 });
  await page.mouse.move(r.x + r.w, r.y + r.h, { steps: 4 });
  await page.mouse.up();
};
const pop = (s) => page.locator(`dial-notes .pop ${s}`);

// The four text edits from Mark's paste.
await page.keyboard.press('t');
await word('main > h1', 0.3, async () => (await page.keyboard.press('ArrowLeft'), await page.keyboard.type('My ')));
await word('.stat:nth-child(3) span', 0.8, () => page.keyboard.type('taken'));
await word('.stat:nth-child(2) b', 0.9, () => page.keyboard.type('gB'));
await word('.lede', 0.2, async () => (await page.keyboard.press('End'), await page.keyboard.type(' asdasd')));
await page.keyboard.press('Escape');

// The two areas, at his exact page coordinates.
await page.keyboard.press('c');
await drag({ x: 1286, y: 318, w: 78, h: 165 });
await pop('textarea').fill('Make it so it shows amounts and show all the usage with an all');
await pop('textarea').press('ControlOrMeta+Enter');
await drag({ x: 489, y: 368, w: 31, h: 127 });
await pop('textarea').fill('Add icon inside');
// A dropped reference image: a small icon, the way he dropped an example.
await page.evaluate(async () => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#16a34a';
  g.beginPath();
  g.arc(32, 32, 30, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#fff';
  g.lineWidth = 7;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  g.moveTo(19, 33);
  g.lineTo(28, 42);
  g.lineTo(46, 23);
  g.stroke();
  const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
  const dt = new DataTransfer();
  dt.items.add(new File([blob], 'check-icon.png', { type: 'image/png' }));
  const el = document.querySelector('dial-notes').shadowRoot.querySelector('.pop');
  el.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
  el.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
});
await page.locator('dial-notes .pop .thumbs .thumb').first().waitFor();
await pop('textarea').press('ControlOrMeta+Enter');
await page.keyboard.press('Escape');
await page.waitForFunction(() => window.__dialNotes.batch().annotations.filter((a) => a.kind === 'area').every((a) => a.autoCapture && a.autoCapture.status !== 'pending'), null, { timeout: 15_000 });

await page.mouse.click(...(await (async () => {
  const b = await page.locator('dial-notes .send .go').boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
})()));
await page.locator('dial-notes .toast').filter({ hasText: 'Copied · Round' }).waitFor({ timeout: 15_000 });
const text = await page.evaluate(async () => {
  for (const it of await navigator.clipboard.read()) if (it.types.includes('text/plain')) return (await it.getType('text/plain')).text();
  return '';
});
const caps = await page.evaluate(() => window.__dialNotes.batch().annotations.filter((a) => a.kind === 'area').map((a) => a.autoCapture));
console.error('area captures:', JSON.stringify(caps), errors.length ? `page errors: ${errors}` : 'no page errors');
if (OUT) writeFileSync(OUT, text);
process.stdout.write(text);
await browser.close();
