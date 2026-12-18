import { test, expect } from '@playwright/test';
import { ui, ready, writeNote, save } from './helpers.mjs';

test.use({ viewport: { width: 1280, height: 800 }, hasTouch: false });

async function open(page, path) {
  await page.goto(path);
  await ready(page);
  await page.keyboard.press('c');
}

function textPoint(page, selector, fraction = 0.3) {
  return page.locator(selector).first().evaluate((el, fraction) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getClientRects()[0];
    return { x: Math.round(r.left + r.width * fraction), y: Math.round(r.top + r.height / 2) };
  }, fraction);
}

async function drop(page, point, text) {
  await page.mouse.click(point.x, point.y);
  await writeNote(page, text);
  await save(page);
}

async function pinGeometry(page, count) {
  await expect(ui(page, '.pin:not([data-hidden])')).toHaveCount(count);
  return page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const root = document.querySelector('hitmark-overlay').shadowRoot;
    return [...root.querySelectorAll('.pin:not([data-hidden])')].map((pin) => {
      const body = pin.getBoundingClientRect();
      const grip = pin.nextElementSibling;
      const rect = grip.getBoundingClientRect();
      const dot = getComputedStyle(pin, '::after');
      const anchor = { x: body.left + parseFloat(dot.left) + 3, y: body.top + parseFloat(dot.top) + 3 };
      const center = { x: body.left + body.width / 2, y: body.top + body.height / 2 };
      return {
        anchor, center, grip: rect.toJSON(),
        gap: Math.max(rect.left - body.right, body.left - rect.right, rect.top - body.bottom, body.top - rect.bottom),
        hitsBody: root.elementFromPoint(center.x, center.y)?.closest('.pin') === pin,
        hitsGrip: grip.matches('.grip') && root.elementFromPoint(anchor.x, anchor.y) === grip,
      };
    });
  });
}

function expectInside(rect, point) {
  expect(point.x).toBeGreaterThanOrEqual(rect.left);
  expect(point.x).toBeLessThan(rect.right);
  expect(point.y).toBeGreaterThanOrEqual(rect.top);
  expect(point.y).toBeLessThan(rect.bottom);
}

async function checkTargets(page, minSize) {
  await open(page, '/demo/');
  await drop(page, await textPoint(page, '.lede'), 'Lede');
  await page.keyboard.press('Escape');
  const [pin] = await pinGeometry(page, 1);
  expectInside(pin.grip, pin.anchor);
  expect(pin.grip.width).toBeGreaterThanOrEqual(minSize);
  expect(pin.grip.height).toBeGreaterThanOrEqual(minSize);
  expect(pin.gap).toBeGreaterThanOrEqual(4);
  expect(pin.hitsBody).toBe(true);
  expect(pin.hitsGrip).toBe(true);
  return pin;
}

async function expectLedeOpen(page) {
  await expect(ui(page, '.pop')).toHaveAttribute('data-open', '');
  await expect(ui(page, '.pop textarea')).toHaveValue('Lede');
}

test('point pin: grab zone and number are separate hit targets', async ({ page }) => {
  const { center, anchor } = await checkTargets(page, 32);
  await page.mouse.click(center.x, center.y);
  await expectLedeOpen(page);
  await page.keyboard.press('Escape');
  await expect(ui(page, '.pop')).not.toHaveAttribute('data-open', '');

  const drag = await page.evaluateHandle(() => {
    const root = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.root');
    let started = false;
    const observer = new MutationObserver(() => { started = true; });
    observer.observe(root, { attributeFilter: ['data-dragging'] });
    return () => {
      observer.disconnect();
      return started;
    };
  });
  await page.mouse.click(anchor.x, anchor.y);
  expect(await drag.evaluate((started) => started())).toBe(false);
  await expect(ui(page, '.pin')).toHaveCount(1);
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('touch: grab zone is at least 44px and separate from the number', async ({ page }) => {
    const { center } = await checkTargets(page, 44);
    await page.touchscreen.tap(center.x, center.y);
    await expectLedeOpen(page);
  });
});

test('point mode: a tap on a grab zone drops a new note, never opens the old one', async ({ page }) => {
  await open(page, '/demo/');
  await drop(page, await textPoint(page, '.lede'), 'A');
  const [a] = await pinGeometry(page, 1);
  const point = { x: a.anchor.x - 6, y: a.anchor.y + 5 };
  expectInside(a.grip, point);
  await drop(page, point, 'B');
  const [, b] = await pinGeometry(page, 2);
  expect(Math.hypot(b.anchor.x - point.x, b.anchor.y - point.y)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(() => window.__hitmark.instance.batch.annotations[0].note)).toBe('A');
});

test('crowded: every number stays clickable above neighbouring grab zones', async ({ page }) => {
  await open(page, '/demo/');
  const c = await textPoint(page, '.actions .btn:not(.btn-primary)', 0.5);
  const offsets = [[0, 0], [6, 2], [-5, 4], [3, -4], [-2, -3], [8, 5]];
  for (const [i, [dx, dy]] of offsets.entries()) {
    await drop(page, { x: c.x + dx, y: c.y + dy }, `cluster ${i}`);
  }
  await page.keyboard.press('Escape');
  const pins = await pinGeometry(page, offsets.length);
  pins.forEach((pin, i) => expect(pin.hitsBody, `pin ${i + 1} centre`).toBe(true));
});

const rounded = ({ x, y }) => ({ x: Math.round(x), y: Math.round(y) });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

async function ledePin(page, touch = false) {
  await open(page, '/demo/');
  const point = await textPoint(page, '.lede');
  if (touch) {
    await page.touchscreen.tap(point.x, point.y);
    await writeNote(page, 'Lede');
    await save(page);
  } else {
    await drop(page, point, 'Lede');
  }
  await page.keyboard.press('Escape');
  const [pin] = await pinGeometry(page, 1);
  return { ...pin, anchor: rounded(pin.anchor) };
}

async function dragTo(page, from, to, steps = 3) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
}

function waitForRest(page) {
  return page.waitForFunction(() => {
    const pin = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.pin');
    return pin && !pin.hasAttribute('data-settling') && pin.style.transform === '';
  }, undefined, { timeout: 1500 });
}

async function expectStoredPoint(page, target) {
  const { vx, vy } = await page.evaluate(() => window.__hitmark.instance.batch.annotations[0].point);
  expect(Math.abs(vx - target.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(vy - target.y)).toBeLessThanOrEqual(1);
}

async function expectTip(page, target) {
  const [pin] = await pinGeometry(page, 1);
  expect(distance(pin.anchor, target)).toBeLessThanOrEqual(1);
}

test('fast drag persists the exact drop point and settles there without drift', async ({ page }) => {
  const { anchor } = await ledePin(page);
  const target = await textPoint(page, '.features li:nth-child(3)');
  await dragTo(page, anchor, target, 2);
  await page.mouse.up();
  await waitForRest(page);
  await expectStoredPoint(page, target);
  const bounds = await page.evaluate(() => {
    const { selector } = window.__hitmark.instance.batch.annotations[0].anchor;
    return document.querySelector(selector).getBoundingClientRect().toJSON();
  });
  expectInside(bounds, target);
  await expectTip(page, target);

  const rects = await page.evaluate(async () => {
    const pin = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.pin');
    const samples = [];
    for (let i = 0; i < 5; i++) {
      await new Promise(requestAnimationFrame);
      samples.push(pin.getBoundingClientRect().toJSON());
    }
    return samples;
  });
  for (const rect of rects.slice(1)) expect(rect).toEqual(rects[0]);
  await page.reload();
  await ready(page);
  if (await page.evaluate(() => !!window.__hitmark.instance.mode)) await page.keyboard.press('Escape');
  await expectTip(page, target);
});

test('release bounces subtly past rest, then settles exactly', async ({ page }) => {
  const { anchor } = await ledePin(page);
  const sampler = await page.evaluateHandle(() => {
    const pin = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.pin');
    const result = new Promise((resolve) => {
      window.addEventListener('pointerup', () => {
        const start = performance.now();
        const frames = [];
        const sample = () => {
          const ms = performance.now() - start;
          const transform = pin.style.transform;
          const match = transform.match(/translate\(([-+.\de]+)px(?:,\s*([-+.\de]+)px)?\)/i);
          const x = match ? Number(match[1]) : 0;
          const y = match ? Number(match[2] ?? 0) : 0;
          frames.push({ ms, x, y, transform, settling: pin.hasAttribute('data-settling') });
          if (ms < 1200) requestAnimationFrame(sample);
          else resolve(frames);
        };
        requestAnimationFrame(sample);
      }, { capture: true, once: true });
    });
    return { result };
  });
  await page.mouse.move(anchor.x, anchor.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) {
    await page.mouse.move(anchor.x + 20 * i, anchor.y + 20 * i);
    if (i < 8) await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  await page.mouse.up();
  const frames = await sampler.evaluate(({ result }) => result);
  await sampler.dispose();
  expect(frames[0].settling).toBe(true);
  const overshoot = Math.max(...frames.map(({ x, y }) => (x + y) / Math.SQRT2));
  expect(overshoot).toBeGreaterThanOrEqual(0.5);
  expect(overshoot).toBeLessThanOrEqual(10);
  const lastMoving = frames.findLastIndex((f) => f.settling || f.transform);
  expect(frames[lastMoving + 1]?.ms).toBeLessThanOrEqual(1000);
});

function bodyFrame(page, count = 1) {
  return page.evaluate(async (count) => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
    const pin = document.querySelector('hitmark-overlay').shadowRoot.querySelector('.pin');
    const r = pin.getBoundingClientRect();
    const dot = getComputedStyle(pin, '::after');
    const { vx, vy } = window.__hitmark.instance.batch.annotations[0].point;
    return {
      center: { x: r.left + r.width / 2, y: r.top + r.height / 2 },
      tip: dot.content === 'none' ? null : { x: r.left + parseFloat(dot.left) + 3, y: r.top + parseFloat(dot.top) + 3 },
      anchor: { x: vx, y: vy },
      settling: pin.hasAttribute('data-settling'),
      dragging: pin.hasAttribute('data-dragging'),
      transform: pin.style.transform,
    };
  }, count);
}

test('a second grab mid-bounce is interruptible and continuous', async ({ page }) => {
  const { anchor } = await ledePin(page);
  const first = { x: anchor.x + 200, y: anchor.y + 60 };
  await dragTo(page, anchor, first, 2);
  await page.mouse.up();
  await page.waitForFunction(() => {
    const root = document.querySelector('hitmark-overlay').shadowRoot;
    const pin = root.querySelector('.pin');
    const { vx, vy } = window.__hitmark.instance.batch.annotations[0].point;
    const [x, y] = getComputedStyle(root.querySelector('.grip')).translate.split(' ').map(parseFloat);
    if (!pin.hasAttribute('data-settling') || !pin.style.transform) return false;
    const offset = new DOMMatrixReadOnly(pin.style.transform);
    return Math.hypot(x - vx, y - vy) <= 1 && Math.hypot(offset.m41, offset.m42) >= 8;
  }, undefined, { timeout: 300, polling: 'raf' }).catch((error) => {
    if (error.name !== 'TimeoutError') throw error;
    throw new Error('No visible settle within 300ms with the grip at the saved point and the body at least 8px from rest.');
  });

  const { before, after, transform, dragging, second } = await page.evaluate(async () => {
    const root = document.querySelector('hitmark-overlay').shadowRoot;
    const pin = root.querySelector('.pin');
    const grip = root.querySelector('.grip');
    const { vx, vy } = window.__hitmark.instance.batch.annotations[0].point;
    const center = () => {
      const r = pin.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    };
    const send = (target, type, x, y) => target.dispatchEvent(new PointerEvent(type, {
      pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, composed: true,
      clientX: x, clientY: y, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1,
    }));
    const before = center();
    send(grip, 'pointerdown', vx, vy);
    send(window, 'pointermove', vx + 6, vy);
    await new Promise(requestAnimationFrame);
    const after = center();
    const transform = pin.style.transform;
    const dragging = pin.hasAttribute('data-dragging');
    const second = { x: vx + 90, y: vy - 60 };
    send(window, 'pointermove', second.x, second.y);
    send(window, 'pointerup', second.x, second.y);
    return { before, after, transform, dragging, second };
  });
  expect(dragging).toBe(true);
  expect(transform).not.toBe('');
  expect.soft(distance(before, after), 'body jump on re-grab').toBeLessThanOrEqual(12);
  await waitForRest(page);
  await expectStoredPoint(page, second);
});

test.describe('motion preference', () => {
  test.use({ reducedMotion: 'reduce' });

  test('reduced motion: tracking stays, no bounce on release', async ({ page }) => {
    const { anchor, center } = await ledePin(page);
    const target = { x: anchor.x + 160, y: anchor.y + 160 };
    await dragTo(page, anchor, target);
    const during = await bodyFrame(page);
    expect(during.dragging).toBe(true);
    expect(distance(during.center, center)).toBeGreaterThan(4);
    await page.mouse.up();
    const released = await bodyFrame(page, 2);
    expect(released.settling).toBe(false);
    expect(released.transform).toBe('');
    expect(released.tip).not.toBeNull();
    expect(distance(released.tip, target)).toBeLessThanOrEqual(1);
  });
});

async function touchDragDown(page, anchor) {
  const session = await page.context().newCDPSession(page);
  const touch = (type, touchPoints) => session.send('Input.dispatchTouchEvent', { type, touchPoints });
  try {
    await touch('touchStart', [anchor]);
    for (let i = 1; i <= 4; i++) await touch('touchMove', [{ x: anchor.x, y: anchor.y + i * 20 }]);
    await touch('touchEnd', []);
  } finally {
    await session.detach();
  }
}

async function checkOverlappingGrips(page, drag) {
  await open(page, '/demo/');
  await page.evaluate(async () => {
    const app = window.__hitmark.instance;
    for (let i = 0; i < 4; i++) {
      const ann = app.draft('point', { x: 140 + 21 * i, y: 320 + 7 * i });
      ann.note = 'Point ' + i;
      app.changed(ann);
    }
    await app.flush();
  });
  await expect(ui(page, '.grip:visible')).toHaveCount(4);
  const snapshot = () => page.evaluate(() => {
    const app = window.__hitmark.instance;
    return app.batch.annotations.map(({ id, point }) => ({
      id, point, number: app.pins.querySelector(`.pin[data-id="${id}"]`).textContent,
    }));
  });
  const expected = await snapshot();
  const covered = await page.evaluate(() => {
    const app = window.__hitmark.instance;
    const root = app.pins.getRootNode();
    for (const { id } of app.batch.annotations) {
      const { ax: x, ay: y } = app.pinBoxes.get(id);
      const hit = root.elementFromPoint(x, y);
      if (hit?.matches('.grip') && hit.dataset.id !== id) return { id, anchor: { x, y } };
    }
    return null;
  });
  expect(covered, 'a neighbouring grip covers the anchor').not.toBeNull();
  await drag(page, covered.anchor);
  const { point } = expected.find(({ id }) => id === covered.id);
  const { x, y } = rounded(covered.anchor);
  Object.assign(point, { x, y: y + 80, vx: x, vy: y + 80 });
  expect(await snapshot()).toEqual(expected);
}

test('overlapping grips: mouse drags the note at its anchor', async ({ page }) => {
  await checkOverlappingGrips(page, async (page, anchor) => {
    await dragTo(page, anchor, { x: anchor.x, y: anchor.y + 80 }, 4);
    await page.mouse.up();
  });
});

test.describe('mobile drag', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('overlapping grips: touch drags the note at its anchor', async ({ page }) => {
    await checkOverlappingGrips(page, touchDragDown);
  });

  test('touch drag on the grab zone moves the pin and does not scroll', async ({ page }) => {
    const { anchor } = await ledePin(page, true);
    const target = { x: anchor.x, y: anchor.y + 80 };
    const scroll = await page.evaluate(() => window.scrollY);
    await touchDragDown(page, anchor);
    await waitForRest(page);
    expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
    await expectStoredPoint(page, target);
    await expectTip(page, target);
  });
});

test('keyboard: number is focusable and Enter opens it; the grab zone is not in the tab order', async ({ page }) => {
  await ledePin(page);
  const pin = ui(page, '.pin');
  const grip = ui(page, '.grip');
  await expect(grip).toHaveAttribute('aria-hidden', 'true');
  expect(await grip.getAttribute('tabindex')).toBeNull();
  await pin.focus();
  await expect(pin).toBeFocused();
  await page.keyboard.press('Enter');
  await expectLedeOpen(page);
  expect(await grip.evaluate((el) => {
    el.focus();
    return el.matches(':focus') || el.getRootNode().activeElement === el;
  })).toBe(false);
});
