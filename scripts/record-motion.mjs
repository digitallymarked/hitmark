// Frame-exact motion capture of the toolbar collapse/expand, for review against the reference sheets.
// Every CSS transition/animation in the overlay's shadow root is paused and stepped by hand at 30 fps,
// so frames are deterministic (no dropped or doubled frames from a busy headless browser).
//
//   node scripts/record-motion.mjs [url]       (default: the frozen fixture tests/fixtures/demo via its own throwaway home; needs dist/ built)
//
// Output: screenshots/motion/<scheme>-<side>-<sequence>.png (3-column contact sheet, row-major,
// 33.3 ms per tile), .mp4 (30 fps, from the same frames), plus <scheme>-realtime.webm (unstepped).
import { chromium } from '@playwright/test';
import { startFixtureCompanion } from './fixture-companion.mjs';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const FIXTURE = process.argv[2] ? null : await startFixtureCompanion(4996, { HITMARK_HOME: join(process.env.TMPDIR || '/tmp', 'hitmark-motion-home') });
const URL_ = process.argv[2] || FIXTURE.url;
const OUT = new URL('../screenshots/motion/', import.meta.url).pathname;
const TMP = join(OUT, '.frames');
const FPS = 30;
const DSF = 2;
mkdirSync(OUT, { recursive: true });

const ff = (...args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);

async function setup(browser, scheme, corner, video) {
  const context = await browser.newContext({
    colorScheme: scheme,
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: DSF,
    ...(video ? { recordVideo: { dir: TMP, size: { width: 1280, height: 800 } } } : {}),
  });
  await context.addInitScript(STEPPER);
  await context.addInitScript((corner) => localStorage.setItem('hitmark:v2:ui', JSON.stringify({ corner, collapsed: false, target: 'chat' })), corner);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('pageerror', e.message));
  await page.goto(URL_);
  await page.waitForFunction(() => window.__hitmark && window.__hitmark.instance);
  await page.evaluate(() => window.__hitmark.ready);
  // Two unresolved notes, so the collapsed circle carries the indicator.
  for (const [x, y, note] of [[420, 300, 'First note'], [640, 420, 'Second note']]) {
    await page.keyboard.press('c');
    await page.mouse.click(x, y);
    await page.locator('hitmark-overlay .pop textarea').fill(note);
    await page.locator('hitmark-overlay .pop textarea').press('ControlOrMeta+Enter');
    await page.keyboard.press('Escape');
  }
  await page.mouse.click(640, 200); // pointer modality, so moving focus to the circle shows no focus ring
  await page.waitForTimeout(500);
  return { context, page };
}

const geom = (page) =>
  page.evaluate(() => {
    const i = window.__hitmark.instance;
    const r = (el) => el.getBoundingClientRect();
    return { box: r(i.toolbar).toJSON(), dot: r(i.dot).toJSON(), collapse: r(i.btn.collapse).toJSON() };
  });

// Page-side stepper: every animation in the shadow root is adopted paused at the moment it starts (a
// window click listener runs right after the app's own handlers), then all are stepped together.
const STEPPER = () => {
  const mo = (window.__mo = { anims: [], now: 0, armed: false });
  const sr = () => window.__hitmark.instance.shadow;
  mo.adopt = () => {
    for (const a of sr().getAnimations()) {
      if (mo.anims.includes(a)) continue;
      a.pause();
      a.currentTime = 0;
      a.startMs = mo.now;
      mo.anims.push(a);
    }
  };
  mo.set = (ms) => {
    mo.now = ms;
    mo.adopt();
    mo.anims = mo.anims.filter((a) => a.playState !== 'idle'); // cancelled: replaced by a reversing transition
    for (const a of mo.anims) a.currentTime = Math.max(0, ms - a.startMs);
  };
  mo.release = () => {
    mo.armed = false;
    for (const a of mo.anims) a.finish?.();
    mo.anims = [];
  };
  addEventListener('click', () => mo.armed && mo.adopt());
};

const arm = (page) => page.evaluate(() => ((window.__mo.armed = true), (window.__mo.now = 0), (window.__mo.anims = [])));
const step = (page, ms) => page.evaluate((ms) => new Promise((res) => (window.__mo.set(ms), requestAnimationFrame(() => requestAnimationFrame(res)))), ms);

async function sequence(page, name, clip, fn, { frames = 24, pre = 2, onFrame } = {}) {
  rmSync(TMP, { recursive: true, force: true });
  mkdirSync(TMP, { recursive: true });
  let n = 0;
  const shot = () => page.screenshot({ path: join(TMP, `f${String(n++).padStart(3, '0')}.png`), clip });
  for (let k = 0; k < pre; k++) await shot();
  await arm(page);
  await fn();
  await page.evaluate(() => window.__mo.adopt());
  const started = await page.evaluate(() => window.__mo.anims.map((a) => a.transitionProperty || a.animationName));
  for (let f = 0; f < frames - pre; f++) {
    if (onFrame) await onFrame(f);
    await step(page, (f * 1000) / FPS);
    await shot();
  }
  await page.evaluate(() => window.__mo.release());
  const rows = Math.ceil(frames / 3);
  ff('-framerate', String(FPS), '-i', join(TMP, 'f%03d.png'), '-vf', `tile=3x${rows}`, '-frames:v', '1', join(OUT, `${name}.png`));
  ff('-framerate', String(FPS), '-i', join(TMP, 'f%03d.png'), '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2,format=yuv420p', '-c:v', 'libx264', '-crf', '16', join(OUT, `${name}.mp4`));
  console.log(`${name}: ${frames} frames (${pre} before the trigger), animations: ${started.join(', ')}`);
}

const browser = await chromium.launch();
for (const scheme of ['light', 'dark']) {
  for (const [side, corner] of [['right', 'br'], ['left', 'bl']]) {
    const { context, page } = await setup(browser, scheme, corner);
    const g = await geom(page);
    const pad = 16;
    const clip = { x: g.box.x - pad, y: g.box.y - pad, width: g.box.width + pad * 2, height: g.box.height + pad * 2 };
    const tag = `${scheme}-${side}`;

    const at = (r) => [r.x + r.width / 2, r.y + r.height / 2];
    const click = async (r) => page.mouse.click(...at(r));
    const hover = async (r) => (await page.mouse.move(...at(r)), await page.waitForTimeout(400));

    // Collapse from the hovered collapse button: ghost dot, spring shut, indicator pops.
    await hover(g.collapse);
    await sequence(page, `${tag}-collapse`, clip, () => click(g.collapse));

    // Expand by clicking the circle: pill grows toward the interior, controls clip-revealed.
    await hover(g.dot);
    await sequence(page, `${tag}-expand`, clip, () => click(g.dot));

    // Interrupt: collapse, then click the circle again 4 frames (133 ms) in; it reverses from there.
    await hover(g.collapse);
    await sequence(page, `${tag}-interrupt`, clip, () => click(g.collapse), { onFrame: (f) => f === 4 && click(g.dot) });

    // Count change while collapsed: resolving a note rolls 2 -> 1 down with a blur.
    await page.mouse.move(640, 200);
    await page.mouse.click(640, 200);
    await hover(g.collapse);
    await click(g.collapse);
    await page.mouse.move(640, 200);
    await page.waitForTimeout(800);
    const indClip = { x: g.dot.x - 20, y: g.box.y - 8, width: 76, height: 60 };
    await sequence(page, `${tag}-count`, indClip, () =>
      page.evaluate(() => {
        const i = window.__hitmark.instance;
        i.batch.annotations[0].resolved = Date.now(); // what resolveAnn() does after its pin fades
        i.persist(false);
      }), { frames: 12 });
    await page.evaluate(() => window.__hitmark.instance.hideToast?.());
    await context.close();
  }

  // Real-time (unstepped) video of the same flow on the right corner, as a sanity check of the stepped frames.
  const { context, page } = await setup(browser, scheme, 'br', true);
  const g = await geom(page);
  await page.mouse.move(g.collapse.x + 16, g.collapse.y + 16);
  await page.waitForTimeout(400);
  await page.mouse.click(g.collapse.x + 16, g.collapse.y + 16);
  await page.waitForTimeout(900);
  await page.mouse.click(g.dot.x + 16, g.dot.y + 16);
  await page.waitForTimeout(900);
  await page.mouse.click(g.collapse.x + 16, g.collapse.y + 16);
  await page.waitForTimeout(120);
  await page.mouse.click(g.dot.x + 16, g.dot.y + 16);
  await page.waitForTimeout(900);
  const v = page.video();
  await context.close();
  renameSync(await v.path(), join(OUT, `${scheme}-realtime.webm`));
}
await browser.close();
FIXTURE?.stop();
rmSync(TMP, { recursive: true, force: true });
console.log('wrote', readdirSync(OUT).filter((f) => !f.startsWith('.')).length, 'files to', OUT);
