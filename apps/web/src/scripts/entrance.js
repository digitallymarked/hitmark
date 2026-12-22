// First-load entrance for the live toolbar. The period of "Hit your mark." flies along an arc to
// the collapsed toolbar circle (measured from the SDK's own shell every frame), lands with a small
// overshoot and a ring-and-particle burst. The SDK toolbar then springs in at that spot and opens
// with its own expand transition. Any key or pointer press skips straight to the end state.
// Reduced motion: no flight, the toolbar fades in. Clicking the period replays it; a new run first
// finishes the one in progress, so there is only ever one flier.

// The SDK's indicator spring (k=1100, c=42): 7.4% overshoot, settles by 333ms.
const SPRING_POP = 'linear(0, 0.123, 0.373, 0.631, 0.838, 0.975, 1.048, 1.074, 1.071, 1.054, 1.034, 1.017, 1.005, 0.998, 0.995, 0.994, 0.995, 0.997, 0.998, 0.999, 1)';

// Burst timing in ms after landing, from the 30fps study: grow 6 frames, hollow 4, spread 6.
const GROW = 190;
const HOLLOW = 320;
const SPREAD = 580;
const REVEAL = 200; // the toolbar circle springs in as the disc hollows
const EXPAND = 520; // then the SDK opens the toolbar
const RESTORE = 600; // the heading gets its period back
const PAIRS = 7;
let running = null; // finish() of the run in progress

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const ease = x => 1 - (1 - clamp(x, 0, 1)) ** 3;
const smooth = x => (x = clamp(x, 0, 1), x * x * (3 - 2 * x));
const span = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const rgba = (c, alpha = 1) => `rgba(${c[0] | 0}, ${c[1] | 0}, ${c[2] | 0}, ${alpha})`;
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const parseColor = s => (s.match(/[\d.]+/g) || ['23', '23', '23']).slice(0, 3).map(Number);

// Launch from rest, arrive still moving (u'(1) = K) so the overshoot carries the same speed.
const K = 0.3;
const progress = s => (K - 2) * s ** 3 + (3 - K) * s ** 2;
const quad = (a, c, b, u) => (1 - u) ** 2 * a + 2 * (1 - u) * u * c + u * u * b;

function palette() {
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  return dark
    ? { disc: hex('#ff6267'), ring: hex('#c18cff'), bits: ['#6cb6ff', '#5fe0b4', '#ffd166', '#ff8fb8', '#c18cff', '#ff9f5a'].map(hex) }
    : { disc: hex('#d93036'), ring: hex('#8e4ec6'), bits: ['#2f81f7', '#1fa77a', '#e5a50a', '#e8508a', '#8e4ec6', '#f0702a'].map(hex) };
}

// The painted box of the "." glyph: the font's ink metrics placed on the measured baseline.
function glyphBox(el) {
  const cs = getComputedStyle(el);
  const ctx = document.createElement('canvas').getContext('2d');
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const m = ctx.measureText('.');
  const probe = document.createElement('span');
  probe.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
  el.append(probe);
  const baseline = probe.getBoundingClientRect().bottom;
  probe.remove();
  const r = el.getBoundingClientRect();
  const left = r.left - m.actualBoundingBoxLeft;
  const right = r.left + m.actualBoundingBoxRight;
  const top = baseline - m.actualBoundingBoxAscent;
  const bottom = baseline + m.actualBoundingBoxDescent;
  return { x: (left + right) / 2, y: (top + bottom) / 2, w: right - left, h: bottom - top, color: parseColor(cs.color) };
}

function center(el) {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

export function playEntrance(app, period) {
  running?.('skipped');
  const { toolbar, host } = app;
  const mark = state => (host.dataset.entrance = state);
  const box = period?.getBoundingClientRect();
  const visible = box && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
  if (!visible || app.ui.hidden || document.visibilityState !== 'visible') return mark('skipped');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    toolbar.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease' });
    return mark('reduced');
  }

  // Hidden in the same task the SDK built it: the toolbar is never painted before the landing.
  toolbar.style.visibility = 'hidden';
  // The collapsed count badge belongs to a collapsed toolbar; skip its pop when the toolbar will open.
  if (!app.ui.collapsed) app.ind.style.visibility = 'hidden';
  toolbar.toggleAttribute('data-collapsed', true);
  app.tools.inert = true;
  app.instant();

  const glyph = glyphBox(period);
  const colors = palette();
  const start = { x: glyph.x, y: glyph.y };
  const r0 = Math.max(glyph.w, glyph.h) / 2;
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;left:0;top:0;pointer-events:none;z-index:2147483647';
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');

  const trace = window.__entranceTrace;
  const t0 = performance.now();
  let flight = 0;
  let bowSide = 0;
  let painted = false;
  let landed = null;
  let revealed = false;
  let expanded = false;
  let restored = false;
  let raf = 0;
  let done = false;
  const anims = [];

  const geometry = (target) => {
    const vx = target.x - start.x;
    const vy = target.y - start.y;
    const len = Math.hypot(vx, vy) || 1;
    // Bow the arc to the side of the chord that faces up the screen, or the other side when only
    // that one has room. The curve stays inside the triangle start-control-target, so a control
    // point on screen keeps the whole flight on screen.
    let nx = -vy / len;
    let ny = vx / len;
    if (ny > 0) (nx = -nx), (ny = -ny);
    const bow = len * 0.3;
    const side = k => ({ x: start.x + vx * 0.4 + k * nx * bow, y: start.y + vy * 0.4 + k * ny * bow });
    const fits = p => p.x >= 12 && p.x <= innerWidth - 12 && p.y >= 12 && p.y <= innerHeight - 12;
    // Chosen once, so a resize mid-flight retargets the curve without flipping it.
    bowSide ||= fits(side(1)) || !fits(side(-1)) ? 1 : -1;
    const raw = side(bowSide);
    const c = { x: clamp(raw.x, 12, innerWidth - 12), y: clamp(raw.y, 12, innerHeight - 12) };
    const ex = target.x - c.x;
    const ey = target.y - c.y;
    const el = Math.hypot(ex, ey) || 1;
    // Path length, sampled, for the arrival speed.
    let pathLen = 0;
    let px = start.x;
    let py = start.y;
    for (let i = 1; i <= 16; i++) {
      const u = i / 16;
      const qx = quad(start.x, c.x, target.x, u);
      const qy = quad(start.y, c.y, target.y, u);
      pathLen += Math.hypot(qx - px, qy - py);
      px = qx;
      py = qy;
    }
    return { c, dir: { x: ex / el, y: ey / el }, pathLen };
  };
  const at = (target, g, u) => ({ x: quad(start.x, g.c.x, target.x, u), y: quad(start.y, g.c.y, target.y, u) });

  const resize = () => {
    const dpr = devicePixelRatio || 1;
    const w = Math.round(innerWidth * dpr);
    const h = Math.round(innerHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${innerWidth}px`;
      canvas.style.height = `${innerHeight}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
  };

  const drawTrail = (target, g, s, r, color) => {
    // Short and tapering: the last ~6% of the flight, never longer than 40px of path.
    const head = progress(s);
    const tail = Math.max(progress(Math.max(0, s - 0.06)), head - 40 / g.pathLen);
    if (head - tail < 0.002) return;
    const N = 14;
    const pts = [];
    for (let i = 0; i <= N; i++) pts.push(at(target, g, tail + (head - tail) * (i / N)));
    const left = [];
    const right = [];
    for (let i = 0; i <= N; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(N, i + 1)];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      const w = r * 0.92 * (i / N) ** 1.4;
      left.push([pts[i].x - (dy / d) * w, pts[i].y + (dx / d) * w]);
      right.push([pts[i].x + (dy / d) * w, pts[i].y - (dx / d) * w]);
    }
    const grad = ctx.createLinearGradient(pts[0].x, pts[0].y, pts[N].x, pts[N].y);
    grad.addColorStop(0, rgba(color, 0));
    grad.addColorStop(1, rgba(color, 0.5));
    ctx.beginPath();
    ctx.moveTo(...left[0]);
    for (const p of left.slice(1)) ctx.lineTo(...p);
    for (const p of right.reverse()) ctx.lineTo(...p);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  };

  // The flier: the glyph's square rounding into a circle, stretched along its velocity.
  const drawHead = (p, r, stretch, angle, color, k) => {
    const w = (glyph.w / 2) * (1 - k) + r * k;
    const h = (glyph.h / 2) * (1 - k) + r * k;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(angle * k);
    ctx.scale(1 + stretch * k, 1 / (1 + stretch * k));
    ctx.beginPath();
    ctx.roundRect(-w, -h, w * 2, h * 2, Math.min(w, h) * k);
    ctx.fillStyle = rgba(color);
    ctx.fill();
    ctx.restore();
  };

  const bits = Array.from({ length: PAIRS }, (_, i) => {
    const angle = -Math.PI / 2 + (i / PAIRS) * Math.PI * 2 + 0.21;
    return [
      { angle: angle - 0.17, reach: 1, size: 2.3, color: colors.bits[i % colors.bits.length] },
      { angle: angle + 0.17, reach: 0.82, size: 1.7, color: colors.bits[(i + 3) % colors.bits.length] },
    ];
  }).flat();

  const drawBurst = (c, tau) => {
    // 1. A coloured disc grows from the landed dot.
    if (tau < HOLLOW) {
      const outer = tau < GROW ? r0 + (21 - r0) * ease(tau / GROW) : 21 + 5 * ease(span(tau, GROW, HOLLOW));
      const inner = tau < GROW ? 0 : (outer - 1.5) * smooth(span(tau, GROW, HOLLOW));
      const color = mix(colors.disc, colors.ring, smooth(span(tau, GROW * 0.6, HOLLOW)));
      ctx.beginPath();
      ctx.arc(c.x, c.y, outer, 0, Math.PI * 2);
      if (inner > 0) ctx.arc(c.x, c.y, inner, 0, Math.PI * 2, true);
      ctx.fillStyle = rgba(color);
      ctx.fill('evenodd');
    } else if (tau < 470) {
      // 2. Hollowed to a thin ring that keeps opening and fades.
      const k = span(tau, HOLLOW, 470);
      ctx.beginPath();
      ctx.arc(c.x, c.y, 26 + 4 * ease(k), 0, Math.PI * 2);
      ctx.lineWidth = 1.5 * (1 - k);
      ctx.strokeStyle = rgba(colors.ring, 1 - k);
      ctx.stroke();
    }
    // 3. Paired particles leave the ring as it hollows, spread and fade.
    if (tau >= 230 && tau < SPREAD) {
      const k = span(tau, 230, SPREAD);
      const fade = 1 - smooth(span(tau, 420, SPREAD));
      for (const b of bits) {
        const dist = (22 + 19 * ease(k)) * (0.9 + 0.1 * b.reach) + (b.reach < 1 ? -2 : 0);
        ctx.beginPath();
        ctx.arc(c.x + Math.cos(b.angle) * dist, c.y + Math.sin(b.angle) * dist, Math.max(0, b.size * (1 - 0.6 * k)), 0, Math.PI * 2);
        ctx.fillStyle = rgba(b.color, fade);
        ctx.fill();
      }
    }
  };

  const reveal = (target) => {
    revealed = true;
    toolbar.style.visibility = '';
    toolbar.style.transformOrigin = `${target.x}px ${target.y}px`;
    const a = toolbar.animate([{ scale: 0.45, opacity: 0 }, { scale: 0.8, opacity: 1, offset: 0.25 }, { scale: 1, opacity: 1 }], { duration: 333, easing: SPRING_POP });
    a.onfinish = () => (toolbar.style.transformOrigin = '');
    anims.push(a);
  };

  const expand = () => {
    expanded = true;
    // The SDK's own collapse state and transition: the shell and clip spring out from the circle.
    app.applyCollapsed(!!app.ui.collapsed);
  };

  const restore = () => {
    restored = true;
    period.style.visibility = '';
    anims.push(period.animate([{ opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1 }], { duration: 260, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' }));
  };

  const finish = (state = 'done') => {
    if (done) return;
    done = true;
    if (running === finish) running = null;
    cancelAnimationFrame(raf);
    clearTimeout(watchdog);
    removeEventListener('pointerdown', skip, true);
    removeEventListener('keydown', skip, true);
    app.lifetime.signal.removeEventListener('abort', skip);
    canvas.remove();
    // Their end state is the element's own style, so cancelling lands exactly there.
    for (const a of anims) a.cancel();
    toolbar.style.visibility = '';
    toolbar.style.transformOrigin = '';
    app.ind.style.visibility = '';
    period.style.visibility = '';
    if (!expanded && !app.destroyed) app.applyCollapsed(!!app.ui.collapsed, state !== 'done');
    if (!app.destroyed) mark(state);
  };
  const skip = () => finish('skipped');

  const frame = (now) => {
    if (app.destroyed) return finish('skipped');
    const t = now - t0;
    resize();
    // Swap the real period for the flier in the frame the flier is first painted.
    if (!painted) (painted = true), (period.style.visibility = 'hidden');
    // The glyph button stays concentric with the collapsed circle, also while the toolbar opens.
    const target = center(app.dot);
    const g = geometry(target);
    if (!flight) flight = clamp(560 + g.pathLen * 0.24, 640, 860);
    if (!landed) {
      const s = clamp(t / flight, 0, 1);
      const u = progress(s);
      const p = at(target, g, u);
      const ahead = at(target, g, Math.min(1, u + 0.01));
      const speed = (u - progress(Math.max(0, s - 0.02))) / 0.02; // normalised, peaks near 1.4
      const k = smooth(s / 0.22); // glyph box to circle
      const color = mix(glyph.color, colors.disc, smooth(span(s, 0.5, 0.95)));
      drawTrail(target, g, s, r0, color);
      drawHead(p, r0, Math.min(0.45, speed * 0.3), Math.atan2(ahead.y - p.y, ahead.x - p.x), color, k);
      trace?.push({ t, phase: 'flight', x: p.x, y: p.y, tx: target.x, ty: target.y });
      if (s >= 1) {
        const v = (K * g.pathLen) / flight; // px/ms at arrival
        const amp = clamp(v / 0.032, 3, 10);
        landed = { at: now, dir: g.dir, amp, omega: v / amp };
        mark('burst');
      }
    } else {
      const tau = now - landed.at;
      const wobble = landed.amp * Math.sin(landed.omega * tau) * Math.exp(-tau / 60);
      const c = { x: target.x + landed.dir.x * wobble, y: target.y + landed.dir.y * wobble };
      // The landed dot carries the overshoot; the burst centres on the measured spot.
      drawBurst(tau < GROW ? c : target, tau);
      trace?.push({ t, phase: 'burst', x: c.x, y: c.y, tx: target.x, ty: target.y });
      if (!revealed && tau >= REVEAL) reveal(target);
      if (!expanded && tau >= EXPAND) expand();
      if (!restored && tau >= RESTORE) restore();
      if (tau >= Math.max(SPREAD, RESTORE) + 280) return finish('done');
    }
    raf = requestAnimationFrame(frame);
  };

  addEventListener('pointerdown', skip, true);
  addEventListener('keydown', skip, true);
  app.lifetime.signal.addEventListener('abort', skip, { once: true });
  running = finish;
  const watchdog = setTimeout(() => finish('done'), 4000);
  mark('flight');
  raf = requestAnimationFrame(frame);
}
