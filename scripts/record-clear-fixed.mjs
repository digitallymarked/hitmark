// End-to-end demo of "clear fixed items", recorded headless for review.
//
//   node scripts/record-clear-fixed.mjs        (needs dist/ built: npm run build)
//
// Serves a TEMPORARY COPY of the frozen fixture tests/fixtures/demo/index.html on 127.0.0.1:4995 (demo/index.html is never touched).
// Round 1: three text edits + one area over the Amount column, Copy for chat. Then the temp source
// file is edited on disk the way an LLM would apply the feedback (2 of the 3 text edits, and the
// Amount column), the page reloads, and the prompt appears: Review, Resolve all, Complete round.
//
// Output (screenshots/motion/):
//   clear-fixed-realtime.mp4   Playwright recordVideo (real time), converted to H.264, 1440×900
//   clear-fixed-stepped.mp4    the same flow frame by frame at 30 fps: every overlay transition is
//                              paused and stepped 33.3 ms at a time, so motion frames are exact
//   clear-fixed-sheet.png      contact sheet of the stepped film (key moments)
//   clear-fixed-enter.png      the prompt's entry, frame by frame (30 fps), cropped to the corner
//   clear-fixed-frames/        a few full-size stills used for review
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, readFileSync, writeFileSync, copyFileSync, renameSync, readdirSync, existsSync, mkdtempSync } from 'node:fs';
import { join, extname } from 'node:path';
import { tmpdir } from 'node:os';
import http from 'node:http';

const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'screenshots/motion');
const STILLS = join(OUT, 'clear-fixed-frames');
const W = 1440;
const H = 900;
const FPS = 30;
const PORT = 4995;
const ORIGIN = `http://127.0.0.1:${PORT}`;
mkdirSync(OUT, { recursive: true });
rmSync(STILLS, { recursive: true, force: true });
mkdirSync(STILLS, { recursive: true });
const ff = (...args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);

// ---------------------------------------------------------------- temp demo + server
const TMP = mkdtempSync(join(process.env.TMPDIR || tmpdir(), 'hitmark-demo-'));
const SRC = join(TMP, 'index.html');
const ORIGINAL = readFileSync(join(ROOT, 'tests/fixtures/demo/index.html'), 'utf8');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, ORIGIN).pathname;
  let file = null;
  if (u === '/demo/' || u === '/demo/index.html') file = SRC;
  else if (u === '/hitmark.js') file = join(ROOT, 'dist/hitmark.js');
  else if (u.startsWith('/demo/assets/')) file = join(ROOT, 'tests/fixtures', u.slice(1));
  if (!file || !existsSync(file)) return res.writeHead(404).end('not found');
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(PORT, '127.0.0.1', r));

// The LLM's edit, applied to the temp source file on disk.
function applyFix() {
  let s = readFileSync(SRC, 'utf8');
  const before = s;
  s = s.replace('<h1>Billing</h1>', '<h1>My Billing</h1>');
  s = s.replace('<span>Seats used</span>', '<span>Seats taken</span>');
  s = s.replace('<th>Amount</th>', '<th>Amount (USD)</th>');
  s = s.replace('</tbody>', '  <tr><td><b>All</b></td><td>3 invoices</td><td><b>$400.00</b></td></tr>\n          </tbody>');
  if (s === before) throw new Error('fix did not apply');
  writeFileSync(SRC, s);
}

// ---------------------------------------------------------------- page-side helpers
// Stepper (as in record-motion.mjs): every overlay animation is adopted paused and stepped by hand.
// A fake cursor and a caption live on <html> (outside <body>, which the overlay observes).
const INIT = () => {
  const mo = (window.__mo = { anims: [], now: 0, on: false });
  const sr = () => window.__hitmark?.instance?.shadow;
  mo.adopt = () => {
    if (!mo.on || !sr()) return;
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
    mo.anims = mo.anims.filter((a) => a.playState !== 'idle');
    for (const a of mo.anims) a.currentTime = Math.max(0, ms - a.startMs);
  };
  mo.release = () => {
    for (const a of mo.anims) a.finish?.();
    mo.anims = [];
  };
  mo.on = sessionStorage.getItem('stepped') === '1';
  // Transitions start on attribute changes; adopt them in the same task, before a frame is painted.
  const set = Element.prototype.setAttribute;
  const toggle = Element.prototype.toggleAttribute;
  const hook = (el) => mo.on && el.getRootNode?.() === sr() && mo.adopt();
  Element.prototype.setAttribute = function (n, v) {
    const r = set.call(this, n, v);
    if (n === 'data-open' || n === 'data-leaving') hook(this);
    return r;
  };
  Element.prototype.toggleAttribute = function (n, f) {
    const r = toggle.call(this, n, f);
    if (n === 'data-leaving') hook(this);
    return r;
  };
  addEventListener('click', () => mo.adopt());
  const mount = () => {
    const c = document.createElement('div');
    c.id = '__cursor';
    c.innerHTML = '<svg width="20" height="22" viewBox="0 0 20 22"><path d="M2 1.5v16.2l4.3-4.1 2.9 6.6 2.7-1.2-2.9-6.5H15z" fill="#111" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/></svg>';
    c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);filter:drop-shadow(0 1px 2px rgba(0,0,0,.3))';
    const cap = document.createElement('div');
    cap.id = '__caption';
    cap.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483646;pointer-events:none;font:500 13px/18px -apple-system,BlinkMacSystemFont,sans-serif;color:#fff;background:rgba(23,23,23,.88);padding:7px 12px;border-radius:9px;letter-spacing:.01em;white-space:nowrap;opacity:0';
    document.documentElement.append(c, cap);
    addEventListener('mousemove', (e) => (c.style.transform = `translate(${e.clientX - 2}px, ${e.clientY - 1}px)`), true);
    window.__caption = (t) => ((cap.textContent = t || ''), (cap.style.opacity = t ? '1' : '0'));
    const saved = sessionStorage.getItem('caption');
    if (saved) window.__caption(saved);
    const p = sessionStorage.getItem('cursor');
    if (p) c.style.transform = p;
  };
  if (document.documentElement) mount();
  else addEventListener('DOMContentLoaded', mount);
};

// ---------------------------------------------------------------- film abstraction
function makeFilm(page, stepped, dir) {
  let n = 0;
  let last = null;
  const shot = async () => {
    const path = join(dir, `f${String(n++).padStart(5, '0')}.png`);
    await page.screenshot({ path, caret: 'initial' });
    last = path;
    return path;
  };
  const dup = (frames) => {
    for (let i = 0; i < frames; i++) {
      const path = join(dir, `f${String(n++).padStart(5, '0')}.png`);
      copyFileSync(last, path);
    }
  };
  const step = (ms) => page.evaluate((ms) => new Promise((res) => (window.__mo.set(ms), requestAnimationFrame(() => requestAnimationFrame(res)))), ms);
  const film = {
    frames: () => n,
    shot,
    async hold(ms) {
      if (!stepped) return page.waitForTimeout(ms);
      if (!last) await shot();
      await shot();
      dup(Math.round((ms * FPS) / 1000) - 1);
    },
    // Run an action, then play `ms` of overlay animation frame by frame.
    async act(fn, ms = 400) {
      if (!stepped) {
        await fn();
        return page.waitForTimeout(ms);
      }
      await page.evaluate(() => ((window.__mo.now = 0), (window.__mo.anims = [])));
      await fn();
      await page.evaluate(() => window.__mo.adopt());
      for (let f = 0; f <= Math.round((ms * FPS) / 1000); f++) {
        await step((f * 1000) / FPS);
        await shot();
      }
      await page.evaluate(() => window.__mo.release());
    },
    async move(x, y, ms = 450) {
      const from = film.pos || { x: W / 2, y: H / 2 };
      const k = Math.max(1, Math.round((ms * FPS) / 1000));
      for (let i = 1; i <= k; i++) {
        const t = i / k;
        const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
        await page.mouse.move(from.x + (x - from.x) * e, from.y + (y - from.y) * e);
        if (stepped) await shot();
        else await page.waitForTimeout(1000 / FPS);
      }
      film.pos = { x, y };
    },
    async click(x, y, ms = 350) {
      await film.move(x, y);
      await film.act(() => page.mouse.click(x, y), ms);
    },
    async type(text) {
      for (const ch of text) {
        await page.keyboard.type(ch);
        if (stepped) (await shot(), await shot());
        else await page.waitForTimeout(70);
      }
    },
    async caption(t) {
      await page.evaluate((t) => (sessionStorage.setItem('caption', t || ''), window.__caption(t)), t);
    },
  };
  return film;
}

// ---------------------------------------------------------------- the scenario
async function scenario(page, film) {
  const box = async (sel) => (sel.startsWith('hm:') ? page.locator(`hitmark-overlay ${sel.slice(3)}`) : page.locator(sel)).first().boundingBox();
  const centerOf = async (sel) => {
    const b = await box(sel);
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const press = (k, ms = 300) => film.act(() => page.keyboard.press(k), ms);

  await film.caption('Round 1: three text edits and one area note');
  await film.hold(900);
  await film.click(...(await centerOf('hm:.tb[data-action=text]')));
  // Text edit 1: h1 "Billing" -> "My Billing"
  let b = await box('main > h1');
  await film.click(b.x + 30, b.y + b.height / 2);
  await press('ArrowLeft', 60);
  await film.type('My ');
  await press('Enter', 400);
  // Text edit 2: "Seats used" -> "Seats taken"
  b = await box('.stat:nth-child(3) span');
  await film.click(b.x + b.width * 0.8, b.y + b.height / 2);
  await film.type('taken');
  await press('Enter', 400);
  // Text edit 3: "182 GB" -> "182 gB"
  b = await box('.stat:nth-child(2) b');
  await film.click(b.x + b.width * 0.9, b.y + b.height / 2);
  await film.type('gB');
  await press('Enter', 400);
  await press('Escape', 200);
  // Area over the Amount column.
  await film.click(...(await centerOf('hm:.tb[data-action=point]')));
  const th = await box('#usage th:nth-child(3)');
  const last = await box('#usage tbody tr:last-child td:nth-child(3)');
  const r = { x: Math.round(th.x - 4), y: Math.round(th.y + 6), w: Math.round(th.width * 0.62), h: Math.round(last.y + last.height - th.y) };
  await film.move(r.x, r.y);
  await page.mouse.down();
  await film.move(r.x + r.w, r.y + r.h, 600);
  await film.act(() => page.mouse.up(), 400);
  await film.type('Show amounts, and all the usage with an All row');
  await film.hold(400);
  await press('ControlOrMeta+Enter', 350);
  await press('Escape', 200);
  await film.hold(500);
  await film.caption('Copy for chat, paste it to the LLM');
  await film.click(...(await centerOf('hm:.send .go')), 500);
  await film.hold(1600);

  await film.caption('The LLM edits the source: 2 of the 3 text edits, and the Amount column. Reload.');
  await film.hold(1400);
  applyFix();
  await page.evaluate(() => window.__hitmark.instance.flush());
  await page.evaluate((p) => sessionStorage.setItem('cursor', p), `translate(${film.pos.x - 2}px, ${film.pos.y - 1}px)`);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => window.__hitmark && window.__hitmark.instance);
  await page.evaluate(() => window.__hitmark.ready);
  // The prompt opens a frame after load (its transition was adopted paused by the setAttribute hook).
  await page.waitForFunction(() => document.querySelector('hitmark-overlay').shadowRoot.querySelector('.fixp')?.hasAttribute('data-open'));
  await film.caption('hitmark notices: 2 fixed · 1 changed');
  film.enterStart = film.frames();
  await film.act(() => {}, 400);
  film.enterEnd = film.frames();
  await film.hold(1800);

  await film.caption('Review steps through them, pin by pin');
  await film.click(...(await centerOf('hm:.fixp .btn[data-fx=review]')), 450);
  await film.hold(1600);
  await film.caption('Resolve all: the 2 fixed text edits (Undo in the toast)');
  await film.click(...(await centerOf('hm:.fixp .btn[data-fx=resolve]')), 600);
  await film.hold(1600);
  await film.caption('The changed area is next: checked, Resolve');
  await page.waitForFunction(() => document.querySelector('hitmark-overlay').shadowRoot.querySelector('.pop')?.hasAttribute('data-open'));
  await film.hold(600);
  await film.click(...(await centerOf('hm:.pop .rev .btn.primary')), 600);
  await film.hold(1400);
  await film.caption('Every flagged note handled: Complete round');
  await film.hold(800);
  await film.click(...(await centerOf('hm:.fixp .btn[data-fx=complete]')), 450);
  await film.hold(1300);
  await film.caption('The unfixed note (182 gB) carries over into Round 2');
  await film.click(...(await centerOf('hm:.confirm .btn.primary')), 600);
  await film.hold(2200);
  await film.caption('');
  await film.hold(400);
}

async function run({ stepped }) {
  writeFileSync(SRC, ORIGINAL);
  const dir = join(TMP, stepped ? 'stepped' : 'rt');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: W, height: H },
    deviceScaleFactor: 1,
    ...(stepped ? {} : { recordVideo: { dir, size: { width: W, height: H } } }),
  });
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: ORIGIN });
  await context.addInitScript(`sessionStorage.setItem('stepped', '${stepped ? 1 : 0}');`);
  await context.addInitScript(INIT);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${ORIGIN}/demo/`);
  await page.waitForFunction(() => window.__hitmark && window.__hitmark.instance);
  await page.evaluate(() => window.__hitmark.ready);
  const film = makeFilm(page, stepped, dir);
  await scenario(page, film);
  const state = await page.evaluate(() => ({ round: window.__hitmark.round(), notes: window.__hitmark.batch().annotations.map((a) => a.edit?.segment || a.note), history: window.__hitmark.history().map((h) => [h.round, h.annotations.map((a) => !!a.resolved)]) }));
  console.log(stepped ? 'stepped' : 'realtime', 'end state:', JSON.stringify(state), errors.length ? `ERRORS: ${errors}` : 'no page errors');
  const video = page.video();
  await context.close();
  await browser.close();
  if (!stepped) {
    const webm = await video.path();
    ff('-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-r', String(FPS), join(OUT, 'clear-fixed-realtime.mp4'));
    return;
  }
  ff('-framerate', String(FPS), '-i', join(dir, 'f%05d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', join(OUT, 'clear-fixed-stepped.mp4'));
  // Contact sheet: 24 evenly spaced frames, 4 columns at 360px.
  const total = film.frames();
  const sel = Array.from({ length: 24 }, (_, i) => Math.round((i * (total - 1)) / 23));
  const sheetDir = join(dir, 'sheet');
  mkdirSync(sheetDir, { recursive: true });
  sel.forEach((f, i) => copyFileSync(join(dir, `f${String(f).padStart(5, '0')}.png`), join(sheetDir, `s${String(i).padStart(3, '0')}.png`)));
  ff('-framerate', '1', '-i', join(sheetDir, 's%03d.png'), '-vf', 'scale=360:-1,tile=4x6:padding=4:color=white', '-frames:v', '1', join(OUT, 'clear-fixed-sheet.png'));
  // Prompt entry, frame by frame, cropped to the bottom-right corner.
  const enterDir = join(dir, 'enter');
  mkdirSync(enterDir, { recursive: true });
  for (let f = film.enterStart - 1, i = 0; f < film.enterEnd; f++, i++) copyFileSync(join(dir, `f${String(Math.max(0, f)).padStart(5, '0')}.png`), join(enterDir, `e${String(i).padStart(3, '0')}.png`));
  const nEnter = readdirSync(enterDir).length;
  ff('-framerate', String(FPS), '-i', join(enterDir, 'e%03d.png'), '-vf', `crop=520:170:${W - 520}:${H - 170},tile=3x${Math.ceil(nEnter / 3)}:padding=4:color=white`, '-frames:v', '1', join(OUT, 'clear-fixed-enter.png'));
  // Stills for review.
  for (const [name, f] of [['after-copy', film.enterStart - 50], ['prompt', film.enterEnd + 20], ['end', total - 1]]) copyFileSync(join(dir, `f${String(Math.max(0, f)).padStart(5, '0')}.png`), join(STILLS, `${name}.png`));
  console.log(`stepped: ${total} frames (${(total / FPS).toFixed(1)}s at ${FPS} fps), prompt entry frames ${film.enterStart}-${film.enterEnd}`);
}

try {
  await run({ stepped: false });
  await run({ stepped: true });
} finally {
  server.close();
  rmSync(TMP, { recursive: true, force: true });
}
console.log('fixture index.html untouched:', readFileSync(join(ROOT, 'tests/fixtures/demo/index.html'), 'utf8') === ORIGINAL);
console.log('wrote', readdirSync(OUT).filter((f) => f.startsWith('clear-fixed')).join(', '));
