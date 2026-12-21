// Keyboard undo / redo: one in-memory history across rounds, platform shortcuts (⌘Z / ⇧⌘Z on macOS;
// Ctrl+Z / Ctrl+Y / Ctrl+Shift+Z elsewhere), never hijacking native undo in text fields.
import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save, center, toastMessage, toastText } from './helpers.mjs';

const anns = (page) => page.evaluate(() => window.__hitmark.batch().annotations.map((a) => ({ note: a.note, resolved: !!a.resolved })));

// Emulate the OS the page sees (navigator.platform + userAgentData), before hitmark loads.
async function open(browser, os) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((os) => {
    const p = os === 'mac' ? { platform: 'MacIntel', uad: 'macOS' } : { platform: 'Win32', uad: 'Windows' };
    Object.defineProperty(Navigator.prototype, 'platform', { get: () => p.platform, configurable: true });
    Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => ({ platform: p.uad, mobile: false, brands: [] }), configurable: true });
    // Record every preventDefault() on a Z / Y keydown: that is how a handler would take over undo.
    window.__keys = [];
    const pd = Event.prototype.preventDefault;
    Event.prototype.preventDefault = function () {
      if (this.type === 'keydown' && /^[zy]$/i.test(this.key)) window.__keys.push(this.key);
      return pd.call(this);
    };
  }, os);
  await page.goto('/demo/');
  await ready(page);
  return { context, page, errors };
}

async function addPoints(page, notes) {
  await page.keyboard.press('c');
  for (const [i, n] of notes.entries()) {
    await page.mouse.click(300 + i * 120, 150);
    await writeNote(page, n);
    await save(page);
  }
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
}

const OS = {
  mac: { undo: 'Meta+z', redo: 'Meta+Shift+z', alt: 'Meta+Shift+z', glyph: '⌘Z', wrong: 'Control+z' },
  win: { undo: 'Control+z', redo: 'Control+y', alt: 'Control+Shift+z', glyph: 'Ctrl+Z', wrong: 'Meta+z' },
};

for (const os of ['mac', 'win']) {
  const K = OS[os];
  test(`undo/redo (${os}): create, delete, resolve, edit note; redo; platform glyphs`, async ({ browser }) => {
    const { context, page, errors } = await open(browser, os);
    await addPoints(page, ['first', 'second', 'third']);
    await expect.poll(() => anns(page)).toHaveLength(3);

    await test.step('undo create removes the newest note; redo brings it back in place', async () => {
      await page.keyboard.press(K.undo);
      await expect.poll(async () => (await anns(page)).map((a) => a.note)).toEqual(['first', 'second']);
      expect(await toastText(page, 'Undid: Add note 3')).toContain(os === 'mac' ? '⇧⌘Z to redo' : 'Ctrl+Y to redo');
      await page.keyboard.press(K.redo);
      await expect.poll(async () => (await anns(page)).map((a) => a.note)).toEqual(['first', 'second', 'third']);
      await toastText(page, 'Redid: Add note 3');
      await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(3);
    });

    await test.step('delete note 2 (toast shows the platform glyph), undo restores it at its number', async () => {
      await ui(page, '.pin').filter({ hasText: /^2$/ }).click();
      await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
      await expect(ui(page, '.pop .btn.danger')).toHaveAttribute('title', `Delete note (undo: ${K.glyph})`);
      await ui(page, '.pop .btn.danger').click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Delete note' }).click();
      const t = await toastText(page, 'Note deleted');
      expect(t).toContain(K.glyph);
      await expect.poll(async () => (await anns(page)).map((a) => a.note)).toEqual(['first', 'third']);
      await page.evaluate(() => document.activeElement.blur?.());
      await page.keyboard.press(K.undo);
      await expect.poll(async () => (await anns(page)).map((a) => a.note)).toEqual(['first', 'second', 'third']);
      await toastText(page, 'Undid: Delete note 2');
      await expect(ui(page, '.pin').filter({ hasText: /^2$/ })).toHaveCount(1);
      await page.keyboard.press(K.alt); // the alternate redo shortcut
      await expect.poll(async () => (await anns(page)).map((a) => a.note)).toEqual(['first', 'third']);
      await page.keyboard.press(K.undo);
      await expect.poll(async () => (await anns(page)).map((a) => a.note)).toEqual(['first', 'second', 'third']);
    });

    await test.step('resolve, undo, redo', async () => {
      await page.evaluate(() => window.__hitmark.resolve(1));
      await expect.poll(async () => (await anns(page)).map((a) => a.resolved)).toEqual([false, false]);
      await page.evaluate(() => window.__hitmark.instance.hideToast());
      await page.keyboard.press(K.undo);
      await expect.poll(async () => (await anns(page)).map((a) => a.resolved)).toEqual([false, false, false]);
      await toastText(page, 'Undid: Resolve note 1');
      await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(3);
      await page.keyboard.press(K.redo);
      await expect.poll(async () => (await anns(page)).map((a) => a.resolved)).toEqual([false, false]);
      await page.keyboard.press(K.undo);
    });

    await test.step("editing a saved note's text is one step; focus stays where it was", async () => {
      await ui(page, '.pin').filter({ hasText: /^3$/ }).click();
      await writeNote(page, 'third, reworded');
      await save(page);
      await expect.poll(async () => (await anns(page))[2].note).toBe('third, reworded');
      await page.evaluate(() => document.querySelector('hitmark-overlay').shadowRoot.querySelector('.tb[data-action=point]').focus());
      await page.keyboard.press(K.undo);
      await expect.poll(async () => (await anns(page))[2].note).toBe('third');
      await toastText(page, 'Undid: Edit note 3');
      expect(await page.evaluate(() => document.querySelector('hitmark-overlay').shadowRoot.activeElement?.dataset.action)).toBe('point');
    });

    await test.step(`${K.wrong} is not undo on this platform`, async () => {
      await page.keyboard.press(K.wrong);
      await page.waitForTimeout(150);
      await expect.poll(async () => (await anns(page)).map((a) => a.note)).toEqual(['first', 'second', 'third']);
    });

    await test.step('collapsed overlay: the shortcut is left to the page', async () => {
      await page.keyboard.press('Alt+KeyD');
      await page.evaluate(() => (window.__keys = []));
      await page.keyboard.press(K.undo);
      expect(await page.evaluate(() => window.__keys)).toEqual([]);
      await expect.poll(() => anns(page)).toHaveLength(3);
      await page.keyboard.press('Alt+KeyD');
    });
    expect(errors).toEqual([]);
    await context.close();
  });

  test(`undo/redo (${os}): native undo in the note textarea, a page input and Edit text is untouched`, async ({ browser }) => {
    const { context, page, errors } = await open(browser, os);
    await addPoints(page, ['keep me']);
    await page.evaluate(() => {
      const i = document.createElement('input');
      i.id = 'probe';
      document.querySelector('main').prepend(i);
    });

    await test.step('page input', async () => {
      await page.locator('#probe').click();
      await page.keyboard.type('abc');
      await page.evaluate(() => (window.__keys = []));
      await page.keyboard.press(K.undo);
      expect(await page.evaluate(() => window.__keys)).toEqual([]);
      if (os === 'mac') await expect(page.locator('#probe')).not.toHaveValue('abc'); // the browser's own undo ran
      await expect.poll(() => anns(page)).toHaveLength(1);
      await page.locator('#probe').blur();
    });

    await test.step('note textarea', async () => {
      await ui(page, '.pin').filter({ hasText: /^1$/ }).click();
      await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
      await ui(page, '.pop textarea').press('End');
      await page.keyboard.type(' xyz');
      await page.evaluate(() => (window.__keys = []));
      await page.keyboard.press(K.undo);
      expect(await page.evaluate(() => window.__keys)).toEqual([]);
      if (os === 'mac') await expect(ui(page, '.pop textarea')).not.toHaveValue('keep me xyz'); // the browser's own undo ran
      await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
      await expect.poll(() => anns(page)).toHaveLength(1);
      await page.keyboard.press('Escape');
    });

    await test.step('an active Edit text session', async () => {
      await page.keyboard.press('t');
      const b = await page.locator('main > h1').boundingBox();
      await page.mouse.click(b.x + 20, b.y + b.height / 2);
      await expect(page.locator('hitmark-edit')).toHaveCount(1);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.type('X');
      await expect(page.locator('hitmark-edit')).toHaveText('BillingX');
      await page.evaluate(() => (window.__keys = []));
      await page.keyboard.press(K.undo);
      expect(await page.evaluate(() => window.__keys)).toEqual([]);
      await expect(page.locator('hitmark-edit')).toHaveCount(1);
      if (os === 'mac') await expect(page.locator('hitmark-edit')).toHaveText('Billing'); // the browser's own undo ran
      await expect.poll(() => anns(page)).toHaveLength(1);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    });
    expect(errors).toEqual([]);
    await context.close();
  });
}

test('undo/redo: a text edit is undone off the page and redone onto it; Clear and Revert undo', async ({ browser }) => {
  const { context, page, errors } = await open(browser, 'mac');
  const h1 = page.locator('main > h1');
  await page.keyboard.press('t');
  const b = await h1.boundingBox();
  await page.mouse.click(b.x + 20, b.y + b.height / 2);
  await expect(page.locator('hitmark-edit')).toHaveCount(1);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type(' page');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(h1).toHaveText('Billing page');
  await page.keyboard.press('Meta+z');
  await expect(h1).toHaveText('Billing');
  await expect.poll(() => anns(page)).toHaveLength(0);
  await page.keyboard.press('Meta+Shift+z');
  await expect(h1).toHaveText('Billing page');
  await expect.poll(() => anns(page)).toHaveLength(1);

  await addPoints(page, ['a point']);
  await page.keyboard.press('l');
  await page.getByRole('button', { name: 'Clear open notes', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete 2 notes' }).click();
  await expect.poll(() => anns(page)).toHaveLength(0);
  await expect(h1).toHaveText('Billing');
  await page.keyboard.press('Meta+z');
  await expect.poll(() => anns(page)).toHaveLength(2);
  await expect(h1).toHaveText('Billing page');
  await toastMessage(page, 'Undid: Clear open notes');

  await page.evaluate(() => window.__hitmark.instance.revertEdit(window.__hitmark.batch().annotations[0]));
  await expect(h1).toHaveText('Billing');
  await page.keyboard.press('Meta+z');
  await expect(h1).toHaveText('Billing page');
  await toastText(page, 'Undid: Revert text edit 1');

  await test.step('the history is across rounds and capped at 50', async () => {
    expect(await page.evaluate(() => window.__hitmark.instance.undoStack.length)).toBeGreaterThan(0);
    await page.evaluate(() => {
      const i = window.__hitmark.instance;
      for (let n = 0; n < 60; n++) i.record(`step ${n}`, []);
    });
    expect(await page.evaluate(() => window.__hitmark.instance.undoStack.length)).toBe(50);
    await page.evaluate(() => window.__hitmark.resolveAll());
    expect(await page.evaluate(() => [window.__hitmark.instance.undoStack.length, window.__hitmark.instance.redoStack.length])).toEqual([50, 0]);
    await page.evaluate(() => window.__hitmark.instance.hideToast());
    await page.keyboard.press('Meta+z');
    await toastText(page, 'Undid: Resolve 2 notes');
  });
  expect(errors).toEqual([]);
  await context.close();
});
