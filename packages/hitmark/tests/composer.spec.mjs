import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, pasteImage, dropImage, waitThumbs, save } from './helpers.mjs';
import { page0, ratio, rgb, sample } from './contrast.mjs';

async function openNote(page, { path = '/demo/', theme, y = 180 } = {}) {
  await page.goto(path);
  await ready(page);
  if (theme) await page.evaluate(t => window.__hitmark.instance.setThemePref(t), theme);
  await page.keyboard.press('c');
  await page.mouse.click(140, y);
  const pop = ui(page, '.pop');
  await expect(pop).toHaveAttribute('data-open', '');
  const composer = pop.locator('.drop.composer');
  const note = composer.locator('textarea.note');
  const attach = pop.getByRole('button', { name: 'Attach', exact: true });
  await expect(note).toBeFocused();
  await settle(pop);
  return { pop, composer, note, attach };
}

async function settle(pop) {
  await pop.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
}

function inside(box, outer) {
  expect(box.x).toBeGreaterThanOrEqual(outer.x);
  expect(box.y).toBeGreaterThanOrEqual(outer.y);
  expect(box.x + box.width).toBeLessThanOrEqual(outer.x + outer.width);
  expect(box.y + box.height).toBeLessThanOrEqual(outer.y + outer.height);
}

const pdf = {
  name: 'project-specification-'.repeat(9) + '.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj << /Type /Page >> endobj\n%%EOF'),
};

async function pickFiles(page, attach, touch = false) {
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL('image/png').split(',')[1]);
  const pending = page.waitForEvent('filechooser');
  if (touch) await attach.tap();
  else await attach.click();
  const chooser = await pending;
  await expect(ui(page, '.pop .note')).toBeFocused();
  await chooser.setFiles([
    { name: 'preview.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') },
    pdf,
    { name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# Notes') },
  ]);
  await waitThumbs(page, 3);
}

test('the composer contains the note, attachments and clip button in order', async ({ page }) => {
  const { pop, composer, note, attach } = await openNote(page);
  await expect(pop.locator(':scope > .actions')).toHaveCount(0);
  await expect(composer.locator(':scope > textarea.note + .thumbs[aria-label="Attachments"] + .composer-bar > button.act.attach')).toHaveCount(1);
  await expect(composer.locator('.thumbs')).toBeHidden();
  await expect(attach).toHaveText('Attach');
  const button = await attach.boundingBox();
  inside(button, await composer.boundingBox());
  const textarea = await note.boundingBox();
  expect(button.y).toBeGreaterThanOrEqual(textarea.y + textarea.height);

  await attach.focus();
  await composer.locator('.composer-bar').click();
  await expect(note).toBeFocused();
  await attach.focus();
  const field = await composer.boundingBox();
  await page.mouse.click(field.x, field.y + 20); // the field's own edge, outside the textarea
  await expect(note).toBeFocused();
});

test('picking three files preserves note focus and the save shortcut', async ({ page }) => {
  const { pop, composer, note, attach } = await openNote(page);
  await writeNote(page, 'Check the attached files');
  await pickFiles(page, attach);
  await expect(composer.locator('.thumbs .thumb')).toHaveCount(3);
  const card = composer.locator('.thumb[data-file]').filter({ hasText: pdf.name });
  inside(await card.boundingBox(), await pop.boundingBox());
  await expect(note).toBeFocused();
  await attach.focus();
  await composer.locator('.thumbs').click({ position: { x: 4, y: 10 } });
  await expect(note).toBeFocused();
  await save(page);
});

test('paste, drop and remove update the composer attachments', async ({ page }) => {
  const { composer } = await openNote(page);
  await pasteImage(page);
  await waitThumbs(page, 1);
  await dropImage(page);
  await waitThumbs(page, 2);
  await composer.locator('.thumb').first().hover();
  await composer.getByRole('button', { name: 'Remove attachment' }).first().click();
  await waitThumbs(page, 1);
});

test('Tab reaches Attach and Enter opens the picker', async ({ page }) => {
  const { attach } = await openNote(page);
  await page.keyboard.press('Tab');
  await expect(attach).toBeFocused();
  const pending = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  const chooser = await pending;
  await chooser.setFiles([pdf]);
  await waitThumbs(page, 1);
  await expect(attach).toBeFocused();
});

for (const theme of ['light', 'dark']) {
  test(`the ${theme} field stays still on focus and typing`, async ({ page }) => {
    const { composer, note, attach } = await openNote(page, { theme });
    const field = () => composer.evaluate(el => {
      const { boxShadow, border, outline, backgroundColor } = getComputedStyle(el);
      return { boxShadow, border, outline, backgroundColor };
    });
    await note.blur();
    const idle = await field();
    await note.click();
    await expect(note).toBeFocused();
    expect(await field()).toEqual(idle);
    await page.keyboard.type('Keep this label on one line.');
    expect(await field()).toEqual(idle);
    await expect(note).toHaveCSS('outline-style', 'none');
    const ink = await note.evaluate(el => getComputedStyle(el).color);
    await expect(note).toHaveCSS('caret-color', ink);

    const box = await attach.boundingBox();
    await expect(attach).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    await attach.hover();
    await expect(attach.locator('svg')).toHaveCSS('stroke', ink);
    await expect(attach).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    expect(await attach.boundingBox()).toEqual(box);
    expect(await field()).toEqual(idle);
  });

  for (const bg of ['black', 'white']) {
    test(`rendered composer contrast in ${theme} chrome over ${bg}`, async ({ page }) => {
      await page.route('**/contrast/', r => r.fulfill({ contentType: 'text/html', body: page0(bg) }));
      const autoTheme = bg === 'black' ? 'light' : 'dark';
      const { pop, composer } = await openNote(page, { path: '/contrast/', theme: theme === autoTheme ? 'auto' : theme });
      await expect(ui(page, '.root')).toHaveAttribute('data-chrome', theme);
      const ink = await composer.evaluate(el => {
        const note = el.querySelector('textarea');
        return {
          text: getComputedStyle(note).color,
          placeholder: getComputedStyle(note, '::placeholder').color,
          clip: getComputedStyle(el.querySelector('.attach svg')).stroke,
        };
      });
      // Sample clear space in the bar and the card gutter beside it, away from the shadow and glyphs.
      const bar = await composer.locator('.composer-bar').boundingBox();
      const y = bar.y + bar.height / 2;
      const field = await sample(page, { x: bar.x + bar.width / 2, y });
      const card = await sample(page, { x: (await pop.boundingBox()).x + 3, y, w: 3 });
      expect(field[0]).toBeGreaterThan(card[0]);
      for (const [part, color] of Object.entries(ink)) {
        const contrast = ratio(rgb(color), field);
        expect(contrast, `${part} ${color} on rgb(${field})`).toBeGreaterThanOrEqual(part === 'clip' ? 3 : 4.5);
      }
      // Increased contrast uses the same opaque --bg-raised fallback as browsers without blur.
      await page.emulateMedia({ contrast: 'more' });
      await expect(pop).toHaveCSS('backdrop-filter', 'none');
      const solid = rgb(await pop.evaluate(el => getComputedStyle(el).backgroundColor));
      expect(field[0]).toBeGreaterThan(solid[0]);
    });
  }
}

async function checkLayout(pop, state) {
  await settle(pop);
  const errors = await pop.evaluate(el => {
    const errors = [];
    const rect = el.getBoundingClientRect();
    if (rect.left < 0 || rect.top < 0 || rect.right > innerWidth || rect.bottom > innerHeight) errors.push('popover outside viewport');
    for (const box of [el, ...el.querySelectorAll('.composer, .thumbs, .pop-foot')]) {
      if (box.scrollWidth > box.clientWidth) errors.push(`${box.className} overflows`);
    }
    for (const control of el.querySelectorAll('button, textarea, .thumb')) {
      if (!control.offsetWidth || getComputedStyle(control).visibility === 'hidden') continue;
      const name = control.getAttribute('aria-label') || control.textContent;
      const r = control.getBoundingClientRect();
      const parent = control.closest('.thumbs, .composer, .pop-foot, .pop-head, .rev').getBoundingClientRect();
      for (const b of [rect, parent]) {
        if (r.left < b.left || r.top < b.top || r.right > b.right || r.bottom > b.bottom) errors.push(`${name} clipped`);
      }
      // A toolbar can cover Save even when the button is entirely within the popover.
      const hit = el.getRootNode().elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      if (!control.contains(hit)) errors.push(`${name} covered by ${hit?.className}`);
    }
    return errors;
  });
  expect(errors, state).toEqual([]);
}

for (const width of [320, 375, 390, 1280]) {
  const hasTouch = width !== 1280;
  test.describe(`composer at ${width}px`, () => {
    test.use({ viewport: { width, height: hasTouch ? 720 : 800 }, hasTouch });

    for (const theme of ['light', 'dark']) {
      test(`empty, long and attached notes fit in ${theme}`, async ({ page }) => {
        const { pop, composer, note, attach } = await openNote(page, { theme, y: 364 });
        await expect(ui(page, '.root')).toHaveAttribute('data-chrome', theme);
        await checkLayout(pop, 'empty');
        const size = await attach.evaluate(el => [el.offsetWidth, el.offsetHeight]);
        expect(size).toEqual(hasTouch ? [36, 36] : [28, 28]);
        await page.keyboard.press('Tab');
        await expect(attach).toBeFocused();
        await expect(attach).not.toHaveCSS('box-shadow', 'none');

        // Reopen a saved note to exercise Delete and Resolve alongside Save.
        await note.fill('Keep the price and the billing period on one line. '.repeat(12));
        await save(page);
        await expect(pop).toBeHidden();
        await ui(page, '.pin').click();
        await expect(note).toBeFocused();
        await expect(pop.locator('.pop-foot button:visible')).toHaveCount(3);
        await checkLayout(pop, 'long text');

        await pickFiles(page, attach, hasTouch);
        await checkLayout(pop, 'long text with files');
        await note.fill('See the attached example.');
        await checkLayout(pop, 'files');
        if (hasTouch) {
          const tools = composer.locator('.thumb .tools');
          await expect(tools).toHaveCount(3);
          for (const tool of await tools.all()) {
            await expect(tool).toHaveCSS('opacity', '1');
            await expect(tool.getByRole('button', { name: 'Remove attachment' })).toBeVisible();
          }
        }
        await pop.locator('.pop-foot .primary').click();
        await expect(pop).toBeHidden();
      });
    }
  });
}

test.describe('reviewing a change at 320px', () => {
  test.use({ viewport: { width: 320, height: 720 }, hasTouch: true });

  test('the review label wraps without pushing Resolve out of the card', async ({ page }) => {
    await page.goto('/demo/');
    await ready(page);
    await page.keyboard.press('t');
    const heading = await page.locator('.plan-head h2').boundingBox();
    await page.mouse.click(heading.x + 15, heading.y + heading.height / 2);
    await expect(page.locator('hitmark-edit')).toHaveCount(1);
    await page.keyboard.type('Team');
    await page.keyboard.press('Enter');
    await page.evaluate(() => {
      const app = window.__hitmark.instance;
      const edit = app.batch.annotations[0];
      edit.fixed = { level: 'changed' };
      app.startReview([edit]);
    });
    const pop = ui(page, '.pop');
    await expect(pop.locator('.rev')).toContainText('Changed, check it');
    await expect(pop.locator('.pdiff')).toBeVisible();
    await expect(pop.getByRole('button', { name: 'Resolve' })).toBeVisible();
    await checkLayout(pop, 'text edit in review');
    await pop.getByRole('button', { name: 'Not fixed' }).click();
    await expect(pop).toBeHidden();
  });
});
