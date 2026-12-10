// Shared helpers for the headless suite. Playwright locators pierce open shadow roots,
// so `ui(page, '.pop textarea')` finds elements inside <hitmark-overlay>.
import { expect } from '@playwright/test';

export const ui = (page, sel) => page.locator(`hitmark-overlay ${sel}`);

export async function ready(page) {
  await page.waitForFunction(() => window.__hitmark && window.__hitmark.instance);
  await page.evaluate(() => window.__hitmark.ready);
}

// Headless has no screen to share: feed the capture pipeline an animated canvas stream instead.
export async function fakeCapture(page) {
  await page.evaluate(() => {
    window.__hitmark.setStreamProvider(async () => {
      const c = document.createElement('canvas');
      c.width = innerWidth;
      c.height = innerHeight;
      const g = c.getContext('2d');
      let t = 0;
      (function draw() {
        g.fillStyle = `hsl(${(t * 3) % 360} 70% 60%)`;
        g.fillRect(0, 0, c.width, c.height);
        g.fillStyle = '#111';
        g.font = '48px sans-serif';
        g.fillText(`FAKE TAB FRAME ${t++}`, 40, 120);
        requestAnimationFrame(draw);
      })();
      return c.captureStream(30);
    });
  });
}

// Record what the overlay shows while a capture/recording is in progress (the frame the tab
// share sees): visible pins, area/element marks, and whether any of our chrome leaks in.
export async function watchCapture(page) {
  await page.evaluate(() => {
    const root = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.root');
    const vis = (el) => !!el && getComputedStyle(el).visibility === 'visible';
    const all = (sel) => [...root.querySelectorAll(sel)];
    window.__capSnaps = [];
    new MutationObserver(() => {
      const mode = root.hasAttribute('data-capturing') ? 'capture' : root.hasAttribute('data-recording') ? 'record' : null;
      if (!mode) return;
      window.__capSnaps.push({
        mode,
        pins: all('.pins .pin').filter(vis).length,
        marks: all('.marks .outline').filter(vis).length,
        toolbar: vis(root.querySelector('.toolbar')),
        pop: vis(root.querySelector('.pop')),
        panel: all('.panel').some(vis),
      });
    }).observe(root, { attributes: true, attributeFilter: ['data-capturing', 'data-recording'] });
  });
}
export const captureSnaps = (page) => page.evaluate(() => window.__capSnaps.splice(0));

// Build a PNG in the page and paste it into the open note (a real ClipboardEvent with files).
export async function pasteImage(page, { w = 160, h = 100, name = 'pasted.png' } = {}) {
  await page.evaluate(
    async ({ w, h, name }) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d');
      g.fillStyle = '#4f46e5';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff';
      g.fillText('pasted', 10, 20);
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], name, { type: 'image/png' }));
      const ta = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.pop textarea');
      ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true }));
    },
    { w, h, name },
  );
}

export async function dropImage(page) {
  await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 90;
    c.height = 60;
    c.getContext('2d').fillRect(0, 0, 90, 60);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg'));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], 'dropped.jpg', { type: 'image/jpeg' }));
    const pop = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.pop');
    pop.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
    pop.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }));
  });
}

export async function thumbCount(page) {
  return ui(page, '.pop .thumbs .thumb').count();
}

export async function waitThumbs(page, n) {
  await expect(ui(page, '.pop .thumbs .thumb')).toHaveCount(n, { timeout: 10_000 });
}

export async function writeNote(page, text) {
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  await ui(page, '.pop textarea').fill(text);
}

export async function save(page) {
  await ui(page, '.pop textarea').press('ControlOrMeta+Enter');
  await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');
}

export async function center(page, selector) {
  const b = await page.locator(selector).first().boundingBox();
  return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), box: b };
}

export async function clipboard(page) {
  return page.evaluate(async () => {
    const items = await navigator.clipboard.read();
    const out = {};
    for (const it of items)
      for (const t of it.types) {
        const b = await it.getType(t);
        out[t] = t.startsWith('text/') ? await b.text() : { size: b.size, type: b.type };
      }
    return out;
  });
}

export async function toastText(page, expected) {
  const t = ui(page, '.toast');
  await expect(t).toHaveAttribute('data-open', '');
  if (expected) await expect(t).toContainText(expected, { timeout: 15_000 });
  return (await t.innerText()).replace(/\s+/g, ' ');
}

export async function idbSummary(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open('hitmark');
        req.onsuccess = () => {
          const db = req.result;
          const tx = db.transaction(['batches', 'blobs'], 'readonly');
          const out = {};
          tx.objectStore('batches').getAll().onsuccess = (e) => (out.batches = e.target.result.map((b) => ({ id: b.id, status: b.status, n: b.annotations.length, atts: b.annotations.reduce((s, a) => s + a.attachments.length, 0), screenshot: !!b.screenshot })));
          tx.objectStore('blobs').getAllKeys().onsuccess = async (e) => (out.blobKeys = e.target.result);
          tx.objectStore('blobs').getAll().onsuccess = (e) => (out.blobs = e.target.result.map((b) => ({ type: b.type, size: b.size })));
          tx.oncomplete = () => resolve(out);
        };
        req.onerror = () => reject(req.error);
      }),
  );
}
