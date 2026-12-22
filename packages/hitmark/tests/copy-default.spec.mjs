import { test, expect } from '@playwright/test';
import { ready, toastMessage, toastText, ui } from './helpers.mjs';

const caret = (page) => ui(page, '.send .more');
const go = (page) => ui(page, '.send .go');
const choice = (page, id) => ui(page, `.menu [data-target="${id}"]`);
const writes = (page) => page.evaluate(() => window.writes);
const resolveLabel = 'Copy & Resolve';

async function untouched(page) {
  expect(await writes(page)).toBe(0);
  expect(await page.evaluate(() => {
    const app = window.__hitmark.instance;
    return [app.batch.round, app.history.length, app.batch.copies?.length || 0, !!app.batch.copiedAt,
      app.batch.annotations.some(a => a.copiedAt || a.resolved)];
  })).toEqual([1, 0, 0, false, false]);
}

async function select(page, id) {
  await caret(page).click();
  await choice(page, id).click();
  await expect(caret(page)).toBeFocused();
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.writes = 0;
    navigator.clipboard.write = navigator.clipboard.writeText = async () => { window.writes++; };
  });
  await page.goto('/demo/');
  await ready(page);
  await page.evaluate(async () => {
    const app = window.__hitmark.instance;
    for (const x of [120, 180]) {
      const a = app.draft('point', { x, y: 180 });
      a.note = 'Note ' + x;
      app.changed(a);
    }
    await app.flush();
  });
});

for (const legacy of [false, true]) test('a stale Copy preserves edits and resolutions made in another tab' +
  (legacy ? ' when backfilling older notes' : ''), async ({ page, context }) => {
  if (legacy) await page.evaluate(() => {
    const app = window.__hitmark.instance;
    for (const a of app.batch.annotations) {
      delete a.v;
      a.targets = [];
    }
    return app.flush();
  });
  // Simulate a missed refresh. Both tabs still share the same IndexedDB draft.
  await page.addInitScript(() => { window.BroadcastChannel = undefined; });
  await page.reload();
  await ready(page);
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  await other.evaluate(async () => {
    const app = window.__hitmark.instance;
    app.batch.annotations[0].note = 'Edited in the second tab';
    await app.flush();
    await window.__hitmark.resolve(2);
  });
  const notes = tab => tab.evaluate(() => window.__hitmark.batch().annotations.map(a => [a.number, a.note, !!a.copiedAt]));
  expect(await notes(page)).toEqual([[1, 'Note 120', false], [2, 'Note 180', false]]);
  await go(page).click();
  await toastMessage(page, 'Copied 2 notes');
  await other.reload();
  await ready(other);
  expect(await notes(other)).toEqual([[1, 'Edited in the second tab', false]]);
  expect(await other.evaluate(() => window.__hitmark.history()[0].annotations.map(a => a.number))).toEqual([2]);
});

test('a target disappearing during Copy cannot overwrite an edit saved in another tab', async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  await page.evaluate(() => {
    navigator.clipboard.write = () => new Promise(resolve => { window.finishCopy = resolve; });
  });
  await go(page).click();
  await page.waitForFunction(() => window.finishCopy);
  await ui(other, '.pin').first().click();
  await ui(other, '.pop textarea').fill('Saved while copying');
  await ui(other, '.pop textarea').press('ControlOrMeta+Enter');
  await page.waitForFunction(() => window.__hitmark.instance.refreshPending);
  await page.evaluate(() => {
    const api = window.__hitmark;
    document.querySelector(api.batch().annotations[0].anchor.selector).remove();
    api.checkTargets();
    window.finishCopy();
  });
  await toastMessage(page, 'Copied 2 notes');
  await other.reload();
  await ready(other);
  expect(await other.evaluate(() => {
    const note = window.__hitmark.batch().annotations[0];
    return [note.note, !!note.copiedAt];
  })).toEqual(['Saved while copying', false]);
});

test('selection only changes the default and survives reload', async ({ page }) => {
  await expect(go(page)).toHaveText('Copy');
  await caret(page).click();
  for (const [id, label] of [['chat', 'Copy'], ['zip', 'Export'], ['chat-resolve', resolveLabel]]) {
    await expect(choice(page, id)).toHaveAccessibleName(label);
    await expect(choice(page, id).locator('.t')).toHaveText(label);
  }
  await choice(page, 'chat').click();
  await untouched(page);
  await select(page, 'chat-resolve');
  await untouched(page);
  await expect(go(page)).toHaveText(resolveLabel);
  await expect(go(page)).toHaveAttribute('aria-label', /^Copy & Resolve \((⌘↩|Ctrl\+Enter)\)$/);
  await page.reload();
  await ready(page);
  await untouched(page);
  await expect(go(page)).toHaveText(resolveLabel);
  expect(await go(page).locator('.tname').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await caret(page).click();
  await expect(ui(page, '.menu [role=menuitemradio]')).toHaveCount(3);
  await expect(ui(page, '.menu [role=menuitemradio][aria-checked=true]')).toHaveCount(1);
  await expect(ui(page, '.menu .ck svg')).toHaveCount(1);
  const selected = choice(page, 'chat-resolve');
  await expect(selected).toBeFocused();
  await expect(selected).toHaveAttribute('aria-checked', 'true');
  await expect(selected.locator('.ck svg')).toBeVisible();
});

test('keyboard navigation wraps, Escape cancels, Enter and Space select', async ({ page }) => {
  await caret(page).click();
  for (const [key, id] of [['ArrowUp', 'chat-resolve'], ['ArrowDown', 'chat'], ['End', 'chat-resolve'], ['Home', 'chat'], ['ArrowDown', 'zip']]) {
    await page.keyboard.press(key);
    await expect(choice(page, id)).toBeFocused();
  }
  await page.keyboard.press('Escape');
  await expect(caret(page)).toBeFocused();
  await expect(go(page)).toHaveText('Copy');
  await caret(page).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(caret(page)).toBeFocused();
  await expect(go(page)).toHaveText(resolveLabel);
  await caret(page).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Space');
  await expect(caret(page)).toBeFocused();
  await expect(go(page)).toHaveText('Copy');
  await untouched(page);
});

for (const activation of ['click', 'ControlOrMeta+Enter', 'Shift+C']) {
  test(`${activation} runs the default once after selection`, async ({ page }) => {
    await select(page, 'chat');
    await untouched(page);
    if (activation === 'click') await go(page).click();
    else await page.keyboard.press(activation);
    await toastMessage(page, 'Copied 2 notes');
    expect(await writes(page)).toBe(1);
  });
}

async function spyResolve(page) {
  return page.evaluate(() => {
    const app = window.__hitmark.instance;
    const original = app.resolveCopied;
    window.calls = [];
    app.resolveCopied = function (signatures) {
      window.calls.push({ map: signatures instanceof Map, entries: [...signatures] });
      return original.call(this, signatures);
    };
    return app.batch.annotations.map(a => [a.id, app.copySignature(a)]);
  });
}

test('resolve receives only copied ids once after clipboard success', async ({ page }) => {
  const entries = await spyResolve(page);
  await select(page, 'chat-resolve');
  await untouched(page);
  await page.evaluate(() => {
    navigator.clipboard.write = () => new Promise(resolve => { window.finishCopy = resolve; });
  });
  await go(page).click();
  await page.waitForFunction(() => window.finishCopy);
  expect(await page.evaluate(() => window.calls)).toEqual([]);
  await page.evaluate(() => window.finishCopy());
  await toastText(page, 'Copied and resolved 2 notes');
  expect(await page.evaluate(() => window.calls)).toEqual([{ map: true, entries }]);
});

for (const id of ['chat', 'chat-resolve']) {
  test(`failed write never resolves or marks notes (${id})`, async ({ page }) => {
    await spyResolve(page);
    await select(page, id);
    await page.evaluate(() => {
      navigator.clipboard.write = navigator.clipboard.writeText = async () => { throw Error('Denied'); };
      document.execCommand = () => false;
    });
    await page.keyboard.press('ControlOrMeta+Enter');
    expect(await toastMessage(page, 'Copy failed')).toContain('Denied');
    expect(await page.evaluate(() => window.calls)).toEqual([]);
    await untouched(page);
    await page.reload();
    await ready(page);
    await untouched(page);
  });
}

test('zip downloads once on primary activation', async ({ page }) => {
  const downloads = [];
  page.on('download', d => downloads.push(d.suggestedFilename()));
  await select(page, 'zip');
  await expect(go(page)).toHaveText('Export');
  await page.reload();
  await ready(page);
  await expect(go(page)).toHaveText('Export');
  await untouched(page);
  expect(downloads).toEqual([]);
  await go(page).click();
  await expect.poll(() => downloads).toEqual([expect.stringMatching(/\.zip$/)]);
  await toastMessage(page, `Exported ${downloads[0]}`);
});

test('a legacy SDK scope still delivers the complete draft and records all', async ({ page }) => {
  await page.evaluate(() => window.__hitmark.copy('chat'));
  const result = await page.evaluate(async () => {
    const h = window.__hitmark;
    let payload;
    h.registerTarget({
      id: 'tracker', label: 'Send to tracker',
      run(ctx) { payload = JSON.parse(ctx.json()); },
    });
    await h.copy('tracker', { scope: 'new' });
    return [payload.scope, payload.annotations.map(a => a.number), h.batch().copies.at(-1)];
  });
  expect(result).toEqual(['all', [1, 2], expect.objectContaining({ target: 'tracker', scope: 'all', n: 2 })]);
});

test.describe('compact toolbar', () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 720 } });
  test('More selects without executing until primary tap', async ({ page }) => {
    const more = ui(page, '[data-action="overflow"]');
    const targets = ui(page, '[data-more="targets"]');
    await more.tap();
    await targets.tap();
    await choice(page, 'chat-resolve').tap();
    await expect(ui(page, '.menu')).not.toBeVisible();
    await expect(more).toBeFocused();
    await untouched(page);
    await more.tap();
    await expect(targets).toContainText('Now: ' + resolveLabel);
    await more.tap();
    await go(page).tap();
    await toastText(page, 'Copied and resolved 2 notes');
    expect(await writes(page)).toBe(1);
  });
});

test('a chat override can finish with void or a message without using the clipboard helper', async ({ page }) => {
  await page.evaluate(() => {
    let runs = 0;
    window.__hitmark.registerTarget({
      id: 'chat', label: 'Send to tracker',
      run() { if (++runs === 2) return { message: 'Sent' }; },
    });
  });
  await expect(go(page)).toHaveText('Send to tracker');
  await go(page).click();
  await toastMessage(page, 'Copied 2 notes');
  expect(await page.evaluate(() => window.__hitmark.batch().annotations.every(a => !!a.copiedAt))).toBe(true);
  await select(page, 'chat-resolve');
  await go(page).click();
  await toastText(page, 'Copied and resolved 2 notes');
  expect(await writes(page)).toBe(0);
  expect(await page.evaluate(() => window.__hitmark.history()[0].copies.map(c => c.label)))
    .toEqual(['Send to tracker', 'Send to tracker']);
});

for (const id of ['chat', 'chat-resolve']) {
  test(`an explicit failure from a chat override leaves notes untouched (${id})`, async ({ page }) => {
    await page.evaluate(() => {
      window.__hitmark.registerTarget({ id: 'chat', label: 'Send to tracker', run: () => ({ ok: false }) });
    });
    await select(page, id);
    await go(page).click();
    await toastText(page);
    await untouched(page);
    await toastMessage(page, 'Send to tracker failed');
  });
}

test('non-finishing custom choices can be selected and unavailable choices are skipped', async ({ page }) => {
  await page.evaluate(() => {
    window.runs = 0;
    window.__hitmark.instance.companionUrl = null;
    window.__hitmark.registerTarget({ id: 'preview', label: 'Preview', finishes: false, run() { window.runs++; } });
    window.__hitmark.registerTarget({ id: 'local', label: 'Local', requires: 'companion', run() {} });
  });
  await select(page, 'preview');
  await expect(go(page)).toHaveText('Preview');
  expect(await page.evaluate(() => window.runs)).toBe(0);
  await caret(page).click();
  await expect(choice(page, 'local')).toBeDisabled();
  await expect(choice(page, 'preview')).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(choice(page, 'chat-resolve')).toBeFocused();
  await page.keyboard.press('Escape');
  await go(page).click();
  expect(await page.evaluate(() => window.runs)).toBe(1);
  await untouched(page);
});

test('keyboard resolve runs once and leaves only the copied notes in History', async ({ page }) => {
  const entries = await spyResolve(page);
  await select(page, 'chat-resolve');
  await page.keyboard.press('ControlOrMeta+Enter');
  await toastText(page, 'Copied and resolved 2 notes');
  expect(await writes(page)).toBe(1);
  await expect(ui(page, '.toast .btn').first()).toBeFocused();
  expect(await page.evaluate(() => {
    const app = window.__hitmark.instance;
    return [app.batch.annotations, app.history.map(b => b.annotations.map(a => a.id))];
  })).toEqual([[], [entries.map(([id]) => id)]]);
  expect(await page.evaluate(() => window.calls)).toEqual([{ map: true, entries }]);
});

test('reopening focuses a selected custom choice once its companion is available', async ({ page }) => {
  await page.evaluate(() => {
    window.__hitmark.registerTarget({ id: 'local', label: 'Local', requires: 'companion', run() {} });
  });
  await select(page, 'local');
  await caret(page).click();
  await expect(choice(page, 'local')).toBeFocused();
  await untouched(page);
});
