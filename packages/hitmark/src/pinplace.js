// Pin placement: keep the numbered body off the content it points at.
//
// A pin is a body (the number) plus an anchor: a point annotation's tip dot (exactly on the recorded
// point) or the corner of an element / text edit / area box. The body goes in one of four quadrants
// around the anchor (up-right first), pushed outward in small steps when needed. Each candidate is
// scored by how much page text and interactive content it covers (text line boxes from
// Range.getClientRects, boxes of links/buttons/fields near the anchor), how far it leaves the
// viewport, and whether it hits a pin already placed. Obstacles are cached per anchor in document
// coordinates, so scrolling only re-scores, it does not re-measure the page.

export const GAP = 8; // body corner to anchor, each axis (~11px diagonal; ~8px clear of the dot)
const PUSH = 6; // extra step away from the anchor per push, along the diagonal (corner keeps aiming at it)
const PUSHES = 5;
const PUSH_COST = 30;
const EDGE = 2; // keep this far inside the viewport
const RING = 4; // .pin[data-active] ring: 0 0 0 4px
const QUADS = ['ur', 'ul', 'dr', 'dl'];
const INTERACTIVE = 'a[href],button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[contenteditable]:not([contenteditable=false])';

const area = (a, b) => {
  const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
  const h = Math.min(a.b, b.b) - Math.max(a.t, b.t);
  return w > 0 && h > 0 ? w * h : 0;
};
const box = (l, t, w, h) => ({ l, t, r: l + w, b: t + h });
const outside = (c, vw, vh) => {
  const full = (c.r - c.l) * (c.b - c.t);
  return full - area(c, box(EDGE, EDGE, vw - 2 * EDGE, vh - 2 * EDGE));
};

// Text line boxes and interactive boxes near a viewport rect `near`, in viewport coordinates.
// `skip(el)` excludes our own host. Bounded: 9 hit-tests per sample rect, <=300 text nodes walked.
export function measureObstacles(samples, near, skip) {
  const els = new Set();
  for (const s of samples) {
    for (const fx of [0.15, 0.5, 0.85]) {
      for (const fy of [0.15, 0.5, 0.85]) {
        const x = s.l + (s.r - s.l) * fx;
        const y = s.t + (s.b - s.t) * fy;
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        for (const el of document.elementsFromPoint(x, y)) {
          if (skip(el)) continue;
          els.add(el);
          if (el === document.body || el === document.documentElement) break;
        }
      }
    }
  }
  const text = [];
  const inter = [];
  const seenInter = new Set();
  const seenText = new Set();
  const range = document.createRange();
  let budget = 300;
  const addText = (n) => {
    if (seenText.has(n) || !n.data.trim() || budget-- <= 0) return;
    seenText.add(n);
    range.selectNodeContents(n);
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      const b = box(r.left, r.top, r.width, r.height);
      if (area(b, near)) text.push(b);
    }
  };
  const nearArea = (near.r - near.l) * (near.b - near.t);
  for (const el of els) {
    const ie = el.closest(INTERACTIVE);
    if (ie && !seenInter.has(ie)) {
      seenInter.add(ie);
      const r = ie.getBoundingClientRect();
      const b = box(r.left, r.top, r.width, r.height);
      if (area(b, near)) inter.push(b);
    }
    const r = el.getBoundingClientRect();
    if (el === document.body || el === document.documentElement || r.width * r.height > nearArea * 12) {
      // Large containers: only their own text, not every descendant on the page.
      for (const n of el.childNodes) if (n.nodeType === 3) addText(n);
      continue;
    }
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n && budget > 0; n = tw.nextNode()) addText(n);
  }
  return { text, inter };
}

// Candidate bodies around an anchor. Point: around the point. Box: diagonally outside each corner,
// then inside each corner as a fallback (a box filling the viewport has no outside).
function candidates(anchor, w, h) {
  const out = [];
  const gap = anchor.gap ?? GAP;
  const add = (q, cx, cy, sx, sy, cost) => {
    for (let k = 0; k <= PUSHES; k++) {
      const ox = cx + sx * (gap + k * PUSH);
      const oy = cy + sy * (gap + k * PUSH);
      out.push({ q, k, cost: cost + k * PUSH_COST, c: box(sx > 0 ? ox : ox - w, sy > 0 ? oy : oy - h, w, h), ax: cx, ay: cy });
    }
  };
  if (anchor.kind === 'point') {
    QUADS.forEach((q, i) => add(q, anchor.x, anchor.y, q[1] === 'r' ? 1 : -1, q[0] === 'd' ? 1 : -1, i));
    return out;
  }
  const { l, t, r, b } = anchor.box;
  const g = GAP - 6; // boxes: closer, the sharp corner itself points at the box corner
  const corner = { ur: [r, t], ul: [l, t], dr: [r, b], dl: [l, b] };
  QUADS.forEach((q, i) => {
    const [cx, cy] = corner[q];
    const sx = q[1] === 'r' ? 1 : -1;
    const sy = q[0] === 'd' ? 1 : -1;
    for (let k = 0; k <= PUSHES; k++) {
      const ox = cx + sx * (g + k * PUSH);
      const oy = cy + sy * (g + k * PUSH);
      out.push({ q, k, cost: i + k * PUSH_COST, c: box(sx > 0 ? ox : ox - w, sy > 0 ? oy : oy - h, w, h), ax: cx, ay: cy });
    }
  });
  // Inside corners: the sharp corner points into the box corner from inside.
  const flip = { ur: 'dl', ul: 'dr', dr: 'ul', dl: 'ur' };
  QUADS.forEach((q, i) => {
    const [cx, cy] = corner[q];
    const sx = q[1] === 'r' ? -1 : 1;
    const sy = q[0] === 'd' ? -1 : 1;
    const ox = cx + sx * 2;
    const oy = cy + sy * 2;
    out.push({ q: flip[q], k: 0, cost: 400 + i, c: box(sx > 0 ? ox : ox - w, sy > 0 ? oy : oy - h, w, h), ax: cx, ay: cy, inside: true });
  });
  return out;
}

// Viewport rect the obstacles must cover for an anchor (every candidate, pushed included).
export function neighbourhood(anchor, w, h) {
  const cs = candidates(anchor, w, h);
  const n = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
  for (const { c } of cs) (n.l = Math.min(n.l, c.l)), (n.t = Math.min(n.t, c.t)), (n.r = Math.max(n.r, c.r)), (n.b = Math.max(n.b, c.b));
  return { near: n, samples: cs.filter((x) => x.k === 0 || x.k === PUSHES).map((x) => x.c) };
}

// Pick the body rect. `obs` in viewport coordinates; `placed` = bodies already placed this pass.
export function choose(anchor, w, h, obs, placed, vw, vh) {
  const line = anchor.kind === 'point' ? (t) => t.t <= anchor.y && t.b >= anchor.y : () => false;
  let best = null;
  for (const cand of candidates(anchor, w, h)) {
    // Measured with the active/focus ring (4px outside the body), so even an open pin's ring stays off text.
    const c = { l: cand.c.l - RING, t: cand.c.t - RING, r: cand.c.r + RING, b: cand.c.b + RING };
    let s = cand.cost;
    // The line under the point is what is being annotated: weigh it most.
    for (const t of obs.text) s += area(c, t) * (line(t) ? 6 : 2);
    // Controls' padding matters less than their labels (those are text rects already).
    for (const i of obs.inter) s += area(c, i) * 0.15;
    // A pushed point pin draws a leader from its corner to the tip: keep it off glyphs too.
    if (anchor.kind === 'point' && cand.k) {
      const ex = cand.q[1] === 'r' ? cand.c.l : cand.c.r;
      const ey = cand.q[0] === 'd' ? cand.c.t : cand.c.b;
      for (let f = 0.1; f < 1; f += 0.1) {
        const x = anchor.x + (ex - anchor.x) * f;
        const y = anchor.y + (ey - anchor.y) * f;
        for (const t of obs.text) if (x >= t.l && x <= t.r && y >= t.t && y <= t.b) s += 12;
      }
    }
    if (anchor.box && cand.inside) s += area(c, anchor.box) * 0.5;
    s += outside(cand.c, vw, vh) * 60;
    for (const p of placed) s += area(c, p) * 80;
    if (!best || s < best.s) best = { ...cand, s };
  }
  // Clamp into the viewport as a last resort (the tip stays put; only the body moves).
  const c = best.c;
  const dx = Math.min(0, vw - EDGE - c.r) + Math.max(0, EDGE - c.l);
  const dy = Math.min(0, vh - EDGE - c.b) + Math.max(0, EDGE - c.t);
  return { q: best.q, k: best.k, body: box(c.l + dx, c.t + dy, w, h), ax: best.ax, ay: best.ay };
}
