import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { ready, toastMessage, toastText, ui } from './helpers.mjs';

const item = (page) => page.getByRole('menuitemradio', { name: 'Copy & Resolve', exact: true });
const menu = (page) => ui(page, '.send .more').click();
const state = (page) => page.evaluate(() => {
  const app = window.__hitmark.instance;
  return { ...app.snapshot(), history: app.history, target: app.ui.target };
});
const add = (page, note) => page.evaluate((note) => {
  const app = window.__hitmark.instance;
  const a = app.draft('point', { x: 120 + 60 * app.batch.annotations.length, y: 180 });
  a.note = note;
  app.changed(a);
  return app.flush();
}, note);

async function copy(page) {
  await menu(page);
  await item(page).click();
  await ui(page, '.send .go').click();
}

async function pending(page) {
  await page.evaluate(() => {
    navigator.clipboard.write = () => new Promise((resolve) => { window.finishCopy = resolve; });
  });
  await copy(page);
  await page.waitForFunction(() => window.finishCopy);
}

test.beforeEach(async ({ page, context }) => {
  await context.grantPermissions(['clipboard-write', 'clipboard-read']);
  await page.goto('/demo/');
  await ready(page);
});

test('keyboard menu action focuses Undo and keeps the selected target', async ({ page }) => {
  await add(page, 'Keyboard');
  await menu(page);
  await expect(item(page)).toHaveAttribute('data-action', 'copy-resolve');
  await expect(item(page)).toContainText('Copy, then move unchanged notes to History');
  await ui(page, '.menu .mi').first().focus();
  await page.keyboard.press('ArrowUp');
  await expect(item(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(ui(page, '.send .go')).toHaveText('Copy & Resolve');
  await ui(page, '.send .go').press('Enter');
  await toastText(page, 'Copied and resolved 1 note');
  await expect(ui(page, '.toast .btn').first()).toBeFocused();
  expect((await state(page)).target).toBe('chat-resolve');
});

test('repeating Copy keeps the round open and writes the same notes again without a prompt', async ({ page }) => {
  await add(page, 'Still here');
  await add(page, 'Also here');
  await menu(page);
  await ui(page, '[data-target="chat"]').click();
  for (const n of [1, 2]) {
    await page.evaluate(() => navigator.clipboard.writeText('untouched'));
    await ui(page, '.send .go').click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__hitmark.round().copies)).toBe(n);
    await toastMessage(page, 'Copied 2 notes');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/Still here[\s\S]*Also here/);
  }
  const b = await state(page);
  expect(b.round).toBe(1);
  expect(b.copies.map(c => [c.target, c.label, c.scope, c.n])).toEqual(Array(2).fill(['chat', 'Copy', 'all', 2]));
  expect(b.annotations.map(a => a.number)).toEqual([1, 2]);
  expect(b.annotations.every(a => a.copiedAt === b.copies[1].at && a.fp && !a.resolved)).toBe(true);
  expect(b.history).toEqual([]);
});

async function mixedRoutes(page) {
  await add(page, 'Already copied');
  await add(page, 'Archived');
  await page.evaluate(() => window.__hitmark.copy('chat'));
  await page.evaluate(() => window.__hitmark.resolve(2));
  await page.evaluate(() => history.pushState({}, '', '?two'));
  await add(page, 'Added later');
}

async function expectOpenNotes(page) {
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__hitmark.round().copies)).toBe(2);
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('Routes covered: `/demo/` (1 note) · `/demo/?two` (1 note)');
  expect(text.match(/^## \d+\./gm)).toEqual(['## 1.', '## 3.']);
  expect(text).toContain('Already copied');
  expect(text).toContain('Added later');
  expect(text).not.toContain('Archived');
  const b = await state(page);
  expect(b.copies[1]).toMatchObject({ scope: 'all', n: 2 });
  expect(b.history[0].annotations.map(a => a.number)).toEqual([2]);
}

for (const key of ['ControlOrMeta+Enter', 'Shift+C']) {
  test(`${key} copies previously copied and new open notes across routes`, async ({ page }) => {
    await mixedRoutes(page);
    await page.keyboard.press(key);
    await expectOpenNotes(page);
  });
}

test('all routes copy in order and Undo restores open notes with the copy record on disk', async ({ page }) => {
  await add(page, 'First route');
  await page.evaluate(() => history.pushState({}, '', '?two'));
  await add(page, 'Second route');
  const before = (await state(page)).annotations.map((a) => a.id);
  await copy(page);
  await toastText(page, 'Copied and resolved 2 notes');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/First route[\s\S]*Second route/);
  const b = await state(page);
  expect(b.round).toBe(2);
  expect(b.annotations).toEqual([]);
  const archived = b.history[0];
  expect(archived.annotations.map((a) => a.id)).toEqual(before);
  expect(archived.annotations.every((a) => a.resolved)).toBe(true);
  expect(archived.copies).toHaveLength(1);
  await ui(page, '.toast .btn').first().click();
  await toastText(page, 'Undid: Resolve 2 notes');
  await page.reload();
  await ready(page);
  const restored = await state(page);
  expect(restored).toMatchObject({ round: 1, history: [], copies: archived.copies });
  expect(restored.annotations.map((a) => a.id)).toEqual(before);
  expect(restored.annotations.every((a) => !a.resolved && a.copiedAt)).toBe(true);
});

test('clipboard failure leaves the draft unmarked', async ({ page }) => {
  await add(page, 'Keep');
  await page.evaluate(() => {
    navigator.clipboard.write = navigator.clipboard.writeText = async () => { throw Error('Denied'); };
    document.execCommand = () => false;
  });
  await copy(page);
  await toastText(page, 'Copy failed');
  const b = await state(page);
  expect(b).toMatchObject({ round: 1, history: [] });
  expect(b.copiedAt || b.annotations[0].copiedAt || b.annotations[0].resolved).toBeFalsy();
});

test('empty payload cannot be forced', async ({ page }) => {
  await copy(page);
  await toastText(page, 'No notes to copy.');
  await expect(ui(page, '.toast .btn')).toHaveCount(0);
  expect(await state(page)).toMatchObject({ round: 1, history: [] });
});

test('blank note keeps the action through Copy anyway', async ({ page }) => {
  await add(page, 'Temporary');
  await page.evaluate(() => { window.__hitmark.batch().annotations[0].note = ''; });
  await copy(page);
  await toastText(page, 'no description');
  await page.getByText('Copy anyway').click();
  await toastText(page, 'Copied and resolved 1 note');
  expect((await state(page)).history[0].annotations[0].resolved).toBeTruthy();
});

test('pending copy keeps edits and additions and resolves only unchanged notes', async ({ page }) => {
  await add(page, 'Original');
  await add(page, 'Unchanged');
  await pending(page);
  await page.evaluate(() => { window.__hitmark.batch().annotations[0].note = 'Edited'; });
  await add(page, 'New');
  await page.evaluate(() => window.finishCopy());
  await toastText(page, '2 notes changed while copying and were kept open');
  const b = await state(page);
  expect(b.round).toBe(1);
  expect(b.annotations.map((a) => [a.note, !!a.resolved])).toEqual([['Edited', false], ['New', false]]);
  expect(b.annotations.map(a => a.number)).toEqual([1, 3]);
  expect(b.annotations.every(a => !a.copiedAt)).toBe(true);
  expect(b.history[0].annotations.map(a => a.number)).toEqual([2]);
});

test('already resolved notes retain their position and timestamp', async ({ page }) => {
  await add(page, 'Done before copy');
  await add(page, 'Include');
  await page.evaluate(() => window.__hitmark.resolve(1));
  const first = (await state(page)).history[0].annotations[0];
  await copy(page);
  await toastText(page, 'Copied and resolved 1 note');
  const b = (await state(page)).history[0];
  expect(b.annotations).toHaveLength(2);
  expect(b.annotations[0]).toEqual(first);
  expect(await page.evaluate(() => navigator.clipboard.readText())).not.toContain('Done before copy');
});

test('archive failure leaves copied notes open after reload', async ({ page }) => {
  await add(page, 'Keep open');
  await page.evaluate(() => {
    window.__hitmark.instance.store.commitDraft = async () => { throw Error('Failed'); };
  });
  await copy(page);
  await toastText(page, 'Could not resolve note');
  expect((await state(page)).annotations[0].resolved).toBeFalsy();
  await page.reload();
  await ready(page);
  const b = await state(page);
  expect(b).toMatchObject({ round: 1, history: [] });
  expect(b.annotations[0].resolved).toBeFalsy();
  expect(b.copies).toHaveLength(1);
});

test('Copy & Resolve keeps an edit saved in another tab during the clipboard write', async ({ page, context }) => {
  await add(page, 'Before');
  await pending(page);
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  await other.evaluate(() => {
    const app = window.__hitmark.instance;
    app.batch.annotations[0].note = 'After';
    return app.flush();
  });
  await page.bringToFront();
  await page.evaluate(() => window.finishCopy());
  await toastText(page, 'Notes changed in another tab');
  await page.reload();
  await ready(page);
  const b = await state(page);
  expect(b.annotations.map(a => [a.number, a.note, !!a.copiedAt])).toEqual([[1, 'After', false]]);
  expect(b.history).toEqual([]);
});

test('another tab resolving all notes during copy prevents a second archive', async ({ page, context }) => {
  await add(page, 'Keep open');
  await pending(page);
  const other = await context.newPage();
  await other.goto('/demo/');
  await ready(other);
  await ui(other, '[data-action=history]').click();
  await expect(other.getByRole('tab', { name: 'Batch' })).toHaveAttribute('aria-selected', 'true');
  await ui(other, '.panel-foot .resolve-all').click();
  await expect(ui(other, '.toast[data-open] .msg small')).toHaveText('Moved to History');
  await page.bringToFront();
  await page.evaluate(() => window.finishCopy());
  await toastText(page, 'Notes changed in another tab');
  expect((await state(page)).copies).toHaveLength(1);
  await page.reload();
  await ready(page);
  const b = await state(page);
  expect(b.round).toBe(2);
  expect(b.history).toHaveLength(1);
  expect(b.annotations).toEqual([]);
});

test.describe('compact toolbar', () => {
  test.use({ hasTouch: true, viewport: { width: 360, height: 720 } });
  test('More → Copy or export → Copy waits for a tap and includes both routes', async ({ page }) => {
    await mixedRoutes(page);
    await ui(page, '[data-action="overflow"]').tap();
    await ui(page, '[data-more="targets"]').tap();
    await page.getByRole('menuitemradio', { name: 'Copy', exact: true }).tap();
    expect((await state(page)).copies).toHaveLength(1);
    await ui(page, '.send .go').tap();
    await expectOpenNotes(page);
  });

  test('More → Copy or export → Export downloads both routes with stable numbers', async ({ page }) => {
    await mixedRoutes(page);
    await ui(page, '[data-action="overflow"]').tap();
    await ui(page, '[data-more="targets"]').tap();
    await page.getByRole('menuitemradio', { name: 'Export', exact: true }).tap();
    expect((await state(page)).copies).toHaveLength(1);
    const download = page.waitForEvent('download');
    await ui(page, '.send .go').tap();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    const zip = await download;
    await toastMessage(page, `Exported ${zip.suggestedFilename()}`);
    const json = JSON.parse(execFileSync('unzip', ['-p', await zip.path(), 'batch.json'], { encoding: 'utf8' }));
    expect(json.scope).toBe('all');
    expect(json.annotations.map(a => [a.number, a.route, a.note])).toEqual([
      [1, '/demo/', 'Already copied'], [3, '/demo/?two', 'Added later'],
    ]);
    expect((await state(page)).copies[1]).toMatchObject({ label: 'Export', target: 'zip', n: 2, scope: 'all' });
  });

  test('tap through More and Copy or export', async ({ page }) => {
    await add(page, 'Mobile');
    await ui(page, '[data-action="overflow"]').tap();
    await ui(page, '[data-more="targets"]').tap();
    await item(page).tap();
    await ui(page, '.send .go').tap();
    await toastText(page, 'Copied and resolved 1 note');
  });
});

test('edits still in the popover stay open while the write finishes', async ({ page }) => {
  await add(page, 'Original');
  await pending(page);
  await ui(page, '.pin').click();
  await ui(page, '.pop textarea').fill('Still editing');
  await page.evaluate(() => window.finishCopy());
  await toastText(page, '1 note changed while copying and was kept open');
  expect((await state(page)).annotations.map((a) => a.note)).toEqual(['Still editing']);
});

test('both old and new notes copy without a scope prompt', async ({ page }) => {
  await add(page, 'Previously copied');
  await page.evaluate(() => window.__hitmark.copy('chat'));
  await add(page, 'New note');
  await copy(page);
  await toastText(page, 'Copied and resolved 2 notes');
  expect((await state(page)).history[0].copies.at(-1)).toMatchObject({ scope: 'all', n: 2 });
});
