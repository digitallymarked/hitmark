// Host page theme detection. hitmark's chrome takes the inverse of the page's theme; marks drawn on
// the page (pins, outlines, edit markers) take the page's own theme so they contrast with it.
//
// Order (also in the README):
//  1. Painted background: body's background-color composited over html's over the canvas default.
//     If body or html paints anything and the result is clearly light or dark (relative luminance
//     >= 0.6 or < 0.4), that decides.
//  2. Otherwise (nothing painted, or a mid-grey 0.4–0.6), explicit signals, first match wins:
//     class "dark"/"light" on html then body; data-theme / data-mode / data-bs-theme /
//     data-color-mode / data-color-scheme on html then body; html's computed color-scheme when it
//     names one scheme; <meta name="color-scheme"> when it names one scheme.
//  3. Otherwise the composite's luminance with a 0.5 threshold (the canvas default is dark when the
//     page's color-scheme is only dark, or "light dark" on a dark OS).

const LIGHT_CANVAS = [255, 255, 255];
const DARK_CANVAS = [18, 18, 18]; // Chromium's dark canvas
const DATA_ATTRS = ['data-theme', 'data-mode', 'data-bs-theme', 'data-color-mode', 'data-color-scheme'];

let probe;
export function parseColor(css) {
  if (!css || css === 'transparent') return null;
  const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(css);
  if (m) {
    const a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4];
    return a > 0 ? [+m[1], +m[2], +m[3], a] : null;
  }
  // oklch(), color(), lab()...: let a detached 1px canvas convert to sRGB bytes.
  try {
    probe ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
    probe.clearRect(0, 0, 1, 1);
    probe.fillStyle = 'rgba(0, 0, 0, 0)';
    probe.fillStyle = css;
    probe.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
    return a ? [r, g, b, a / 255] : null;
  } catch {
    return null;
  }
}

export function luminance([r, g, b]) {
  const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const schemeWord = (s) => {
  const v = String(s || '').toLowerCase();
  const d = /\bdark\b/.test(v);
  const l = /\blight\b/.test(v);
  return d && !l ? 'dark' : l && !d ? 'light' : d && l ? 'both' : null;
};

const osDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;

function canvasScheme(html) {
  let s = schemeWord(html && getComputedStyle(html).colorScheme);
  if (!s) s = schemeWord(document.querySelector('meta[name="color-scheme"]')?.content);
  return s === 'dark' || (s === 'both' && osDark()) ? 'dark' : 'light';
}

function signal(els) {
  for (const el of els) {
    if (el.classList.contains('dark') && !el.classList.contains('light')) return ['dark', `class on ${el.localName}`];
    if (el.classList.contains('light') && !el.classList.contains('dark')) return ['light', `class on ${el.localName}`];
  }
  for (const el of els)
    for (const a of DATA_ATTRS) {
      const w = schemeWord(el.getAttribute(a));
      if (w === 'dark' || w === 'light') return [w, `${a} on ${el.localName}`];
    }
  const cs = schemeWord(els[0] && getComputedStyle(els[0]).colorScheme);
  if (cs === 'dark' || cs === 'light') return [cs, 'color-scheme'];
  const meta = schemeWord(document.querySelector('meta[name="color-scheme"]')?.content);
  if (meta === 'dark' || meta === 'light') return [meta, 'meta color-scheme'];
  return null;
}

export function detectPageTheme(doc = document) {
  const html = doc.documentElement;
  const body = doc.body;
  const els = [html, body].filter(Boolean);
  let color = canvasScheme(html) === 'dark' ? DARK_CANVAS : LIGHT_CANVAS;
  let painted = false;
  for (const el of [html, body]) {
    if (!el) continue;
    const c = parseColor(getComputedStyle(el).backgroundColor);
    if (!c) continue;
    painted = true;
    color = color.map((v, i) => c[i] * c[3] + v * (1 - c[3]));
  }
  const lum = luminance(color);
  if (painted && (lum < 0.4 || lum >= 0.6)) return { theme: lum < 0.5 ? 'dark' : 'light', source: 'background', lum };
  const s = signal(els);
  if (s) return { theme: s[0], source: s[1], lum };
  return { theme: lum < 0.5 ? 'dark' : 'light', source: painted ? 'background' : 'canvas', lum };
}
