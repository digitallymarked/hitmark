import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import * as sdk from 'hitmark';
import { center, pasteImage, save, toastText, waitThumbs, writeNote } from './helpers.mjs';

const source = new URL('../src/', import.meta.url);
const entry = new URL(import.meta.resolve('hitmark')).pathname.split('/').at(-1);

async function openSDKPage(page) {
  await page.route(/\/sdk-source\/.+\.js(?:\?|$)/, (route) => {
    const path = new URL(route.request().url()).pathname.slice('/sdk-source/'.length);
    return route.fulfill({ path: fileURLToPath(new URL(path, source)), contentType: 'text/javascript' });
  });
  await page.route('**/sdk-test', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>SDK consumer</title><h1>Review this heading</h1>' }));
  await page.goto('/sdk-test');
  return `/sdk-source/${entry}`;
}

test('package root exports an SSR-safe mount without auto-mounting in the browser', async ({ page }) => {
  expect(typeof sdk.mountHitmark).toBe('function');
  const entryURL = await openSDKPage(page);
  expect(await page.evaluate(async (url) => {
    const sdk = await import(url);
    const before = !!document.querySelector('hitmark-overlay') || '__hitmark' in window;
    const handle = sdk.mountHitmark();
    await handle.ready;
    return { before, mounted: !!document.querySelector('hitmark-overlay')?.shadowRoot, global: '__hitmark' in window };
  }, entryURL)).toEqual({ before: false, mounted: true, global: false });
});

test('a saved note survives export and immediate reload when its IndexedDB write is interrupted', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  const mount = () => page.evaluate(async (url) => {
    window.sdk = await import(url);
    window.handle = window.sdk.mountHitmark();
    await window.handle.ready;
  }, entryURL);
  await mount();
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const req = put.apply(this, args);
      if (this.name === 'batches') this.transaction.abort();
      return req;
    };
  });
  const { x, y } = await center(page, 'h1');
  await page.keyboard.press('c');
  await page.mouse.click(x, y);
  await writeNote(page, 'Save before reload');
  await save(page);
  await page.keyboard.press('Escape');
  const download = page.waitForEvent('download');
  await page.keyboard.press('e');
  expect((await download).suggestedFilename()).toMatch(/\.zip$/);
  await page.reload();
  await mount();
  expect(await page.evaluate(() => window.handle.batch().annotations.map((a) => a.note))).toEqual(['Save before reload']);
});

test('destroying before ready does not erase the saved round during a remount', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  await page.evaluate(async (url) => {
    window.sdk = await import(url);
    window.handle = window.sdk.mountHitmark();
    await window.handle.ready;
  }, entryURL);
  const { x, y } = await center(page, 'h1');
  await page.keyboard.press('c');
  await page.mouse.click(x, y);
  await writeNote(page, 'Keep this round');
  await save(page);
  expect(await page.evaluate(async () => {
    window.handle.destroy();
    const early = window.sdk.mountHitmark();
    early.destroy();
    const next = window.sdk.mountHitmark();
    await Promise.all([early.ready, next.ready]);
    return next.batch().annotations.map((a) => a.note);
  })).toEqual(['Keep this round']);
});

test('deleting a saved pin survives immediate reload', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  const mount = () => page.evaluate(async (url) => {
    window.handle = (await import(url)).mountHitmark({ projectKey: 'deletion' });
    await window.handle.ready;
    return window.handle.batch().annotations.map((a) => a.note);
  }, entryURL);
  await mount();
  const { x, y } = await center(page, 'h1');
  await page.keyboard.press('c');
  await page.mouse.click(x, y);
  await writeNote(page, 'Remove me');
  await save(page);
  await page.reload();
  expect(await mount()).toEqual(['Remove me']);
  await page.locator('hitmark-overlay .pin').click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.reload();
  expect(await mount()).toEqual([]);
});

test('picking an element again after resolution starts a new note', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  await page.evaluate(async (url) => {
    window.handle = (await import(url)).mountHitmark();
    await window.handle.ready;
  }, entryURL);
  const { x, y } = await center(page, 'h1');
  for (const note of ['Original', 'Follow-up']) {
    await page.keyboard.press('s');
    await page.mouse.click(x, y);
    await writeNote(page, note);
    await save(page);
    await page.keyboard.press('Escape');
    if (note === 'Original') {
      await page.evaluate(() => window.handle.resolve(1));
      await expect(page.locator('hitmark-overlay .pin')).toHaveCount(0);
    }
  }
  expect(await page.evaluate(() => window.handle.batch().annotations.map((a) => [a.note, !!a.resolved])))
    .toEqual([['Original', true], ['Follow-up', false]]);
});

test('a resolved note survives destroy during its exit animation', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const entryURL = await openSDKPage(page);
  await page.evaluate(async (url) => {
    window.sdk = await import(url);
    window.handle = window.sdk.mountHitmark();
    await window.handle.ready;
  }, entryURL);
  const { x, y } = await center(page, 'h1');
  await page.keyboard.press('c');
  await page.mouse.click(x, y);
  await writeNote(page, 'Resolve before destroy');
  await save(page);
  expect(await page.evaluate(async () => {
    window.handle.resolve(1);
    window.handle.destroy();
    const next = window.sdk.mountHitmark();
    await next.ready;
    return next.batch().annotations.map((a) => ({ note: a.note, resolved: !!a.resolved }));
  })).toEqual([{ note: 'Resolve before destroy', resolved: true }]);
});

test('archive and the next draft survive destroy during the IndexedDB write', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  await page.evaluate(async (url) => {
    window.sdk = await import(url);
    window.handle = window.sdk.mountHitmark();
    await window.handle.ready;
  }, entryURL);
  const { x, y } = await center(page, 'h1');
  await page.keyboard.press('c');
  await page.mouse.click(x, y);
  await writeNote(page, 'Archive before destroy');
  await save(page);
  await page.evaluate(() => {
    window.archiveRemount = new Promise((resolve, reject) => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (batch, ...args) {
        const request = put.call(this, batch, ...args);
        if (this.name === 'batches' && batch.status === 'round') {
          IDBObjectStore.prototype.put = put;
          const tx = this.transaction;
          tx.addEventListener('abort', () => reject(tx.error), { once: true });
          queueMicrotask(async () => {
            window.handle.destroy();
            const next = window.sdk.mountHitmark();
            try {
              await next.ready;
              resolve(next);
            } catch (error) { reject(error); }
          });
        }
        return request;
      };
    });
    window.handle.completeRound();
  });
  expect(await page.evaluate(async () => {
    const next = await window.archiveRemount;
    return {
      draft: [next.batch().round, next.batch().annotations.map((a) => a.note)],
      history: next.history().map((b) => [b.round, b.annotations.map((a) => a.note)]),
    };
  })).toEqual({ draft: [2, ['Archive before destroy']], history: [[1, ['Archive before destroy']]] });
});

test('destroy restores the host text edited by the overlay', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  await page.evaluate(async (url) => {
    window.handle = (await import(url)).mountHitmark();
    await window.handle.ready;
  }, entryURL);
  const { x, y } = await center(page, 'h1');
  await page.keyboard.press('t');
  await page.mouse.click(x - 560, y);
  await page.keyboard.type('Updated');
  await page.keyboard.press('Enter');
  await expect(page.locator('h1')).toContainText('Updated');
  await page.evaluate(() => window.handle.destroy());
  await expect(page.locator('h1')).toHaveText('Review this heading');
});

test('project keys separate drafts, history, UI and blobs on the same origin', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  const selectProject = (projectKey) => page.evaluate(async ({ url, projectKey }) => {
    window.handle?.destroy();
    window.handle = (await import(url)).mountHitmark({ projectKey });
    await window.handle.ready;
  }, { url: entryURL, projectKey });
  const addNote = async (text, image = false) => {
    const { x, y } = await center(page, 'h1');
    await page.keyboard.press('c');
    await page.mouse.click(x, y);
    await writeNote(page, text);
    if (image) {
      await pasteImage(page);
      await waitThumbs(page, 1);
    }
    await save(page);
    await page.keyboard.press('Escape');
  };
  await selectProject();
  await addNote('Legacy default');
  await selectProject('design/lab');
  expect(await page.evaluate(() => window.handle.batch().annotations.length)).toBe(0);
  await addNote('Design lab', true);
  const attachmentId = await page.evaluate(() => {
    const id = window.handle.batch().annotations[0].attachments[0].id;
    window.handle.completeRound();
    return id;
  });
  await page.getByText('Archive all instead').click();
  await expect.poll(() => page.evaluate(() => window.handle.batch().annotations.length)).toBe(0);
  await expect.poll(() => page.evaluate(() => window.handle.history().length)).toBe(1);
  await addNote('Design lab next');
  await page.evaluate(() => window.handle.close());
  await selectProject('another-project');
  const state = () => page.evaluate(async (id) => ({
    notes: window.handle.batch().annotations.map((a) => a.note),
    history: window.handle.history().map((b) => b.annotations[0].note),
    collapsed: window.handle.instance.ui.collapsed,
    blob: (await window.handle.getBlob(id))?.type ?? null,
  }), attachmentId);
  expect(await state()).toEqual({ notes: [], history: [], collapsed: false, blob: null });
  await selectProject('design/lab');
  expect(await state()).toEqual({ notes: ['Design lab next'], history: ['Design lab'], collapsed: true, blob: 'image/png' });
  await selectProject();
  expect(await state()).toEqual({ notes: ['Legacy default'], history: [], collapsed: false, blob: null });
});

test('only explicit SDK companion configuration sends a localhost request', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  const attempts = [];
  await page.route(/\/api\//, (route) => {
    attempts.push(route.request().url());
    return route.fulfill({ status: 503, json: { ok: false } });
  });
  await page.evaluate(async (url) => {
    window.HITMARK_COMPANION = 'http://localhost:4998';
    window.sdk = await import(url);
    window.handle = window.sdk.mountHitmark();
    await window.handle.ready;
  }, entryURL);
  await page.locator('hitmark-overlay .send .more').click();
  await expect(page.locator('hitmark-overlay .menu .mi .t')).toHaveText(['Copy for chat', 'Export .zip']);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.handle.copy('paths'));
  await toastText(page, 'Copy with file paths is unavailable here');
  expect(attempts).toEqual([]);
  await page.evaluate(async () => {
    window.handle.destroy();
    window.handle = window.sdk.mountHitmark({ companion: true });
    await window.handle.ready;
  });
  await page.locator('hitmark-overlay .send .more').click();
  await page.keyboard.press('Escape');
  const { x, y } = await center(page, 'h1');
  await page.keyboard.press('c');
  await page.mouse.click(x, y);
  await writeNote(page, 'Check the heading');
  await save(page);
  await page.keyboard.press('Escape');
  expect(attempts).toEqual([]);
  await page.evaluate(() => window.handle.copy('chat'));
  expect(attempts).toEqual(['http://127.0.0.1:4999/api/health']);
});

test('destroy during a toolbar drag releases the page dragstart handler', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  await page.evaluate(async (url) => {
    window.handle = (await import(url)).mountHitmark();
    await window.handle.ready;
  }, entryURL);
  const { x, y } = await center(page, 'hitmark-overlay .dot');
  await page.mouse.move(x, y);
  await page.mouse.down();
  const pageCanDrag = () => page.evaluate(() => document.querySelector('h1').dispatchEvent(new Event('dragstart', { bubbles: true, cancelable: true })));
  expect(await pageCanDrag()).toBe(false);
  await page.evaluate(() => window.handle.destroy());
  expect(await pageCanDrag()).toBe(true);
  await page.mouse.up();
});

test('destroy cancels queued resize work', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  expect(await page.evaluate(async (url) => {
    const handle = (await import(url)).mountHitmark();
    await handle.ready;
    const timeout = window.setTimeout;
    const frame = window.requestAnimationFrame;
    const clear = window.clearTimeout;
    const cancel = window.cancelAnimationFrame;
    const timers = new Set(), frames = new Set();
    window.setTimeout = (...args) => { const id = timeout(...args); timers.add(id); return id; };
    window.clearTimeout = (id) => { timers.delete(id); clear(id); };
    window.requestAnimationFrame = (cb) => { const id = frame(cb); frames.add(id); return id; };
    window.cancelAnimationFrame = (id) => { frames.delete(id); cancel(id); };
    dispatchEvent(new Event('resize'));
    const before = [timers.size, frames.size];
    handle.destroy();
    return { before, after: [timers.size, frames.size] };
  }, entryURL)).toEqual({ before: [1, 1], after: [0, 0] });
});

test('a late dispose from a replaced module leaves the current mount and route hooks intact', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  expect(await page.evaluate(async (url) => {
    const original = history.pushState;
    const before = (await import(url)).mountHitmark();
    await before.ready;
    const updated = await import(`${url}?updated`);
    const same = updated.mountHitmark() === before;
    history.pushState(null, '', '#/first');
    before.destroy();
    const restored = history.pushState === original;
    const after = updated.mountHitmark();
    await after.ready;
    const currentHook = history.pushState;
    before.destroy();
    history.replaceState(null, '', '#/second');
    await Promise.resolve();
    const current = history.pushState === currentHook && after.instance.host.isConnected;
    const oldRoute = before.instance.route;
    const newRoute = after.instance.route;
    after.destroy();
    return { same, restored, current, oldRoute, newRoute, originalAgain: history.pushState === original };
  }, entryURL)).toEqual({ same: true, restored: true, current: true, oldRoute: '/sdk-test', newRoute: '/sdk-test#/second', originalAgain: true });
});

test('explicit custom copy targets belong to the owning mount only', async ({ page }) => {
  const entryURL = await openSDKPage(page);
  expect(await page.evaluate(async (url) => {
    const { mountHitmark } = await import(url);
    const handle = mountHitmark();
    await handle.ready;
    const target = { id: 'custom-copy', label: 'Custom copy', finishes: false, run: (ctx) => ({ message: ctx.slug }) };
    const unregister = handle.registerTarget(target);
    const result = await handle.copy(target.id);
    handle.destroy();
    const next = mountHitmark({ targets: [target] });
    await next.ready;
    unregister();
    const available = next.targets().some(({ id }) => id === target.id);
    next.destroy();
    const later = mountHitmark();
    await later.ready;
    return { ran: !!result?.message, available, leaked: later.targets().some(({ id }) => id === target.id) };
  }, entryURL)).toEqual({ ran: true, available: true, leaked: false });
});
