import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, pasteImage, dropImage, waitThumbs, save } from './helpers.mjs';

async function openNote(page) {
  await page.goto('/demo/');
  await ready(page);
  await page.keyboard.press('c');
  await page.mouse.click(140, 180);
  const pop = ui(page, '.pop');
  await expect(pop).toHaveAttribute('data-open', '');
  const composer = pop.locator('.drop.composer');
  const note = composer.locator('textarea.note');
  const attach = pop.getByRole('button', { name: 'Attach', exact: true });
  await expect(note).toBeFocused();
  return { pop, composer, note, attach };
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

test('the composer contains the note, attachments and clip button in order', async ({ page }) => {
  const { pop, composer, note, attach } = await openNote(page);
  await expect(pop.locator(':scope > .actions')).toHaveCount(0);
  await expect(composer.locator(':scope > textarea.note + .thumbs[aria-label="Attachments"] + .composer-bar > button.act.attach')).toHaveCount(1);
  await expect(composer.locator('.thumbs')).toBeHidden();
  await expect(attach).toHaveText('Attach');
  await pop.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
  const button = await attach.boundingBox();
  inside(button, await composer.boundingBox());
  const textarea = await note.boundingBox();
  expect(button.y).toBeGreaterThanOrEqual(textarea.y + textarea.height);

  await attach.focus();
  await composer.locator('.composer-bar').click();
  await expect(note).toBeFocused();
});

test('picking three files preserves note focus and the save shortcut', async ({ page }) => {
  const { pop, composer, note, attach } = await openNote(page);
  await writeNote(page, 'Check the attached files');
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL('image/png').split(',')[1]);
  const pending = page.waitForEvent('filechooser');
  await attach.click();
  const chooser = await pending;
  expect(await note.evaluate(el => el.getRootNode().activeElement === el)).toBe(true);
  await chooser.setFiles([
    { name: 'preview.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') },
    pdf,
    { name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('# Notes') },
  ]);
  await waitThumbs(page, 3);
  await expect(composer.locator('.thumbs .thumb')).toHaveCount(3);
  const card = composer.locator('.thumb[data-file]').filter({ hasText: pdf.name });
  inside(await card.boundingBox(), await pop.boundingBox());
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

for (const width of [320, 375, 390]) {
  test.describe('touch at ' + width + 'px', () => {
    test.use({ viewport: { width, height: 720 }, hasTouch: true });

    for (const theme of ['light', 'dark']) {
      test('composer fits and tools are visible in ' + theme, async ({ page }) => {
        await page.addInitScript(t => {
          localStorage.setItem('hitmark:v2:ui', JSON.stringify({ corner: 'br', collapsed: false, target: 'chat', theme: t }));
        }, theme);
        const { pop, composer, attach } = await openNote(page);
        const pending = page.waitForEvent('filechooser');
        await attach.tap();
        const chooser = await pending;
        await chooser.setFiles([pdf]);
        await waitThumbs(page, 1);
        const tools = composer.locator('.thumb .tools');
        await expect(tools).toHaveCSS('opacity', '1');
        await expect(tools.getByRole('button', { name: 'Remove attachment' })).toBeVisible();
        inside(await pop.boundingBox(), { x: 0, y: 0, width, height: 720 });
        await attach.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
        const button = await attach.boundingBox();
        inside(button, await composer.boundingBox());
        // Layout size, not the transformed box: the popover's entry scale can still be settling.
        const size = await attach.evaluate((el) => [el.offsetWidth, el.offsetHeight]);
        expect(size[0]).toBeGreaterThanOrEqual(36);
        expect(size[1]).toBeGreaterThanOrEqual(36);
        expect(await composer.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
        inside(await composer.locator('.thumb[data-file]').boundingBox(), await composer.boundingBox());
      });
    }
  });
}
