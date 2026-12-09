// Edit text mode: select text on the page, change it in place, and record the change as an
// annotation with before/after. Headless; the demo page plus a few injected fixtures.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { ui, ready, writeNote, save, center, clipboard, toastText } from './helpers.mjs';
import { changedSegment } from '../src/textedit.js';

const ORIGIN = 'http://127.0.0.1:4997';
const OUT = join(process.env.DIAL_NOTES_TEST_HOME, 'test-output');
const log = (...a) => console.log('   ', ...a);
const anns = (page) => page.evaluate(() => window.__dialNotes.batch().annotations.map((a) => ({ id: a.id, kind: a.kind, note: a.note, changed: !!a.changed, edit: a.edit })));
const h2Text = (page) => page.evaluate(() => document.querySelector('.plan-head h2').textContent);

async function setup(browser, opts = {}) {
  const context = await browser.newContext({ acceptDownloads: true, ...opts });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/demo/');
  await ready(page);
  return { context, page, errors };
}

// Click a word inside an element (left part of its text box) in Edit text mode.
async function clickText(page, sel, fx = 0.25) {
  const b = await page.locator(sel).first().boundingBox();
  await page.mouse.click(b.x + Math.min(b.width * fx, 60), b.y + b.height / 2);
  await expect(page.locator('dial-notes-edit')).toHaveCount(1);
}

// After a commit: nothing of ours opens or takes focus. The popover and panels stay closed and
// hidden, focus is back on the page, and Edit text mode is still on for the next piece of text.
async function committedQuietly(page) {
  await expect(page.locator('dial-notes-edit')).toHaveCount(0);
  await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');
  await expect(ui(page, '.pop')).toBeHidden();
  await expect(ui(page, '.panel[data-open]')).toHaveCount(0);
  await expect(ui(page, '.tb[data-action=text]')).toHaveAttribute('aria-pressed', 'true');
  expect(await page.evaluate(() => [document.activeElement === document.body, !!document.querySelector('dial-notes').shadowRoot.activeElement])).toEqual([true, false]);
}

// Open a note's popover from its pin (in Edit text mode the pin stays clickable).
async function openFromPin(page, i = 0) {
  const b = await ui(page, '.pin').nth(i).boundingBox();
  await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
}

async function editH2(page, append = ' (billed yearly)') {
  await clickText(page, '.plan-head h2', 0.8);
  await page.keyboard.press('ArrowRight'); // collapse the word selection to its end ("plan" is last)
  await page.keyboard.type(append);
  await page.keyboard.press('Enter');
  await committedQuietly(page);
}

test('edit text: hover hint, click-to-edit, Enter commits a Text edit with before/after, marker, copy diff, re-edit updates', async ({ browser }) => {
  const { context, page, errors } = await setup(browser);

  await test.step('T turns on Edit text mode; hovering text shows a neutral outline with "Click to edit"', async () => {
    await page.keyboard.press('t');
    await expect(ui(page, '.tb[data-action=text]')).toHaveAttribute('aria-pressed', 'true');
    const c = await center(page, '.plan-head h2');
    await page.mouse.move(c.x, c.y);
    await expect(ui(page, '.chip')).toContainText('Click to edit');
    await expect(ui(page, '.ehl')).toHaveAttribute('data-on', '');
    const line = await ui(page, '.ehl').evaluate((el) => getComputedStyle(el).outlineColor);
    expect(line).toBe('rgb(115, 115, 115)'); // neutral chrome, not annotation red
  });

  await test.step('clicking a word makes only that text editable, focused, with the word selected', async () => {
    await clickText(page, '.plan-head h2', 0.8);
    const st = await page.evaluate(() => ({
      active: document.activeElement.localName,
      ce: document.activeElement.contentEditable,
      sel: String(getSelection()),
      parent: document.activeElement.parentElement.localName,
    }));
    log('editing:', JSON.stringify(st));
    expect(st).toEqual({ active: 'dial-notes-edit', ce: 'plaintext-only', sel: 'plan', parent: 'h2' });
    await expect(ui(page, '.ering')).toHaveAttribute('data-on', '');
    // Single-letter shortcuts (T, E, C, S, L, X) are inert while editing: they type.
    let downloads = 0;
    page.on('download', () => downloads++);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.type('tecslx');
    expect(await page.locator('dial-notes-edit').textContent()).toBe('Pro plantecslx');
    await expect(ui(page, '.tb[data-action=text]')).toHaveAttribute('aria-pressed', 'true');
    await expect(ui(page, '.panel')).not.toHaveAttribute('data-open', '');
    for (let i = 0; i < 6; i++) await page.keyboard.press('Backspace');
    expect(downloads).toBe(0);
    // Shift+Enter in a single-line heading inserts nothing.
    await page.keyboard.press('Shift+Enter');
    expect(await page.locator('dial-notes-edit').textContent()).toBe('Pro plan');
    await page.keyboard.type(' (billed yearly)');
    await page.keyboard.press('Enter');
  });

  await test.step('commit: text stays changed, markup intact, red pin + marker, no popover, still in Edit text', async () => {
    await committedQuietly(page);
    expect(await page.evaluate(() => document.querySelector('.plan-head h2').outerHTML)).toBe('<h2 style="margin:0;font-size:18px;color:var(--muted)">Pro plan (billed yearly)</h2>');
    const [a] = await anns(page);
    log('edit:', JSON.stringify(a.edit));
    expect(a.kind).toBe('text');
    expect(a.edit).toMatchObject({ attr: null, before: 'Pro plan', after: 'Pro plan (billed yearly)', nodeBefore: 'Pro plan', nodeAfter: 'Pro plan (billed yearly)', segment: { before: 'Pro plan', after: 'Pro plan (billed yearly)' } });
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(1);
    await expect.poll(() => ui(page, '.emarks .emark').first().evaluate((el) => [getComputedStyle(el).borderBottomStyle, getComputedStyle(el).borderBottomColor])).toEqual(['dashed', 'rgb(229, 72, 77)']);
    // A beat later nothing has opened on its own either.
    await page.waitForTimeout(400);
    await committedQuietly(page);
  });

  await test.step('the next click edits another piece of text straight away', async () => {
    await clickText(page, 'h1');
    expect(await page.evaluate(() => [document.activeElement.localName, document.activeElement.parentElement.localName])).toEqual(['dial-notes-edit', 'h1']);
    await page.keyboard.press('Escape');
    await expect(page.locator('dial-notes-edit')).toHaveCount(0);
    expect(await anns(page)).toHaveLength(1);
    await expect(ui(page, '.tb[data-action=text]')).toHaveAttribute('aria-pressed', 'true');
  });

  await test.step('clicking the pin opens the popover with the diff and Revert', async () => {
    await openFromPin(page);
    await expect(ui(page, '.pop .target b')).toHaveText('Text edit on h2 “Pro plan”');
    await expect(ui(page, '.pop .pdiff .del')).toContainText('Pro plan');
    await expect(ui(page, '.pop .pdiff .ins')).toContainText('Pro plan (billed yearly)');
    await expect(ui(page, '.pop .btn').filter({ hasText: 'Revert' })).toBeVisible();
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(1);
    expect(await ui(page, '.emarks .emark').count()).toBeGreaterThanOrEqual(1);
    // The pin sits after the edited text, not on top of it.
    const pin = await ui(page, '.pin').boundingBox();
    const h2 = await page.locator('.plan-head h2').boundingBox();
    expect(pin.x).toBeGreaterThanOrEqual(h2.x + h2.width - 2);
    // Typing in the note doesn't trigger shortcuts either.
    await ui(page, '.pop textarea').focus();
    await page.keyboard.type('tel');
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await expect(ui(page, '.tb[data-action=text]')).toHaveAttribute('aria-pressed', 'true');
    await writeNote(page, 'Say the billing period up front.');
    await save(page);
    expect((await anns(page))[0].note).toBe('Say the billing period up front.');
    // Saved and closed: the dashed annotation-red underline stays on the edited text.
    await expect.poll(() => ui(page, '.emarks .emark').first().evaluate((el) => [getComputedStyle(el).borderBottomStyle, getComputedStyle(el).borderBottomColor])).toEqual(['dashed', 'rgb(229, 72, 77)']);
  });

  let md = '';
  await test.step('copy for chat: section with Type, Selector, Element, Note, diff block and changed segment', async () => {
    await page.evaluate(() => window.__dialNotes.copy('chat'));
    await toastText(page, 'Copied · Round 1');
    const clip = await clipboard(page);
    md = clip['text/plain'];
    log('markdown:\n' + md.split('\n').map((l) => '      ' + l).join('\n'));
    expect(md).toContain('## 1. Text edit on h2 "Pro plan"');
    expect(md).toContain('- Type: Text edit');
    expect(md).toContain('- Selector: `#plan > div.plan-head > h2`');
    expect(md).toContain('- Element: `<h2>`');
    expect(md).toContain('**Note:** Say the billing period up front.');
    expect(md).toContain('```diff\n- Pro plan\n+ Pro plan (billed yearly)\n```');
    expect(md).toContain('Changed segment: "Pro plan" → "Pro plan (billed yearly)"');
    expect(md).toContain('find the element by its selector and HTML snippet, then replace the exact "before" string with the "after" string in that element only');
    expect(md).toContain('In the source of the element above, replace the exact before string `Pro plan` with `Pro plan (billed yearly)`.');
    expect(clip['text/html']).toContain('<pre><code class="language-diff">- Pro plan\n+ Pro plan (billed yearly)</code></pre>');
    // Copying never clears: text stays edited, pin stays (copied style).
    expect(await h2Text(page)).toBe('Pro plan (billed yearly)');
    await expect(ui(page, '.pin[data-copied]')).toHaveCount(1);
  });

  await test.step('other targets carry it too: paths (companion), zip notes.md + batch.json, JSON', async () => {
    await page.evaluate(() => window.__dialNotes.copy('paths', { scope: 'all' }));
    await toastText(page, 'Copied · Round 1');
    const paths = (await clipboard(page))['text/plain'];
    expect(paths).toContain('```diff\n- Pro plan\n+ Pro plan (billed yearly)\n```');
    await mkdir(OUT, { recursive: true });
    const dl = page.waitForEvent('download');
    await page.keyboard.press('e'); // Export .zip stays on E
    const zipPath = join(OUT, 'textedit-' + (await dl).suggestedFilename());
    await (await dl).saveAs(zipPath);
    const notes = execFileSync('unzip', ['-p', zipPath, 'notes.md'], { encoding: 'utf8' });
    expect(notes).toContain('Changed segment: "Pro plan" → "Pro plan (billed yearly)"');
    const bj = JSON.parse(execFileSync('unzip', ['-p', zipPath, 'batch.json'], { encoding: 'utf8' }));
    expect(bj.annotations[0].edit.nodeAfter).toBe('Pro plan (billed yearly)');
    const json = JSON.parse(await page.evaluate(() => window.__dialNotes.getJSON()));
    expect(json.annotations[0]).toMatchObject({ kind: 'text', edit: { before: 'Pro plan', after: 'Pro plan (billed yearly)' } });
  });

  await test.step('editing the same element again updates the same annotation, still without a popover', async () => {
    await clickText(page, '.plan-head h2', 0.2);
    expect(await page.locator('dial-notes-edit').textContent()).toBe('Pro plan (billed yearly)');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Pro plan, billed yearly');
    await page.keyboard.press('Enter');
    await committedQuietly(page);
    const all = await anns(page);
    expect(all).toHaveLength(1);
    expect(all[0].note).toBe('Say the billing period up front.');
    expect(all[0].edit).toMatchObject({ before: 'Pro plan', after: 'Pro plan, billed yearly', segment: { before: 'Pro plan', after: 'Pro plan, billed yearly' } });
  });

  await test.step('the list shows the Text edit; its entry opens the popover with Revert', async () => {
    await page.keyboard.press('Escape');
    await page.keyboard.press('l');
    await expect(ui(page, '.item').first()).toContainText('“Pro plan” → “Pro plan, billed yearly”');
    await expect(ui(page, '.item').first()).toContainText('Text edit · #plan > div.plan-head > h2');
    await ui(page, '.item').first().click();
    await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
    await expect(ui(page, '.pop .pdiff .ins')).toContainText('Pro plan, billed yearly');
    await expect(ui(page, '.pop .btn').filter({ hasText: 'Revert' })).toBeVisible();
  });
  expect(errors).toEqual([]);
  await context.close();
});

test('edit text: Esc cancels, click outside commits, links and buttons never fire, keyboard path', async ({ browser }) => {
  const { context, page, errors } = await setup(browser);
  await page.evaluate(() => {
    window.__fired = [];
    for (const el of document.querySelectorAll('nav a, button[data-testid=upgrade]'))
      el.addEventListener('click', () => window.__fired.push(el.textContent.trim()));
    addEventListener('hashchange', () => window.__fired.push('hashchange'));
  });
  await page.keyboard.press('t');

  await test.step('Esc cancels and restores the original text', async () => {
    await clickText(page, '.plan-head h2');
    await page.keyboard.type('Nope');
    expect(await page.locator('dial-notes-edit').textContent()).toContain('Nope');
    await page.keyboard.press('Escape');
    await expect(page.locator('dial-notes-edit')).toHaveCount(0);
    expect(await page.evaluate(() => document.querySelector('.plan-head h2').outerHTML)).toBe('<h2 style="margin:0;font-size:18px;color:var(--muted)">Pro plan</h2>');
    expect(await anns(page)).toEqual([]);
    await expect(ui(page, '.tb[data-action=text]')).toHaveAttribute('aria-pressed', 'true'); // still in the mode
  });

  await test.step('link text: editing, re-clicking inside and committing never navigates', async () => {
    const link = page.locator('nav a', { hasText: 'Projects' });
    await clickText(page, 'nav a:text("Projects")', 0.5);
    const b = await link.boundingBox();
    await page.mouse.click(b.x + 4, b.y + b.height / 2); // caret move inside the link
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Workspaces');
    await page.keyboard.press('Enter');
    await committedQuietly(page);
    expect(await link.count()).toBe(0);
    expect(await page.locator('nav a', { hasText: 'Workspaces' }).getAttribute('href')).toBe('#');
    expect(await page.evaluate(() => [location.hash, window.__fired])).toEqual(['', []]);
  });

  await test.step('button text: no click handler fires; click outside commits and is swallowed', async () => {
    await clickText(page, '[data-testid=upgrade]', 0.5);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Upgrade now');
    await page.mouse.click(1200, 700); // outside: commits
    await committedQuietly(page);
    expect(await page.locator('[data-testid=upgrade]').textContent()).toBe('Upgrade now');
    expect(await page.evaluate(() => window.__fired)).toEqual([]);
    expect((await anns(page)).map((a) => a.edit.after)).toEqual(['Workspaces', 'Upgrade now']);
  });

  await test.step('keyboard only: arrows pick an element, Enter edits all of its text', async () => {
    await page.keyboard.press('ArrowDown'); // main
    await page.keyboard.press('ArrowDown'); // h1
    await expect(ui(page, '.chip')).toContainText('h1');
    await page.keyboard.press('Enter');
    await expect(page.locator('h1 dial-notes-edit')).toHaveCount(1);
    expect(await page.evaluate(() => String(getSelection()))).toBe('Billing');
    await page.keyboard.type('Plans & billing');
    await page.keyboard.press('Enter');
    await committedQuietly(page);
    expect(await page.locator('h1').textContent()).toBe('Plans & billing');
    expect(await anns(page)).toHaveLength(3);
  });
  expect(errors).toEqual([]);
  await context.close();
});

test('edit text: revert + undo, persistence and re-apply after reload, source fixed, framework re-render', async ({ browser }) => {
  const { context, page, errors } = await setup(browser);
  await page.keyboard.press('t');
  await editH2(page);
  await page.keyboard.press('Escape');

  await test.step('reload re-applies the edit where the page still shows the before text', async () => {
    await page.evaluate(() => window.__dialNotes.instance.flush());
    await page.reload();
    await ready(page);
    await expect.poll(() => h2Text(page)).toBe('Pro plan (billed yearly)');
    const [a] = await anns(page);
    expect(a).toMatchObject({ kind: 'text', changed: false });
    await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(1);
    await expect(ui(page, '.emarks .emark').first()).toBeVisible();
  });

  await test.step('Revert restores the original text and removes the edit; Undo brings both back', async () => {
    await ui(page, '.pin').click();
    await ui(page, '.pop .btn').filter({ hasText: 'Revert' }).click();
    await toastText(page, 'Text reverted');
    expect(await h2Text(page)).toBe('Pro plan');
    expect(await anns(page)).toEqual([]);
    await expect(ui(page, '.emarks .emark')).toHaveCount(0);
    await ui(page, '.toast .btn').filter({ hasText: 'Undo' }).click();
    expect(await h2Text(page)).toBe('Pro plan (billed yearly)');
    expect(await anns(page)).toHaveLength(1);
    await expect(ui(page, '.emarks .emark').first()).toBeVisible();
  });

  await test.step('a framework re-render that replaces the node keeps the note and flags it', async () => {
    await page.evaluate(() => {
      const h2 = document.querySelector('.plan-head h2');
      h2.replaceChildren(document.createTextNode('Pro plan'));
    });
    await expect(ui(page, '.pin[data-changed]')).toHaveCount(1, { timeout: 3000 });
    const [a] = await anns(page);
    expect(a.changed).toBe(true);
    expect(await h2Text(page)).toBe('Pro plan'); // not fought over
  });

  await test.step('source fixed: the page now shows the after text -> "likely fixed, check it"', async () => {
    await page.evaluate(() => window.__dialNotes.instance.flush());
    // Clear the sticky flag first so the reload decides on its own.
    await page.evaluate(() => {
      const a = window.__dialNotes.batch().annotations[0];
      delete a.changed;
      return window.__dialNotes.instance.flush();
    });
    await page.route('**/demo/', async (route) => {
      const res = await route.fetch();
      await route.fulfill({ response: res, body: (await res.text()).replace('>Pro plan<', '>Pro plan (billed yearly)<') });
    });
    await page.reload();
    await ready(page);
    await expect.poll(async () => (await anns(page))[0]?.changed).toBe(true);
    const [a] = await anns(page);
    expect(a.edit.landed).toBeTruthy();
    expect(await h2Text(page)).toBe('Pro plan (billed yearly)');
    await expect(ui(page, '.pin[data-changed]')).toHaveCount(1);
    await page.keyboard.press('l');
    await expect(ui(page, '.tag[data-tone=changed]')).toHaveText('Likely fixed, check it');
    const md = await page.evaluate(() => window.__dialNotes.getMarkdown());
    expect(md).toContain('likely already fixed in source');
    await page.unroute('**/demo/');
  });
  expect(errors).toEqual([]);
  await context.close();
});

test('edit text: input placeholder and value edits are recorded as attribute changes', async ({ browser }) => {
  const { context, page, errors } = await setup(browser);
  await page.evaluate(() => {
    const f = document.createElement('form');
    f.id = 'invite';
    f.innerHTML = '<input id="invite-email" type="email" placeholder="Email address"> <input id="seats" type="text" value="10 seats">';
    f.addEventListener('submit', (e) => (e.preventDefault(), (window.__submits = (window.__submits || 0) + 1)));
    document.querySelector('main').prepend(f);
  });
  await page.keyboard.press('t');
  const c = await center(page, '#invite-email');
  await page.mouse.move(c.x, c.y);
  await expect(ui(page, '.chip')).toContainText('Click to edit placeholder');
  await page.mouse.click(c.x, c.y);
  expect(await page.evaluate(() => [document.activeElement.id, document.activeElement.value, String(getSelection()) || document.activeElement.value.slice(document.activeElement.selectionStart, document.activeElement.selectionEnd)])).toEqual(['invite-email', 'Email address', 'Email address']);
  await page.keyboard.type('Teammate email');
  await page.keyboard.press('Enter');
  await committedQuietly(page);
  expect(await page.evaluate(() => { const i = document.querySelector('#invite-email'); return [i.value, i.placeholder]; })).toEqual(['', 'Teammate email']);
  expect(await page.evaluate(() => window.__submits || 0)).toBe(0);

  const s = await center(page, '#seats');
  await page.mouse.click(s.x, s.y);
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.type('12 seats');
  await page.keyboard.press('Enter');
  await committedQuietly(page);
  const all = await anns(page);
  expect(all.map((a) => [a.edit.attr, a.edit.before, a.edit.after])).toEqual([
    ['placeholder', 'Email address', 'Teammate email'],
    ['value', '10 seats', '12 seats'],
  ]);
  const md = await page.evaluate(() => window.__dialNotes.getMarkdown());
  expect(md).toContain('## 1. Placeholder edit on input "Email address"');
  expect(md).toContain('Attribute: placeholder');
  expect(md).toContain('```diff\n- Email address\n+ Teammate email\n```');
  expect(errors).toEqual([]);
  await context.close();
});

test('edit text: mixed children keep their markup; raw whitespace round-trips; long text gets a word-level segment', async ({ browser }) => {
  const { context, page, errors } = await setup(browser);
  const long = 'Lorem ipsum dolor sit amet, '.repeat(18) + 'the quick brown fox jumps over the lazy dog.';
  await page.evaluate((long) => {
    const p = document.createElement('p');
    p.id = 'long';
    p.append(document.createTextNode(`\n      ${long}\n    `));
    document.querySelector('main').append(p);
  }, long);
  await page.keyboard.press('t');

  await test.step('footer: only the clicked text node is edited; the links stay untouched', async () => {
    const before = await page.evaluate(() => document.querySelector('footer').innerHTML);
    const f = await page.locator('footer').boundingBox();
    await page.mouse.click(f.x + 60, f.y + f.height / 2); // "Acme"
    expect(await page.evaluate(() => document.querySelector('dial-notes-edit').textContent)).toBe('© 2026 Acme Inc. ·'); // trimmed core
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('© 2026 Acme Corp. ·');
    await page.keyboard.press('Enter');
    await committedQuietly(page);
    const after = await page.evaluate(() => document.querySelector('footer').innerHTML);
    expect(after).toBe(before.replace('Acme Inc.', 'Acme Corp.'));
    const [a] = await anns(page);
    expect(a.edit).toMatchObject({ nodeBefore: '© 2026 Acme Inc. · ', nodeAfter: '© 2026 Acme Corp. · ', before: '© 2026 Acme Inc. · Terms · Privacy', after: '© 2026 Acme Corp. · Terms · Privacy' });
  });

  await test.step('long paragraph: raw whitespace kept, segment narrowed to the changed words', async () => {
    await page.evaluate(() => document.querySelector('#long').scrollIntoView({ block: 'center', behavior: 'instant' }));
    const b = await page.locator('#long').boundingBox();
    const word = await page.evaluate(() => {
      const t = document.querySelector('#long').firstChild;
      const i = t.data.indexOf('quick');
      const r = document.createRange();
      r.setStart(t, i + 1);
      r.setEnd(t, i + 2);
      const q = r.getBoundingClientRect();
      return { x: q.x + q.width / 2, y: q.y + q.height / 2 };
    });
    expect(word.y).toBeGreaterThan(b.y);
    await page.mouse.click(word.x, word.y);
    expect(await page.evaluate(() => String(getSelection()))).toBe('quick');
    await page.keyboard.type('slow');
    await page.keyboard.press('Enter');
    await committedQuietly(page);
    const a = (await anns(page))[1];
    expect(a.edit.nodeBefore).toBe(`\n      ${long}\n    `);
    expect(a.edit.nodeAfter).toBe(`\n      ${long.replace('quick', 'slow')}\n    `);
    expect(a.edit.segment).toEqual({ before: 'quick', after: 'slow' });
    const md = await page.evaluate(() => window.__dialNotes.getMarkdown());
    expect(md).toContain('```diff\n- quick\n+ slow\n```'); // long element text: the diff shows the segment
    expect(md).toContain('Changed segment: "quick" → "slow"');
  });
  expect(changedSegment('aaa bbb ccc '.repeat(10) + 'end', 'aaa bbb ccc '.repeat(10) + 'ending')).toEqual({ before: 'end', after: 'ending' });
  expect(errors).toEqual([]);
  await context.close();
});
