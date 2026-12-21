// All UI styles live in the shadow root. :host resets with !important so host-page rules
// (including `* {}` and `!important` ones) cannot reach in; shadow !important beats outer !important.
// Visual language: DialKit-style dense panels (row surfaces, 12px type, mono tabular values)
// on a Geist-like palette (hairlines, soft layered shadows, blur).

// Sampled spring (stiffness 700, damping 38): ~200ms visual, 300ms settle, ~4% overshoot.
const SPRING =
  'linear(0, 0.067, 0.215, 0.393, 0.565, 0.714, 0.832, 0.918, 0.976, 1.012, 1.031, 1.038, 1.037, 1.032, 1.026, 1.019, 1.013, 1.008, 1.004, 1.002, 1)';

// Toolbar collapse/expand springs (m=1), sampled at 60fps (scratch/springgen/gen.mjs).
// Open:  k=600, c=40 (zeta 0.82): 90% at 125ms, 99% at 168ms, max 1.011, settles by 350ms.
const SPRING_OPEN =
  'linear(0, 0.069, 0.216, 0.386, 0.547, 0.683, 0.792, 0.872, 0.928, 0.966, 0.989, 1.002, 1.009, 1.011, 1.011, 1.009, 1.008, 1.006, 1.004, 1.003, 1.002, 1)';
// Close: k=1000, c=54 (zeta 0.85): 90% at 101ms, 99% at 144ms, max 1.005, settles by 267ms.
const SPRING_CLOSE =
  'linear(0, 0.106, 0.31, 0.516, 0.686, 0.811, 0.896, 0.948, 0.979, 0.995, 1.002, 1.005, 1.005, 1.004, 1.003, 1.002, 1)';
// Indicator pop: k=1100, c=42 (zeta 0.63): 7.4% overshoot, settles by 333ms.
const SPRING_POP =
  'linear(0, 0.123, 0.373, 0.631, 0.838, 0.975, 1.048, 1.074, 1.071, 1.054, 1.034, 1.017, 1.005, 0.998, 0.995, 0.994, 0.995, 0.997, 0.998, 0.999, 1)';

// Chrome tokens: the tool's own surfaces. Interactive chrome is neutral (Geist-like grayscale);
// red is reserved for annotations.
const CHROME_LIGHT = /* css */ `
  /* Spec: chrome-tokens-spec.md (product designer). Light chrome, normally over a dark page. */
  --bg: rgba(255, 255, 255, 0.9);          /* panels, popover, menu, toast, fixp */
  --bg-bar: rgba(255, 255, 255, 0.8);      /* toolbar shell: icons only, glassiest */
  --bg-solid: #ffffff;
  --bg-raised: #ffffff;                    /* tooltip (solid), selected seg/tab, no-blur fallback */
  --pop-bg: rgba(247, 247, 247, 0.96);     /* keep the card below white, even on a white page */
  --pop-raised: #f7f7f7;
  --field: #ffffff;                        /* --fg 17.93:1 */
  --field-edge: rgba(0, 0, 0, 0.09);
  --field-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
  --field-muted: #707070;                  /* placeholder and clip 4.95:1 on the field */
  /* Tone-pin the backdrop: black page -> #606060 before compositing, so 0.9 alpha lands at #efefef. */
  --backdrop: blur(24px) saturate(1.8) contrast(0.5) brightness(1.5);
  --fg: #171717;
  --fg2: #3d3d3d;                          /* >= 8.38:1 worst (row-hover over black) */
  --fg3: #5c5c5c;                          /* >= 5.16:1 worst */
  --line: rgba(0, 0, 0, 0.08);
  --line2: rgba(0, 0, 0, 0.14);
  --row: rgba(0, 0, 0, 0.04);
  --row-hover: rgba(0, 0, 0, 0.055);
  --row-on: rgba(0, 0, 0, 0.09);
  --primary: #171717;
  --primary-fg: #ffffff;
  --pressed: rgba(0, 0, 0, 0.11);
  --ring-color: #737373;
  --ring: 0 0 0 2px var(--bg-solid), 0 0 0 4px var(--ring-color);
  --ok: #07804c;
  --danger: #b9272c;                       /* 5.39:1 surface, 4.77:1 on danger-soft */
  --danger-soft: rgba(185, 39, 44, 0.08);
  --hm-changed: #d97706;
  --surface-edge: rgba(0, 0, 0, 0.08);
  --surface-rim: inset 0 1px 0 0 rgba(255, 255, 255, 0.9), inset 0 0 0 1px rgba(255, 255, 255, 0.4);
  --shadow: 0 0 0 1px rgba(0, 0, 0, 0.2), 0 2px 4px -1px rgba(0, 0, 0, 0.2), 0 8px 16px -4px rgba(0, 0, 0, 0.3), 0 24px 48px -12px rgba(0, 0, 0, 0.45);
  color-scheme: light;
`;
const CHROME_DARK = /* css */ `
  /* Dark chrome, normally over a light page. */
  --bg: rgba(23, 23, 23, 0.84);
  --bg-bar: rgba(23, 23, 23, 0.72);
  --bg-solid: #0a0a0a;
  --bg-raised: #1f1f1f;
  --pop-bg: rgba(20, 20, 20, 0.97);        /* stays below the field even without tone filtering */
  --pop-raised: #141414;
  --field: #1d1d1d;                        /* --fg 14.40:1 */
  --field-edge: rgba(255, 255, 255, 0.08);
  --field-shadow: none;
  --field-muted: #939393;                  /* placeholder and clip 5.49:1 on the field */
  /* Tone-pin the backdrop: white page -> #666 before compositing, so 0.84 alpha lands at #242424. */
  --backdrop: blur(24px) saturate(1.8) brightness(0.4);
  --fg: #ededed;
  --fg2: #c2c2c2;                          /* >= 7.09:1 worst (row-hover over white) */
  --fg3: #a1a1a1;                          /* >= 4.89:1 worst */
  --line: rgba(255, 255, 255, 0.1);
  --line2: rgba(255, 255, 255, 0.16);
  --row: rgba(255, 255, 255, 0.05);
  --row-hover: rgba(255, 255, 255, 0.07);
  --row-on: rgba(255, 255, 255, 0.11);
  --primary: #ededed;
  --primary-fg: #0a0a0a;
  --pressed: rgba(255, 255, 255, 0.14);
  --ring-color: #8f8f8f;
  --ring: 0 0 0 2px var(--bg-solid), 0 0 0 4px var(--ring-color);
  --ok: #128b54;
  --danger: #ff6b6f;                       /* 5.63:1 surface, 4.72:1 on danger-soft */
  --danger-soft: rgba(255, 107, 111, 0.12);
  --hm-changed: #f5a524;
  --surface-edge: rgba(255, 255, 255, 0.1);
  --surface-rim: inset 0 1px 0 0 rgba(255, 255, 255, 0.07);
  --shadow: 0 0 0 1px rgba(0, 0, 0, 0.16), 0 2px 4px -1px rgba(0, 0, 0, 0.12), 0 8px 16px -4px rgba(0, 0, 0, 0.16), 0 24px 48px -12px rgba(0, 0, 0, 0.28);
  color-scheme: dark;
`;
// Page tokens: marks drawn on the page, chosen for contrast against the page itself.
// --hm-annotation is the stroke (>=3:1 against the page); --page-halo separates pins from the page;
// --page-ring is a focused/active pin's ring.
const PAGE_LIGHT = /* css */ `
  --hm-annotation: #e5484d;
  --hm-annotation-soft: rgba(229, 72, 77, 0.1);
  --hm-annotation-faint: rgba(229, 72, 77, 0.05);
  --hm-changed-page: #d97706;
  --hl-line: rgba(229, 72, 77, 0.9);
  --edit-line: #737373; /* neutral: hovering/typing is not yet an annotation */
  --edit-halo: rgba(115, 115, 115, 0.18);
  --page-halo: #ffffff;
  --page-ring: #737373;
  --chip-bg: #171717;
  --chip-fg: #ffffff;
  --chip-fg2: #a1a1a1;
`;
const PAGE_DARK = /* css */ `
  --hm-annotation: #ff6166;
  --hm-annotation-soft: rgba(255, 97, 102, 0.14);
  --hm-annotation-faint: rgba(255, 97, 102, 0.06);
  --hm-changed-page: #f5a524;
  --hl-line: rgba(255, 97, 102, 0.9);
  --edit-line: #a1a1a1;
  --edit-halo: rgba(161, 161, 161, 0.22);
  --page-halo: #0a0a0a;
  --page-ring: #8f8f8f;
  --chip-bg: #ededed;
  --chip-fg: #0a0a0a;
  --chip-fg2: #5c5c5c;
`;

export const css = /* css */ `
:host {
  all: initial !important;
  position: fixed !important;
  inset: 0 !important;
  z-index: 2147483646 !important;
  display: block !important;
  pointer-events: none !important;
  visibility: visible !important;
  opacity: 1 !important;
  transform: none !important;
  filter: none !important;
  contain: layout style !important;

  --font: Geist, "Geist Sans", Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: "Geist Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  --spring: ${SPRING};
  --spring-open: ${SPRING_OPEN};
  --spring-close: ${SPRING_CLOSE};
  --spring-pop: ${SPRING_POP};
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);

  /* Annotation red on the chrome (badges): the filled red carries white digits in both themes
     (white on #d93036 = 4.74:1; #e5484d would be 3.91:1 and fail AA). */
  --hm-annotation-fill: #d93036;
  --hm-annotation-fg: #ffffff;
${CHROME_LIGHT}
${PAGE_LIGHT}
}

/* Two independent themes (src/theme.js sets both on .root):
   data-chrome: the tool's own surfaces (toolbar, collapsed circle, popovers, menus, list, toasts,
     tooltips, the clear-fixed prompt, focus rings). Inverse of the page, or the user's override.
   data-page: marks drawn ON the page (pins, area/hover outlines, edit markers, the
     selector chip). Always the page's own theme, so they contrast with the page, not the chrome. */
.root[data-chrome="dark"] {
${CHROME_DARK}
}
.root[data-page="dark"] {
${PAGE_DARK}
}
/* A theme switch is instant: no colour transitions (style is flushed before this is removed). */
.root[data-theme-switch], .root[data-theme-switch] *, .root[data-theme-switch] *::before, .root[data-theme-switch] *::after { transition: none !important; }

*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
.root {
  font-family: var(--font); font-size: 13px; line-height: 18px; font-weight: 400; letter-spacing: 0;
  color: var(--fg); text-align: left;
  -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; text-rendering: optimizeLegibility;
  -webkit-text-size-adjust: 100%; -webkit-tap-highlight-color: transparent;
}
.ic { display: inline-grid; place-items: center; width: 16px; height: 16px; flex: none; }
.ic svg { display: block; }
button, input, textarea { font: inherit; color: inherit; letter-spacing: inherit; }
button { background: none; border: 0; cursor: pointer; user-select: none; -webkit-user-select: none; }
button[disabled] { cursor: default; opacity: 0.45; }
:focus { outline: none; }
kbd {
  font-family: var(--font); font-size: 11px; line-height: 16px; min-width: 16px; padding: 0 4px;
  display: inline-grid; place-items: center; border-radius: 4px;
  background: var(--row-hover); color: var(--fg2); box-shadow: inset 0 0 0 1px var(--line);
}
.mono { font-family: var(--mono); font-variant-numeric: tabular-nums; }

/* ---------- Surfaces ---------- */
.surface {
  background: var(--bg);
  -webkit-backdrop-filter: var(--backdrop);
  backdrop-filter: var(--backdrop);
  border: 1px solid var(--surface-edge);
  box-shadow: var(--surface-rim), var(--shadow);
  pointer-events: auto;
}
.tbar-shell.surface { background: var(--bg-bar); }
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .surface, .tbar-shell.surface { background: var(--bg-raised); }
}
/* Blur without the tone filter (brightness/contrast unsupported): contrast must not depend on the
   filter, so fall back to the earlier near-opaque surfaces (0.96 light / 0.94 dark). */
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) and (not ((backdrop-filter: brightness(0.4)) or (-webkit-backdrop-filter: brightness(0.4)))) {
  .root { --bg: rgba(255, 255, 255, 0.96); --bg-bar: rgba(255, 255, 255, 0.96); }
  .root[data-chrome="dark"] { --bg: rgba(24, 24, 24, 0.94); --bg-bar: rgba(24, 24, 24, 0.94); }
}
@media (prefers-reduced-transparency: reduce) {
  .surface, .tbar-shell.surface { background: var(--bg-raised); -webkit-backdrop-filter: none; backdrop-filter: none; }
}
@media (prefers-contrast: more) {
  .surface, .tbar-shell.surface { background: var(--bg-raised); -webkit-backdrop-filter: none; backdrop-filter: none; }
  .root { --fg3: var(--fg2); }
}
/* Floating surfaces stay mounted; data-open toggles them so motion is interruptible.
   Position (translate) is never transitioned: it is set in the same frame the surface opens and on
   every scroll/resize, so a surface can't travel from its last spot. Only opacity + scale animate,
   scaling about --origin (the anchor). */
.float {
  position: fixed; left: 0; top: 0;
  opacity: 0; visibility: hidden;
  translate: var(--x, 0px) var(--y, 0px);
  scale: 0.97;
  transform-origin: var(--origin, bottom right);
  transition: opacity 120ms ease, scale 160ms var(--ease-out), visibility 0s linear 160ms;
}
.float:not([data-open]) { pointer-events: none; } /* a closing surface must not eat clicks during its fade */
.float[data-open] {
  opacity: 1; visibility: visible;
  scale: 1;
  transition: opacity 150ms ease, scale 300ms var(--spring), visibility 0s;
}

/* ---------- Toolbar ---------- */
/* Layout box = the fully open pill, always; it never moves on collapse/expand. What you see is
   .tbar-shell (the surface) and .tbar-clip (the controls), which animate the same inset between the pill and a
   36px circle around the glyph. Hit-testing follows both (pointer-events only on them; clip-path clips hits). */
.toolbar {
  position: fixed; left: 0; top: 0; height: 44px;
  display: flex;
  transform: translate(var(--x, 0px), var(--y, 0px));
  touch-action: none; pointer-events: none;
}
.toolbar[data-snapping] { transition: transform 300ms var(--spring); }
.tbar-shell {
  position: absolute; top: 0; right: 0; bottom: 0; left: 0; border-radius: 14px;
  transition-property: top, right, bottom, left, border-radius;
  transition-duration: 350ms; transition-timing-function: var(--spring-open);
}
.tbar-clip {
  position: relative; display: flex; align-items: center; gap: 2px; height: 44px; padding: 6px;
  pointer-events: auto;
  clip-path: inset(0px 0px 0px 0px round 14px);
  transition: clip-path 350ms var(--spring-open);
}
.tbar-tools { display: flex; align-items: center; gap: 2px; }
.toolbar[data-collapsed] .tbar-shell { top: 4px; bottom: 4px; border-radius: 18px; transition-duration: 267ms; transition-timing-function: var(--spring-close); }
.toolbar[data-collapsed][data-side="l"] .tbar-shell { left: 4px; right: calc(100% - 40px); }
.toolbar[data-collapsed][data-side="r"] .tbar-shell { left: calc(100% - 40px); right: 4px; }
.toolbar[data-collapsed] .tbar-clip { transition: clip-path 267ms var(--spring-close); }
.toolbar[data-collapsed][data-side="l"] .tbar-clip { clip-path: inset(4px calc(100% - 40px) 4px 4px round 18px); }
.toolbar[data-collapsed][data-side="r"] .tbar-clip { clip-path: inset(4px 4px 4px calc(100% - 40px) round 18px); }
/* Controls vanish at once on collapse (no transition), and are clip-revealed on expand. */
.toolbar[data-collapsed] .tbar-tools { visibility: hidden; }
.toolbar[data-instant] .tbar-shell, .toolbar[data-instant] .tbar-clip, .toolbar[data-instant] .tbar-ind { transition: none !important; }
.toolbar[data-dragging] .tbar-shell { box-shadow: var(--surface-rim), var(--shadow), 0 24px 48px -12px rgba(0,0,0,0.18); }
.toolbar[data-collapsed]:has(.dot:focus-visible) .tbar-shell { box-shadow: var(--ring), var(--surface-rim), var(--shadow); }
.toolbar[data-collapsed] .dot:focus-visible { box-shadow: none; }

/* Indicator: unresolved notes in this round, on the collapsed circle's top-right. Annotation red. */
.tbar-ind {
  position: absolute; top: 0; left: 27px; pointer-events: none;
  opacity: 0; transform: scale(0);
}
.toolbar[data-side="r"] .tbar-ind { left: calc(100% - 17px); }
.toolbar[data-collapsed][data-has-open] .tbar-ind {
  opacity: 1; transform: scale(1);
  transition: transform 333ms var(--spring-pop) 150ms, opacity 60ms linear 150ms;
}
.tbar-ind .badge {
  position: relative; top: 0; right: auto; display: block;
  min-width: 16px; height: 16px; line-height: 16px; padding: 0 4px;
  background: var(--hm-annotation-fill); color: var(--hm-annotation-fg);
  box-shadow: 0 0 0 1.5px var(--bg-solid);
}
.sep { width: 1px; height: 18px; background: var(--line2); margin: 0 3px; flex: none; }
.tb {
  position: relative; width: 32px; height: 32px; border-radius: 9px;
  display: grid; place-items: center; color: var(--fg2);
  transition: background-color 120ms ease, color 120ms ease, transform 160ms var(--ease-out);
}
@media (hover: hover) and (pointer: fine) { .tb:where(:enabled):hover { background: var(--row-hover); color: var(--fg); } }
.tb:where(:enabled):active { transform: scale(0.94); }
.tb:focus-visible, .dot:focus-visible, .send > button:focus-visible { box-shadow: var(--ring); }
.tb[aria-pressed="true"] { background: var(--pressed); color: var(--fg); }
.badge {
  position: absolute; overflow: hidden; top: 1px; right: 1px; min-width: 15px; height: 15px; padding: 0 4px;
  border-radius: 999px; background: var(--primary); color: var(--primary-fg);
  font-size: 10px; line-height: 15px; font-weight: 600; text-align: center; font-variant-numeric: tabular-nums;
  box-shadow: 0 0 0 1.5px var(--bg-solid); pointer-events: none;
}
.badge:empty { display: none; }
.badge .digit { display: block; }
.badge .digit[data-out] { position: absolute; inset: 0; text-align: center; animation: hm-roll-out 240ms var(--ease-out) forwards; }
.badge .digit[data-in] { animation: hm-roll-in 280ms var(--ease-out); }
@keyframes hm-roll-out { to { transform: translateY(calc(-100% * var(--dir, 1))); filter: blur(3px); opacity: 0; } }
@keyframes hm-roll-in { from { transform: translateY(calc(100% * var(--dir, 1))); filter: blur(3px); opacity: 0; } }
.dot {
  width: 32px; height: 32px; border-radius: 999px; display: grid; place-items: center; color: var(--fg); position: relative; flex: none;
  transition: background-color 120ms ease, transform 160ms var(--ease-out);
}
.dot .ic:last-child, .toolbar:not([data-collapsed]) .dot .ic:first-child { display: none; } /* logo when collapsed, logoOpen when open */
.toolbar:not([data-collapsed]) .dot .ic:last-child { display: inline-grid; }
.dot::after { content: ""; position: absolute; inset: -2px; border-radius: inherit; } /* fills the 36px circle */
@media (hover: hover) and (pointer: fine) { .dot:hover { background: var(--row-hover); } }
.dot { cursor: grab; }
.toolbar[data-dragging] .dot { cursor: grabbing; }
.dot:active { transform: scale(0.94); }
.swap { position: relative; width: 16px; height: 16px; }
.swap > .ic { position: absolute; inset: 0; transition: opacity 150ms ease, transform 200ms var(--ease-out); }
.swap > .ic:last-child { opacity: 0; transform: scale(0.6); }
.swap[data-done] > .ic:first-child { opacity: 0; transform: scale(0.6); }
.swap[data-done] > .ic:last-child { opacity: 1; transform: scale(1); color: var(--fg); }

/* Send split button: primary action of the whole tool. */
.send { display: flex; align-items: center; height: 32px; border-radius: 9px; background: var(--fg); color: var(--bg-solid); margin-left: 2px; }
.send > button { height: 32px; display: flex; align-items: center; gap: 6px; color: inherit; border-radius: 9px; transition: opacity 120ms ease, transform 160ms var(--ease-out); }
.send .go { padding: 0 8px 0 10px; font-size: 12px; font-weight: 500; white-space: nowrap; border-radius: 9px 0 0 9px; }
/* Keep the full toolbar's original hit area and compact breakpoint for short labels. */
.toolbar:not([data-compact]) .send:not([data-guest]) .go { min-width: 118px; justify-content: center; }
:host([data-review-idle]) { display: none !important; }
.send[data-guest] .go { border-radius: 9px; }
.send .go .tname { max-width: 96px; overflow: hidden; text-overflow: ellipsis; }
.send .more { width: 24px; justify-content: center; border-radius: 0 9px 9px 0; box-shadow: inset 1px 0 0 rgba(127,127,127,0.35); }
@media (hover: hover) and (pointer: fine) { .send > button:hover { opacity: 0.86; } }
.send > button:active { transform: scale(0.97); }
.send[data-busy] .go { opacity: 0.6; pointer-events: none; }

/* Compact toolbar (narrow viewports, set by fitToolbar): logo, Point, Text, Copy (icon), More.
   Batch and History, eye, the copy-target chevron and the theme row live in the '⋯ More' menu. The spacing comes from
   --hm-gap (JS shrinks it only if the bar would still overflow). Desktop (no data-compact) is untouched. */
.tb-more { display: none; }
.toolbar[data-compact] .tb-more { display: grid; }
.toolbar[data-compact] :is(.sep, .tb[data-action="history"], .tb[data-action="eye"], .send .more, .send .go .tname) { display: none; }
.toolbar[data-compact] .send { margin-left: 0; }
.toolbar[data-compact] .send .go { width: 32px; padding: 0; justify-content: center; border-radius: 9px; }
@media (min-width: 352px) and (pointer: fine), (min-width: 400px) {
  .toolbar[data-compact] .send[data-guest] .go { width: auto; padding-inline: 8px; }
  .toolbar[data-compact] .send[data-guest] .go .tname { display: block; }
  .toolbar[data-compact] .send[data-guest] .go .swap { display: none; }
}
.toolbar[data-compact] .tbar-clip, .toolbar[data-compact] .tbar-tools { gap: var(--hm-gap, 2px); }
/* Coarse pointers: 44px hit areas. Visuals stay 32px; the gap makes room and an invisible ::before fills it
   (6px above/below reaches the 44px bar edges; half the gap each side). */
.toolbar[data-coarse] .tbar-clip, .toolbar[data-coarse] .tbar-tools { gap: var(--hm-gap, 12px); }
.toolbar[data-coarse] .send > button { position: relative; }
.toolbar[data-coarse] .send .more { width: 44px; }
.toolbar[data-coarse]:not([data-compact]) .send > button::before { content: ""; position: absolute; inset: -6px 0; }
.toolbar[data-coarse] .tb::before,
.toolbar[data-coarse][data-compact] .send > .go::before,
.toolbar[data-coarse] .dot::after { content: ""; position: absolute; top: -6px; bottom: -6px; left: calc(var(--hm-gap, 12px) / -2); right: calc(var(--hm-gap, 12px) / -2); border-radius: 0; }
.hm-safe {
  position: fixed; left: 0; top: 0; width: 0; height: 0; visibility: hidden; pointer-events: none;
  padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
}

/* Tooltip */
.tip {
  position: fixed; left: 0; top: 0; display: flex; align-items: center; gap: 6px;
  height: 26px; padding: 0 4px 0 8px; border-radius: 8px;
  background: var(--bg-raised); color: var(--fg); font-size: 12px; white-space: nowrap;
  border: 1px solid var(--surface-edge); box-shadow: var(--surface-rim), var(--shadow); pointer-events: none;
  opacity: 0; transform: translate(var(--x), var(--y)); transition: opacity 100ms ease;
}
.tip:not(:has(kbd)) { padding-right: 8px; }
.tip[data-open] { opacity: 1; }
.tip[data-hint]:not([data-open]) { transition: none; }

/* ---------- Catcher, highlight, drawing ---------- */
.catcher { position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; display: none; }
.catcher[data-on] { display: block; }
.catcher[data-mode="text"] { cursor: text; }
/* Edit text: neutral hover outline (chrome), neutral ring while typing, red marks once recorded. */
.ehl, .ering, .emark { position: fixed; left: 0; top: 0; pointer-events: none; display: none; }
.ehl[data-on], .ering[data-on] { display: block; }
.ehl { border-radius: 4px; outline: 1.5px dashed var(--edit-line); }
.ering { border-radius: 4px; box-shadow: 0 0 0 1.5px var(--edit-line), 0 0 0 4px var(--edit-halo); }
.emarks .emark { display: block; background: var(--hm-annotation-faint); border-bottom: 1.5px dashed var(--hm-annotation); border-radius: 2px 2px 0 0; }
.emarks .emark[data-active] { background: var(--hm-annotation-soft); border-bottom-style: solid; }
.chip {
  position: fixed; left: 0; top: 0; display: none; align-items: center; gap: 6px;
  max-width: min(440px, calc(100vw - 16px)); height: 22px; padding: 0 7px; border-radius: 6px;
  background: var(--chip-bg); color: var(--chip-fg); font: 500 11px/22px var(--mono);
  white-space: nowrap; pointer-events: none; box-shadow: 0 4px 12px rgba(0,0,0,0.16);
}
.chip[data-on] { display: flex; }
.chip .sel { overflow: hidden; text-overflow: ellipsis; }
.chip .dim { color: var(--chip-fg2); flex: none; font-variant-numeric: tabular-nums; }
.drawing, .exit-area, .outline { position: fixed; left: 0; top: 0; pointer-events: none; }
.drawing { display: none; border-radius: 4px; border: 1.5px dashed var(--hm-annotation); background: var(--hm-annotation-soft); }
.drawing[data-on] { display: block; }
.exit-area, .outline { border-radius: 3px; box-shadow: 0 0 0 1.5px var(--hm-annotation); background: var(--hm-annotation-soft); }
.exit-area, .outline[data-mark] { border-radius: 4px; box-shadow: none; border: 1.5px dashed var(--hm-annotation); background: var(--hm-annotation-faint); }
.outline[data-mark][data-active] { border-style: solid; background: var(--hm-annotation-soft); }
/* Saved areas are hit targets outside modes (in modes the catcher hit-tests them). Hover / a focused
   pin: solid border plus a 1px ring, no geometry change. Never while collapsed or leaving. */
.root:not([data-mode]):not([data-collapsed]) .outline[data-mark] { pointer-events: auto; cursor: pointer; }
.outline[data-mark][data-hover],
.root:not([data-mode]):not([data-collapsed]) .outline[data-mark]:hover { border-style: solid; box-shadow: 0 0 0 1px var(--hm-annotation); }
.catcher[data-area] { cursor: pointer; }
.catcher[data-mode="point"] { touch-action: pinch-zoom; }
.catcher[data-mode="point"][data-area] { cursor: grab; }
.area-handles { position: fixed; left: 0; top: 0; pointer-events: none; }
/* On small screens even an inset popover can meet the edge of a large area. */
.area-handles:has(~ .pop[data-open]) { z-index: 2; }
.root:is([data-marks-hidden], [data-peek], [data-collapsed]) .area-handles { display: none; }
.area-handle {
  position: absolute; translate: -50% -50%; width: 24px; height: 24px;
  display: grid; place-items: center; pointer-events: auto; touch-action: none;
}
.area-handle::after {
  content: ""; width: 8px; height: 8px; border-radius: 50%;
  background: var(--hm-annotation-fill); box-shadow: 0 0 0 1.5px white, 0 0 0 2px #222;
}
@media (pointer: coarse) {
  .area-handle { width: 44px; height: 44px; }
}

/* ---------- Pins ---------- */
.pins { isolation: isolate; }
.pin, .exit-pin {
  z-index: 2;
  position: fixed; left: 0; top: 0; min-width: 18px; height: 18px; padding: 0 2px;
  display: grid; place-items: center; pointer-events: auto;
  --ink: var(--hm-annotation-fill);
  --drop: 0 3px 8px rgba(0,0,0,0.28);
  --halo: 0 0 0 2px #fff, 0 0 0 3px rgba(10,10,10,0.85);
  background: var(--ink); color: var(--hm-annotation-fg);
  font: 600 10px/1 var(--font); font-variant-numeric: tabular-nums;
  box-shadow: var(--halo), var(--drop);
  /* Individual translate keeps scale local to the pin. */
  translate: var(--x) var(--y);
  border-radius: 999px;
  transition: box-shadow 120ms ease, background-color 120ms ease;
}
/* Bodies sit next to their anchor, never on it (placement in pinplace.js): data-q is the quadrant
   (u/d, r/l) and the sharp corner faces the anchor. Point pins add a 6px tip dot exactly on the
   recorded point at --tx/--ty; a leader joins body and dot only when the body was pushed further out.
   Scale (enter/exit/hover) is about the body's centre; a point pin's about its tip, so the dot never moves. */
:is(.pin, .exit-pin)[data-kind="point"] { transform-origin: var(--tx, 50%) var(--ty, 50%); }
:is(.pin, .exit-pin)[data-q="ur"] { border-radius: 999px 999px 999px 3px; }
:is(.pin, .exit-pin)[data-q="ul"] { border-radius: 999px 999px 3px 999px; }
:is(.pin, .exit-pin)[data-q="dr"] { border-radius: 3px 999px 999px 999px; }
:is(.pin, .exit-pin)[data-q="dl"] { border-radius: 999px 3px 999px 999px; }
:is(.pin, .exit-pin)[data-kind="point"]::after {
  content: ""; position: absolute; left: calc(var(--tx, -8px) - 3px); top: calc(var(--ty, 26px) - 3px); width: 6px; height: 6px; border-radius: 999px;
  background: var(--ink); box-shadow: 0 0 0 1.5px #fff, 0 0 0 2px #222; pointer-events: none;
}
:is(.pin, .exit-pin)[data-lead]::before {
  content: ""; position: absolute; left: var(--lx); top: calc(var(--ly) - 0.5px); width: var(--ll); height: 1px;
  background: var(--ink); box-shadow: 0 0 0 0.5px #fff; transform-origin: 0 50%; rotate: var(--la); pointer-events: none;
}
@media (hover: hover) and (pointer: fine) {
  .pin:hover:not([data-dragging], [data-settling], [data-active]) { scale: 1.06; }
}
.pin > span { animation: pin-in 250ms var(--spring); display: block; }
.pin:is([data-active], [data-highlight], :focus-visible), .edge:focus-visible { outline: 3px solid var(--page-ring); outline-offset: 6px; }
.grip {
  --grip: 32px; --grip-in: 10px;
  --ax: var(--grip-in); --ay: var(--grip-in);
  position: fixed; z-index: 1; left: calc(0px - var(--ax)); top: calc(0px - var(--ay));
  width: var(--grip); height: var(--grip); display: none; pointer-events: none;
}
.grip[data-q$="r"] { --ax: calc(var(--grip) - var(--grip-in)); }
.grip[data-q^="d"] { --ay: calc(var(--grip) - var(--grip-in)); }
.root:not([data-peek], [data-marks-hidden], [data-collapsed]) .pin[data-movable]:not([data-hidden]) + .grip {
  display: block; pointer-events: auto; touch-action: none; cursor: grab;
}
.grip::after {
  content: ""; position: absolute; left: calc(var(--ax) - 8px); top: calc(var(--ay) - 8px);
  box-sizing: border-box; width: 16px; height: 16px; border-radius: 50%; border: 1px solid var(--hm-annotation);
  opacity: 0; transition: opacity 120ms ease; pointer-events: none;
}
@media (hover: hover) and (pointer: fine) {
  .pin:not([data-dragging]) + .grip:hover::after { opacity: 0.7; }
}
@media (pointer: coarse) {
  .grip { --grip: 44px; --grip-in: 12px; }
  .pin:not([data-dragging]) + .grip::after { opacity: 0.35; }
}
.pin[data-movable]:not([data-kind="point"]) { touch-action: none; cursor: grab; }
.root[data-dragging], .root[data-dragging] * { cursor: grabbing !important; }
.root .pin:is([data-dragging], [data-settling]) { scale: none; transition: none; z-index: 3; }
.root .pin[data-dragging] { pointer-events: none; }
.pin:is([data-dragging], [data-settling])::before, .pin:is([data-dragging], [data-settling])::after { display: none; }
.root .pins .pin[data-dragging] { opacity: 1; --drop: 0 10px 22px rgba(0,0,0,0.32); }
.drag-dot, .drag-line { position: fixed; pointer-events: none; background: var(--hm-annotation-fill); }
.drag-line { left: 0; top: -0.5px; width: 1px; height: 1px; transform-origin: 0 50%; }
.drag-dot { left: -3px; top: -3px; width: 6px; height: 6px; border-radius: 50%; box-shadow: 0 0 0 1.5px var(--page-halo); z-index: 2; }
.pin[data-hidden] { display: none; }
:is(.pin, .exit-pin)[data-copied] { background: #fff; color: var(--ink); box-shadow: var(--halo), inset 0 0 0 2px var(--ink), var(--drop); }
.pin-badge { position: absolute; inset: 0; border-radius: inherit; pointer-events: none; }
.pin-badge::after {
  position: absolute; right: -6px; top: -6px; width: 12px; height: 12px; border-radius: 50%;
  background: var(--ink); color: #fff; box-shadow: 0 0 0 1px #fff; font: bold 11px/12px var(--font);
}
:is(.pin, .exit-pin)[data-copied] .pin-badge::after { content: "↗"; }
:is(.pin, .exit-pin) .cd { display: none; position: absolute; top: -3px; left: -3px; width: 8px; height: 8px; border-radius: 99px; background: var(--hm-changed-page); box-shadow: 0 0 0 1.5px #fff; }
:is(.pin, .exit-pin)[data-changed] .cd { display: block; }
:is(.pin, .exit-pin)[data-q="dl"] .pin-badge::after, .pin[data-q="dr"] .cd { top: auto; bottom: -6px; }
.edge {
  position: fixed; left: 50%; translate: -50% 0; min-width: 44px; height: 28px; padding: 0 12px; border-radius: 99px;
  pointer-events: auto; background: var(--chip-bg); color: var(--chip-fg); font-weight: 600; box-shadow: 0 2px 8px rgba(0,0,0,0.25);
}
@media (pointer: coarse) { .edge { height: 44px; } }
.root:is([data-marks-hidden], [data-peek], [data-collapsed]) .edge { display: none; }
.pin, .outline[data-mark] { transition: box-shadow 120ms ease, background-color 120ms ease, opacity 180ms ease, scale 180ms var(--ease-out); }
@keyframes pin-in { from { opacity: 0; scale: 0.6; } to { opacity: 1; scale: 1; } }

/* ---------- Panels ---------- */
.panel { width: 328px; max-width: calc(100vw - 16px); border-radius: 14px; display: flex; flex-direction: column; max-height: min(640px, calc(100vh - 88px)); }
.panel-head { display: flex; align-items: center; gap: 8px; height: 46px; padding: 0 6px 0 12px; flex: none; }
.panel-title { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.panel-title b { font-weight: 600; font-size: 13px; line-height: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.panel-title span { font-size: 11px; line-height: 14px; color: var(--fg3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.panel-body { overflow-y: auto; overscroll-behavior: contain; padding: 0 8px 8px; scrollbar-width: thin; display: flex; flex-direction: column; gap: 4px; }
.panel-foot { display: flex; align-items: center; gap: 4px; padding: 8px; flex: none; border-top: 1px solid var(--line); }
.panel-foot .resolve-all { margin-left: auto; }
.panel[data-history] { height: min(568px, calc(100vh - 88px)); }
.panel[data-history] .panel-body { flex: 1; padding-top: 4px; scroll-padding-block: 4px; }
.panel[data-history] .item { flex: none; }
.history-note {
  flex: none; display: grid; grid-template-columns: minmax(0, 1fr) 16px; gap: 3px 8px; width: 100%; padding: 8px 10px;
  border-radius: 8px; background: var(--row); text-align: left; font-size: 12px; line-height: 17px;
}
.history-note > .ic { grid-area: 1 / 2 / 3; align-self: center; rotate: -90deg; color: var(--fg3); }
.history-note:focus-visible { box-shadow: var(--ring); }
@media (hover: hover) and (pointer: fine) { .history-note:hover { background: var(--row-hover); } }
.history-note:active { background: var(--row-on); }
.history-note .n { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; overflow-wrap: anywhere; }
.history-note .when { color: var(--fg3); font-size: 11px; line-height: 15px; font-variant-numeric: tabular-nums; }
.history-note .when, .history-status, .history-actions .btn > span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.history-note b { font-weight: 500; color: var(--fg2); }
.history-note .muted, .history-content.muted { color: var(--fg3); }
.history-note:active :is(.when, .muted, .ic) { color: var(--fg2); }

.history-preview {
  position: fixed; pointer-events: none; border-radius: 4px; background: var(--hm-annotation-soft);
  box-shadow: inset 0 0 0 2px var(--hm-annotation), 0 0 0 1px var(--page-halo);
}
.history-preview[data-kind="point"] {
  border-radius: 50%; background: var(--hm-annotation); box-shadow: 0 0 0 2px var(--page-halo), 0 0 0 6px var(--hm-annotation-soft);
}
.history-preview .num {
  position: absolute; padding: 0 7px; white-space: nowrap; background: var(--hm-annotation-fill); color: var(--hm-annotation-fg);
  box-shadow: 0 0 0 2px #fff, 0 0 0 3px rgba(10,10,10,0.85), 0 3px 8px rgba(0,0,0,0.28);
}

.history-detail { flex: none; display: flex; flex-direction: column; gap: 10px; padding: 0 4px 4px; overflow-wrap: anywhere; }
.history-heading { display: flex; align-items: center; gap: 6px; margin-left: -4px; }
.history-heading h3 { font-size: 13px; font-weight: 600; }
.history-heading .ib { width: 32px; height: 32px; }
.history-heading .ic { rotate: 90deg; }
.history-content { white-space: pre-wrap; user-select: text; padding: 10px; border-radius: 8px; background: var(--row); }
.history-files { list-style: none; display: grid; gap: 4px; }
.history-files li { display: flex; gap: 6px; align-items: flex-start; font-size: 12px; }
.history-files .ic { color: var(--fg3); }
.history-dates, .history-status, .history-actions small { color: var(--fg2); font-size: 11px; line-height: 16px; font-variant-numeric: tabular-nums; }
.history-dates:empty, .history-status:empty { display: none; }
.history-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.history-actions b { width: 100%; font-size: 12px; font-weight: 600; }
.history-actions .btn { max-width: 100%; }
.history-actions [aria-pressed="true"] { background: var(--row-on); outline: 1px solid var(--fg3); outline-offset: -1px; }
@media (pointer: coarse) {
  .history-heading .ib { width: 44px; height: 44px; }
  .history-actions .btn { min-height: 44px; }
}
.ib {
  width: 28px; height: 28px; border-radius: 8px; display: grid; place-items: center; color: var(--fg2); flex: none;
  transition: background-color 120ms ease, color 120ms ease;
}
@media (hover: hover) and (pointer: fine) { .ib:hover { background: var(--row-hover); color: var(--fg); } }
.ib:focus-visible { box-shadow: var(--ring); }
.ib.sm { width: 22px; height: 22px; border-radius: 6px; }
.ib.danger { color: var(--danger); }
@media (hover: hover) and (pointer: fine) { .ib.danger:hover { background: var(--danger-soft); color: var(--danger); } }
.ib[disabled] { opacity: 0.45; }
.btn {
  height: 30px; padding: 0 10px; border-radius: 8px; display: inline-flex; align-items: center; gap: 6px;
  font-size: 12px; font-weight: 500; color: var(--fg); background: var(--row); white-space: nowrap;
  transition: background-color 120ms ease, transform 160ms var(--ease-out);
}
@media (hover: hover) and (pointer: fine) { .btn:hover { background: var(--row-hover); } }
.btn:active { transform: scale(0.97); }
.btn:focus-visible { box-shadow: var(--ring); }
.btn.primary { background: var(--fg); color: var(--bg-solid); }
@media (hover: hover) and (pointer: fine) { .btn.primary:hover { background: var(--fg); opacity: 0.88; } }
.btn.primary kbd { background: transparent; color: inherit; opacity: 0.7; box-shadow: inset 0 0 0 1px currentColor; }
.btn.ghost { background: transparent; color: var(--fg2); }
@media (hover: hover) and (pointer: fine) { .btn.ghost:hover { background: var(--row-hover); color: var(--fg); } }
.btn.danger { color: var(--danger); background: transparent; padding: 0 8px; }
@media (hover: hover) and (pointer: fine) { .btn.danger:hover { background: var(--danger-soft); } }

/* DialKit-style rows: a label on the left, a value or control on the right, on a quiet surface. */
.row {
  display: flex; align-items: center; gap: 8px; min-height: 32px; padding: 0 4px 0 10px; border-radius: 8px;
  background: var(--row); font-size: 12px; color: var(--fg2);
}
.row > .l { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.row > .v { font-family: var(--mono); font-variant-numeric: tabular-nums; color: var(--fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 62%; }
.actions { display: flex; gap: 4px; }
.act {
  height: 32px; border-radius: 8px; background: var(--row); color: var(--fg); font-size: 12px; font-weight: 500;
  display: flex; align-items: center; justify-content: center; gap: 6px; padding: 0 12px; white-space: nowrap;
  transition: background-color 120ms ease, transform 160ms var(--ease-out);
}
.act .ic { color: var(--fg2); }
@media (hover: hover) and (pointer: fine) { .act:hover { background: var(--row-hover); } }
.act:active { transform: scale(0.97); }
.act:focus-visible { box-shadow: var(--ring); }

/* Note composer. Only the caret signals typing. Buttons retain their own focus rings. */
.composer {
  --text-inset: 12px;
  position: relative; display: flex; flex-direction: column; cursor: text;
  background: var(--field); border: 1px solid var(--field-edge); border-radius: 8px; box-shadow: var(--field-shadow);
}
.note {
  display: block; width: 100%; min-height: 48px; max-height: 180px; resize: none;
  padding: 10px var(--text-inset) 2px; border-radius: 0; border: 0; box-shadow: none;
  background: transparent; color: var(--fg); caret-color: var(--fg); font-size: 13px; line-height: 18px;
}
.note::placeholder { color: var(--field-muted); opacity: 1; }
.composer-bar { display: flex; align-items: center; padding: 4px 6px 6px; gap: 4px; }
.attach { width: 28px; height: 28px; padding: 0; background: transparent; color: var(--field-muted); }
.attach .ic { color: inherit; }
@media (hover: hover) and (pointer: fine) { .attach:hover { color: var(--fg); } }
@media (pointer: coarse) {
  .composer { --text-inset: 14px; }
  .composer-bar { padding: 4px; }
  .attach { width: 36px; height: 36px; }
}
@media (prefers-contrast: more) { .composer { --field-muted: var(--fg2); } }

/* Attachments */
.thumbs { display: flex; flex-wrap: wrap; gap: 6px; }
.thumbs:empty { display: none; }
.thumb {
  position: relative; width: 64px; height: 48px; border-radius: 7px; overflow: hidden; flex: none;
  background: var(--row); box-shadow: inset 0 0 0 1px var(--line);
}
.thumb img, .thumb video { width: 100%; height: 100%; object-fit: cover; display: block; }
.thumb .kind { position: absolute; left: 3px; bottom: 3px; height: 14px; padding: 0 4px; border-radius: 4px; font: 600 9px/14px var(--mono); background: rgba(0,0,0,0.6); color: #fff; }
.thumb .tools { position: absolute; top: 2px; right: 2px; display: flex; gap: 2px; opacity: 0; transition: opacity 120ms ease; }
.thumb:hover .tools, .thumb:focus-within .tools { opacity: 1; }
.thumb .tools button { width: 18px; height: 18px; border-radius: 5px; display: grid; place-items: center; background: rgba(0,0,0,0.62); color: #fff; }
.thumb .tools .ic, .thumb .tools svg { width: 12px; height: 12px; }
.thumb .tools button:focus-visible { box-shadow: var(--ring); }
.thumbs.sm .thumb { width: 36px; height: 26px; border-radius: 5px; }
.thumbs.sm .thumb .kind, .thumbs.sm .thumb .tools { display: none; }
/* Documents (PDF, Markdown, any file): a compact card instead of a preview. */
.thumb[data-file] { width: auto; min-width: 120px; max-width: 248px; display: flex; align-items: center; gap: 8px; padding: 0 8px; }
.thumb[data-file] > .ic { color: var(--fg2); flex: none; display: grid; }
.thumb[data-file] .fmeta { min-width: 0; flex: 1; display: flex; flex-direction: column; }
.thumb[data-file] .fname { font-size: 12px; line-height: 16px; color: var(--fg); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.thumb[data-file] .fsub { font: 11px/14px var(--mono); color: var(--fg3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-variant-numeric: tabular-nums; }
.thumbs.sm .thumb[data-file] { width: auto; min-width: 0; max-width: 132px; padding: 0 6px; gap: 4px; }
.thumbs.sm .thumb[data-file] .fname { font-size: 11px; line-height: 14px; }
.composer .thumbs { padding: 6px var(--text-inset) 2px; max-height: 164px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
.composer .thumb { cursor: default; }
.composer .thumb .tools { top: 4px; right: 4px; gap: 4px; }
/* Let a document share a row with a preview. Reserve space for Remove even before hover. */
.composer .thumb[data-file] { flex: 1 1 168px; min-width: 0; max-width: 100%; padding-inline-end: 30px; }
.composer .thumb[data-file] .tools { bottom: 4px; align-items: center; }
@media (hover: none) {
  .composer .thumb .tools { opacity: 1; }
  .composer .thumb[data-file] { padding-inline-end: 34px; }
  .composer .thumb .tools button { width: 24px; height: 24px; }
}
.drop[data-over]::after {
  content: "Drop files"; position: absolute; inset: 0; border-radius: 8px; display: grid; place-items: center;
  background: var(--row-on); color: var(--fg); font-size: 12px; font-weight: 500;
  box-shadow: inset 0 0 0 1.5px var(--ring-color); pointer-events: none;
}

/* ---------- Popover ---------- */
.pop {
  --bg: var(--pop-bg); --bg-raised: var(--pop-raised);
  width: 340px; max-width: calc(100vw - 16px); border-radius: 16px; padding: 8px;
  display: flex; flex-direction: column; gap: 8px;
}
/* Keep the controls reachable where a tall note meets the toolbar. Preserve other open dialogs and toasts. */
.pop[data-open]:not(:has(~ .float[data-open])) { z-index: 1; }
.pop-head { display: flex; align-items: center; gap: 8px; min-height: 28px; padding-left: 4px; }
.num {
  min-width: 20px; height: 20px; padding: 0 5px; border-radius: 999px; background: var(--primary); color: var(--primary-fg);
  font-size: 11px; font-weight: 600; line-height: 20px; text-align: center; flex: none; font-variant-numeric: tabular-nums;
}
.target { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.target b { font-size: 12px; line-height: 16px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.target span { font: 11px/14px var(--mono); color: var(--fg3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pop .rev .rev-l { white-space: normal; text-wrap: balance; overflow-wrap: anywhere; }
.pop-foot { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.pop-foot .primary { margin-left: auto; }
.pop-foot .primary kbd { padding: 0; font-weight: 400; box-shadow: none; }
/* Text edit: before/after of the changed segment. Neutral, like a code diff in the chrome. */
.pdiff { display: flex; flex-direction: column; gap: 1px; border-radius: 8px; overflow: hidden; font: 12px/17px var(--mono); }
.pdiff:empty { display: none; }
.pdiff .dl { display: flex; gap: 8px; padding: 5px 10px; background: var(--row); color: var(--fg); }
.pdiff .dl .sg { flex: none; width: 8px; color: var(--fg3); }
.pdiff .dl .tx { min-width: 0; overflow-wrap: anywhere; white-space: pre-wrap; max-height: 68px; overflow-y: auto; }
.pdiff .del .tx { color: var(--fg2); text-decoration: line-through; text-decoration-color: var(--fg3); }
.pdiff .dattr { padding: 3px 10px 5px; background: var(--row); color: var(--fg3); font: 11px/14px var(--font); }
.item .meta .n.edit { font-family: var(--mono); font-size: 11px; line-height: 16px; -webkit-line-clamp: 2; }

/* ---------- List / history ---------- */
.tabs { display: flex; gap: 2px; padding: 2px; border-radius: 9px; background: var(--row); margin: 0 0 4px; }
.tabs button { flex: 1; height: 26px; border-radius: 7px; font-size: 12px; color: var(--fg2); display: flex; align-items: center; justify-content: center; gap: 6px; }
.tabs button[aria-selected="true"] { background: var(--bg-raised); color: var(--fg); box-shadow: 0 1px 2px rgba(0,0,0,0.08), inset 0 0 0 1px var(--line); }
.tabs button:focus-visible { box-shadow: var(--ring); }
.empty { padding: 20px 12px; text-align: center; color: var(--fg2); font-size: 12px; line-height: 18px; }
.empty b { display: block; color: var(--fg); font-weight: 600; margin-bottom: 6px; font-size: 13px; }
.steps { display: grid; gap: 4px; margin-top: 10px; text-align: left; }
.steps .row { color: var(--fg); }
.steps .row kbd { margin-left: auto; }
.steps .n { width: 18px; height: 18px; border-radius: 99px; display: grid; place-items: center; background: var(--row-on); color: var(--fg2); font-size: 11px; font-weight: 600; flex: none; }
.item {
  display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 8px; border-radius: 8px; text-align: left;
  background: var(--row); transition: background-color 100ms ease;
}
@media (hover: hover) and (pointer: fine) { .item:hover { background: var(--row-hover); } }
.item:focus-visible { box-shadow: var(--ring); }
.item .num { margin-top: 1px; }
.item .meta { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.item .meta .s { font: 11px/15px var(--mono); color: var(--fg3); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item .meta .n { font-size: 12px; line-height: 17px; color: var(--fg); display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.item .meta .n.muted { color: var(--fg3); }
.item[data-detached] .num { background: var(--fg3); }

/* Menu (send targets) */
.menu, .omenu { width: 320px; max-width: calc(100vw - 16px); border-radius: 14px; padding: 4px; }
.menu-label { font-size: 11px; line-height: 14px; color: var(--fg3); padding: 6px 8px 4px; }
.mi { width: 100%; min-height: 44px; display: flex; align-items: center; gap: 10px; padding: 6px 8px; border-radius: 9px; color: var(--fg); text-align: left; }
.mi > .ic { color: var(--fg2); align-self: flex-start; margin-top: 1px; }
.mi .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
.mi .t { font-size: 12px; line-height: 16px; font-weight: 500; white-space: nowrap; }
.mi .d { color: var(--fg3); font-size: 11px; line-height: 14px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow-wrap: anywhere; }
.mi .ck { width: 16px; height: 16px; flex: none; color: var(--fg); }
.mi:focus-visible, .mi:hover { background: var(--row-hover); }
.mi:focus-visible { box-shadow: inset 0 0 0 2px var(--ring-color); }
.mi[disabled] { opacity: 0.45; }
.menu-sep { height: 1px; margin: 4px 4px; background: var(--line); }
/* Theme override at the foot of the Copy menu: Auto (inverse of the page) · Light · Dark. */
.theme-row { display: flex; align-items: center; gap: 8px; margin: 4px -4px 0; padding: 6px 6px 2px 12px; border-top: 1px solid var(--line); }
.theme-l { flex: 1; font-size: 11px; line-height: 14px; color: var(--fg3); }
.seg { display: flex; gap: 2px; padding: 2px; border-radius: 9px; background: var(--row); }
.seg button { height: 24px; padding: 0 8px; border-radius: 7px; font-size: 12px; color: var(--fg2); white-space: nowrap; transition: background-color 120ms ease, color 120ms ease; }
@media (hover: hover) and (pointer: fine) { .seg button:hover { color: var(--fg); } }
.seg button[aria-checked="true"] { background: var(--bg-raised); color: var(--fg); box-shadow: 0 1px 2px rgba(0,0,0,0.08), inset 0 0 0 1px var(--line); }
.seg button:focus-visible { box-shadow: var(--ring); }

/* Round state: tags in the list and section headings. */
.tag { display: inline-flex; align-items: center; gap: 3px; height: 16px; padding: 0 5px; border-radius: 5px; font-size: 10px; line-height: 16px; font-weight: 500; background: var(--row-on); color: var(--fg2); white-space: nowrap; }
.tag[data-tone="changed"] { color: var(--fg); box-shadow: inset 0 0 0 1px var(--hm-changed); }
.tag[data-tone="changed"]::before { content: ""; width: 6px; height: 6px; border-radius: 9px; background: var(--hm-changed); }
.tags { display: flex; flex-wrap: wrap; gap: 4px; }
.sec { font-size: 11px; line-height: 14px; color: var(--fg3); padding: 10px 4px 4px; display: flex; align-items: center; gap: 6px; }
/* Route sections in the list: the route in mono, its open-note count, the current one marked. */
.sec.route { color: var(--fg2); }
.sec.route .rt { font-family: var(--mono); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sec.route .rc { font-variant-numeric: tabular-nums; color: var(--fg3); }
.sec.route .rh { margin-left: auto; height: 16px; padding: 0 6px; border-radius: 5px; font-size: 10px; line-height: 16px; font-weight: 500; background: var(--row-on); color: var(--fg); }
.sec.route[data-current] .rt { color: var(--fg); }
.irow { display: flex; align-items: flex-start; gap: 4px; }
.irow > .item { flex: 1; min-width: 0; }
.irow > .ib { margin-top: 6px; flex: none; }
.delete-confirm {
  position: fixed; inset: auto auto max(8px, calc(100vh - var(--y) - var(--anchor-height) + 8px)) calc(var(--x) + 8px);
  max-width: calc(100vw - 32px); max-height: calc(100vh - 16px);
  border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 6px;
  color: var(--fg); background: var(--bg-raised);
}
.delete-confirm b { font-size: 13px; line-height: 18px; font-weight: 600; }
.delete-confirm p { margin: 0; font-size: 12px; line-height: 17px; color: var(--fg2); }
.delete-confirm::backdrop { background: transparent; }
.delete-confirm .actions { justify-content: flex-end; gap: 8px; margin-top: 6px; }
:is(.panel-foot, .delete-confirm) .btn:active { transform: none; }
.root:has(.toolbar:is([data-compact], [data-coarse])) :is(.panel-foot, .delete-confirm) button { min-width: 44px; min-height: 44px; }

/* ---------- Clear fixed items prompt ----------
   Neutral chrome (never annotation red). Positioned instantly with the untransitioned translate of
   .float; it enters with opacity + a 6px rise from the toolbar side (--dy), no scale. */
.fixp {
  display: flex; align-items: center; gap: 6px; min-height: 44px; max-width: min(460px, calc(100vw - 16px));
  padding: 6px 6px 6px 10px; border-radius: 12px; font-size: 12px; line-height: 16px;
  scale: 1; transform: translateY(var(--dy, 6px));
  transition: opacity 120ms ease, transform 160ms var(--ease-out), visibility 0s linear 160ms;
}
.fixp[data-open] { scale: 1; transform: none; transition: opacity 160ms ease, transform 240ms var(--ease-out), visibility 0s; }
.fixp .fx-ic { width: 20px; height: 20px; border-radius: 999px; display: grid; place-items: center; flex: none; background: var(--row-on); color: var(--fg); }
.fixp .fx-ic .ic, .fixp .fx-ic svg { width: 12px; height: 12px; }
.fixp .fx-tx { display: flex; flex-direction: column; min-width: 0; margin-right: 6px; }
.fixp .fx-tx b { font-weight: 600; color: var(--fg); white-space: nowrap; }
.fixp .fx-tx span { font-size: 11px; line-height: 14px; color: var(--fg3); white-space: nowrap; font-variant-numeric: tabular-nums; }
.fixp .btn { height: 28px; }
/* Review bar inside the popover: which flagged note this is, and the two decisions. */
.rev { display: flex; align-items: center; gap: 6px; padding: 4px 4px 4px 10px; border-radius: 8px; background: var(--row); font-size: 12px; color: var(--fg); }
.rev .rev-dot { width: 6px; height: 6px; border-radius: 9px; background: var(--fg2); flex: none; }
.rev[data-level="changed"] .rev-dot { background: var(--hm-changed); }
.rev .rev-l { font-variant-numeric: tabular-nums; white-space: nowrap; }
.rev .grow { flex: 1; }
.rev .btn { height: 26px; padding: 0 8px; }

/* ---------- Toast ---------- */
.toast { display: flex; align-items: center; gap: 8px; min-height: 38px; max-width: min(460px, calc(100vw - 16px)); padding: 6px 6px 6px 12px; border-radius: 12px; font-size: 12px; line-height: 16px; }
.toast:not(:has(.btn)) { padding-right: 12px; }
.toast:has(.btn + .btn) { flex-wrap: wrap; }
.toast:has(.btn + .btn) .msg { flex-basis: 160px; }
.toast .msg { flex: 1; min-width: 0; }
.toast .msg small { display: block; color: var(--fg3); font: 11px/15px var(--mono); overflow-wrap: anywhere; }
.toast .ic { color: var(--fg); }
.toast[data-tone="error"] .ic { color: var(--danger); }
.toast .btn { height: 26px; padding: 0 8px; }

/* ---------- Visibility ---------- */
/* ⌥⇧D hides everything; nothing of ours is rendered or hit-testable. */
.root[data-hidden-all] { display: none !important; }
/* H / eye button (persisted) and holding '.' (peek): the marks drawn on the page fade out fast. */
.pins, .marks, .emarks { transition: opacity 100ms ease, visibility 0s linear 0s; }
.root:is([data-marks-hidden], [data-peek]) :is(.pins, .marks, .emarks) { opacity: 0; visibility: hidden; transition: opacity 100ms ease, visibility 0s linear 100ms; }
.root:is([data-marks-hidden], [data-peek]) :is(.pin, .outline[data-mark]) { pointer-events: none !important; }
.tb[data-action="eye"] .ic:last-child, .tb[data-action="eye"][aria-pressed="true"] .ic:first-child { display: none; }
.tb[data-action="eye"][aria-pressed="true"] .ic:last-child { display: inline-grid; }
/* Collapsed count while annotations are hidden: outlined instead of filled. */
.tbar-ind[data-muted] .badge { background: var(--bg-solid); color: var(--fg); box-shadow: 0 0 0 1.5px var(--bg-solid), inset 0 0 0 1.5px var(--hm-annotation-fill); }

.sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

@media (prefers-reduced-motion: reduce) {
  .tip[data-hint] { transition: none; }
  .float, .float[data-open] { scale: 1; }
  .float { transition: opacity 120ms ease, visibility 0s linear 120ms; }
  .fixp, .fixp[data-open] { transform: none; }
  .float[data-open] { transition: opacity 120ms ease, visibility 0s; }
  .toolbar[data-snapping] { transition: none; }
  .tbar-shell, .tbar-clip, .toolbar[data-collapsed] .tbar-shell, .toolbar[data-collapsed] .tbar-clip, .toolbar[data-collapsed][data-has-open] .tbar-ind { transition: none; }
  .badge .digit[data-out], .badge .digit[data-in] { animation: none; }
  .badge .digit[data-out] { display: none; }
  .dot { transition: none; }
  .dot:active { transform: none; }
  .pin > span { animation: none; }
  .pin, .grip::after, .outline[data-mark] { transition: none; }
  .pins, .marks, .emarks, .root:is([data-marks-hidden], [data-peek]) :is(.pins, .marks, .emarks) { transition: none; }
  .tb, .btn, .act, .send > button, .swap > .ic { transition: none; }
  .tb:active, .btn:active, .act:active, .send > button:active { transform: none; }
}
`;
