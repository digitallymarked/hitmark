// "Clear fixed items": after the fix lands (reload / HMR / DOM change), one calm prompt near the
// toolbar offers Review / Resolve all, then Complete round. The demo source is changed the way an
// LLM would change it, by serving an edited copy of demo/index.html on reload.
import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save, toastText } from './helpers.mjs';

const ORIGIN = 'http://127.0.0.1:4997';
const log = (...a) => console.log('   ', ...a);
const anns = (page) => page.evaluate(() => window.__dialNotes.batch().annotations.map((a) => ({ n: a.note, kind: a.kind, resolved: !!a.resolved, fixed: a.fixed?.level || null })));

async function open(browser, opts = {}) {
  const context = await browser.newContext(opts);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/demo/');
  await ready(page);
  return { context, page, errors };
}

async function editWord(page, sel, { prefix = '', replace = null }, fx = 0.3) {
  const b = await page.locator(sel).first().boundingBox();
  await page.mouse.click(b.x + Math.min(b.width * fx, 60), b.y + b.height / 2);
  await expect(page.locator('dial-notes-edit')).toHaveCount(1);
  if (replace != null) await page.keyboard.type(replace);
  else (await page.keyboard.press('ArrowLeft'), await page.keyboard.type(prefix));
  await page.keyboard.press('Enter');
  await expect(page.locator('dial-notes-edit')).toHaveCount(0);
}

// 3 text edits + 1 area over the Amount column, then Copy.
async function round(page) {
  await page.keyboard.press('t');
  await editWord(page, 'main > h1', { prefix: 'My ' });
  await editWord(page, '.stat:nth-child(3) span', { replace: 'taken' }, 0.8);
  await editWord(page, '.stat:nth-child(2) b', { replace: 'gB' }, 0.9);
  await page.keyboard.press('Escape');
  await page.keyboard.press('c');
  const th = await page.locator('#usage th:nth-child(3)').boundingBox();
  const last = await page.locator('#usage tbody tr:last-child td:nth-child(3)').boundingBox();
  const r = { x: th.x - 3, y: th.y + 8, w: th.width * 0.6, h: last.y + last.height - th.y };
  await page.mouse.move(r.x, r.y);
  await page.mouse.down();
  await page.mouse.move(r.x + r.w, r.y + r.h, { steps: 6 });
  await page.mouse.up();
  await writeNote(page, 'Show all usage, with an All row');
  await save(page);
  await page.keyboard.press('Escape');
  await page.evaluate(() => window.__dialNotes.copy('chat'));
  await toastText(page, 'Copied · Round 1');
}

// What the LLM did in source: two of the three text edits, and the Amount column changed.
async function fixSource(page, { h1 = true, seats = true, amounts = true } = {}) {
  await page.route('**/demo/', async (route) => {
    const res = await route.fetch();
    let body = await res.text();
    if (h1) body = body.replace('<h1>Billing</h1>', '<h1>My Billing</h1>');
    if (seats) body = body.replace('<span>Seats used</span>', '<span>Seats taken</span>');
    if (amounts) body = body.replace(/\$140\.00/g, '$150.00');
    await route.fulfill({ response: res, body });
  });
}

const prompt = (page) => ui(page, '.fixp');

test('fixed items: one calm prompt "2 fixed · 1 changed", Review steps through, Resolve all with Undo, then Complete round', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await round(page);
  await expect(prompt(page)).not.toHaveAttribute('data-open', '');
  await fixSource(page);
  await page.reload();
  await ready(page);

  await test.step('after the reload the prompt appears near the toolbar, non-blocking', async () => {
    await expect(prompt(page)).toHaveAttribute('data-open', '');
    await expect(prompt(page)).toContainText('3 notes look fixed');
    await expect(prompt(page)).toContainText('2 fixed · 1 changed');
    expect(await anns(page)).toEqual([
      { n: '', kind: 'text', resolved: false, fixed: 'fixed' },
      { n: '', kind: 'text', resolved: false, fixed: 'fixed' },
      { n: '', kind: 'text', resolved: false, fixed: null },
      { n: 'Show all usage, with an All row', kind: 'area', resolved: false, fixed: 'changed' },
    ]);
    // Not a modal: focus stays on the page, nothing blocks it, chrome is neutral (no annotation red).
    expect(await page.evaluate(() => [document.activeElement === document.body, !!document.querySelector('dial-notes').shadowRoot.activeElement])).toEqual([true, false]);
    await expect(ui(page, '.catcher[data-on]')).toHaveCount(0);
    expect(await prompt(page).getAttribute('role')).toBe('region');
    const p = await prompt(page).boundingBox();
    const tb = await ui(page, '.toolbar').boundingBox();
    log('prompt', JSON.stringify(p), 'toolbar', JSON.stringify(tb));
    expect(p.y + p.height).toBeLessThanOrEqual(tb.y);
    expect(Math.abs(p.x + p.width - (tb.x + tb.width))).toBeLessThanOrEqual(1);
    const colors = await prompt(page).evaluate((el) => [...el.querySelectorAll('*')].concat(el).map((n) => getComputedStyle(n).color + getComputedStyle(n).backgroundColor).join(' '));
    expect(colors).not.toContain('rgb(217, 48, 54)');
    // The collapsed indicator counts the 4 unresolved notes.
    await page.keyboard.press('Alt+KeyD');
    await expect(ui(page, '.tbar-ind .badge')).toHaveText('4');
    await page.keyboard.press('Alt+KeyD');
  });

  await test.step('Review opens note 1 with its pin highlighted and Resolve / Not fixed', async () => {
    await prompt(page).locator('.btn').filter({ hasText: 'Review' }).click();
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await expect(ui(page, '.pop .num')).toHaveText('1');
    await expect(ui(page, '.pin[data-active]')).toHaveText('1');
    await expect(ui(page, '.pop .rev')).toContainText('Fixed · 1 of 3');
    await expect(ui(page, '.pop .rev .btn').filter({ hasText: 'Not fixed' })).toBeVisible();
    await expect(ui(page, '.pop .rev .btn').filter({ hasText: 'Resolve' })).toBeVisible();
    await expect(prompt(page)).toHaveAttribute('data-open', '');
  });

  await test.step('Resolve all resolves only the high-confidence ones, with Undo; review moves on to the changed area', async () => {
    await prompt(page).locator('.btn').filter({ hasText: 'Resolve all' }).click();
    await toastText(page, 'Resolved 2 fixed notes');
    await expect.poll(async () => (await anns(page)).map((a) => a.resolved)).toEqual([true, true, false, false]);
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await expect(ui(page, '.pop .num')).toHaveText('4');
    await expect(ui(page, '.pop .rev')).toContainText('Changed, check it · 3 of 3');
    await expect(prompt(page)).toContainText('1 changed');
    await ui(page, '.toast .btn').filter({ hasText: 'Undo' }).click();
    await expect.poll(async () => (await anns(page)).map((a) => a.resolved)).toEqual([false, false, false, false]);
    await expect(prompt(page)).toContainText('2 fixed · 1 changed');
    await prompt(page).locator('.btn').filter({ hasText: 'Resolve all' }).click();
    await expect.poll(async () => (await anns(page)).map((a) => a.resolved)).toEqual([true, true, false, false]);
  });

  await test.step('resolving the last flagged note turns the prompt into Complete round; badge counts only unresolved', async () => {
    await expect(ui(page, '.pop .num')).toHaveText('4');
    await ui(page, '.pop .rev .btn').filter({ hasText: 'Resolve' }).click();
    await expect.poll(async () => (await anns(page)).map((a) => a.resolved)).toEqual([true, true, false, true]);
    await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');
    await expect(prompt(page)).toContainText('3 resolved · 1 open');
    await expect(prompt(page).locator('.btn').filter({ hasText: 'Complete round' })).toBeVisible();
    await page.keyboard.press('Alt+KeyD');
    await expect(ui(page, '.tbar-ind .badge')).toHaveText('1');
    await page.keyboard.press('Alt+KeyD');
  });

  await test.step('Complete round runs the existing flow: carry the unresolved note into Round 2', async () => {
    await prompt(page).locator('.btn').filter({ hasText: 'Complete round' }).click();
    await expect(ui(page, '.confirm b')).toHaveText('Complete Round 1?');
    await expect(prompt(page)).not.toHaveAttribute('data-open', '');
    await ui(page, '.confirm .btn.primary').click();
    await toastText(page, 'Round 1 archived · Round 2 started');
    expect(await page.evaluate(() => window.__dialNotes.round().round)).toBe(2);
    expect(await anns(page)).toEqual([{ n: '', kind: 'text', resolved: false, fixed: null }]);
    // Archiving never undoes the real fix: the source now says "My Billing" / "Seats taken"; the
    // carried, unfixed edit stays live on the page.
    expect(await page.evaluate(() => [document.querySelector('main > h1').textContent, document.querySelector('.stat:nth-child(3) span').textContent, document.querySelector('.stat:nth-child(2) b').textContent])).toEqual(['My Billing', 'Seats taken', '182 gB']);
    await page.waitForTimeout(300);
    await expect(prompt(page)).not.toHaveAttribute('data-open', '');
  });
  expect(errors).toEqual([]);
  await context.close();
});

test('fixed items: a dismissed prompt stays away until something new changes; Not fixed clears the flag', async ({ browser }) => {
  const { context, page, errors } = await open(browser);
  await round(page);
  await fixSource(page, { seats: false, amounts: false });
  await page.reload();
  await ready(page);
  await expect(prompt(page)).toHaveAttribute('data-open', '');
  await expect(prompt(page)).toContainText('1 note looks fixed');
  await expect(prompt(page).locator('.btn').filter({ hasText: 'Resolve all' })).toBeVisible();
  await prompt(page).locator('[aria-label="Dismiss"]').click();
  await expect(prompt(page)).not.toHaveAttribute('data-open', '');
  await page.evaluate(() => window.__dialNotes.instance.lastSave); // the dismissal is saved, not only hidden

  await page.reload();
  await ready(page);
  await page.waitForTimeout(600);
  await expect(prompt(page)).not.toHaveAttribute('data-open', '');

  // An HMR-style DOM change on another copied note's target: new information, the prompt returns.
  await page.evaluate(() => (document.querySelector('#usage tbody tr td:nth-child(3)').textContent = '$99.00'));
  await expect(prompt(page)).toHaveAttribute('data-open', '');
  await expect(prompt(page)).toContainText('1 fixed · 1 changed');

  await prompt(page).locator('.btn').filter({ hasText: 'Review' }).click();
  await expect(ui(page, '.pop .rev')).toContainText('Fixed · 1 of 2');
  await ui(page, '.pop .rev .btn').filter({ hasText: 'Not fixed' }).click();
  await expect(ui(page, '.pop .num')).toHaveText('4');
  await ui(page, '.pop .rev .btn').filter({ hasText: 'Not fixed' }).click();
  await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');
  expect((await anns(page)).map((a) => [a.resolved, a.fixed])).toEqual([[false, null], [false, null], [false, null], [false, null]]);
  await expect(ui(page, '.pin[data-changed]')).toHaveCount(0);
  // Nothing was resolved, so there is nothing to complete: the prompt leaves.
  await expect(prompt(page)).not.toHaveAttribute('data-open', '');
  expect(errors).toEqual([]);
  await context.close();
});

test('fixed items: prompt enters in place (no flying), opacity + small y; reduced motion keeps opacity only', async ({ browser }) => {
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const { context, page } = await open(browser, { reducedMotion });
    await round(page);
    await fixSource(page);
    // Sample the prompt's painted box every frame from the moment it opens.
    await page.addInitScript(() => {
      window.__fx = [];
      const tick = () => {
        const sr = document.querySelector('dial-notes')?.shadowRoot;
        const el = sr?.querySelector('.fixp');
        if (el && el.hasAttribute('data-open') && window.__fx.length < 40) {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          window.__fx.push({ x: Math.round(r.right), y: Math.round(r.bottom), o: +cs.opacity, t: cs.transform });
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.reload();
    await ready(page);
    await expect(prompt(page)).toHaveAttribute('data-open', '');
    await page.waitForTimeout(500);
    const fx = await page.evaluate(() => window.__fx);
    const end = fx[fx.length - 1];
    log(reducedMotion, 'frames:', fx.length, 'first:', JSON.stringify(fx[0]), 'last:', JSON.stringify(end));
    const props = await prompt(page).evaluate((el) => getComputedStyle(el).transitionProperty);
    expect(props).not.toContain('translate');
    for (const f of fx) {
      expect(f.x).toBe(end.x); // never travels sideways
      expect(f.y - end.y).toBeGreaterThanOrEqual(0); // rises from the toolbar side...
      expect(f.y - end.y).toBeLessThanOrEqual(reducedMotion === 'reduce' ? 0 : 6); // ...by at most 6px
    }
    if (reducedMotion === 'reduce') expect(fx.every((f) => f.t === 'none')).toBe(true);
    else expect(fx[0].y - end.y).toBeGreaterThan(0);
    expect(end.o).toBe(1);
    await context.close();
  }
});
