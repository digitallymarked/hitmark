import { test, expect } from '@playwright/test';
import { ready, ui, writeNote, save, pasteImage, waitThumbs } from './helpers.mjs';

const notes = (page) => page.evaluate(() => window.__hitmark.batch().annotations);
const historySize = (page) => page.evaluate(() => window.__hitmark.instance.undoStack.length);
const handles = (page) => ui(page, '.area-handle:visible');
const base = { x: 140, y: 180, w: 240, h: 140 };
const box = (x, y, w, h) => ({ x, y, w, h, vx: x, vy: y });

async function canvas(page) {
  await ready(page);
  await page.addStyleTag({ content: 'body { min-height: 2400px !important } body > :not(hitmark-overlay) { display:none !important }' });
}

test.beforeEach(async ({ page }) => {
  await page.goto('/demo/');
  await canvas(page);
  await page.keyboard.press('c');
});

async function drag(page, x, y, dx, dy, release = true) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 6 });
  if (release) await page.mouse.up();
}

async function create(page, r = base, note = 'keep this', image = false) {
  await drag(page, r.x, r.y, r.w, r.h);
  await writeNote(page, note);
  if (image) {
    await pasteImage(page);
    await waitThumbs(page, 1);
  }
  await save(page);
  await page.evaluate(() => window.__hitmark.instance.lastSave);
}

async function select(page, x = 200, y = 230) {
  await page.mouse.click(x, y);
  await expect(handles(page)).toHaveCount(8, { timeout: 1500 });
}

async function handle(page, side) {
  const b = await ui(page, `.area-handle[data-handle="${side}"]`).boundingBox();
  return [b.x + b.width / 2, b.y + b.height / 2];
}

async function checkHistory(page, before, after, count) {
  expect(await historySize(page)).toBe(count + 1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(() => notes(page)).toEqual([before]);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect.poll(() => notes(page)).toEqual([after]);
}

test('body follows the grab exactly, keeps the note and image, commits once and survives reload', async ({ page }) => {
  await create(page, base, 'move me', true);
  const [before] = await notes(page);
  const count = await historySize(page);
  await drag(page, 185, 265, 87, -32, false);
  await expect.poll(() => ui(page, '.marks .outline').boundingBox(), { timeout: 1500 })
    .toMatchObject({ x: 227, y: 148, width: 240, height: 140 });
  expect(await notes(page)).toEqual([before]);
  await page.mouse.up();
  const after = await notes(page);
  expect(after).toHaveLength(1);
  expect(after[0]).toMatchObject({ id: before.id, number: before.number, note: 'move me', attachments: before.attachments, area: box(227, 148, 240, 140) });
  await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');
  await checkHistory(page, before, after[0], count);
  await page.evaluate(() => window.__hitmark.instance.lastSave);
  await page.reload();
  await canvas(page);
  expect(await notes(page)).toEqual(after);
});

test('a click opens the existing editor with eight usable handles and no draft', async ({ page }) => {
  await create(page);
  const before = await notes(page);
  await select(page);
  await expect(ui(page, '.pop textarea')).toHaveValue('keep this');
  const hits = await handles(page).evaluateAll(els => els.map(el => {
    const b = el.getBoundingClientRect();
    const hit = el.getRootNode().elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    return [el.dataset.handle, b.width, b.height, getComputedStyle(el).cursor, hit === el];
  }));
  const cursors = { n: 'ns', s: 'ns', w: 'ew', e: 'ew', sw: 'nesw', ne: 'nesw', se: 'nwse', nw: 'nwse' };
  expect(hits.map(([side]) => side).sort()).toEqual(Object.keys(cursors).sort());
  for (const [side, w, h, cursor, hit] of hits) {
    expect(Math.min(w, h)).toBeGreaterThanOrEqual(24);
    expect(cursor).toBe(cursors[side] + '-resize');
    expect(hit, side).toBe(true);
  }
  expect(await notes(page)).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(handles(page)).toHaveCount(8);
  await page.keyboard.press('Escape');
  await expect(handles(page)).toHaveCount(0);
  await drag(page, 185, 265, 62, -24);
  expect(await notes(page)).toEqual(before);
});

test('SE resize keeps NW fixed, records one undo, redoes and persists', async ({ page }) => {
  await create(page);
  const [before] = await notes(page);
  const count = await historySize(page);
  await select(page);
  await drag(page, ...await handle(page, 'se'), 57, 21);
  const [after] = await notes(page);
  expect(after.area).toEqual(box(140, 180, 297, 161));
  await checkHistory(page, before, after, count);
  await page.evaluate(() => window.__hitmark.instance.lastSave);
  await page.reload();
  await canvas(page);
  expect(await notes(page)).toEqual([after]);
});

test('W resize preserves the right edge, overshooting it or a corner clamps without flipping', async ({ page }) => {
  await create(page);
  await select(page);
  await drag(page, ...await handle(page, 'w'), -45, 28);
  expect((await notes(page))[0].area).toEqual(box(95, 180, 285, 140));
  await drag(page, ...await handle(page, 'w'), 340, 12);
  expect((await notes(page))[0].area).toEqual(box(368, 180, 12, 140));
  await drag(page, ...await handle(page, 'se'), -70, -160);
  expect((await notes(page))[0].area).toEqual(box(368, 180, 12, 12));
});

for (const cancel of ['Escape', 'pointercancel']) {
  test(`${cancel} rolls back a captured gesture without a write, history or stray pointerup`, async ({ page }) => {
    await create(page);
    const before = await notes(page);
    const count = await historySize(page);
    await select(page);
    if (cancel === 'Escape') await page.keyboard.press('Escape'); // focus the pin
    await page.evaluate(() => {
      const app = window.__hitmark.instance;
      const persist = app.persist.bind(app);
      window.writes = 0;
      app.persist = (...args) => { window.writes++; return persist(...args); };
      window.addEventListener('pointerdown', e => { window.pointer = e.pointerId; }, { once: true });
    });
    const [x, y] = cancel === 'Escape' ? [205, 260] : await handle(page, 'se');
    await drag(page, x, y, 150, 100, false);
    await expect.poll(() => ui(page, '.marks .outline').boundingBox(), { timeout: 1500 })
      .toMatchObject(cancel === 'Escape' ? { x: 290, y: 280 } : { width: 390, height: 240 });
    expect(await ui(page, '.catcher').evaluate(el => el.hasPointerCapture(window.pointer))).toBe(true);
    if (cancel === 'Escape') {
      await page.keyboard.press('r'); // a focused pin cannot resolve mid-drag
      await page.keyboard.press('Escape');
    } else await ui(page, '.catcher').dispatchEvent('pointercancel', { pointerId: await page.evaluate(() => window.pointer) });
    await page.mouse.up();
    await expect.poll(() => ui(page, '.marks .outline').boundingBox()).toEqual({ x: 140, y: 180, width: 240, height: 140 });
    expect(await notes(page)).toEqual(before);
    expect(await historySize(page)).toBe(count);
    expect(await page.evaluate(() => window.writes)).toBe(0);
    await expect(ui(page, '.catcher')).toHaveAttribute('data-on', '');
    await expect(ui(page, '.drawing')).not.toHaveAttribute('data-on', '');
  });
}

test('empty canvas creates areas and points, Alt inside creates nested areas and points', async ({ page }) => {
  await create(page);
  await page.mouse.click(650, 200);
  await writeNote(page, 'outside');
  await save(page);
  await page.keyboard.down('Alt');
  await create(page, { x: 180, y: 210, w: 100, h: 70 }, 'nested');
  await page.mouse.click(220, 245);
  await page.keyboard.up('Alt');
  await writeNote(page, 'inside');
  await save(page);
  expect((await notes(page)).map(n => [n.kind, n.note])).toEqual([
    ['area', 'keep this'], ['point', 'outside'], ['area', 'nested'], ['point', 'inside'],
  ]);
});

test('overlap picks the smallest area, then the selected body, then its handle above the other body', async ({ page }) => {
  await create(page);
  await page.keyboard.down('Alt');
  await create(page, { x: 245, y: 220, w: 180, h: 140 }, 'overlap');
  await page.keyboard.up('Alt');
  await drag(page, 300, 260, 10, 5);
  expect((await notes(page)).map(n => n.area)).toEqual([box(140, 180, 240, 140), box(255, 225, 180, 140)]);
  await select(page, 180, 220);
  await drag(page, 300, 260, 10, -5);
  await drag(page, ...await handle(page, 'se'), 12, 14);
  expect((await notes(page)).map(n => n.area)).toEqual([box(150, 175, 252, 154), box(255, 225, 180, 140)]);
});

test('scrolling and moving partly outside the viewport keep page and client coordinates distinct', async ({ page }) => {
  await page.evaluate(() => scrollTo(0, 500));
  await create(page);
  await drag(page, 330, 260, -182, 38);
  expect((await notes(page))[0].area).toEqual({ x: -42, y: 718, vx: -42, vy: 218, w: 240, h: 140 });
  await page.evaluate(() => scrollBy(0, 100));
  await expect.poll(() => ui(page, '.marks .outline').boundingBox()).toMatchObject({ x: -42, y: 118 });
  await drag(page, 90, 170, 87, 10);
  expect((await notes(page))[0].area).toEqual({ x: 45, y: 728, vx: 45, vy: 128, w: 240, h: 140 });
});

test('arrow shortcuts require area focus, respect the editor, and use CSS pixels', async ({ page }) => {
  await create(page);
  await select(page);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowUp');
  expect((await notes(page))[0].area).toEqual(box(140, 180, 240, 140));
  await page.keyboard.press('Escape');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Shift+ArrowUp');
  await page.keyboard.press('Alt+ArrowRight');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  expect((await notes(page))[0].area).toEqual(box(139, 170, 241, 150));
});

test.describe('coarse pointer', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  test('touch body move and corner resize at 390px, with 44px targets', async ({ page }) => {
    await create(page, { x: 40, y: 160, w: 200, h: 150 });
    const session = await page.context().newCDPSession(page);
    const touch = (type, x, y) => session.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
    });
    const swipe = async (x, y, dx, dy) => {
      await touch('touchStart', x, y);
      await touch('touchMove', x + dx / 2, y + dy / 2);
      await touch('touchMove', x + dx, y + dy);
      await touch('touchEnd');
    };
    await swipe(110, 220, 42, 28);
    expect((await notes(page))[0].area).toEqual(box(82, 188, 200, 150));
    await expect(handles(page)).toHaveCount(8);
    for (const b of await handles(page).evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON())))
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    await swipe(...await handle(page, 'se'), 38, 42);
    expect((await notes(page)).map(n => n.area)).toEqual([box(82, 188, 238, 192)]);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  });
});

test('moving into a container re-anchors the mark, resizing across its edge releases it', async ({ page }) => {
  await page.evaluate(() => {
    const target = document.createElement('section');
    target.id = 'destination';
    target.style.cssText = 'display:block !important; position:absolute; left:500px; top:120px; width:350px; height:300px';
    document.body.append(target);
  });
  await create(page);
  await drag(page, 180, 260, 400, 0);
  expect((await notes(page))[0].anchor).toMatchObject({ selector: '#destination', dx: 40, dy: 60 });
  await page.evaluate(() => { document.querySelector('#destination').style.left = '545px'; });
  await expect.poll(() => ui(page, '.marks .outline').boundingBox()).toMatchObject({ x: 585 });
  await drag(page, ...await handle(page, 'e'), 100, 0);
  const [resized] = await notes(page);
  expect(resized.area).toEqual(box(585, 180, 340, 140));
  expect(resized.anchor).toBeUndefined();
  expect(resized.container).toBeUndefined();
});

test('large selection on a narrow screen leaves all handles reachable beside the editor', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await create(page, { x: 32, y: 80, w: 318, h: 620 });
  await select(page);
  await expect(ui(page, '.pop textarea')).toBeFocused();
  await ui(page, '.pop').evaluate(el => Promise.all(el.getAnimations().map(anim => anim.finished)));
  const pop = await ui(page, '.pop').boundingBox();
  for (const target of await handles(page).all()) {
    const b = await target.boundingBox();
    expect(b.x + b.width <= pop.x || b.x >= pop.x + pop.width ||
      b.y + b.height <= pop.y || b.y >= pop.y + pop.height, await target.getAttribute('data-handle')).toBe(true);
  }
});

test('legacy area keeps its identity, comments and status through a direct move', async ({ page }) => {
  await create(page);
  await page.evaluate(() => {
    const app = window.__hitmark.instance;
    const [ann] = app.batch.annotations;
    delete ann.v;
    delete ann.area.vx;
    delete ann.area.vy;
    Object.assign(ann, { copiedAt: 123, changed: 456, comments: [{ text: 'keep' }] });
    app.persist();
    return app.flush();
  });
  const [before] = await notes(page);
  await drag(page, 180, 240, 16, -24);
  expect(await notes(page)).toEqual([{ ...before, area: box(156, 156, 240, 140) }]);
});

test('peek, hidden marks and a route change cannot leave a live drag or stray handles', async ({ page }) => {
  await create(page);
  const before = await notes(page);
  for (const key of ['.', 'h']) {
    await drag(page, 195, 234, 50, 60, false);
    await expect(handles(page)).toHaveCount(8);
    await page.keyboard.down(key);
    await expect(handles(page)).toHaveCount(0);
    await page.mouse.up();
    await page.keyboard.up(key);
    if (key === 'h') await page.keyboard.press(key);
    await expect(handles(page)).toHaveCount(8);
    expect(await notes(page)).toEqual(before);
  }
  await drag(page, 195, 234, 50, 60, false);
  await page.evaluate(() => history.pushState({}, '', '/another-view'));
  await page.mouse.up();
  await expect(handles(page)).toHaveCount(0);
  await expect(ui(page, '.marks .outline')).toHaveCount(0);
  expect(await notes(page)).toEqual(before);
});

test('switching from an area pin to Edit text hands arrows back to text navigation', async ({ page }) => {
  await create(page);
  await select(page);
  await page.keyboard.press('Escape');
  await expect(ui(page, '.pin')).toBeFocused();
  await page.keyboard.press('t');
  await expect(handles(page)).toHaveCount(0);
  await page.keyboard.press('ArrowDown');
  expect(await page.evaluate(() => window.__hitmark.instance.hoverEl?.localName)).toBe('main');
  expect((await notes(page))[0].area).toEqual(box(140, 180, 240, 140));
});
