/*! hitmark v0.5.0-rc.1 | MIT */
(() => {
  // src/history.js
  function historyNotes(batches, currentRound) {
    const groups = /* @__PURE__ */ new Map();
    const time = (b) => b.completedAt || b.copiedAt || 0;
    for (const batch of [...batches].sort((a, b) => time(b) - time(a))) {
      batch.annotations.forEach((a, index) => {
        const key = "note:" + restoreId({ ann: a, batchId: batch.id, index });
        if (!groups.has(key)) groups.set(key, { key, versions: [] });
        const ann = {
          ...a,
          route: a.route || batch.route || batch.page?.route || "/",
          targets: a.targets?.length ? a.targets : a.selector ? [{ selector: a.selector }] : [],
          attachments: a.attachments || [],
          note: a.note || ""
        };
        const resolved = Number.isFinite(a.resolved) && a.resolved > 0 && Number.isFinite(new Date(a.resolved).getTime());
        groups.get(key).versions.push({
          batchId: batch.id,
          round: batch.round ?? null,
          earlier: !!batch.round && batch.round < currentRound,
          index,
          number: Number.isInteger(a.number) && a.number > 0 ? a.number : index + 1,
          at: resolved ? a.resolved : time(batch),
          resolved,
          ann
        });
      });
    }
    for (const { versions } of groups.values()) {
      versions.sort((a, b) => b.at - a.at || (a.batchId === b.batchId ? b.index - a.index : 0));
    }
    return [...groups.values()];
  }
  var snapshotLabel = (v) => v.earlier ? "Round " + v.round + " \xB7 #" + v.number : "#" + v.number + (v.round ? "" : " \xB7 Legacy");
  function snapshotText({ note, edit, kind }) {
    const s = edit?.segment;
    const diff = s && "\u201C" + (s.before ?? "") + "\u201D \u2192 \u201C" + (s.after ?? "") + "\u201D";
    const fallback = { point: "Untitled point", area: "Untitled area", element: "Untitled element", text: "Text edit" };
    return [diff, note?.trim() && note].filter(Boolean).join("\n") || fallback[kind] || "Untitled note";
  }
  function canRestore(a) {
    const p = a[a.kind];
    if (a.kind === "point" || a.kind === "area")
      return Number.isFinite(p?.x) && Number.isFinite(p?.y) && (a.kind === "point" || Number.isFinite(p.w) && p.w > 0 && Number.isFinite(p.h) && p.h > 0);
    return !!a.targets[0]?.selector && (a.kind === "element" || a.kind === "text" && !!a.edit?.segment);
  }
  function sameOriginPath(route, origin) {
    if (typeof route !== "string" || !/^\/(?![\/\\])/.test(route)) return false;
    try {
      return new URL(route, origin).origin === origin;
    } catch {
      return false;
    }
  }
  function restoredNote(version, at) {
    const { batchId, round, ann } = version;
    const copy = JSON.parse(JSON.stringify(ann, (k, v) => k.startsWith("_") ? void 0 : v));
    for (const k of ["number", "draft", "copiedAt", "changed", "detached", "resolved", "fixed", "fp"]) delete copy[k];
    return { ...copy, id: restoreId(version), restoredFrom: { batchId, round, number: version.number, at } };
  }
  var restoreId = ({ ann, batchId, index, number }) => ann.id || "legacy_" + encodeURIComponent(batchId) + "_" + (index == null ? number : index + 1);

  // src/css.js
  var SPRING = "linear(0, 0.067, 0.215, 0.393, 0.565, 0.714, 0.832, 0.918, 0.976, 1.012, 1.031, 1.038, 1.037, 1.032, 1.026, 1.019, 1.013, 1.008, 1.004, 1.002, 1)";
  var SPRING_OPEN = "linear(0, 0.069, 0.216, 0.386, 0.547, 0.683, 0.792, 0.872, 0.928, 0.966, 0.989, 1.002, 1.009, 1.011, 1.011, 1.009, 1.008, 1.006, 1.004, 1.003, 1.002, 1)";
  var SPRING_CLOSE = "linear(0, 0.106, 0.31, 0.516, 0.686, 0.811, 0.896, 0.948, 0.979, 0.995, 1.002, 1.005, 1.005, 1.004, 1.003, 1.002, 1)";
  var SPRING_POP = "linear(0, 0.123, 0.373, 0.631, 0.838, 0.975, 1.048, 1.074, 1.071, 1.054, 1.034, 1.017, 1.005, 0.998, 0.995, 0.994, 0.995, 0.997, 0.998, 0.999, 1)";
  var CHROME_LIGHT = (
    /* css */
    `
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
`
  );
  var CHROME_DARK = (
    /* css */
    `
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
`
  );
  var PAGE_LIGHT = (
    /* css */
    `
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
`
  );
  var PAGE_DARK = (
    /* css */
    `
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
`
  );
  var css = (
    /* css */
    `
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
.toolbar:not([data-compact], [data-icons]) .send:not([data-guest]) .go { min-width: 118px; justify-content: center; }
:host([data-review-idle]) { display: none !important; }
.send[data-guest] .go { border-radius: 9px; }
.send .go .tname { max-width: 96px; overflow: hidden; text-overflow: ellipsis; }
.send .more { width: 24px; justify-content: center; border-radius: 0 9px 9px 0; box-shadow: inset 1px 0 0 rgba(127,127,127,0.35); }
@media (hover: hover) and (pointer: fine) { .send > button:hover { opacity: 0.86; } }
.send > button:active { transform: scale(0.97); }
.send[data-busy] .go { opacity: 0.6; pointer-events: none; }

/* Icons keep the split button. Compact moves secondary actions into More. */
.tb-more { display: none; }
.toolbar[data-compact] .tb-more { display: grid; }
.toolbar[data-compact] :is(.tb[data-action="history"], .tb[data-action="eye"], .send .more) { display: none; }
.toolbar:is([data-icons], [data-compact]) .sep { display: none; }
.toolbar:is([data-icons], [data-compact]) .send { margin-left: 0; }
.toolbar:is([data-icons], [data-compact=""]) .send .go .tname { display: none; }
.toolbar[data-icons] .send .go { width: 44px; padding: 0; justify-content: center; }
.toolbar[data-compact="share"] .send .go { width: 132px; padding: 0; justify-content: center; }
.toolbar[data-compact=""] .send .go { width: 32px; padding: 0; justify-content: center; border-radius: 9px; }
.toolbar[data-compact] .tbar-clip, .toolbar[data-compact] .tbar-tools { gap: var(--hm-gap, 2px); }
/* 44px targets: split buttons extend vertically only, other controls fill half the gap on each side. */
.toolbar:is([data-coarse], [data-icons], [data-compact="share"]) :is(.tbar-clip, .tbar-tools) { gap: var(--hm-gap, 12px); }
.toolbar:is([data-coarse], [data-icons]) .send .more { width: 44px; }
.toolbar:is([data-coarse], [data-icons]) .send > button { position: relative; }
.toolbar:is([data-coarse], [data-icons]):not([data-compact]) .send > button::before { content: ""; position: absolute; inset: -6px 0; }
.toolbar:is([data-coarse], [data-icons]) .tb::before,
.toolbar[data-coarse][data-compact] .send > .go::before,
.toolbar:is([data-coarse], [data-icons]) .dot::after { content: ""; position: absolute; top: -6px; bottom: -6px; left: calc(var(--hm-gap, 12px) / -2); right: calc(var(--hm-gap, 12px) / -2); border-radius: 0; }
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
:is(.pin, .exit-pin)[data-copied] .pin-badge::after { content: "\u2197"; }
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
/* Theme override at the foot of the Copy menu: Auto (inverse of the page) \xB7 Light \xB7 Dark. */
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
.root:has(.toolbar:is([data-compact], [data-icons], [data-coarse])) :is(.panel-foot, .delete-confirm) button { min-width: 44px; min-height: 44px; }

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
/* \u2325\u21E7D hides everything; nothing of ours is rendered or hit-testable. */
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
`
  );

  // src/icons.js
  var P = {
    point: '<path d="M8 2.75a5.25 5.25 0 1 1-2.6 9.8l-2.65.7.7-2.65A5.25 5.25 0 0 1 8 2.75Z"/><path d="M8 5.75v4.5M5.75 8h4.5"/>',
    element: '<path d="M2.75 5V3.75a1 1 0 0 1 1-1H5M11 2.75h1.25a1 1 0 0 1 1 1V5M5 13.25H3.75a1 1 0 0 1-1-1V11M7.25 2.75h1.5M2.75 7.25v1.5"/><path d="M8.25 8.25 13.25 10l-2.5.75-.75 2.5Z"/>',
    // Edit text (shortcut T): a type-tool T: cap bar with ticks at both ends, stem, short foot.
    text: '<path d="M3.25 4.75v-1.5h9.5v1.5M8 3.25v9.5M6.25 12.75h3.5"/>',
    area: '<path d="M2.75 5V3.75a1 1 0 0 1 1-1H5M11 2.75h1.25a1 1 0 0 1 1 1V5M13.25 11v1.25a1 1 0 0 1-1 1H11M5 13.25H3.75a1 1 0 0 1-1-1V11"/><path d="M7.25 2.75h1.5M7.25 13.25h1.5M2.75 7.25v1.5M13.25 7.25v1.5"/>',
    list: '<path d="M6 4.25h7.5M6 8h7.5M6 11.75h7.5"/><path d="M2.75 4.25h.5M2.75 8h.5M2.75 11.75h.5"/>',
    copy: '<rect x="5.25" y="5.25" width="8" height="8" rx="1.75"/><path d="M10.75 5.25V4.5a1.75 1.75 0 0 0-1.75-1.75H4.5A1.75 1.75 0 0 0 2.75 4.5V9a1.75 1.75 0 0 0 1.75 1.75h.75"/>',
    check: '<path d="m3.25 8.5 3 3 6.5-7"/>',
    trash: '<path d="M2.75 4.5h10.5M6.25 4.5V3.25h3.5V4.5M4.25 4.5l.6 8.25a1 1 0 0 0 1 .95h4.3a1 1 0 0 0 1-.95l.6-8.25"/>',
    close: '<path d="m4.25 4.25 7.5 7.5M11.75 4.25l-7.5 7.5"/>',
    chevron: '<path d="m4.5 6.25 3.5 3.5 3.5-3.5"/>',
    // hitmark glyph v2 'pin on the mark' (glyph 1: sharp pin on a tape chip; hitmark-final-v2/icons-snippet.js). Solid marks: the path
    // overrides icon()'s stroke. logo -> collapsed circle (10-unit pin + 3-px tape chip, top-right clear for the badge), logoOpen -> open toolbar (8-unit pin + 2-px chip).
    logo: '<path fill="currentColor" stroke="none" d="M5 5A5 5 0 1 1 10 10L4.25 10.75ZM0 12H7V15H0Z"/>',
    logoOpen: '<path fill="currentColor" stroke="none" d="M6 5A4 4 0 1 1 10 9L5.4 9.6ZM1 11H6V13H1Z"/>',
    json: '<path d="M5.5 2.75H5A1.5 1.5 0 0 0 3.5 4.25V6.5L2.5 8l1 1.5v2.25A1.5 1.5 0 0 0 5 13.25h.5M10.5 2.75h.5a1.5 1.5 0 0 1 1.5 1.5V6.5l1 1.5-1 1.5v2.25a1.5 1.5 0 0 1-1.5 1.5h-.5"/>',
    undo: '<path d="M5.5 6.75H10a2.75 2.75 0 0 1 0 5.5H7.25"/><path d="m7.75 4.25-2.5 2.5 2.5 2.5"/>',
    clip: '<path d="m13 7.25-5.1 5.1a3 3 0 0 1-4.25-4.25l5.3-5.3a2 2 0 0 1 2.83 2.83l-5.3 5.3a1 1 0 0 1-1.42-1.41L10 4.6"/>',
    download: '<path d="M8 2.75v7.5M5 7.5l3 3 3-3"/><path d="M2.75 10.75v1a1.5 1.5 0 0 0 1.5 1.5h7.5a1.5 1.5 0 0 0 1.5-1.5v-1"/>',
    send: '<path d="M13.25 2.75 6.75 9.25"/><path d="M13.25 2.75 9.25 13.25l-2.5-4-4-2.5Z"/>',
    history: '<path d="M2.75 8a5.25 5.25 0 1 0 1.54-3.71"/><path d="M2.75 2.75v2.5h2.5"/><path d="M8 5.25V8l1.75 1.25"/>',
    // Annotation visibility: an eye (almond + pupil) and the same eye struck through.
    eye: '<path d="M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8Z"/><circle cx="8" cy="8" r="2"/>',
    eyeOff: '<path d="M6.5 3.95A6.4 6.4 0 0 1 8 3.75C12 3.75 14.25 8 14.25 8a11.3 11.3 0 0 1-1.55 2.1M10.75 11.6A5.7 5.7 0 0 1 8 12.25C4 12.25 1.75 8 1.75 8a11.4 11.4 0 0 1 2.6-3.05"/><path d="M6.6 6.6a2 2 0 0 0 2.8 2.8"/><path d="m2.75 2.75 10.5 10.5"/>',
    // More (overflow menu on narrow screens): three dots, filled.
    dots: '<circle cx="3.5" cy="8" r="1.1"/><circle cx="8" cy="8" r="1.1"/><circle cx="12.5" cy="8" r="1.1"/>',
    plus: '<path d="M8 3.25v9.5M3.25 8h9.5"/>',
    folder: '<path d="M2.75 4.5a1.25 1.25 0 0 1 1.25-1.25h2.5l1.5 1.5H12a1.25 1.25 0 0 1 1.25 1.25v5.5A1.25 1.25 0 0 1 12 12.75H4a1.25 1.25 0 0 1-1.25-1.25Z"/>',
    file: '<path d="M9.25 2.75H5a1.25 1.25 0 0 0-1.25 1.25v8A1.25 1.25 0 0 0 5 13.25h6A1.25 1.25 0 0 0 12.25 12V5.75Z"/><path d="M9.25 2.75v3h3M6.25 8.75h3.5M6.25 10.75h2"/>',
    resend: '<path d="M13.25 8a5.25 5.25 0 1 1-1.54-3.71"/><path d="M13.25 2.75v2.5h-2.5"/>'
  };
  function icon(name, size = 16) {
    const span = document.createElement("span");
    span.className = "ic";
    span.setAttribute("aria-hidden", "true");
    const filled = name === "dots";
    span.innerHTML = `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="${filled ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${P[name] || ""}</svg>`;
    return span;
  }

  // src/dom.js
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === "class") el.className = v;
        else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (k === "html") el.innerHTML = v;
        else if (k in el && typeof v !== "string") el[k] = v;
        else el.setAttribute(k, v === true ? "" : String(v));
      }
    }
    append(el, children);
    return el;
  }
  function append(el, children) {
    for (const c of children) {
      if (c == null || c === false) continue;
      if (Array.isArray(c)) append(el, c);
      else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
  }
  var clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  var platform = typeof navigator === "undefined" ? "" : navigator.userAgentData && navigator.userAgentData.platform || navigator.platform || navigator.userAgent || "";
  var isMac = /mac|iphone|ipad|ios/i.test(platform);
  var modKey = isMac ? "\u2318" : "Ctrl";
  var altKey = isMac ? "\u2325" : "Alt";
  var undoKeys = isMac ? "\u2318Z" : "Ctrl+Z";
  var redoKeys = isMac ? "\u21E7\u2318Z" : "Ctrl+Y";
  function isUndoKey(e) {
    if (e.altKey) return null;
    const k = (e.key || "").toLowerCase();
    if (isMac) {
      if (!e.metaKey || e.ctrlKey || k !== "z") return null;
      return e.shiftKey ? "redo" : "undo";
    }
    if (!e.ctrlKey || e.metaKey) return null;
    if (k === "z") return e.shiftKey ? "redo" : "undo";
    if (k === "y" && !e.shiftKey) return "redo";
    return null;
  }
  function prefersReducedMotion() {
    return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  function isEditableEvent(e) {
    const t = e.composedPath && e.composedPath()[0] || e.target;
    if (!t || t.nodeType !== 1) return false;
    if (t.isContentEditable) return true;
    const tag = t.tagName;
    if (tag === "TEXTAREA" || tag === "SELECT") return true;
    if (tag === "INPUT") return !/^(checkbox|radio|button|submit|reset|range|color|file)$/i.test(t.type);
    return false;
  }

  // src/inspect.js
  var esc = (s) => typeof CSS !== "undefined" && CSS.escape ? CSS.escape(s) : String(s).replace(/[^\w-]/g, "\\$&");
  var attrStr = (s) => String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  var GENERATED_ID = /^(:r[\w:]*:?|«r\w+»|radix-|headlessui-|react-aria|mui-|rc-|ember\d)|\d{4,}|[a-f0-9]{8,}|[A-Za-z0-9]{6,}_\d/;
  var GENERATED_CLASS = /^(css|sc|jsx|emotion|styled|svelte|astro|tw)-[\w-]*\d|^[A-Za-z0-9]+_[\w-]+__(?=[\w-]*[A-Z0-9])[\w-]{5}$|^_[\w-]{5,}$|(?=[a-f]*\d)[a-f0-9]{6,}/;
  var SIMPLE_CLASS = /^-?[a-zA-Z_][\w-]*$/;
  var TEST_ATTRS = ["data-testid", "data-test-id", "data-test", "data-cy", "data-qa", "data-component", "data-slot", "aria-label", "name", "role"];
  function isUnique(doc, sel, el) {
    try {
      const all = doc.querySelectorAll(sel);
      return all.length === 1 && all[0] === el;
    } catch {
      return false;
    }
  }
  function stableClasses(el) {
    return [...el.classList].filter((c) => SIMPLE_CLASS.test(c) && c.length <= 32 && !GENERATED_CLASS.test(c));
  }
  function segment(el) {
    const tag = el.localName;
    let seg = tag;
    const cls = stableClasses(el).slice(0, 2);
    if (cls.length) seg += cls.map((c) => "." + esc(c)).join("");
    const parent = el.parentElement;
    if (parent) {
      const same2 = [...parent.children].filter((s) => s.localName === tag);
      if (same2.length > 1) {
        const matching = cls.length ? same2.filter((s) => cls.every((c) => s.classList.contains(c))) : same2;
        if (matching.length > 1) seg += `:nth-of-type(${same2.indexOf(el) + 1})`;
      }
    }
    return seg;
  }
  var LANDMARKS = /* @__PURE__ */ new Set(["header", "nav", "main", "footer", "aside", "form", "dialog", "section", "article"]);
  var LANDMARK_ROLES = /* @__PURE__ */ new Set(["banner", "navigation", "main", "contentinfo", "complementary", "form", "dialog", "region", "search", "toolbar", "tablist", "menu", "menubar", "listbox", "grid", "table"]);
  function anchorFor(el, doc) {
    if (el.id && !GENERATED_ID.test(el.id) && isUnique(doc, "#" + esc(el.id), el)) return "#" + esc(el.id);
    for (const a of ["data-testid", "data-test-id", "data-test", "data-cy", "data-qa", "data-component"]) {
      const v = el.getAttribute(a);
      if (v && v.length <= 60) {
        const s = `${el.localName}[${a}="${attrStr(v)}"]`;
        if (isUnique(doc, s, el)) return s;
      }
    }
    const tag = el.localName;
    const role = el.getAttribute("role");
    if (LANDMARKS.has(tag) || role && LANDMARK_ROLES.has(role)) {
      const cands = [tag];
      const cls = stableClasses(el).slice(0, 2);
      if (cls.length) cands.push(tag + cls.map((c) => "." + esc(c)).join(""));
      if (role) cands.push(`${tag}[role="${attrStr(role)}"]`);
      const label = el.getAttribute("aria-label");
      if (label && label.length <= 60) cands.push(`${tag}[aria-label="${attrStr(label)}"]`);
      for (const s of cands) if (isUnique(doc, s, el)) return s;
    }
    return null;
  }
  function robustSelector(el) {
    if (!el || el.nodeType !== 1) return "";
    const doc = el.ownerDocument;
    if (el === doc.documentElement) return "html";
    if (el === doc.body) return "body";
    const own = anchorFor(el, doc);
    if (own) return own;
    for (const a of TEST_ATTRS) {
      if (a === "role" && LANDMARK_ROLES.has(el.getAttribute("role"))) continue;
      const v = el.getAttribute(a);
      if (v && v.length <= 60) {
        const s = `${el.localName}[${a}="${attrStr(v)}"]`;
        if (isUnique(doc, s, el)) return s;
      }
    }
    const parts = [segment(el)];
    for (let cur = el.parentElement; cur && cur !== doc.documentElement; cur = cur.parentElement) {
      const anchor = cur === doc.body ? "body" : anchorFor(cur, doc);
      if (anchor) {
        const s = [anchor, ...parts].join(" > ");
        if (isUnique(doc, s, el)) return s;
      }
      parts.unshift(cur === doc.body ? "body" : segment(cur));
    }
    const full = ["html", ...parts].join(" > ");
    return full;
  }
  var hex2 = (n) => Math.round(n).toString(16).padStart(2, "0");
  function parseColor(c) {
    const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(c || "");
    if (!m) return null;
    let a = m[4] == null ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
    return { r: +m[1], g: +m[2], b: +m[3], a };
  }
  function colorStr(c) {
    const p = parseColor(c);
    if (!p) return c || "";
    if (p.a >= 1) return `#${hex2(p.r)}${hex2(p.g)}${hex2(p.b)}`;
    return `rgba(${p.r}, ${p.g}, ${p.b}, ${+p.a.toFixed(2)})`;
  }
  var firstFamily = (f) => (String(f || "").split(",")[0] || "").trim().replace(/^["']|["']$/g, "");
  function styleOf(el) {
    if (!el || el.nodeType !== 1) return null;
    const cs = getComputedStyle(el);
    const out = {
      color: colorStr(cs.color),
      background: null,
      bgFrom: null,
      fontFamily: firstFamily(cs.fontFamily),
      fontSize: cs.fontSize,
      lineHeight: cs.lineHeight,
      fontWeight: cs.fontWeight,
      letterSpacing: cs.letterSpacing
    };
    for (let n = el; n; n = n.parentElement) {
      const ns = n === el ? cs : getComputedStyle(n);
      const p = parseColor(ns.backgroundColor);
      const img = ns.backgroundImage && ns.backgroundImage !== "none";
      if (p && p.a > 0 || img) {
        out.background = p && p.a > 0 ? colorStr(ns.backgroundColor) : "none";
        if (img) out.backgroundImage = /gradient/.test(ns.backgroundImage) ? "gradient" : "image";
        if (n !== el) out.bgFrom = robustSelector(n);
        break;
      }
    }
    if (!out.background) out.background = "transparent", out.bgFrom = "canvas (no ancestor sets a background; browser default)";
    return out;
  }
  var vpArea = () => innerWidth * innerHeight;
  function isContainer(el) {
    if (!el || el.nodeType !== 1) return false;
    const doc = el.ownerDocument;
    if (el === doc.body || el === doc.documentElement) return true;
    const r = el.getBoundingClientRect();
    return r.width * r.height > 0.5 * vpArea();
  }
  var distTo = (r, x, y) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
  var LEAF = /^(img|svg|video|canvas|input|textarea|select|button|picture|iframe|hr|progress|meter)$/;
  var textLeaf = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) && ![...el.children].some((c) => c.localName !== "br" && c.localName !== "wbr");
  function nearestMeaningful(x, y, { near = 24, far = 160, skip = () => false, root = document.body } = {}) {
    let best = null;
    const seen = /* @__PURE__ */ new Set();
    const consider = (el, rects, once = true) => {
      if (once) {
        if (seen.has(el)) return;
        seen.add(el);
      }
      if (skip(el) || isContainer(el)) return;
      let d = Infinity;
      for (const r of rects) if (r.width && r.height) d = Math.min(d, distTo(r, x, y));
      if (!(d <= far)) return;
      const c = { el, d, distance: Math.round(d), leaf: textLeaf(el) };
      const better = !best || c.distance < best.distance || c.distance === best.distance && (c.leaf !== best.leaf ? c.leaf : c.d < best.d);
      if (better) best = c;
    };
    const boxes = (el) => [...el.getClientRects()];
    const box2 = { left: x - far, right: x + far, top: y - far, bottom: y + far };
    const hits = (r) => r.right >= box2.left && r.left <= box2.right && r.bottom >= box2.top && r.top <= box2.bottom;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => node.nodeType === 1 && (skip(node) || /^(script|style|template|noscript|head)$/.test(node.localName)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    });
    const range = document.createRange();
    let n = 0;
    for (let node = walker.nextNode(); node && n < 8e3; node = walker.nextNode(), n++) {
      if (node.nodeType === 3) {
        if (!node.data.trim() || !node.parentElement) continue;
        const p = node.parentElement;
        if (seen.has(p)) continue;
        range.selectNodeContents(node);
        const runs = [...range.getClientRects()];
        if (!runs.some(hits)) continue;
        const own = boxes(p);
        const holds = own.some((r) => within(r, x, y));
        consider(p, holds ? runs : own, !holds);
      } else if (LEAF.test(node.localName)) {
        const own = boxes(node);
        if (own.some(hits)) consider(node, own);
      }
    }
    if (!best) return null;
    return { el: best.el, distance: best.distance, within: best.distance <= near };
  }
  var within = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  var blockish = (el) => !/^inline/.test(getComputedStyle(el).display);
  var layoutKids = (el, skip) => [...el.children].filter((c) => !skip(c) && !/^(script|style|template|noscript|link|meta|br|wbr)$/.test(c.localName));
  function isHollowHit(el, x, y, { skip = () => false } = {}) {
    if (!el || el.nodeType !== 1 || LEAF.test(el.localName)) return false;
    const kids = layoutKids(el, skip);
    if (!kids.length || !kids.some(blockish)) return false;
    if (kids.some((c) => within(c.getBoundingClientRect(), x, y))) return false;
    const range = document.createRange();
    for (const n of el.childNodes) {
      if (n.nodeType !== 3 || !n.data.trim()) continue;
      range.selectNodeContents(n);
      for (const r of range.getClientRects()) if (within(r, x, y)) return false;
    }
    return true;
  }
  function insertionAt(el, x, y, { skip = () => false } = {}) {
    const kids = layoutKids(el, skip).map((c) => ({ el: c, r: c.getBoundingClientRect() })).filter((k) => k.r.width || k.r.height);
    if (!kids.length) return null;
    const row = kids.filter((k) => k.r.top < y && k.r.bottom > y);
    let axis = "y";
    let prev;
    let next;
    if (row.length) {
      axis = "x";
      prev = row.filter((k) => k.r.right <= x).sort((a, b) => b.r.right - a.r.right)[0];
      next = row.filter((k) => k.r.left >= x).sort((a, b) => a.r.left - b.r.left)[0];
    } else {
      prev = kids.filter((k) => k.r.bottom <= y).sort((a, b) => b.r.bottom - a.r.bottom)[0];
      next = kids.filter((k) => k.r.top >= y).sort((a, b) => a.r.top - b.r.top)[0];
    }
    if (!prev && !next) return null;
    const side = (k, gap) => k && { selector: robustSelector(k.el), tag: k.el.localName, text: visibleText(k.el, 40), gap: Math.round(gap) };
    return {
      container: robustSelector(el),
      axis,
      prev: side(prev, prev && (axis === "x" ? x - prev.r.right : y - prev.r.bottom)),
      next: side(next, next && (axis === "x" ? next.r.left - x : next.r.top - y))
    };
  }
  function visibleText(el, max = 80) {
    let t = "";
    if (el.localName === "input" || el.localName === "textarea") t = el.value || el.placeholder || "";
    else if (el.localName === "img") t = el.alt || "";
    else t = el.innerText || el.textContent || "";
    t = t.replace(/\s+/g, " ").trim();
    if (!t) t = el.getAttribute("aria-label") || el.getAttribute("title") || "";
    return t.length > max ? t.slice(0, max - 1).trimEnd() + "\u2026" : t;
  }
  function shortPath(file) {
    if (!file) return file;
    const f = String(file).replace(/^webpack-internal:\/\/\/(\(\w+\)\/)?/, "").replace(/^file:\/\//, "").replace(/\?.*$/, "");
    const i = f.search(/\/(src|app|pages|components|lib)\//);
    return i >= 0 ? f.slice(i + 1) : f.split("/").slice(-3).join("/");
  }
  var SKIP_NAMES = /^(Fragment|Suspense|StrictMode|Profiler|Provider|Consumer|Context|ForwardRef|Memo|Anonymous|InnerLayoutRouter|OuterLayoutRouter|RenderFromTemplateContext|ScrollAndFocusHandler|RedirectBoundary|NotFoundBoundary|ErrorBoundary|LoadingBoundary|HotReload|Router|AppRouter|ServerRoot)$/;
  function fiberName(t) {
    if (!t || typeof t === "string") return null;
    return t.displayName || t.name || t.render && (t.render.displayName || t.render.name) || t.type && (t.type.displayName || t.type.name) || null;
  }
  function componentInfo(el) {
    const out = {};
    const sentry = el.closest && el.closest("[data-sentry-component]");
    if (sentry) {
      out.name = sentry.getAttribute("data-sentry-component");
      const f = sentry.getAttribute("data-sentry-source-file");
      if (f) out.source = f;
    }
    const dc = el.closest && el.closest("[data-component]");
    if (dc && !out.name) out.name = dc.getAttribute("data-component");
    let node = el;
    let key = null;
    for (let i = 0; node && i < 6 && !key; i++) {
      key = Object.keys(node).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
      if (!key) node = node.parentElement;
    }
    if (key) {
      let f = node[key];
      const names = [];
      let source = null;
      for (let guard = 0; f && guard < 400 && names.length < 4; guard++) {
        const n = fiberName(f.type);
        if (n && !SKIP_NAMES.test(n) && names[names.length - 1] !== n) names.push(n);
        if (!source && f._debugSource && f._debugSource.fileName) source = `${shortPath(f._debugSource.fileName)}:${f._debugSource.lineNumber}`;
        f = f.return;
      }
      if (names.length) {
        out.framework = "React";
        if (!out.name) out.name = names[0];
        out.stack = names.slice().reverse().join(" \u203A ");
      }
      if (source && !out.source) out.source = source;
    }
    if (!out.framework) {
      let n = el;
      for (let i = 0; n && i < 6; i++, n = n.parentElement) {
        const inst = n.__vueParentComponent;
        if (inst && inst.type) {
          out.framework = "Vue";
          const name = inst.type.__name || inst.type.name;
          if (name && !out.name) out.name = name;
          if (inst.type.__file && !out.source) out.source = shortPath(inst.type.__file);
          break;
        }
      }
    }
    if (!out.framework && el.__svelte_meta && el.__svelte_meta.loc) {
      const loc = el.__svelte_meta.loc;
      out.framework = "Svelte";
      if (!out.source) out.source = `${shortPath(loc.file)}:${loc.line}`;
    }
    return Object.keys(out).length ? out : null;
  }
  function boxOf(el) {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x), y: Math.round(r.y + window.scrollY), w: Math.round(r.width), h: Math.round(r.height) };
  }
  function describe(el, { style = false, container: hollow = false } = {}) {
    const attrs = {};
    for (const a of ["data-testid", "data-test", "data-cy", "role", "aria-label", "href", "type", "name"]) {
      const v = el.getAttribute(a);
      if (v) attrs[a] = v.length > 80 ? v.slice(0, 79) + "\u2026" : v;
    }
    const container = hollow || isContainer(el);
    const out = {
      selector: robustSelector(el),
      tag: el.localName,
      id: el.id || "",
      classes: [...el.classList],
      attrs,
      // Containers (body/html, or more than half the viewport) get a short text sample only.
      text: visibleText(el, container ? 60 : 80),
      component: componentInfo(el),
      box: boxOf(el)
    };
    if (container) out.container = true;
    if (style) out.style = styleOf(el);
    return out;
  }
  var isMeaningful = (el) => LEAF.test(el.localName) || !!visibleText(el, 8);
  var interArea = (a, r) => Math.max(0, Math.min(a.right, r.right) - Math.max(a.left, r.left)) * Math.max(0, Math.min(a.bottom, r.bottom) - Math.max(a.top, r.top));
  var sigClasses = (el) => stableClasses(el).slice(0, 2).map((c) => "." + esc(c)).join("");
  var indexIn = (el) => [...el.parentElement.children].indexOf(el) + 1;
  function commonAncestor(els) {
    if (!els.length) return null;
    let a = els[0].parentElement;
    while (a && !els.every((e) => a.contains(e))) a = a.parentElement;
    return a;
  }
  function edgeHint(els, r) {
    const fx = [];
    const fy = [];
    const sides = /* @__PURE__ */ new Set();
    for (const el of els) {
      const b = el.getBoundingClientRect();
      fx.push(Math.max(0, Math.min(b.right, r.right) - Math.max(b.left, r.left)) / b.width);
      fy.push(Math.max(0, Math.min(b.bottom, r.bottom) - Math.max(b.top, r.top)) / b.height);
      const rtl = getComputedStyle(el).direction === "rtl";
      const startEdge = rtl ? r.right >= b.right - 4 : r.left <= b.left + 4;
      const endEdge = rtl ? r.left <= b.left + 4 : r.right >= b.right - 4;
      sides.add(startEdge && !endEdge ? "leading" : endEdge && !startEdge ? "trailing" : "middle");
    }
    const x = Math.max(...fx);
    const y = Math.max(...fy);
    const each = els.length > 1 ? " of each" : "";
    if (x < 0.5 && sides.size === 1) {
      const side = [...sides][0];
      const el = els[0];
      const b = el.getBoundingClientRect();
      const px = Math.round(Math.max(...els.map((e) => {
        const q = e.getBoundingClientRect();
        return Math.min(q.right, r.right) - Math.max(q.left, r.left);
      })));
      let hint = side === "middle" ? `covers only a vertical strip (${px}px wide) through the middle${each}` : `${side} edge only: the first ${px}px${each} (${Math.round(b.width)}px wide)`;
      if (side === "leading") {
        const before = getComputedStyle(el, "::before");
        const marker = el.localName === "li" && getComputedStyle(el).listStyleType !== "none";
        if (before.content && before.content !== "none" && before.content !== "normal") hint += ", where the ::before bullet / icon sits";
        else if (marker) hint += ", where the list bullets sit";
        else hint += ", the leading icon / bullet area";
      }
      return hint;
    }
    if (y < 0.5) return `covers only a horizontal strip (${Math.round(y * 100)}% of the height${each})`;
    if (x < 0.95) return `covers ${Math.round(x * 100)}% of the width${each}`;
    return "";
  }
  function overlapsIn(container, rect, { skip = () => false, limit = 3e3 } = {}) {
    const r = { left: rect.left, top: rect.top, right: rect.left + rect.w, bottom: rect.top + rect.h };
    const rArea = Math.max(1, rect.w * rect.h);
    const cands = [];
    const all = container.querySelectorAll("*");
    for (let i = 0; i < all.length && i < limit; i++) {
      const el = all[i];
      if (skip(el) || /^(script|style|template|noscript|br|wbr)$/.test(el.localName)) continue;
      const b = el.getBoundingClientRect();
      if (!b.width || !b.height) continue;
      const inter = interArea(b, r);
      if (inter < 16) continue;
      cands.push({ el, inter, elFrac: inter / (b.width * b.height), areaFrac: inter / rArea });
    }
    const byEl = new Map(cands.map((c) => [c.el, c]));
    const groups = /* @__PURE__ */ new Map();
    const add = (key, kind, c) => {
      if (!groups.has(key)) groups.set(key, { key, kind, members: [] });
      groups.get(key).members.push(c);
    };
    for (const c of cands) {
      const p = c.el.parentElement;
      if (!p) continue;
      const sig = c.el.localName + sigClasses(c.el);
      add(`s|${robustKey(p)}|${sig}`, "siblings", c);
      if (p.parentElement && container.contains(p.parentElement)) add(`c|${robustKey(p.parentElement)}|${p.localName}|${sig}|${indexIn(c.el)}`, "cousins", c);
    }
    const items = [];
    for (const c of cands) if (c.elFrac >= 0.4 || c.areaFrac >= 0.5) items.push({ members: [c], kind: "single" });
    for (const g of groups.values()) {
      if (g.members.length < 2) continue;
      const sum = g.members.reduce((s, m) => s + m.inter, 0) / rArea;
      if (sum >= 0.3 || g.members.every((m) => m.elFrac >= 0.4)) items.push({ members: g.members, kind: g.kind, sum });
    }
    const best = /* @__PURE__ */ new Map();
    for (const it of items) {
      if (it.kind === "single") continue;
      for (const m of it.members) {
        const cur = best.get(m.el);
        if (!cur || it.members.length > cur.members.length || it.members.length === cur.members.length && it.kind === "cousins") best.set(m.el, it);
      }
    }
    let kept = items.filter((it) => it.kind === "single" ? !best.has(it.members[0].el) : it.members.every((m) => best.get(m.el) === it));
    const els = (it) => it.members.map((m) => m.el);
    kept = kept.filter((it) => !kept.some((o) => o !== it && els(it).some((a) => els(o).some((d) => a !== d && a.contains(d)))));
    if (!kept.length) return null;
    const doc = container.ownerDocument;
    const out = kept.map((it) => {
      const ms = els(it);
      let selector = robustSelector(ms[0]);
      if (it.kind !== "single") {
        const sig = ms[0].localName + sigClasses(ms[0]);
        const p = ms[0].parentElement;
        selector = it.kind === "siblings" ? `${robustSelector(p)} > ${sig}` : `${robustSelector(p.parentElement)} > ${p.localName} > ${sig}:nth-child(${indexIn(ms[0])})`;
      }
      let matches = ms.length;
      try {
        matches = doc.querySelectorAll(selector).length;
      } catch {
      }
      const coverage = Math.round(ms.reduce((s, e) => s + byEl.get(e).inter, 0) / rArea * 100) / 100;
      return { selector, count: ms.length, matches, tag: ms[0].localName, samples: ms.slice(0, 3).map((e) => visibleText(e, 48)), hint: edgeHint(ms, r), coverage };
    });
    const pos = (it) => it.members[0].el.getBoundingClientRect();
    const order = kept.map((it, i) => [i, pos(it)]).sort((a, b) => a[1].top - b[1].top || a[1].left - b[1].left).map(([i]) => i);
    const flat = order.flatMap((i) => els(kept[i]));
    return { items: order.map((i) => out[i]), itemEls: order.map((i) => els(kept[i])), els: flat, common: commonAncestor(flat) || container };
  }
  var keys = /* @__PURE__ */ new WeakMap();
  var keyN = 0;
  function robustKey(el) {
    if (!keys.has(el)) keys.set(el, ++keyN);
    return keys.get(el);
  }
  function resolve(selector) {
    if (!selector) return null;
    try {
      return document.querySelector(selector);
    } catch {
      return null;
    }
  }
  function shortLabel(el) {
    let s = el.localName;
    if (el.id && !GENERATED_ID.test(el.id)) s += "#" + el.id;
    const cls = stableClasses(el).slice(0, 2);
    if (cls.length) s += "." + cls.join(".");
    return s;
  }

  // src/format.js
  var pad = (n) => String(n).padStart(2, "0");
  var EXT = {
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/gif": "gif",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "video/webm": "webm",
    "video/mp4": "mp4",
    "video/quicktime": "mov"
  };
  var extFor = (type, name) => EXT[(type || "").split(";")[0]] || (name && name.includes(".") ? name.split(".").pop().toLowerCase() : "bin");
  var isMedia = (att) => /^(image|video)\//.test(att && att.type || "");
  var fmtSize = (n) => n == null ? "? B" : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
  var FENCE = { md: "md", markdown: "md", txt: "text", json: "json", css: "css", html: "html", htm: "html", csv: "csv" };
  function assignNames(batch) {
    const names = /* @__PURE__ */ new Map();
    batch.annotations.forEach((a, i) => {
      const num = a.number || i + 1;
      (a.attachments || []).forEach((att, j) => names.set(att.id, `${pad(num)}-${String.fromCharCode(97 + j % 26)}${j >= 26 ? Math.floor(j / 26) : ""}.${extFor(att.type, att.name)}`));
    });
    return names;
  }
  var KIND = { point: "Point", area: "Area", element: "Element", text: "Text edit" };
  var nrm = (s) => String(s ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  var exact = (s) => `"${s}"`;
  var SOURCE = { paste: "pasted", drop: "dropped", file: "file", capture: "area capture", clip: "screen recording" };
  var REF_TEXT = "reference: example of the desired result";
  var DOC_REF_TEXT = "reference: supporting file for this note (brief, spec or example), not the current page";
  var attRuns = (pathFor, names) => (att) => [{ code: pathFor(names.get(att.id)) }, ` (${attLabel(att)}) \u2014 ${isMedia(att) ? REF_TEXT : DOC_REF_TEXT}`];
  function fileContentBlocks(B, atts, pathFor, names) {
    for (const att of atts) {
      if (att.text == null) continue;
      const path = pathFor(names.get(att.id));
      const cut = att.textTruncated ? `, truncated: first ${fmtSize(att.textBytes)} of ${fmtSize(att.size)}; open the file for the rest` : "";
      B.push({ p: ["Contents of ", { code: path }, ` (${att.name || "file"}${cut}):`] });
      const ext = (/\.([a-z0-9]+)$/i.exec(att.name || "") || [])[1];
      B.push({ pre: String(att.text).replace(/\s+$/, ""), lang: FENCE[(ext || "").toLowerCase()] || "text" });
    }
  }
  function attLabel(att) {
    if (!isMedia(att)) {
      const parts2 = [];
      if (att.name) parts2.push(att.name);
      parts2.push(att.type || "file", fmtSize(att.size));
      if (att.pages) parts2.push(`${att.pages} page${att.pages === 1 ? "" : "s"}`);
      if (att.source && SOURCE[att.source]) parts2.push(SOURCE[att.source]);
      return parts2.join(", ");
    }
    const parts = [att.type || "file"];
    if (att.width && att.height) parts.push(`${att.width}\xD7${att.height}`);
    if (att.duration) parts.push(`${att.duration.toFixed(1)}s`);
    if (att.source && SOURCE[att.source]) parts.push(SOURCE[att.source]);
    return parts.join(", ");
  }
  function quote(t, max = 60) {
    if (!t) return "";
    return `"${t.length > max ? t.slice(0, max - 1) + "\u2026" : t}"`;
  }
  function elementTag(t) {
    let s = `<${t.tag}`;
    if (t.id) s += ` id="${t.id}"`;
    if (t.classes && t.classes.length) s += ` class="${t.classes.join(" ")}"`;
    for (const [k, v] of Object.entries(t.attrs || {})) if (k !== "aria-label" || !t.text) s += ` ${k}="${v}"`;
    return s + ">";
  }
  function componentLine(c) {
    if (!c) return null;
    let s = [{ code: c.stack || c.name || "?" }];
    if (c.framework) s.push(` (${c.framework})`);
    if (c.source) s.push(" at ", { code: c.source });
    return s;
  }
  function title(a) {
    const t = a.targets[0];
    const what = t ? `${t.component?.name ? t.component.name + " \xB7 " : ""}${t.tag}${t.text ? " " + quote(t.text, 48) : ""}` : "page";
    if (a.kind === "point") {
      const n = a.nearest;
      if (t && t.container && n) return `Point on ${t.tag} (background), near ${n.tag}${n.text ? " " + quote(n.text, 40) : ""}`;
      return `Point on ${t && t.container ? t.tag + " (background)" : what}`;
    }
    if (a.kind === "text") {
      const e = a.edit || {};
      const what2 = e.attr === "placeholder" ? "Placeholder edit" : e.attr === "value" ? "Value edit" : "Text edit";
      return `${what2} on ${t ? t.tag : "element"} ${quote(nrm(e.segment?.before ?? e.before), 48) || '""'}`;
    }
    if (a.kind === "area") {
      const inside2 = a.container ? ` inside ${a.container.selector}` : "";
      if (a.overlaps && a.overlaps.length) {
        const n = a.overlaps.reduce((s, o) => s + o.count, 0);
        return `Area over ${n} element${n === 1 ? "" : "s"} (partial overlap)${inside2}`;
      }
      return `Area covering ${a.targets.length} element${a.targets.length === 1 ? "" : "s"}${inside2}`;
    }
    return `Element ${what}${a.targets.length > 1 ? ` (+${a.targets.length - 1} more)` : ""}`;
  }
  function styleRuns(s) {
    if (!s) return null;
    const runs = [`Computed style: color ${s.color} \xB7 background ${s.background}`];
    if (s.backgroundImage) runs.push(` + ${s.backgroundImage}`);
    if (s.bgFrom) {
      if (/^canvas/.test(s.bgFrom)) runs.push(` (${s.bgFrom})`);
      else runs.push(" (from ", { code: s.bgFrom }, ")");
    }
    runs.push(` \xB7 font ${s.fontFamily} ${s.fontSize}/${s.lineHeight} weight ${s.fontWeight} \xB7 letter-spacing ${s.letterSpacing}`);
    return runs;
  }
  function overlapRuns(o) {
    const runs = [{ code: o.selector }];
    if (o.count > 1) runs.push(` \xD7${o.count}${o.matches === o.count ? " (every match on the page)" : ` (of ${o.matches} matches)`}`);
    const texts = (o.samples || []).filter(Boolean);
    if (texts.length) runs.push(o.count > 1 ? `: ${texts.map((t) => quote(t, 40)).join(", ")}${o.count > texts.length ? ", \u2026" : ""}` : ` ${quote(texts[0], 48)}`);
    if (o.hint) runs.push(` \xB7 ${o.hint}`);
    return runs;
  }
  function targetBullets(t, opts = {}) {
    const out = [];
    out.push(["Selector: ", { code: t.selector }]);
    out.push(["Element: ", { code: elementTag(t) }]);
    if (t.text) out.push([t.container ? `Text (container, truncated): ${quote(t.text, 60)}` : `Text: ${quote(t.text, 80)}`]);
    const st = styleRuns(t.style);
    if (st) out.push(st);
    const c = componentLine(t.component);
    if (c) out.push(["Component: ", ...c]);
    if (t.box && !opts.noBox) out.push([`Box: x=${t.box.x} y=${t.box.y} w=${t.box.w} h=${t.box.h} (CSS px, page coordinates)`]);
    return out;
  }
  function buildBlocks(batch, { pathFor = (n) => `attachments/${n}`, inlineImages = false, attachmentsMissing = false } = {}) {
    const names = assignNames(batch);
    const meta = batch.page || {};
    const B = [];
    const nAtt = batch.annotations.reduce((s, a) => s + (a.attachments || []).length, 0);
    B.push({ h: 1, text: "UI feedback (hitmark)" });
    B.push({
      p: [
        'Apply each annotation below in the source code. Locate elements by selector, classes, text and component name. Coordinates are CSS pixels; "page" coordinates include scroll, "viewport" coordinates do not.' + (nAtt ? " Open the attachments before editing: they are references the user supplied (examples of the desired result, briefs or specs), not the current page." : "") + (batch.annotations.some((a) => a.kind === "text") ? ' Text edits were typed live on the page: for each one, find the element by its selector and HTML snippet, then replace the exact "before" string with the "after" string in that element only (the same string can appear elsewhere on the page).' : "")
      ]
    });
    const head = [];
    if (meta.url) head.push(["Page: ", { code: meta.url }]);
    if (meta.route) head.push(["Route: ", { code: meta.route }]);
    if (meta.title) head.push([`Title: ${meta.title}`]);
    if (meta.viewport) head.push([`Viewport: ${meta.viewport.width}\xD7${meta.viewport.height} @${meta.viewport.dpr}x, ${meta.colorScheme || "light"} scheme, scrolled to y=${meta.scroll ? meta.scroll.y : 0}`]);
    const routes = [];
    for (const a of batch.annotations) if (a.route && !routes.includes(a.route)) routes.push(a.route);
    const grouped = routes.length > 1;
    if (grouped) {
      const count = (r) => batch.annotations.filter((a) => a.route === r).length;
      head.push(["Routes covered: ", ...routes.flatMap((r, i) => [i ? " \xB7 " : "", { code: r }, ` (${count(r)} note${count(r) === 1 ? "" : "s"})`])]);
    }
    head.push([`Annotations: ${batch.annotations.length} \xB7 Attachments: ${nAtt}`]);
    B.push({ ul: head });
    if (attachmentsMissing && nAtt)
      B.push({ p: [{ b: "Attachments not included:" }, ` this plain-text copy only names the ${nAtt === 1 ? "file" : "files"} below (relative paths); the ${nAtt === 1 ? "image is" : "images are"} not attached. Ask for them, or re-send with the companion running, or use Export.`] });
    const order = grouped ? routes.flatMap((r) => batch.annotations.filter((a) => a.route === r)) : batch.annotations;
    order.forEach((a) => {
      const i = batch.annotations.indexOf(a);
      if (grouped && a === order.find((x) => x.route === a.route)) B.push({ h: 2, text: a.route });
      B.push({ h: 2, text: `${a.number || i + 1}. ${title(a)}` });
      const note = (a.note || "").trim();
      if (a.kind === "text") return textEditBlocks(B, a, note, { pathFor, names, inlineImages, n: a.number || i + 1 });
      B.push({ note: note || null, atts: (a.attachments || []).length });
      const L = [];
      L.push([`Type: ${KIND[a.kind] || a.kind}`]);
      if (a.kind === "point" && a.point) {
        L.push([`Where: page (${a.point.x}, ${a.point.y}) \xB7 viewport (${a.point.vx}, ${a.point.vy})`]);
        const t = a.targets[0];
        if (t) {
          L.push(["Under the pointer:", { sub: targetBullets(t) }]);
        }
        const n = a.nearest;
        if (n) L.push([`Nearest element (${n.distance}px away${n.within ? "" : ", nothing within 24px"}):`, { sub: targetBullets(n) }]);
        if (a.insertion) L.push(insertionRuns(a.insertion));
      } else if (a.kind === "area" && a.area) {
        const r = a.area;
        L.push([`Where: page x=${r.x} y=${r.y} w=${r.w} h=${r.h} \xB7 viewport x=${r.vx} y=${r.vy}`]);
        if (a.container) L.push(["Inside: ", { code: a.container.selector }, a.container.component?.name ? ` (${a.container.component.name})` : ""]);
        if (a.overlaps && a.overlaps.length) {
          const nc = a.contained || 0;
          if (nc) {
            L.push(["Contains (fully inside the box):", { sub: a.targets.slice(0, nc).map((t) => [{ code: t.selector }, t.text ? ` ${quote(t.text, 48)}` : "", t.component?.name ? ` \xB7 ${t.component.name}` : ""]) }]);
            L.push(["Also overlaps parts of (most specific elements under the box; repeated ones collapsed into one selector):", { sub: a.overlaps.map(overlapRuns) }]);
          } else {
            L.push(["Fully contains no meaningful element; the box only overlaps parts of the elements below."]);
            L.push(["Overlaps (most specific elements under the box; repeated ones collapsed into one selector):", { sub: a.overlaps.map(overlapRuns) }]);
          }
          if (a.common) L.push(["Nearest common container: ", { code: a.common.selector }, a.common.text ? ` ${quote(a.common.text, 48)}` : ""]);
        } else if (a.targets.length) {
          L.push([
            `Covers ${a.targets.length} element${a.targets.length === 1 ? "" : "s"}:`,
            {
              sub: a.targets.map((t) => {
                const runs = [{ code: t.selector }, t.text ? ` ${quote(t.text, 48)}` : "", t.component?.name ? ` \xB7 ${t.component.name}` : ""];
                const st = styleRuns(t.style);
                if (st) runs.push({ sub: [st] });
                return runs;
              })
            }
          ]);
        }
      } else {
        a.targets.forEach((t, j) => {
          if (a.targets.length > 1) L.push([`Element ${j + 1}:`, { sub: targetBullets(t) }]);
          else L.push(...targetBullets(t));
        });
      }
      const atts = a.attachments || [];
      if (atts.length) {
        L.push([
          "Attachments:",
          { sub: atts.map(attRuns(pathFor, names)) }
        ]);
      }
      if (a.legacy) L.push([LEGACY]);
      B.push({ ul: L });
      fileContentBlocks(B, atts, pathFor, names);
      if (inlineImages) {
        for (const att of atts) if ((att.type || "").startsWith("image/")) B.push({ img: names.get(att.id), alt: `Annotation ${a.number || i + 1} attachment` });
      }
    });
    return { blocks: B, names };
  }
  function textEditBlocks(B, a, note, { pathFor, names, inlineImages, n }) {
    const e = a.edit || {};
    const t = a.targets[0];
    const L = [[`Type: ${KIND.text}`]];
    if (t) L.push(...targetBullets({ ...t, text: null }));
    if (e.html) L.push(["HTML before the edit: ", { code: e.html }]);
    if (e.parent) L.push(["Parent: ", { code: e.parent.selector }, ` (<${e.parent.tag}>)`]);
    if (e.attr) L.push([`Attribute: ${e.attr} (the change is to the element's ${e.attr}, not its text content)`]);
    if (a.legacy) L.push([LEGACY]);
    if (e.landed) L.push(['Status: the page now shows the "after" text, so this is likely already fixed in source. Verify, then resolve.']);
    const atts = a.attachments || [];
    if (atts.length) L.push(["Attachments:", { sub: atts.map(attRuns(pathFor, names)) }]);
    B.push({ ul: L });
    fileContentBlocks(B, atts, pathFor, names);
    if (note) B.push({ note });
    const seg = e.segment || { before: e.before, after: e.after };
    const full = (e.before || "").length <= 300 && (e.after || "").length <= 300;
    const before = full ? e.before : nrm(seg.before);
    const after = full ? e.after : nrm(seg.after);
    B.push({ pre: [...String(before).split("\n").map((l) => `- ${l}`), ...String(after).split("\n").map((l) => `+ ${l}`)].join("\n"), lang: "diff" });
    B.push({ p: [`Changed segment: ${exact(seg.before)} \u2192 ${exact(seg.after)}`] });
    B.push({ p: [t ? "In the source of the element above, replace the exact before string " : "Replace the exact before string ", { code: seg.before }, " with ", { code: seg.after }, "."] });
    const occ = e.occurrences;
    if (occ && occ.visible > 1) B.push({ p: [`Note: ${exact(nrm(seg.before))} appears ${occ.visible} times on this page; change only the one matching the selector/snippet above.${occ.title ? " It is also in the document <title>." : ""}`] });
    else if (occ && occ.title) B.push({ p: [`Note: ${exact(nrm(seg.before))} is also in the document <title>; change only the one matching the selector/snippet above.`] });
    if (inlineImages) {
      for (const att of atts) if ((att.type || "").startsWith("image/")) B.push({ img: names.get(att.id), alt: `Annotation ${n} attachment` });
    }
  }
  var LEGACY = "Details unavailable (note made with an older version): its target is no longer on the page, so the HTML snippet, occurrence count and layout details could not be filled in.";
  function insertionRuns(ins) {
    const x = ins.axis === "x";
    const [before, after] = x ? ["to the left", "to the right"] : ["above", "below"];
    const p = ins.prev;
    const n = ins.next;
    const runs = ["Insertion point: inside ", { code: ins.container }, ", "];
    if (p && n) runs.push("between ", { code: p.selector }, ` (ends ${p.gap}px ${before}) and `, { code: n.selector }, ` (starts ${n.gap}px ${after})`);
    else if (p) runs.push("after ", { code: p.selector }, ` (ends ${p.gap}px ${before}; nothing follows it ${x ? "to the right of" : "below"} the point)`);
    else runs.push("before ", { code: n.selector }, ` (starts ${n.gap}px ${after}; nothing comes before it ${x ? "to the left of" : "above"} the point)`);
    runs.push(". New content for this note goes there.");
    return runs;
  }
  var isSub = (r) => r !== null && typeof r === "object" && Array.isArray(r.sub);
  function mdInline(runs) {
    return runs.map((r) => typeof r === "string" ? r : r.code != null ? "`" + String(r.code).replace(/`/g, "\u02CB") + "`" : r.b ? `**${r.b}**` : "").join("");
  }
  function mdList(items, depth = 0) {
    const ind = "  ".repeat(depth);
    const out = [];
    for (const runs of items) {
      const sub = runs.find(isSub);
      out.push(`${ind}- ${mdInline(runs.filter((r) => !isSub(r)))}`);
      if (sub) out.push(...mdList(sub.sub, depth + 1));
    }
    return out;
  }
  function toMarkdown(batch, opts) {
    const { blocks } = buildBlocks(batch, opts);
    const L = [];
    for (const b of blocks) {
      if (b.h) L.push(`${"#".repeat(b.h)} ${b.text}`, "");
      else if (b.p) L.push(mdInline(b.p), "");
      else if (b.ul) L.push(...mdList(b.ul), "");
      else if (b.pre != null) L.push("```" + (b.lang || ""), b.pre.replace(/```/g, "\u02CB\u02CB\u02CB"), "```", "");
      else if ("note" in b) {
        if (!b.note) L.push(b.atts ? "**Note:** (none, see attachments)" : "**Note:** _(none)_", "");
        else if (!b.note.includes("\n")) L.push(`**Note:** ${b.note}`, "");
        else L.push("**Note:**", ...b.note.split("\n").map((l) => `> ${l}`), "");
      } else if (b.img) L.push(`![${b.alt}](${(opts && opts.pathFor ? opts.pathFor : (n) => `attachments/${n}`)(b.img)})`, "");
    }
    return L.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
  }
  var esc2 = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  function htmlInline(runs) {
    return runs.map((r) => typeof r === "string" ? esc2(r) : r.code != null ? `<code>${esc2(r.code)}</code>` : r.b ? `<strong>${esc2(r.b)}</strong>` : "").join("");
  }
  function htmlList(items) {
    return "<ul>" + items.map((runs) => {
      const sub = runs.find(isSub);
      return `<li>${htmlInline(runs.filter((r) => !isSub(r)))}${sub ? htmlList(sub.sub) : ""}</li>`;
    }).join("") + "</ul>";
  }
  function toHTML(batch, { srcFor = () => null, pathFor } = {}) {
    const { blocks } = buildBlocks(batch, { pathFor, inlineImages: true });
    const out = [];
    for (const b of blocks) {
      if (b.h) out.push(`<h${b.h}>${esc2(b.text)}</h${b.h}>`);
      else if (b.p) out.push(`<p>${htmlInline(b.p)}</p>`);
      else if (b.ul) out.push(htmlList(b.ul));
      else if (b.pre != null) out.push(`<pre><code${b.lang ? ` class="language-${b.lang}"` : ""}>${esc2(b.pre)}</code></pre>`);
      else if ("note" in b) out.push(`<p><strong>Note:</strong> ${b.note ? esc2(b.note).replace(/\n/g, "<br>") : b.atts ? "(none, see attachments)" : "<em>(none)</em>"}</p>`);
      else if (b.img) {
        const src = srcFor(b.img);
        if (src) out.push(`<p><img src="${src}" alt="${esc2(b.alt)} (${esc2(b.img)})" style="max-width:100%"></p>`);
      }
    }
    return `<meta charset="utf-8"><div>${out.join("\n")}</div>`;
  }
  function toJSON(batch, { pathFor = (n) => `attachments/${n}` } = {}) {
    const names = assignNames(batch);
    const att = (a) => ({ file: pathFor(names.get(a.id)), name: a.name, type: a.type, size: a.size, pages: a.pages, text: a.text, textTruncated: a.textTruncated, width: a.width, height: a.height, duration: a.duration, source: a.source });
    return JSON.stringify(
      {
        tool: "hitmark",
        version: 2,
        batch: { id: batch.id, created: batch.created && new Date(batch.created).toISOString() },
        page: batch.page,
        round: batch.round,
        scope: batch.scope,
        annotations: batch.annotations.map((a, i) => ({
          number: a.number || i + 1,
          kind: a.kind,
          route: a.route,
          note: a.note || "",
          point: a.point,
          area: a.area,
          container: a.container,
          overlaps: a.overlaps,
          common: a.common,
          targets: a.targets,
          nearest: a.nearest,
          insertion: a.insertion,
          edit: a.edit,
          legacy: a.legacy || void 0,
          attachments: (a.attachments || []).map(att),
          createdAt: a.created && new Date(a.created).toISOString()
        }))
      },
      null,
      2
    );
  }
  function slugFor(batch) {
    const m = batch.page || {};
    let s = (m.title || m.route || "page").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    return s.slice(0, 40) || "page";
  }

  // src/store.js
  var DB_NAME = "hitmark";
  var DB_VERSION = 1;
  var NS = "hitmark:v2";
  var pageKey = () => location.origin;
  var draftId = () => `draft:${pageKey()}`;
  var routeKey = (loc = location) => loc.pathname + loc.search + (/^#!?\//.test(loc.hash) ? loc.hash : "");
  var LEGACY_DB = "dial-notes";
  var LEGACY_NS = "dial-notes:v2";
  var MIGRATED_KEY = `${NS}:migrated`;
  function openReq(req, upgrade) {
    return new Promise((resolve2, reject) => {
      req.onupgradeneeded = (e) => upgrade(req, e);
      req.onsuccess = () => resolve2(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => {
      };
    });
  }
  function openLegacy() {
    return openReq(indexedDB.open(LEGACY_DB), (req, e) => {
      if (e.oldVersion === 0) req.transaction.abort();
    }).catch(() => null);
  }
  function readAll(d, name) {
    return new Promise((resolve2, reject) => {
      if (!d.objectStoreNames.contains(name)) return resolve2([]);
      const out = [];
      const tx = d.transaction(name, "readonly");
      const c = tx.objectStore(name).openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (!cur) return;
        out.push([cur.primaryKey, cur.value]);
        cur.continue();
      };
      tx.oncomplete = () => resolve2(out);
      tx.onerror = () => reject(tx.error);
    });
  }
  async function migrateIDB(d) {
    const old = await openLegacy();
    if (!old) return 0;
    try {
      const batches = await readAll(old, "batches");
      const blobs = await readAll(old, "blobs");
      if (!batches.length && !blobs.length) return 0;
      await new Promise((resolve2, reject) => {
        const tx = d.transaction(["batches", "blobs"], "readwrite");
        const copy = (store, rows, inline) => {
          const s = tx.objectStore(store);
          for (const [k, v] of rows) {
            const g = s.getKey(k);
            g.onsuccess = () => {
              if (g.result === void 0) inline ? s.put(v) : s.put(v, k);
            };
          }
        };
        copy("batches", batches, true);
        copy("blobs", blobs, false);
        tx.oncomplete = resolve2;
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      return batches.length + blobs.length;
    } finally {
      old.close();
    }
  }
  function migrated() {
    try {
      return localStorage.getItem(MIGRATED_KEY) === "1";
    } catch {
      return null;
    }
  }
  var connections = /* @__PURE__ */ new Map();
  function openDatabase(name) {
    if (!connections.has(name)) {
      const opening = (async () => {
        let fresh = false;
        const d = await openReq(indexedDB.open(name, DB_VERSION), (req, e) => {
          fresh = e.oldVersion === 0;
          const d2 = req.result;
          if (!d2.objectStoreNames.contains("batches")) d2.createObjectStore("batches", { keyPath: "id" }).createIndex("pageKey", "pageKey");
          if (!d2.objectStoreNames.contains("blobs")) d2.createObjectStore("blobs");
        });
        if (name === DB_NAME && (fresh || migrated() === false)) {
          try {
            await migrateIDB(d);
            localStorage.setItem(MIGRATED_KEY, "1");
          } catch (e) {
            console.warn("[hitmark] could not copy data from dial-notes", e);
          }
        }
        d.onversionchange = () => {
          d.close();
          connections.delete(name);
        };
        return d;
      })();
      connections.set(name, opening);
      opening.catch(() => connections.delete(name));
    }
    return connections.get(name);
  }
  function legacyGet(storage, suffix) {
    try {
      const v = storage.getItem(`${NS}:${suffix}`);
      if (v !== null) return v;
      const old = storage.getItem(`${LEGACY_NS}:${suffix}`);
      if (old !== null) storage.setItem(`${NS}:${suffix}`, old);
      return old;
    } catch {
      return null;
    }
  }
  async function run(name, store, mode, fn) {
    const d = await openDatabase(name);
    return new Promise((resolve2, reject) => {
      const tx = d.transaction(store, mode);
      const s = tx.objectStore(store);
      let result;
      const req = fn(s);
      if (req) req.onsuccess = () => result = req.result;
      tx.oncomplete = () => resolve2(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  var strip = (batch) => JSON.parse(
    JSON.stringify(batch, (k, v) => k.startsWith("_") ? void 0 : v)
  );
  var roundId = (draft) => `round:${draft.id}:${draft.round}`;
  var newDraft = (round = 1, origin = pageKey()) => ({
    id: `draft:${origin}`,
    pageKey: origin,
    status: "draft",
    round,
    nextNumber: 1,
    created: Date.now(),
    annotations: []
  });
  var copySignature = (a) => JSON.stringify(a, (k, v) => k.startsWith("_") || ["copiedAt", "fp", "changed", "fixed"].includes(k) ? void 0 : v);
  var same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function mergeSignature(a) {
    if (!a) return;
    const { v, legacy, detached, nearest, insertion, overlaps, common, contained, targets, ...note } = a;
    if (a.kind === "element" || a.kind === "text") note.targets = targets?.map((t) => t.selector);
    if (a.edit) {
      const { html, parent, occurrences, landed, ...edit } = a.edit;
      note.edit = edit;
    }
    return copySignature(note);
  }
  function mergeDrafts(base, mine, theirs) {
    const draft = { ...theirs };
    for (const key of /* @__PURE__ */ new Set([...Object.keys(base), ...Object.keys(mine)])) {
      if (["annotations", "nextNumber"].includes(key) || !same(theirs[key], base[key])) continue;
      if (key in mine) draft[key] = mine[key];
      else delete draft[key];
    }
    const byId = (b) => new Map(b.annotations.map((a) => [a.id, a]));
    const before = byId(base), local = byId(mine), stored = byId(theirs);
    const merged = new Map(stored);
    const renumbered = [];
    const rolled = draft.round !== mine.round;
    const taken = new Set(theirs.annotations.map((a) => a.number));
    let next = Math.max(theirs.nextNumber || 1, ...theirs.annotations.map((a) => a.number + 1));
    if (!rolled) next = Math.max(next, mine.nextNumber || 1, ...mine.annotations.map((a) => a.number + 1));
    for (const id of /* @__PURE__ */ new Set([...before.keys(), ...local.keys()])) {
      const a = local.get(id);
      if (same(a, before.get(id))) continue;
      if (!same(stored.get(id), before.get(id)) && mergeSignature(a) === mergeSignature(before.get(id))) continue;
      if (!a) {
        merged.delete(id);
        continue;
      }
      let number = stored.get(id)?.number ?? a.number;
      if (!stored.has(id) && (rolled || taken.has(number) || !before.has(id) && number < theirs.nextNumber)) {
        number = next++;
      }
      if (number !== a.number) renumbered.push({ id, from: a.number, to: number });
      merged.set(id, { ...a, number });
    }
    draft.annotations = [...merged.values()].sort((a, b) => a.number - b.number);
    draft.nextNumber = next;
    return { draft, renumbered };
  }
  function mergeSnapshot(base, mine, stored) {
    const empty = { ...newDraft(mine.round, mine.pageKey), created: mine.created };
    return mergeDrafts(base ? JSON.parse(base) : empty, mine, stored || empty);
  }
  function appendResolved(draft, previous, notes) {
    return {
      id: roundId(draft),
      pageKey: draft.pageKey,
      status: "round",
      round: draft.round,
      created: previous?.created ?? draft.created,
      ...draft.migrated && { migrated: draft.migrated },
      ...draft.page && { page: draft.page },
      completedAt: Math.max(previous?.completedAt || 0, ...notes.map((a) => a.resolved)),
      copies: draft.copies || previous?.copies || [],
      copiedAt: draft.copiedAt || previous?.copiedAt || null,
      annotations: [...previous?.annotations || [], ...notes]
    };
  }
  function migrateDraft(draft, previous, route, now = Date.now()) {
    const valid = (n) => Number.isInteger(n) && n > 0;
    const reserved = /* @__PURE__ */ new Map();
    const original = /* @__PURE__ */ new Map();
    let nextNumber = draft.nextNumber || 1;
    for (const a of previous?.annotations || []) {
      if (!valid(a.number)) continue;
      reserved.set(a.number, a.id);
      original.set(a.id, a.number);
    }
    for (const a of draft.annotations) {
      if (valid(a.number) && !reserved.has(a.number)) reserved.set(a.number, a.id);
    }
    for (const n of reserved.keys()) nextNumber = Math.max(nextNumber, n + 1);
    const annotations = [], resolved = [];
    const assigned = /* @__PURE__ */ new Set();
    draft.annotations.forEach((note, i) => {
      let number = original.get(note.id) ?? (valid(note.number) ? note.number : i + 1);
      if (assigned.has(number) || reserved.has(number) && reserved.get(number) !== note.id) number = nextNumber;
      assigned.add(number);
      nextNumber = Math.max(nextNumber, number + 1);
      const a = { ...note, number, route: note.route || route };
      if (a.resolved) resolved.push({ ...a, resolved: typeof a.resolved === "number" ? a.resolved : now });
      else annotations.push(a);
    });
    const archived = resolved.length ? appendResolved(draft, previous, resolved) : previous;
    const next = !annotations.length && archived?.annotations.length ? newDraft(draft.round + 1, draft.pageKey) : { ...draft, annotations, nextNumber };
    if (draft.migrated) next.migrated = draft.migrated;
    return { next, archived };
  }
  function readPending(key) {
    try {
      return localStorage.getItem(key);
    } catch {
    }
  }
  function clearPending(key, value) {
    try {
      if (value && readPending(key) === value) localStorage.removeItem(key);
    } catch {
    }
  }
  function mergeRouteDrafts(site, drafts, origin = location.origin) {
    const routeOf = (b) => (b.pageKey || "").slice(origin.length) || "/";
    const ordered = drafts.slice().sort((a, b) => (a.created || 0) - (b.created || 0));
    const items = [];
    ordered.forEach(
      (d, k) => d.annotations.forEach((a, i) => {
        a.route ||= routeOf(d);
        items.push({ a, d, i, t: a.created || 0, k });
      })
    );
    items.sort((x, y) => x.t - y.t || x.k - y.k || x.i - y.i);
    const base = site ? site.annotations.slice() : [];
    const merged = site ? { ...site } : { id: `draft:${origin}`, pageKey: origin, status: "draft", created: Math.min(...ordered.map((d) => d.created || Date.now())), annotations: [] };
    merged.annotations = base.concat(items.map((x) => x.a));
    let next = Math.max(site?.nextNumber || 1, base.length + 1);
    for (const { a } of items) a.number = next++;
    merged.round = Math.max(site?.round || 0, ...ordered.map((d) => d.round || 0)) || 1;
    const copies = [...site?.copies || [], ...ordered.flatMap((d) => d.copies || [])].sort((a, b) => (a.at || 0) - (b.at || 0));
    if (copies.length) merged.copies = copies;
    const copiedAt = Math.max(site?.copiedAt || 0, ...ordered.map((d) => d.copiedAt || 0));
    if (copiedAt) merged.copiedAt = copiedAt;
    delete merged.fixDismissed;
    merged.migrated = [...site?.migrated || [], ...ordered.map((d) => ({ from: d.id, route: routeOf(d), at: Date.now(), map: Object.fromEntries(d.annotations.map((a, i) => [i + 1, a.number])) }))];
    return merged;
  }
  async function migrateRoutes(origin = location.origin) {
    await run(DB_NAME, "batches", "readwrite", (s) => {
      const rows = s.getAll();
      rows.onsuccess = () => {
        const all = rows.result;
        const mine = (b) => typeof b.pageKey === "string" && b.pageKey.startsWith(origin + "/");
        const drafts = all.filter((b) => b.status === "draft" && mine(b) && b.id !== `draft:${origin}`);
        const hist = all.filter((b) => b.status !== "draft" && mine(b));
        if (!drafts.length && !hist.length) return;
        const site = all.find((b) => b.id === `draft:${origin}`) || null;
        const merged = drafts.length ? mergeRouteDrafts(site, drafts, origin) : null;
        for (const b of hist) {
          const route = b.pageKey.slice(origin.length) || "/";
          for (const a of b.annotations || []) a.route ||= route;
          b.route = route;
          b.pageKey = origin;
        }
        if (merged) s.put(strip(merged));
        for (const b of drafts) s.delete(b.id);
        for (const b of hist) s.put(b);
      };
    });
  }
  function loadUI(ns) {
    const base = { corner: "br", collapsed: false, target: "chat", theme: "auto", hidden: false, marksHidden: false };
    try {
      const json = ns === NS ? legacyGet(localStorage, "ui") : localStorage.getItem(`${ns}:ui`);
      const { capturePins, routeOnly, ...saved } = JSON.parse(json || "{}");
      return { ...base, ...saved };
    } catch {
      return base;
    }
  }
  function saveUI(ns, ui) {
    try {
      localStorage.setItem(`${ns}:ui`, JSON.stringify(ui));
    } catch {
    }
  }
  var routeMigration;
  var archiving = /* @__PURE__ */ new Map();
  function createStore(projectKey, guestScope) {
    const scoped = projectKey !== void 0;
    if (scoped && (typeof projectKey !== "string" || !projectKey.trim())) throw new TypeError("Hitmark projectKey must be a non-empty string.");
    const suffix = guestScope ? `:guest-review:${JSON.stringify(guestScope)}` : scoped ? `:project:${JSON.stringify(projectKey)}` : "";
    const ns = NS + suffix;
    const dbRun = (store, mode, fn) => run(DB_NAME + suffix, store, mode, fn);
    const pending = (id) => `${ns}:pending:${id}`;
    const expected = /* @__PURE__ */ new Map();
    let channel;
    try {
      if (typeof BroadcastChannel !== "undefined") channel = new BroadcastChannel(ns);
    } catch {
    }
    const notify = () => channel?.postMessage(null);
    let revision = 0;
    function remember(draft, history2) {
      expected.clear();
      expected.set(draft.id, JSON.stringify(draft));
      for (const b of history2) expected.set(b.id, JSON.stringify(b));
      history2.sort((a, b) => (b.completedAt || b.copiedAt || 0) - (a.completedAt || a.copiedAt || 0));
      revision++;
    }
    async function refresh(clean) {
      const rows = await dbRun("batches", "readonly", (s) => s.index("pageKey").getAll(pageKey()));
      const draft = rows.find((b) => b.id === draftId());
      if (!draft || !clean()) return;
      if (rows.length === expected.size && rows.every((b) => JSON.stringify(b) === expected.get(b.id))) return;
      const history2 = rows.filter((b) => b.status !== "draft");
      remember(draft, history2);
      return { draft, history: history2 };
    }
    async function loadDraft() {
      const id = draftId(), key = pending(id);
      await archiving.get(key)?.catch(() => {
      });
      let next, history2, raw, changed = false;
      await dbRun("batches", "readwrite", (s) => {
        const request = s.index("pageKey").getAll(pageKey());
        request.onsuccess = () => {
          const rows = request.result;
          for (const b of rows) expected.set(b.id, JSON.stringify(b));
          history2 = rows.filter((b) => b.status !== "draft");
          let draft = rows.find((b) => b.id === id);
          raw = readPending(key);
          let recovery;
          try {
            recovery = JSON.parse(raw);
          } catch {
          }
          const candidate = recovery?.batch;
          if (candidate?.id === id && Array.isArray(candidate.annotations)) {
            const bases = recovery.bases;
            if (Array.isArray(bases) && bases.length) {
              if (bases.includes(expected.get(id) ?? null)) draft = candidate;
              else if (draft) {
                try {
                  draft = mergeSnapshot(bases[0], candidate, draft).draft;
                } catch {
                }
              }
            } else if (!draft?.nextNumber && (candidate.round || 1) >= (draft?.round || 1)) draft = candidate;
          }
          if (!draft) return;
          draft.round ||= 1 + Math.max(0, ...history2.map((b) => b.round || 0));
          const prior = history2.find((b) => b.id === roundId(draft));
          const result = migrateDraft(draft, prior, routeKey());
          next = result.next;
          if (result.archived !== prior) {
            history2 = history2.filter((b) => b !== prior).concat(result.archived);
            changed = true;
            s.put(result.archived);
            expected.set(result.archived.id, JSON.stringify(result.archived));
          }
          if (JSON.stringify(next) !== expected.get(id)) {
            changed = true;
            s.put(next);
          }
          expected.set(id, JSON.stringify(next));
        };
      });
      clearPending(key, raw);
      if (changed) notify();
      history2.sort((a, b) => (b.completedAt || b.copiedAt || 0) - (a.completedAt || a.copiedAt || 0));
      return { draft: next || newDraft(1 + Math.max(0, ...history2.map((b) => b.round || 0))), history: history2 };
    }
    const queued = /* @__PURE__ */ new Set();
    function writeDraft(batch, change, reload = false) {
      const mine = strip(batch), key = pending(mine.id);
      const json = JSON.stringify(mine), base = expected.get(mine.id), start = revision;
      let raw;
      if (!change) {
        raw = JSON.stringify({ token: Math.random(), bases: [base ?? null, ...queued], batch: mine });
        queued.add(json);
        try {
          localStorage.setItem(key, raw);
        } catch {
        }
      }
      let saved = false, merged, changed = false;
      const previous = change && archiving.get(key);
      const write = Promise.resolve(previous).then(() => dbRun("batches", "readwrite", (s) => {
        const current = s.get(mine.id);
        const source = change?.sourceId && s.get(change.sourceId);
        const history2 = change && s.get(change.id);
        (history2 || current).onsuccess = () => {
          const stored = current.result;
          const stale = start !== revision || JSON.stringify(stored) !== expected.get(mine.id);
          if (change && stale) return;
          if (history2 && JSON.stringify(history2.result) !== expected.get(change.id)) return;
          if (source && JSON.stringify(source.result) !== expected.get(change.sourceId)) return;
          try {
            if (stale || reload) {
              merged = stale ? mergeSnapshot(base, mine, stored) : { draft: mine, renumbered: [] };
              const rows = s.index("pageKey").getAll(pageKey());
              rows.onsuccess = () => {
                merged.history = rows.result.filter((b) => b.status !== "draft");
              };
            }
            if (change?.batch) s.put(change.batch);
            else if (change?.remove) s.delete(change.id);
            const draft = merged?.draft || mine;
            const edited = !same(draft, stored);
            changed = edited || !!change?.batch || !!change?.remove;
            if (edited) s.put(draft);
            saved = true;
          } catch {
            try {
              s.transaction.abort();
            } catch {
            }
          }
        };
      })).then(() => {
        if (!saved) return false;
        clearPending(key, raw);
        if (merged) remember(merged.draft, merged.history);
        else expected.set(mine.id, json);
        if (change?.batch) expected.set(change.id, JSON.stringify(change.batch));
        else if (change?.remove) expected.delete(change.id);
        if (changed) notify();
        return merged ? { ...merged, mine } : true;
      }).finally(() => {
        queued.delete(json);
        if (archiving.get(key) === write) archiving.delete(key);
      });
      archiving.set(key, write);
      return write;
    }
    return {
      openKey: `${ns}:open`,
      loadUI: () => loadUI(ns),
      saveUI: (ui) => saveUI(ns, ui),
      migrateRoutes: () => suffix ? Promise.resolve() : routeMigration ||= migrateRoutes().finally(() => {
        routeMigration = void 0;
      }),
      loadDraft,
      refresh,
      watch(fn) {
        if (channel) channel.onmessage = fn;
        return () => {
          channel?.close();
          channel = null;
        };
      },
      saveDraft: (batch, reload) => writeDraft(batch, null, reload),
      commitDraft: (batch, change) => writeDraft(batch, change),
      putBlob: (id, blob) => dbRun("blobs", "readwrite", (s) => s.put(blob, id)),
      getBlob: (id) => dbRun("blobs", "readonly", (s) => s.get(id)),
      deleteBlobs: (ids) => dbRun("blobs", "readwrite", (s) => {
        for (const id of ids) s.delete(id);
      })
    };
  }

  // src/targets/registry.js
  function normalize(t) {
    if (!t || !t.id || typeof t.run !== "function") throw new Error("hitmark: a target needs an id and a run(ctx) function");
    return { finishes: true, requires: null, icon: "copy", description: "", ...t };
  }
  function createRegistry(builtins, custom = []) {
    const defaults = new Map(builtins.map((t) => [t.id, normalize(t)]));
    const targets = /* @__PURE__ */ new Map();
    const register = (t) => {
      const target = normalize(t);
      const { id } = target;
      targets.set(id, target);
      return () => targets.get(id) === target && targets.delete(id);
    };
    custom.forEach(register);
    return {
      register,
      get: (id) => targets.get(id) || defaults.get(id),
      list: () => [...new Map([...defaults, ...targets]).values()]
    };
  }

  // src/targets/chat.js
  var MAX_INLINE = 8 * 1024 * 1024;
  var OFFLINE_HINT = (n, word = "Image", off = false) => `${n === 1 ? word : word + "s"} not included in plain-text paste - ${off ? "use" : "start companion or use"} Export`;
  var toDataURI = (blob) => new Promise((resolve2, reject) => {
    const r = new FileReader();
    r.onload = () => resolve2(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  var chat_default = {
    id: "chat",
    label: "Copy",
    description: "Copy Markdown and inline images to the clipboard",
    icon: "copy",
    finishes: true,
    async run(ctx) {
      const nAtt = ctx.names.size;
      const saved = (async () => {
        const c = await ctx.companion.check();
        if (!c || !c.ok) return { offline: true, disabled: !!c?.disabled };
        try {
          return await ctx.companion.save();
        } catch (e) {
          return { error: e };
        }
      })();
      const absFor = (dir) => (n2) => `${dir}/attachments/${n2}`;
      const text = saved.then(
        (r2) => r2.markdownAbs ? r2.markdownAbs : ctx.markdown({ attachmentsMissing: nAtt > 0 })
      );
      let inlined = 0;
      const html = (async () => {
        const uris = /* @__PURE__ */ new Map();
        for (const f of await ctx.files()) {
          if (f.type.startsWith("image/") && f.blob.size <= MAX_INLINE) {
            uris.set(f.name, await toDataURI(f.blob));
            inlined++;
          }
        }
        const r2 = await saved;
        return new Blob([ctx.html({ srcFor: (name) => uris.get(name), pathFor: r2.dir ? absFor(r2.dir) : void 0 })], { type: "text/html" });
      })();
      await ctx.clipboard.write({ "text/plain": text.then((s) => new Blob([s], { type: "text/plain" })), "text/html": html });
      const r = await saved;
      const n = ctx.batch.annotations.length;
      const message = `Copied ${n} note${n === 1 ? "" : "s"}`;
      const inl = inlined ? ` \xB7 ${inlined} image${inlined === 1 ? "" : "s"} inline in rich text` : "";
      if (r.dir) return { message, detail: `Files saved to ${r.dir}${inl}`, saved: r.dir };
      if (!nAtt) return { message, detail: r.error ? `Companion save failed: ${r.error.message}` : "Text only (no images attached)" };
      const images = ctx.batch.annotations.reduce((s, a) => s + (a.attachments || []).filter((x) => (x.type || "").startsWith("image/")).length, 0);
      return { message, detail: `${OFFLINE_HINT(nAtt, images === nAtt ? "Image" : "File", r.disabled)}${r.error ? ` (companion save failed: ${r.error.message})` : ""}`, warn: true };
    }
  };

  // src/targets/paths.js
  var paths_default = {
    id: "paths",
    label: "Copy with file paths",
    description: "Saves to ~/.hitmark/inbox, absolute paths",
    icon: "folder",
    finishes: true,
    requires: "companion",
    async run(ctx) {
      const saved = ctx.companion.save();
      const text = saved.then((r2) => new Blob([r2.markdownAbs], { type: "text/plain" }));
      try {
        await ctx.clipboard.write({ "text/plain": text });
      } catch (e) {
        await saved;
        throw e;
      }
      const r = await saved;
      const n = ctx.batch.annotations.length;
      const message = r.files.length ? `Saved ${r.files.length} file${r.files.length === 1 ? "" : "s"} and copied paths` : `Copied ${n} note${n === 1 ? "" : "s"}`;
      return { message, detail: r.dir };
    }
  };

  // src/targets/files.js
  var files_default = {
    id: "files",
    label: "Copy files",
    description: "notes.md + attachments as files (macOS)",
    icon: "clip",
    finishes: true,
    requires: "companion-mac",
    async run(ctx) {
      const r = await ctx.companion.save({ pasteboard: true });
      const pb = r.pasteboard || {};
      if (!pb.ok) throw new Error(pb.error || "The companion could not write to the pasteboard");
      return { message: `Copied ${pb.readBack.length} file${pb.readBack.length === 1 ? "" : "s"} to the pasteboard`, detail: r.dir };
    }
  };

  // src/zip.js
  var CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 3988292384 ^ c >>> 1 : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    let c = 4294967295;
    for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 255] ^ c >>> 8;
    return (c ^ 4294967295) >>> 0;
  }
  function dosTime(d) {
    const time = d.getHours() << 11 | d.getMinutes() << 5 | Math.floor(d.getSeconds() / 2);
    const date = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
    return { time, date };
  }
  async function toBytes(data) {
    if (typeof data === "string") return new TextEncoder().encode(data);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    return new Uint8Array(await data.arrayBuffer());
  }
  async function makeZip(files, date = /* @__PURE__ */ new Date()) {
    const enc = new TextEncoder();
    const { time, date: dd } = dosTime(date);
    const parts = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const bytes = await toBytes(f.data);
      const crc = crc32(bytes);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 67324752, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 2048, true);
      local.setUint16(8, 0, true);
      local.setUint16(10, time, true);
      local.setUint16(12, dd, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, bytes.length, true);
      local.setUint32(22, bytes.length, true);
      local.setUint16(26, name.length, true);
      local.setUint16(28, 0, true);
      parts.push(new Uint8Array(local.buffer), name, bytes);
      const cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 33639248, true);
      cd.setUint16(4, 20, true);
      cd.setUint16(6, 20, true);
      cd.setUint16(8, 2048, true);
      cd.setUint16(10, 0, true);
      cd.setUint16(12, time, true);
      cd.setUint16(14, dd, true);
      cd.setUint32(16, crc, true);
      cd.setUint32(20, bytes.length, true);
      cd.setUint32(24, bytes.length, true);
      cd.setUint16(28, name.length, true);
      cd.setUint16(30, 0, true);
      cd.setUint16(32, 0, true);
      cd.setUint16(34, 0, true);
      cd.setUint16(36, 0, true);
      cd.setUint32(38, 0, true);
      cd.setUint32(42, offset, true);
      central.push(new Uint8Array(cd.buffer), name);
      offset += 30 + name.length + bytes.length;
    }
    const cdSize = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 101010256, true);
    end.setUint16(8, files.length, true);
    end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
  }

  // src/targets/zip.js
  var zip_default = {
    id: "zip",
    label: "Export",
    description: "Download notes and attachments as a ZIP file",
    icon: "download",
    finishes: true,
    async run(ctx) {
      const files = await ctx.files();
      const zip = await makeZip([
        { name: "notes.md", data: ctx.markdown() },
        { name: "batch.json", data: ctx.json() },
        ...files.map((f) => ({ name: `attachments/${f.name}`, data: f.blob }))
      ]);
      const name = `hitmark-${ctx.slug}-${ctx.stamp}.zip`;
      ctx.download(zip, name);
      return { message: `Exported ${name}`, detail: `${files.length + 2} files, ${(zip.size / 1024).toFixed(0)} KB` };
    }
  };

  // src/targets/index.js
  var createTargets = (custom) => createRegistry([chat_default, paths_default, files_default, zip_default], custom);

  // src/theme.js
  var LIGHT_CANVAS = [255, 255, 255];
  var DARK_CANVAS = [18, 18, 18];
  var DATA_ATTRS = ["data-theme", "data-mode", "data-bs-theme", "data-color-mode", "data-color-scheme"];
  var probe;
  function parseColor2(css2) {
    if (!css2 || css2 === "transparent") return null;
    const m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(css2);
    if (m) {
      const a = m[4] == null ? 1 : m[4].endsWith("%") ? parseFloat(m[4]) / 100 : +m[4];
      return a > 0 ? [+m[1], +m[2], +m[3], a] : null;
    }
    try {
      probe ||= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
      probe.clearRect(0, 0, 1, 1);
      probe.fillStyle = "rgba(0, 0, 0, 0)";
      probe.fillStyle = css2;
      probe.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
      return a ? [r, g, b, a / 255] : null;
    } catch {
      return null;
    }
  }
  function luminance([r, g, b]) {
    const lin = (c) => (c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }
  var schemeWord = (s) => {
    const v = String(s || "").toLowerCase();
    const d = /\bdark\b/.test(v);
    const l = /\blight\b/.test(v);
    return d && !l ? "dark" : l && !d ? "light" : d && l ? "both" : null;
  };
  var osDark = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: dark)").matches;
  function canvasScheme(html) {
    let s = schemeWord(html && getComputedStyle(html).colorScheme);
    if (!s) s = schemeWord(document.querySelector('meta[name="color-scheme"]')?.content);
    return s === "dark" || s === "both" && osDark() ? "dark" : "light";
  }
  function signal(els) {
    for (const el of els) {
      if (el.classList.contains("dark") && !el.classList.contains("light")) return ["dark", `class on ${el.localName}`];
      if (el.classList.contains("light") && !el.classList.contains("dark")) return ["light", `class on ${el.localName}`];
    }
    for (const el of els)
      for (const a of DATA_ATTRS) {
        const w = schemeWord(el.getAttribute(a));
        if (w === "dark" || w === "light") return [w, `${a} on ${el.localName}`];
      }
    const cs = schemeWord(els[0] && getComputedStyle(els[0]).colorScheme);
    if (cs === "dark" || cs === "light") return [cs, "color-scheme"];
    const meta = schemeWord(document.querySelector('meta[name="color-scheme"]')?.content);
    if (meta === "dark" || meta === "light") return [meta, "meta color-scheme"];
    return null;
  }
  function detectPageTheme(doc = document) {
    const html = doc.documentElement;
    const body = doc.body;
    const els = [html, body].filter(Boolean);
    let color = canvasScheme(html) === "dark" ? DARK_CANVAS : LIGHT_CANVAS;
    let painted = false;
    for (const el of [html, body]) {
      if (!el) continue;
      const c = parseColor2(getComputedStyle(el).backgroundColor);
      if (!c) continue;
      painted = true;
      color = color.map((v, i) => c[i] * c[3] + v * (1 - c[3]));
    }
    const lum = luminance(color);
    if (painted && (lum < 0.4 || lum >= 0.6)) return { theme: lum < 0.5 ? "dark" : "light", source: "background", lum };
    const s = signal(els);
    if (s) return { theme: s[0], source: s[1], lum };
    return { theme: lum < 0.5 ? "dark" : "light", source: painted ? "background" : "canvas", lum };
  }

  // src/pinplace.js
  var GAP = 8;
  var PUSH = 6;
  var PUSHES = 5;
  var PUSH_COST = 30;
  var EDGE = 2;
  var RING = 4;
  var QUADS = ["ur", "ul", "dr", "dl"];
  var INTERACTIVE = "a[href],button,input,select,textarea,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[contenteditable]:not([contenteditable=false])";
  var area = (a, b) => {
    const w = Math.min(a.r, b.r) - Math.max(a.l, b.l);
    const h2 = Math.min(a.b, b.b) - Math.max(a.t, b.t);
    return w > 0 && h2 > 0 ? w * h2 : 0;
  };
  var box = (l, t, w, h2) => ({ l, t, r: l + w, b: t + h2 });
  var outside = (c, vw, vh) => {
    const full = (c.r - c.l) * (c.b - c.t);
    return full - area(c, box(EDGE, EDGE, vw - 2 * EDGE, vh - 2 * EDGE));
  };
  function measureObstacles(samples, near, skip) {
    const els = /* @__PURE__ */ new Set();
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
    const seenInter = /* @__PURE__ */ new Set();
    const seenText = /* @__PURE__ */ new Set();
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
        const r2 = ie.getBoundingClientRect();
        const b = box(r2.left, r2.top, r2.width, r2.height);
        if (area(b, near)) inter.push(b);
      }
      const r = el.getBoundingClientRect();
      if (el === document.body || el === document.documentElement || r.width * r.height > nearArea * 12) {
        for (const n of el.childNodes) if (n.nodeType === 3) addText(n);
        continue;
      }
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = tw.nextNode(); n && budget > 0; n = tw.nextNode()) addText(n);
    }
    return { text, inter };
  }
  function candidates(anchor, w, h2) {
    const out = [];
    const gap = anchor.gap ?? GAP;
    const add = (q, cx, cy, sx, sy, cost) => {
      for (let k = 0; k <= PUSHES; k++) {
        const ox = cx + sx * (gap + k * PUSH);
        const oy = cy + sy * (gap + k * PUSH);
        out.push({ q, k, cost: cost + k * PUSH_COST, c: box(sx > 0 ? ox : ox - w, sy > 0 ? oy : oy - h2, w, h2), ax: cx, ay: cy });
      }
    };
    if (anchor.kind === "point") {
      QUADS.forEach((q, i) => add(q, anchor.x, anchor.y, q[1] === "r" ? 1 : -1, q[0] === "d" ? 1 : -1, i));
      return out;
    }
    const { l, t, r, b } = anchor.box;
    const g = GAP - 6;
    const corner = { ur: [r, t], ul: [l, t], dr: [r, b], dl: [l, b] };
    QUADS.forEach((q, i) => {
      const [cx, cy] = corner[q];
      const sx = q[1] === "r" ? 1 : -1;
      const sy = q[0] === "d" ? 1 : -1;
      for (let k = 0; k <= PUSHES; k++) {
        const ox = cx + sx * (g + k * PUSH);
        const oy = cy + sy * (g + k * PUSH);
        out.push({ q, k, cost: i + k * PUSH_COST, c: box(sx > 0 ? ox : ox - w, sy > 0 ? oy : oy - h2, w, h2), ax: cx, ay: cy });
      }
    });
    const flip = { ur: "dl", ul: "dr", dr: "ul", dl: "ur" };
    QUADS.forEach((q, i) => {
      const [cx, cy] = corner[q];
      const sx = q[1] === "r" ? -1 : 1;
      const sy = q[0] === "d" ? -1 : 1;
      const ox = cx + sx * 2;
      const oy = cy + sy * 2;
      out.push({ q: flip[q], k: 0, cost: 400 + i, c: box(sx > 0 ? ox : ox - w, sy > 0 ? oy : oy - h2, w, h2), ax: cx, ay: cy, inside: true });
    });
    return out;
  }
  function neighbourhood(anchor, w, h2) {
    const cs = candidates(anchor, w, h2);
    const n = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
    for (const { c } of cs) n.l = Math.min(n.l, c.l), n.t = Math.min(n.t, c.t), n.r = Math.max(n.r, c.r), n.b = Math.max(n.b, c.b);
    return { near: n, samples: cs.filter((x) => x.k === 0 || x.k === PUSHES).map((x) => x.c) };
  }
  function choose(anchor, w, h2, obs, placed, vw, vh) {
    const line = anchor.kind === "point" ? (t) => t.t <= anchor.y && t.b >= anchor.y : () => false;
    let best = null;
    for (const cand of candidates(anchor, w, h2)) {
      const c2 = { l: cand.c.l - RING, t: cand.c.t - RING, r: cand.c.r + RING, b: cand.c.b + RING };
      let s = cand.cost;
      for (const t of obs.text) s += area(c2, t) * (line(t) ? 6 : 2);
      for (const i of obs.inter) s += area(c2, i) * 0.15;
      if (anchor.kind === "point" && cand.k) {
        const ex = cand.q[1] === "r" ? cand.c.l : cand.c.r;
        const ey = cand.q[0] === "d" ? cand.c.t : cand.c.b;
        for (let f = 0.1; f < 1; f += 0.1) {
          const x = anchor.x + (ex - anchor.x) * f;
          const y = anchor.y + (ey - anchor.y) * f;
          for (const t of obs.text) if (x >= t.l && x <= t.r && y >= t.t && y <= t.b) s += 12;
        }
      }
      if (anchor.box && cand.inside) s += area(c2, anchor.box) * 0.5;
      s += outside(cand.c, vw, vh) * 60;
      for (const p of placed) s += area(c2, p) * 80;
      if (!best || s < best.s) best = { ...cand, s };
    }
    const c = best.c;
    const dx = Math.min(0, vw - EDGE - c.r) + Math.max(0, EDGE - c.l);
    const dy = Math.min(0, vh - EDGE - c.b) + Math.max(0, EDGE - c.t);
    return { q: best.q, k: best.k, body: box(c.l + dx, c.t + dy, w, h2), ax: best.ax, ay: best.ay };
  }

  // src/textedit.js
  var norm = (s) => String(s ?? "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  var SKIP = /^(script|style|noscript|template|textarea|select|option)$/;
  var TEXT_INPUT = /^(text|search|email|url|tel|number|)$/i;
  function fieldAttr(el) {
    if (!el || el.nodeType !== 1) return null;
    const tag = el.localName;
    if (tag !== "textarea" && !(tag === "input" && TEXT_INPUT.test(el.getAttribute("type") || ""))) return null;
    if (el.value) return "value";
    if (el.getAttribute("placeholder")) return "placeholder";
    return "value";
  }
  var directTexts = (el) => [...el.childNodes].filter((n) => n.nodeType === 3);
  function ownText(el) {
    if (!el || el.nodeType !== 1 || SKIP.test(el.localName) || el.isContentEditable) return null;
    return directTexts(el).find((n) => n.data.trim()) || null;
  }
  var inside = (b, x, y, pad2 = 0) => x >= b.left - pad2 && x <= b.right + pad2 && y >= b.top - pad2 && y <= b.bottom + pad2;
  function textNodeAt(el, x, y) {
    const r = document.createRange();
    let best = null;
    let bd = 13;
    for (const n of directTexts(el)) {
      if (!n.data.trim()) continue;
      r.selectNodeContents(n);
      for (const b of r.getClientRects()) {
        if (inside(b, x, y)) return n;
        const d = Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom));
        if (d < bd) bd = d, best = n;
      }
    }
    return best;
  }
  function offsetAt(node, x, y) {
    const r = document.createRange();
    const n = Math.min(node.data.length, 4e3);
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < n; i++) {
      r.setStart(node, i);
      r.setEnd(node, i + 1);
      const b = r.getBoundingClientRect();
      if (!b.width && !b.height) continue;
      if (inside(b, x, y)) return x < b.left + b.width / 2 ? i : i + 1;
      const d = Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom) * 4);
      if (d < bd) bd = d, best = x < b.left ? i : i + 1;
    }
    return best;
  }
  var WORD = /[\p{L}\p{N}_'’-]/u;
  function wordAt(text, i) {
    let s = i;
    let e = i;
    if (!WORD.test(text[i] || "") && WORD.test(text[i - 1] || "")) s = e = i - 1;
    if (!WORD.test(text[s] || "")) return [i, i];
    while (s > 0 && WORD.test(text[s - 1])) s--;
    while (e < text.length && WORD.test(text[e])) e++;
    return [s, e];
  }
  function changedSegment(before, after) {
    if (before.length <= 80 && after.length <= 80) return { before, after };
    let p = 0;
    while (p < before.length && p < after.length && before[p] === after[p]) p++;
    let s = 0;
    while (s < before.length - p && s < after.length - p && before[before.length - 1 - s] === after[after.length - 1 - s]) s++;
    while (p > 0 && !/\s/.test(before[p - 1])) p--;
    let eb = before.length - s;
    while (eb < before.length && !/\s/.test(before[eb])) eb++;
    const ea = after.length - (before.length - eb);
    return { before: before.slice(p, eb), after: after.slice(p, ea) };
  }
  function multiline(el) {
    if (el.localName === "textarea") return true;
    if (el.localName === "input") return false;
    return /^(pre|pre-wrap|pre-line|break-spaces)$/.test(getComputedStyle(el).whiteSpace);
  }
  function elementText(el, attr) {
    if (attr === "value") return el.value;
    if (attr === "placeholder") return el.getAttribute("placeholder") || "";
    return el.textContent;
  }
  var escText = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  var escAttr = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  var VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
  function openTag(el, maxAttr = 40) {
    let s = `<${el.localName}`;
    for (const a of el.attributes) {
      if (a.name === "contenteditable" || a.name === "spellcheck") continue;
      const v = a.value.length > maxAttr ? a.value.slice(0, maxAttr - 1) + "\u2026" : a.value;
      s += a.value === "" ? ` ${a.name}` : ` ${a.name}="${escAttr(v)}"`;
    }
    return s + ">";
  }
  function snippet(el, { max = 200, textFor = (n) => n.data } = {}) {
    const open = openTag(el);
    if (VOID.test(el.localName)) return open.length > max ? open.slice(0, max - 2) + "\u2026>" : open;
    const close = `</${el.localName}>`;
    let inner = "";
    for (const n of el.childNodes) {
      if (n.nodeType === 3) inner += escText(textFor(n));
      else if (n.nodeType === 1 && n.localName !== "hitmark-edit") inner += `${openTag(n, 24)}\u2026</${n.localName}>`;
      else if (n.nodeType === 1) inner += escText(n.textContent);
    }
    inner = inner.replace(/\s+/g, " ").trim();
    const room = max - open.length - close.length;
    if (inner.length > room) inner = inner.slice(0, Math.max(0, room - 1)).trimEnd() + "\u2026";
    return open + inner + close;
  }
  function countVisible(needle, { root = document.body, skip = () => false, textFor = (n) => n.data } = {}) {
    const want = norm(needle);
    if (!want) return 0;
    let count = 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => {
        if (n.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        if (skip(n) || /^(script|style|noscript|template|head|title)$/.test(n.localName)) return NodeFilter.FILTER_REJECT;
        if (n.checkVisibility && !n.checkVisibility({ visibilityProperty: true })) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_SKIP;
      }
    });
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const t = norm(textFor(n));
      if (t.length >= want.length) count += t.split(want).length - 1;
    }
    return count;
  }

  // src/app.js
  var modEnter = isMac ? "\u2318\u21A9" : "Ctrl+Enter";
  var chatResolve = {
    id: "chat-resolve",
    label: "Copy & Resolve",
    description: "Copy, then move unchanged notes to History",
    icon: "check"
  };
  var inMenu = (t) => t.id !== "paths" && t.id !== "files";
  var MARGIN = 16;
  var EDGE2 = 8;
  var DOT_INSET = 4;
  var DOT_SIZE = 36;
  var uid = () => Math.random().toString(36).slice(2, 10);
  var NOTE_VERSION = 2;
  var MOVE_HINT_LIMIT = 3;
  var AREA_MIN = 12;
  var AREA_HANDLES = [
    ["nw", 0, 0, "nwse"],
    ["n", 50, 0, "ns"],
    ["ne", 100, 0, "nesw"],
    ["e", 100, 50, "ew"],
    ["se", 100, 100, "nwse"],
    ["s", 50, 100, "ns"],
    ["sw", 0, 100, "nesw"],
    ["w", 0, 50, "ew"]
  ];
  var MAX_FILE = 50 * 1024 * 1024;
  var TEXT_INLINE = 16 * 1024;
  var TEXT_EXT = /^(md|markdown|txt|json|css|html?|csv)$/;
  var TYPE_BY_EXT = { md: "text/markdown", markdown: "text/markdown", txt: "text/plain", csv: "text/csv", json: "application/json", css: "text/css", html: "text/html", htm: "text/html", pdf: "application/pdf" };
  var extOf = (name) => (/\.([a-z0-9]+)$/i.exec(name || "") || [])[1]?.toLowerCase() || "";
  var MODES = { point: "Point", text: "Edit text" };
  var KIND_LABEL = { point: "Point", area: "Area", element: "Element", text: "Text edit" };
  var needsElementDescription = (a) => a.kind === "element" && (!a.targets[0]?.tag || !a.targets[0]?.classes);
  var ON_ELEMENT = (a) => a.kind === "element" || a.kind === "text";
  function pageMeta() {
    const dark = detectPageTheme().theme === "dark";
    return {
      url: location.href,
      route: location.pathname + location.search + location.hash,
      title: document.title || "",
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio || 1 },
      scroll: { x: Math.round(scrollX), y: Math.round(scrollY) },
      colorScheme: dark ? "dark" : "light",
      capturedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  var isNewSinceCopy = (b, a) => !!b.copiedAt && !a.copiedAt;
  var allAtts = (batch) => batch.annotations.flatMap((a) => a.attachments || []);
  var blobIds = (batch) => [...allAtts(batch), ...batch.screenshot ? [batch.screenshot] : []].map((a) => a.id);
  var stamp = (d = /* @__PURE__ */ new Date()) => {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  };
  var fmtTime = (t) => new Date(t).toLocaleString(void 0, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  var plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  var UNDO_CAP = 50;
  var cloneAnn = (a) => JSON.parse(JSON.stringify(a, (k, v) => k.startsWith("_") || k === "draft" ? void 0 : v));
  var attIds = (a) => (a?.attachments || []).map((x) => x.id);
  var ROUND_META = ["created", "copiedAt", "copies", "fixDismissed"];
  var Hitmark = class {
    constructor({ companion, projectKey, targets, guest } = {}) {
      this.companionUrl = companion;
      this.guest = guest;
      this.store = createStore(projectKey, guest?.scope);
      this.targets = createTargets(targets);
      this.ui = this.store.loadUI();
      const target = this.defaultTarget();
      if (!target || !inMenu(target) || !companion && target.requires) this.ui.target = "chat";
      this.batch = newDraft();
      this.route = routeKey();
      this.history = [];
      this.mode = null;
      this.hoverEl = null;
      this.active = null;
      this.panel = null;
      this.tab = "batch";
      this.urls = /* @__PURE__ */ new Map();
      this.timers = /* @__PURE__ */ new Set();
      this.frames = /* @__PURE__ */ new Set();
      this.lifetime = new AbortController();
      this.raf = 0;
      this.lastTipAt = 0;
      this.undoStack = [];
      this.redoStack = [];
      this.orphans = /* @__PURE__ */ new Set();
      this.build();
      this.host.inert = true;
      this.bind();
      this.placeToolbar();
      this.ready = this.load();
    }
    async load() {
      try {
        await this.store.migrateRoutes().catch((e) => console.warn("[hitmark] could not merge notes across routes", e));
        const { draft, history: history2 } = await this.store.loadDraft();
        if (this.destroyed) return;
        this.history = history2;
        this.batch = draft;
      } catch (e) {
        console.warn("[hitmark] IndexedDB unavailable; notes will not persist.", e);
      }
      if (this.destroyed) return;
      this.loaded = true;
      this.host.inert = false;
      this.retryRefresh();
      this.persist(false);
      this.applyEdits();
      this.schedule();
      this.frame(() => this.checkTargets());
      let pending = null;
      try {
        pending = sessionStorage.getItem(this.store.openKey);
        sessionStorage.removeItem(this.store.openKey);
      } catch {
      }
      const ann = pending && this.batch.annotations.find((a) => a.id === pending);
      if (ann && this.isHere(ann)) this.after(() => this.focusAnn(ann), 0);
    }
    // ================================================================ Routes
    // One round per site; each note belongs to the route it was made on (path + query). Only this
    // route's notes are drawn, flagged and checked; the count and Copy cover the whole site.
    isHere(a) {
      return (a.route || this.route) === this.route;
    }
    // Client-side navigation: wrap pushState/replaceState (call through, never change arguments or
    // return values) and listen to popstate/hashchange. Restored on destroy if nobody re-wrapped them.
    watchRoutes(on) {
      const self = this;
      for (const m of ["pushState", "replaceState"]) {
        const orig = history[m];
        if (typeof orig !== "function") continue;
        const wrapped = function(...args) {
          const r = orig.apply(this, args);
          if (!self.destroyed) {
            if (!self.navigating) self.historyUsed = true;
            self.onRouteMaybe();
          }
          return r;
        };
        history[m] = wrapped;
        this.offs.push(() => history[m] === wrapped && (history[m] = orig));
      }
      on(window, "popstate", () => this.onRouteMaybe());
      on(window, "hashchange", () => this.onRouteMaybe());
    }
    onRouteMaybe() {
      queueMicrotask(() => !this.destroyed && routeKey() !== this.route && this.routeChanged());
    }
    routeChanged() {
      this.cancelMove();
      this.selectedArea = null;
      this.setHoverArea(null);
      const from = this.route;
      if (this.editing) this.commitEdit();
      this.closeActive(true, true);
      this.togglePanel(null);
      if (this.review) this.endReview?.();
      this.hideTip();
      for (const a of this.batch.annotations) {
        if (a.kind === "text" && a._applied && (a.route || from) === from) this.unapplyEdit(a);
        delete a._els;
        delete a._anchor;
      }
      this.hoverEl = null;
      this.route = routeKey();
      this.settling = true;
      this.schedule();
      this.stopSettling?.();
      let quiet;
      const done = () => {
        this.stopSettling();
        this.settling = false;
        this.applyEdits();
        this.checkTargets();
        this.persist(false);
        this.schedule();
        const id = this.pendingOpen;
        this.pendingOpen = null;
        const ann = id && this.batch.annotations.find((a) => a.id === id);
        if (ann && this.isHere(ann)) this.focusAnn(ann);
      };
      const mo = new MutationObserver(() => (this.clearAfter(quiet), quiet = this.after(done, 120)));
      mo.observe(document.body || document.documentElement, { subtree: true, childList: true, characterData: true });
      quiet = this.after(done, 120);
      const cap = this.after(done, 1e3);
      this.stopSettling = () => {
        mo.disconnect();
        this.clearAfter(quiet);
        this.clearAfter(cap);
        this.stopSettling = null;
      };
    }
    // Open a note from the list. Another route: History API apps get pushState + popstate (no reload);
    // other sites a full load, after which the note opens.
    goToNote(ann) {
      if (this.isHere(ann)) return this.focusAnn(ann);
      if (!sameOriginPath(ann.route, location.origin)) return;
      const url = location.origin + ann.route;
      this.togglePanel(null);
      if (this.historyUsed) {
        this.pendingOpen = ann.id;
        this.navigating = true;
        try {
          history.pushState(null, "", url);
        } finally {
          this.navigating = false;
        }
        dispatchEvent(new PopStateEvent("popstate", { state: null }));
        return;
      }
      try {
        if (ann.id) sessionStorage.setItem(this.store.openKey, ann.id);
      } catch {
      }
      this.flush();
      location.assign(url);
    }
    dotTip() {
      if (!this.ui.collapsed) return "Collapse \xB7 drag to move";
      const open = this.batch.annotations;
      const here = open.filter((a) => this.isHere(a)).length;
      return here === open.length ? "Open hitmark \xB7 drag to move" : `${here} here \xB7 ${open.length - here} on other routes \xB7 drag to move`;
    }
    // ================================================================ DOM
    build() {
      const host = this.host = document.createElement("hitmark-overlay");
      host.setAttribute("data-hitmark", "");
      const shadow = this.shadow = host.attachShadow({ mode: "open" });
      shadow.append(h("style", null, css));
      this.catcher = h("div", { class: "catcher", "aria-hidden": "true" });
      this.drawing = h("div", { class: "drawing" });
      this.marks = h("div", { class: "marks" });
      this.areaHandles = h(
        "div",
        { class: "area-handles", hidden: true, "aria-hidden": "true" },
        AREA_HANDLES.map(([side, x, y, cursor]) => h("div", {
          class: "area-handle",
          "data-handle": side,
          style: { left: x + "%", top: y + "%", cursor: cursor + "-resize" }
        }))
      );
      this.outlines = h("div");
      this.emarks = h("div", { class: "emarks" });
      this.ehl = h("div", { class: "ehl" });
      this.ering = h("div", { class: "ering" });
      this.chip = h("div", { class: "chip" }, h("span", { class: "sel" }), h("span", { class: "dim" }));
      this.edges = ["above", "below"].map((dir) => {
        const button = h("button", { type: "button", class: "edge", "data-dir": dir, hidden: "" });
        button.addEventListener("click", () => this.scrollToPin(button));
        return button;
      });
      this.pins = h("div", { class: "pins", role: "group", "aria-label": "Annotation pins" });
      this.fileInput = h("input", { type: "file", multiple: true, hidden: true, tabindex: "-1", accept: this.guest ? "image/png,image/jpeg" : null });
      this.popNum = h("span", { class: "num" });
      this.popTitle = h("b");
      this.popSub = h("span");
      this.popNote = h("textarea", { class: "note", rows: "2", placeholder: this.guest ? "What should change? You can attach a PNG or JPEG." : "What should change? Paste or drop images, videos or files here.", maxlength: this.guest ? 8e3 : null, spellcheck: "true", "aria-label": "Note" });
      this.popThumbs = h("div", { class: "thumbs", "aria-label": "Attachments" });
      this.actAttach = h("button", { class: "act attach", type: "button", title: this.guest ? "Attach PNG or JPEG (up to 5 MiB)" : "Attach images, videos or files (max 50 MB each)" }, icon("clip"), h("span", { class: "sr" }, "Attach"));
      this.popDrop = h(
        "div",
        { class: "drop composer" },
        this.popNote,
        this.popThumbs,
        h("div", { class: "composer-bar" }, this.actAttach)
      );
      this.popDelete = h("button", { class: "btn danger", type: "button", title: `Delete note (undo: ${undoKeys})` }, icon("trash"), "Delete");
      this.popRevert = h("button", { class: "btn", type: "button", title: `Put the original text back and drop this edit (undo: ${undoKeys})` }, icon("undo"), "Revert");
      this.popDiff = h("div", { class: "pdiff", "aria-label": "Text change" });
      this.revLabel = h("span", { class: "rev-l" });
      this.revNot = h("button", { class: "btn", type: "button", title: "Keep this note open; clear the flag" }, "Not fixed");
      this.popReview = h("div", { class: "rev", role: "group", "aria-label": "Review fixed notes" }, h("i", { class: "rev-dot", "aria-hidden": "true" }), this.revLabel, h("span", { class: "grow" }), this.revNot);
      this.popResolve = h("button", { class: "btn", type: "button", title: `Mark as done (R on a focused pin; undo: ${undoKeys})` }, icon("check"), "Resolve");
      this.popSave = h("button", { class: "btn primary", type: "button" }, "Save", h("kbd", null, modEnter));
      this.pop = h(
        "div",
        { class: "surface float pop", role: "dialog", "aria-label": "Note" },
        h(
          "div",
          { class: "pop-head" },
          this.popNum,
          h("div", { class: "target" }, this.popTitle, this.popSub),
          h("button", { class: "ib", type: "button", "aria-label": "Close", "data-close": "" }, icon("close"))
        ),
        this.popReview,
        this.popDiff,
        this.popDrop,
        h("div", { class: "pop-foot" }, this.popDelete, this.popRevert, this.popResolve, this.popSave)
      );
      this.lCount = h("span");
      this.tabBatch = h("button", { type: "button", role: "tab", "aria-selected": "true" }, "Batch");
      this.tabHist = h("button", { type: "button", role: "tab", "aria-selected": "false" }, icon("history"), "History");
      this.lBody = h("div", { class: "panel-body" });
      this.lClear = h("button", { class: "ib danger", type: "button", "aria-label": "Clear open notes", title: `Clear open notes (undo: ${undoKeys})` }, icon("trash"));
      this.lResolve = this.guest ? null : h("button", { class: "btn resolve-all", type: "button" }, icon("check"), "Resolve all");
      this.lFoot = h("div", { class: "panel-foot" }, this.lClear, this.lResolve);
      this.list = h(
        "div",
        { class: "surface float panel", role: "dialog", "aria-label": "Annotations" },
        h(
          "div",
          { class: "panel-head" },
          h("div", { class: "panel-title" }, h("b", null, "hitmark"), this.lCount),
          h("button", { class: "ib", type: "button", "aria-label": "Close", "data-close": "" }, icon("close"))
        ),
        h("div", { style: { padding: "0 8px" } }, h("div", { class: "tabs", role: "tablist" }, this.tabBatch, this.tabHist)),
        this.lBody,
        this.lFoot
      );
      this.menuList = h("div", { role: "menu", "aria-label": "Copy targets" });
      this.themeBtns = [
        ["auto", "Auto (inverse)", "Opposite of the page: dark on light pages, light on dark pages"],
        ["light", "Light", "Always light"],
        ["dark", "Dark", "Always dark"]
      ].map(([v, label, title2]) => h("button", { type: "button", role: "radio", "aria-checked": "false", "data-theme": v, title: title2 }, label));
      this.themeSwitch = h("div", { class: "theme-row" }, h("span", { class: "theme-l", id: "hm-theme-l" }, "Theme"), h("div", { class: "seg", role: "radiogroup", "aria-labelledby": "hm-theme-l" }, this.themeBtns));
      this.menu = h("div", { class: "surface float menu" }, h("div", { class: "menu-label" }, "Copy or export"), this.menuList, this.themeSwitch);
      const tb = (name, ic, label, keys2) => h("button", { class: "tb", type: "button", "aria-label": label, "data-tip": label, "data-keys": keys2 || "", "data-action": name }, ic);
      this.listBadge = h("span", { class: "badge" });
      this.dotBadge = h("span", { class: "badge" });
      this.btn = {
        point: tb("point", icon("point"), `Point or drag an area \xB7 ${altKey}-click to pin, ${altKey}-drag to nest`, "C"),
        text: tb("text", icon("text"), "Edit text", "T"),
        history: tb("history", [icon("history"), this.listBadge], "Batch and History", "L"),
        eye: tb("eye", [icon("eye"), icon("eyeOff")], "Hide annotations", "H")
      };
      this.btn.history.setAttribute("aria-expanded", "false");
      for (const k of ["point", "text", "history", "eye"]) this.btn[k].setAttribute("aria-pressed", "false");
      this.goIcon = h("span", { class: "swap" }, icon("copy"), icon("check"));
      this.goLabel = h("span", { class: "tname" });
      this.go = h("button", { class: "go", type: "button", "data-tip": "Copy", "data-keys": modEnter }, this.goIcon, this.goLabel);
      this.more = h("button", { class: "more", type: "button", "aria-label": "Choose copy target", "aria-haspopup": "menu", "aria-expanded": "false" }, icon("chevron"));
      this.send = h("div", { class: "send", "data-guest": this.guest ? "" : null }, this.go, this.guest ? null : this.more);
      this.moreBadge = h("span", { class: "badge" });
      this.btn.overflow = h("button", { class: "tb tb-more", type: "button", "aria-label": "More", "aria-haspopup": "menu", "aria-expanded": "false", "data-tip": "More", "data-action": "overflow" }, icon("dots"), this.moreBadge);
      this.omenuList = h("div", { class: "menu-list", role: "menu", "aria-label": "More" });
      this.omenu = h("div", { class: "surface float omenu" }, this.omenuList);
      this.dot = h("button", { class: "dot", type: "button", "aria-keyshortcuts": "Alt+D", "data-keys": "\u2325 D" }, icon("logo"), icon("logoOpen"));
      this.tools = h(
        "div",
        { class: "tbar-tools" },
        this.btn.point,
        this.btn.text,
        h("span", { class: "sep", role: "separator" }),
        this.btn.eye,
        this.btn.history,
        this.send,
        this.btn.overflow
      );
      this.shell = h("div", { class: "surface tbar-shell" });
      this.clipEl = h("div", { class: "tbar-clip" }, this.dot, this.tools);
      this.ind = h("span", { class: "tbar-ind", "aria-hidden": "true" }, this.dotBadge);
      this.toolbar = h("div", { class: "toolbar", role: "toolbar", "aria-label": "hitmark" }, this.shell, this.clipEl, this.ind);
      this.tip = h("div", { class: "tip", role: "tooltip" });
      this.toast = h("div", { class: "surface float toast", role: "status", "aria-live": "polite" });
      this.fixp = h("div", { class: "surface float fixp", role: "region", "aria-label": "Notes that look fixed" });
      this.live = h("div", { class: "sr", "aria-live": "polite" });
      this.root = h(
        "div",
        { class: "root" },
        this.catcher,
        this.ehl,
        this.emarks,
        this.ering,
        this.marks,
        this.outlines,
        this.drawing,
        this.chip,
        this.areaHandles,
        this.pins,
        ...this.edges,
        this.pop,
        this.list,
        this.menu,
        this.omenu,
        this.toolbar,
        this.fixp,
        this.toast,
        this.tip,
        this.live,
        this.fileInput
      );
      this.safeEl = h("div", { class: "hm-safe", "aria-hidden": "true" });
      this.root.append(this.safeEl);
      shadow.append(this.root);
      this.setSide((this.ui.corner || "br")[1]);
      this.applyCollapsed(!!this.ui.collapsed, true);
      this.renderGo();
      this.renderThemeSwitch();
      this.applyVisibility();
      (document.documentElement || document.body).appendChild(host);
      this.applyTheme();
    }
    // ================================================================ Theme
    // The chrome is the inverse of the page's theme (or the user's override); marks drawn on the page
    // follow the page itself. See src/theme.js for the detection order.
    applyTheme() {
      const page = detectPageTheme();
      this.pageTheme = page;
      const pref = this.ui.theme || "auto";
      const chrome = pref === "light" || pref === "dark" ? pref : page.theme === "dark" ? "light" : "dark";
      const r = this.root;
      if (r.dataset.chrome === chrome && r.dataset.page === page.theme) return;
      r.setAttribute("data-theme-switch", "");
      r.dataset.chrome = chrome;
      r.dataset.page = page.theme;
      void getComputedStyle(r).color;
      r.removeAttribute("data-theme-switch");
    }
    // Debounced: a quick check, then a confirming one after page background transitions (~300ms) settle.
    scheduleTheme() {
      this.clearAfter(this.themeT1);
      this.clearAfter(this.themeT2);
      this.themeT1 = this.after(() => this.applyTheme(), 80);
      this.themeT2 = this.after(() => this.applyTheme(), 420);
    }
    setThemePref(v) {
      this.ui.theme = v;
      this.store.saveUI(this.ui);
      this.applyTheme();
      this.renderThemeSwitch();
    }
    renderThemeSwitch() {
      const v = this.ui.theme || "auto";
      for (const b of this.themeBtns) {
        const on = b.dataset.theme === v;
        b.setAttribute("aria-checked", String(on));
        b.tabIndex = on ? 0 : -1;
      }
    }
    watchTheme(on) {
      const relevant = (m) => m.type === "childList" || m.attributeName === "class" || m.attributeName === "style" || m.attributeName.startsWith("data-");
      let body = null;
      const observeBody = () => {
        if (document.body && document.body !== body) body = document.body, this.themeMo.observe(body, { attributes: true });
      };
      this.themeMo = new MutationObserver((recs) => {
        observeBody();
        if (recs.some((m) => m.target !== this.host && relevant(m))) this.scheduleTheme();
      });
      this.themeMo.observe(document.documentElement, { attributes: true, childList: true });
      if (document.head) this.themeMo.observe(document.head, { childList: true });
      observeBody();
      if (typeof matchMedia === "function") on(matchMedia("(prefers-color-scheme: dark)"), "change", () => this.scheduleTheme());
      on(document, "visibilitychange", () => document.visibilityState === "visible" && this.applyTheme());
      on(window, "pageshow", () => this.applyTheme());
    }
    // ================================================================ Events
    bind() {
      const on = (t, ev, fn, opt) => {
        t.addEventListener(ev, fn, opt);
        (this.offs ||= []).push(() => t.removeEventListener(ev, fn, opt));
      };
      on(document, "visibilitychange", () => {
        if (document.visibilityState === "visible") this.refreshNotes();
      });
      this.offs.push(this.store.watch(() => this.refreshNotes()));
      on(window, "keydown", (e) => this.onKey(e), true);
      on(window, "scroll", () => {
        if (this.tipHandle) this.hideTip();
        this.schedule();
      }, { capture: true, passive: true });
      const refit = () => {
        if (!this.fitRaf) this.fitRaf = this.frame(() => (this.fitRaf = 0, this.placeToolbar(), this.schedule()));
        this.clearAfter(this.fitT);
        this.fitT = this.after(() => (this.placeToolbar(), this.schedule()), 150);
      };
      on(window, "resize", refit);
      on(window, "orientationchange", refit);
      if (typeof matchMedia === "function") on(matchMedia("(pointer: coarse)"), "change", refit);
      for (const ev of ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "auxclick", "dblclick"]) on(window, ev, (e) => this.fenceEdit(e), true);
      for (const ev of ["keyup", "keypress", "beforeinput", "input"]) on(window, ev, (e) => this.editing && e.composedPath().includes(this.editing.target) && e.stopPropagation(), true);
      on(window, "pointerdown", (e) => this.onOutside(e), true);
      this.watchRoutes(on);
      on(window, "keyup", (e) => this.peek && e.key === "." && this.setPeek(false), true);
      on(window, "blur", () => (this.cancelMove(), this.setPeek(false)));
      for (const ev of ["pointermove", "pointerup", "pointercancel"]) on(window, ev, (e) => this.trackPin(e), true);
      on(window, "pagehide", () => this.gcBlobs(true));
      this.mo = new MutationObserver((recs) => {
        if (recs.some((m) => m.type !== "attributes")) this.domVersion = (this.domVersion || 0) + 1;
        this.schedule();
        this.clearAfter(this.checkT);
        this.checkT = this.after(() => this.checkTargets(), 250);
      });
      this.mo.observe(document.body || document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
      this.watchTheme(on);
      this.toolbar.addEventListener("click", (e) => {
        const b = e.target.closest("[data-action]");
        if (!b) return;
        const a = b.dataset.action;
        if (a === "point" || a === "text") this.toggleMode(a);
        else if (a === "history") this.toggleNotes();
        else if (a === "eye") this.setMarksHidden(!this.ui.marksHidden);
        else if (a === "overflow") this.togglePanel("overflow");
      });
      this.go.addEventListener("click", (e) => this.primaryAction(e.detail === 0 ? "keyboard" : "pointer"));
      this.more.addEventListener("click", () => this.togglePanel("menu"));
      this.dot.addEventListener("click", (e) => {
        const dragged = this.dragMoved && e.detail !== 0;
        this.dragMoved = false;
        if (!dragged) this.setCollapsed(!this.ui.collapsed, { from: this.dot });
      });
      this.toolbar.addEventListener("keydown", (e) => {
        if (e.target === this.dot && e.shiftKey || e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        const items = [...this.toolbar.querySelectorAll("button:enabled")].filter((b) => b.offsetParent !== null && !b.closest("[inert]"));
        const i = items.indexOf(this.shadow.activeElement);
        if (i < 0) return;
        e.preventDefault();
        items[(i + (e.key === "ArrowRight" ? 1 : -1) + items.length) % items.length].focus();
      });
      this.dot.addEventListener("keydown", (e) => {
        if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
        const m = { ArrowLeft: [null, "l"], ArrowRight: [null, "r"], ArrowUp: ["t", null], ArrowDown: ["b", null] }[e.key];
        if (!m) return;
        e.preventDefault();
        const c = this.ui.corner;
        this.setCorner((m[0] || c[0]) + (m[1] || c[1]));
      });
      this.bindDrag(this.dot);
      const tipFor = (e) => {
        if (this.tipMuted) return;
        const b = e.target.closest && e.target.closest("[data-tip]");
        if (b && this.toolbar.contains(b)) this.showTip(b, e.type === "focusin");
      };
      this.toolbar.addEventListener("pointerover", tipFor);
      this.toolbar.addEventListener("focusin", (e) => e.target.matches(":focus-visible") && tipFor(e));
      for (const ev of ["pointerleave", "focusout", "pointerdown"]) this.toolbar.addEventListener(ev, () => this.hideTip());
      this.toolbar.addEventListener("pointerdown", () => this.tipMuted = true);
      this.toolbar.addEventListener("pointerleave", () => this.tipMuted = false);
      this.catcher.addEventListener("pointermove", (e) => this.onCatcherMove(e));
      this.catcher.addEventListener("pointerdown", (e) => this.onCatcherDown(e));
      this.areaHandles.addEventListener("pointerdown", (e) => this.onCatcherDown(e));
      this.catcher.addEventListener("pointerup", (e) => this.onCatcherUp(e));
      this.catcher.addEventListener("pointerleave", () => {
        if (this.drag) return;
        this.setHoverArea(null);
        this.hoverEl = null;
        this.schedule();
      });
      for (const type of ["pointercancel", "lostpointercapture"]) this.catcher.addEventListener(type, (e) => {
        if (this.drag?.pointerId === e.pointerId) this.cancelDrag();
      });
      this.catcher.addEventListener("wheel", (e) => this.onCatcherWheel(e), { passive: false });
      this.pop.querySelector("[data-close]").addEventListener("click", () => this.closeActive(true));
      this.popSave.addEventListener("click", () => this.closeActive(true));
      this.popDelete.addEventListener("click", () => this.active && this.confirmDelete(this.popDelete, this.active.ann));
      this.popResolve.addEventListener("click", () => this.active && this.resolveAnn(this.active.ann));
      this.popRevert.addEventListener("click", () => this.active && this.revertEdit(this.active.ann));
      this.revNot.addEventListener("click", () => this.active && this.notFixed(this.active.ann));
      this.popNote.addEventListener("keydown", (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
          e.preventDefault();
          this.closeActive(true);
        } else if (e.key === "Escape") {
          e.preventDefault();
          this.closeActive(false);
        }
      });
      this.popNote.addEventListener("input", () => {
        this.autosize();
        if (this.active) {
          this.active.ann.note = this.popNote.value;
          this.changed(this.active.ann);
        }
      });
      this.pop.addEventListener("paste", (e) => {
        const files = [...e.clipboardData?.files || []];
        if (!files.length || !this.active) return;
        e.preventDefault();
        this.addFiles(this.active.ann, files, "paste");
      });
      this.pop.addEventListener("dragover", (e) => {
        if (![...e.dataTransfer?.types || []].includes("Files")) return;
        e.preventDefault();
        this.popDrop.setAttribute("data-over", "");
      });
      this.pop.addEventListener("dragleave", (e) => {
        if (!this.pop.contains(e.relatedTarget)) this.popDrop.removeAttribute("data-over");
      });
      this.pop.addEventListener("drop", (e) => {
        this.popDrop.removeAttribute("data-over");
        const files = [...e.dataTransfer?.files || []];
        if (!files.length || !this.active) return;
        e.preventDefault();
        this.addFiles(this.active.ann, files, "drop");
      });
      this.popDrop.addEventListener("click", (e) => {
        if (e.target.matches(".composer, .composer-bar, .thumbs")) this.popNote.focus({ preventScroll: true });
      });
      let restoreNoteFocus = false;
      this.actAttach.addEventListener("pointerdown", (e) => e.preventDefault());
      this.actAttach.addEventListener("click", () => {
        restoreNoteFocus = this.shadow.activeElement === this.popNote;
        this.fileInput.click();
      });
      this.fileInput.addEventListener("change", () => {
        if (this.active && this.fileInput.files.length) {
          this.addFiles(this.active.ann, [...this.fileInput.files], "file");
          if (restoreNoteFocus) this.popNote.focus({ preventScroll: true });
        }
        this.fileInput.value = "";
      });
      this.list.querySelector("[data-close]").addEventListener("click", () => this.togglePanel(null));
      this.tabBatch.addEventListener("click", () => this.setTab("batch"));
      this.tabHist.addEventListener("click", () => this.setTab("history"));
      this.lClear.addEventListener("click", () => this.confirmDelete(this.lClear));
      this.lResolve?.addEventListener("click", () => this.resolveAll({ fromBatch: true }));
      this.lBody.addEventListener("keydown", (e) => {
        const items = [...this.lBody.querySelectorAll(".history-note, .item")].filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length);
        const i = items.indexOf(this.shadow.activeElement);
        if (i < 0) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          items[clamp(i + (e.key === "ArrowDown" ? 1 : -1), 0, items.length - 1)].focus();
        } else if (this.tab === "batch" && (e.key === "Backspace" && (e.metaKey || e.ctrlKey) || e.key === "Delete")) {
          e.preventDefault();
          const ann = this.batch.annotations.find((a) => a.id === items[i].dataset.id);
          if (ann) this.confirmDelete(items[i], ann, i);
        }
      });
      this.omenu.addEventListener("keydown", (e) => {
        const items = [...this.omenuList.querySelectorAll(".mi:not([disabled])")];
        const i = items.indexOf(this.shadow.activeElement);
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
        } else if (e.key === "Tab" && !e.shiftKey && i >= 0 && this.omenu.contains(this.themeSwitch)) {
          e.preventDefault();
          this.themeBtns.find((b) => b.tabIndex === 0)?.focus({ preventScroll: true });
        } else if (e.key === "Tab" && e.shiftKey && this.themeSwitch.contains(this.shadow.activeElement)) {
          e.preventDefault();
          items[0]?.focus({ preventScroll: true });
        } else if (e.key === "Tab") this.togglePanel(null);
      });
      this.themeSwitch.addEventListener("click", (e) => {
        const b = e.target.closest("[data-theme]");
        if (b) this.setThemePref(b.dataset.theme);
      });
      this.themeSwitch.addEventListener("keydown", (e) => {
        const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
        if (!d) return;
        e.preventDefault();
        e.stopPropagation();
        const i = this.themeBtns.findIndex((b) => b.dataset.theme === (this.ui.theme || "auto"));
        const next = this.themeBtns[(i + d + this.themeBtns.length) % this.themeBtns.length];
        this.setThemePref(next.dataset.theme);
        next.focus({ preventScroll: true });
      });
      this.menu.addEventListener("keydown", (e) => {
        if (e.key === "Tab" && !e.shiftKey && this.menuList.contains(this.shadow.activeElement) && this.menu.contains(this.themeSwitch)) {
          e.preventDefault();
          return this.themeBtns.find((b) => b.tabIndex === 0)?.focus({ preventScroll: true });
        }
        if (e.key === "Tab" && e.shiftKey && this.themeSwitch.contains(this.shadow.activeElement)) {
          e.preventDefault();
          return this.focusChoice();
        }
        const items = [...this.menuList.querySelectorAll(".mi:not([disabled]), .capoff button")];
        const i = items.indexOf(this.shadow.activeElement);
        if (e.key === "Home" || e.key === "End") {
          e.preventDefault();
          items[e.key === "Home" ? 0 : items.length - 1]?.focus();
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
        } else if (e.key === "Tab") this.togglePanel(null);
      });
    }
    bindDrag(handle) {
      handle.addEventListener("pointerdown", (e) => {
        if (!e.isPrimary || e.button !== 0) return;
        this.endDrag?.();
        const v = this.visRect();
        const start = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y };
        let last = null;
        this.dragMoved = false;
        handle.setPointerCapture(e.pointerId);
        const move = (ev) => {
          if (ev.pointerId !== e.pointerId) return;
          const dx = ev.clientX - start.x;
          const dy = ev.clientY - start.y;
          if (!this.dragMoved && Math.hypot(dx, dy) < 4) return;
          if (!this.dragMoved) {
            this.dragMoved = true;
            this.hideTip();
            this.toolbar.removeAttribute("data-snapping");
            this.toolbar.setAttribute("data-dragging", "");
            this.togglePanel(null);
          }
          const vx = clamp(start.vx + dx, 4, innerWidth - v.w - 4);
          const vy = clamp(start.vy + dy, 4, innerHeight - v.h - 4);
          if (this.ui.collapsed) this.setSide(vx + v.w / 2 < innerWidth / 2 ? "l" : "r");
          const o = this.visOffset();
          this.setXY(this.toolbar, vx - o.x, vy - o.y);
          last = { x: vx, y: vy };
        };
        const noDrag = (ev) => ev.preventDefault();
        this.endDrag = () => {
          removeEventListener("dragstart", noDrag, true);
          removeEventListener("pointermove", move, true);
          removeEventListener("pointerup", up, true);
          removeEventListener("pointercancel", up, true);
          if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
          this.endDrag = null;
        };
        const up = (ev) => {
          if (ev.pointerId !== e.pointerId) return;
          this.endDrag();
          if (!this.dragMoved) return;
          this.toolbar.removeAttribute("data-dragging");
          const p = last || { x: start.vx, y: start.vy };
          this.setCorner((p.y + v.h / 2 < innerHeight / 2 ? "t" : "b") + (p.x + v.w / 2 < innerWidth / 2 ? "l" : "r"));
        };
        addEventListener("dragstart", noDrag, true);
        addEventListener("pointermove", move, true);
        addEventListener("pointerup", up, true);
        addEventListener("pointercancel", up, true);
      });
    }
    setXY(el, x, y) {
      el.style.setProperty("--x", `${Math.round(x)}px`);
      el.style.setProperty("--y", `${Math.round(y)}px`);
    }
    setCorner(corner) {
      this.ui.corner = corner;
      this.store.saveUI(this.ui);
      if (!prefersReducedMotion()) {
        this.toolbar.setAttribute("data-snapping", "");
        this.clearAfter(this.snapT);
        this.snapT = this.after(() => this.toolbar.removeAttribute("data-snapping"), 320);
      }
      this.setSide(corner[1]);
      this.placeToolbar();
    }
    // The glyph sits at the corner end.
    // DOM order follows, so Tab and arrow keys match what you see.
    setSide(side) {
      if (this.side === side) return;
      this.side = side;
      this.toolbar.dataset.side = side;
      const focused = this.shadow.activeElement === this.dot;
      if (side === "l") this.clipEl.prepend(this.dot);
      else this.clipEl.append(this.dot);
      if (focused) this.dot.focus({ preventScroll: true });
      this.instant();
    }
    // Apply the current state with transitions off (first paint, side flips), then re-enable them.
    instant() {
      this.toolbar.setAttribute("data-instant", "");
      getComputedStyle(this.shell).left;
      getComputedStyle(this.clipEl).clipPath;
      this.toolbar.removeAttribute("data-instant");
    }
    // Offset of the visible shape inside the toolbar's (constant, fully expanded) layout box.
    visOffset() {
      if (!this.ui.collapsed) return { x: 0, y: 0, w: this.toolbar.offsetWidth, h: this.toolbar.offsetHeight };
      const w = this.toolbar.offsetWidth;
      return { x: this.side === "l" ? DOT_INSET : w - DOT_INSET - DOT_SIZE, y: DOT_INSET, w: DOT_SIZE, h: DOT_SIZE };
    }
    visRect() {
      const r = this.toolbar.getBoundingClientRect();
      const o = this.visOffset();
      return { x: r.left + o.x, y: r.top + o.y, w: o.w, h: o.h };
    }
    // Safe-area insets (env()) in px, read from a probe inside the shadow root.
    safeArea() {
      const cs = getComputedStyle(this.safeEl);
      const n = (v) => parseFloat(v) || 0;
      return { t: n(cs.paddingTop), r: n(cs.paddingRight), b: n(cs.paddingBottom), l: n(cs.paddingLeft) };
    }
    // Measure each layout at its natural spacing. Only the More fallback can shrink its gaps.
    fitToolbar(sa) {
      const tb = this.toolbar;
      const avail = innerWidth - sa.l - sa.r;
      const room = avail - 2 * EDGE2;
      const focus = this.shadow.activeElement;
      tb.removeAttribute("data-compact");
      tb.removeAttribute("data-icons");
      tb.style.removeProperty("--hm-gap");
      tb.toggleAttribute("data-coarse", typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);
      const narrow = tb.offsetWidth + 2 * MARGIN > avail;
      if (narrow) {
        if (this.guest) tb.setAttribute("data-compact", "share");
        else tb.setAttribute("data-icons", "");
      }
      if (narrow && tb.offsetWidth > room) {
        tb.removeAttribute("data-icons");
        tb.setAttribute("data-compact", "");
        const over = tb.offsetWidth - room;
        if (over > 0) {
          const n = [...this.clipEl.querySelectorAll(".dot, .tbar-tools > *")].filter((el) => el.offsetWidth > 0).length;
          const gap = parseFloat(getComputedStyle(this.tools).columnGap) || 0;
          tb.style.setProperty("--hm-gap", `${Math.max(0, gap - over / Math.max(1, n - 1))}px`);
        }
      }
      const wasIcons = !!this.icons;
      this.icons = tb.hasAttribute("data-icons");
      if (this.icons) this.more.dataset.tip = this.more.getAttribute("aria-label");
      else this.more.removeAttribute("data-tip");
      if (this.icons !== wasIcons) this.hideTip();
      const wasCompact = !!this.compact;
      this.compact = tb.hasAttribute("data-compact");
      if (this.compact !== wasCompact) {
        if (this.panel === "overflow" || this.panel === "menu") this.togglePanel(null);
        (this.compact ? this.omenu : this.menu).append(this.themeSwitch);
        if (focus === this.btn.overflow || this.compact && [this.more, this.btn.eye, this.btn.history].includes(focus)) this.focusNotes();
        this.hideTip();
      }
      return narrow ? EDGE2 : MARGIN;
    }
    placeToolbar() {
      const sa = this.safeArea();
      const m = this.fitToolbar(sa);
      const w = this.toolbar.offsetWidth;
      const th = this.toolbar.offsetHeight;
      const c = this.ui.corner || "br";
      const x = c[1] === "l" ? sa.l + m : innerWidth - sa.r - w - m;
      const y = c[0] === "t" ? sa.t + m : innerHeight - sa.b - th - m;
      this.setXY(this.toolbar, x, y);
      const o = this.visOffset();
      this.tb = { x: x + o.x, y: y + o.y, w: o.w, h: o.h, corner: c };
      const overlaps = x < innerWidth / 2 + 48 && x + w > innerWidth / 2 - 48;
      this.edges[0].style.top = `${overlaps && c[0] === "t" ? y + th + 8 : sa.t + 8}px`;
      this.edges[1].style.bottom = `${overlaps && c[0] === "b" ? innerHeight - y + 8 : sa.b + 8}px`;
      if (this.panel === "list") this.placeNear(this.list);
      if (this.panel === "menu") this.placeNear(this.menu, this.send);
      if (this.panel === "overflow") this.placeNear(this.omenu, this.btn.overflow);
      if (this.fixp?.hasAttribute("data-open")) this.placeFixPrompt();
    }
    // Panels open from the toolbar edge that faces the viewport centre.
    placeNear(panel, anchorEl) {
      const { corner } = this.tb;
      const ar = (anchorEl || this.toolbar).getBoundingClientRect();
      const pw = panel.offsetWidth;
      const ph = panel.offsetHeight;
      const px = corner[1] === "r" ? ar.right - pw : ar.left;
      const py = corner[0] === "b" ? this.tb.y - ph - 8 : this.tb.y + this.tb.h + 8;
      this.setXY(panel, clamp(px, 8, innerWidth - pw - 8), clamp(py, 8, innerHeight - ph - 8));
      panel.style.setProperty("--origin", `${corner[0] === "b" ? "bottom" : "top"} ${corner[1] === "r" ? "right" : "left"}`);
    }
    showTip(b, immediate, pin) {
      this.clearAfter(this.tipT);
      const show = () => {
        this.tipHandle = pin ? b : null;
        this.tip.toggleAttribute("data-hint", !!pin);
        this.tip.replaceChildren(pin ? "Drag to move" : b.dataset.tip, ...b.dataset.keys ? [h("kbd", null, b.dataset.keys)] : []);
        const r = b.getBoundingClientRect();
        const tw = this.tip.offsetWidth;
        const above = pin ? r.top >= 44 && (pin.dataset.q[0] === "d" || r.bottom + 44 > innerHeight) : this.tb.corner[0] === "b";
        this.setXY(this.tip, clamp(r.left + r.width / 2 - tw / 2, 8, innerWidth - tw - 8), above ? r.top - 36 : r.bottom + 10);
        this.tip.setAttribute("data-open", "");
        if (!pin) this.lastTipAt = Date.now();
      };
      if (immediate || Date.now() - this.lastTipAt < 400) show();
      else this.tipT = this.after(show, 450);
    }
    hideTip() {
      this.clearAfter(this.tipT);
      if (!this.tipHandle && this.tip.hasAttribute("data-open")) this.lastTipAt = Date.now();
      this.tipHandle = null;
      this.tip.removeAttribute("data-open");
    }
    // ================================================================ Modes
    toggleMode(mode) {
      this.togglePanel(null);
      this.setMode(this.mode === mode ? null : mode);
    }
    setMode(mode) {
      this.cancelMove();
      this.selectedArea = null;
      if (this.editing && mode !== "text") this.commitEdit();
      this.mode = mode;
      this.root.toggleAttribute("data-mode", !!mode);
      this.setHoverArea(null);
      for (const k of Object.keys(MODES)) this.btn[k].setAttribute("aria-pressed", String(k === mode));
      this.syncCatcher();
      if (mode) this.catcher.setAttribute("data-mode", mode);
      this.hoverEl = null;
      if (mode === "point") this.announce(`Point mode. Click to drop a pin, drag to mark an area. Drag an area to move it or its handles to resize. Inside, ${altKey}-click to pin or ${altKey}-drag to nest. Esc to stop.`);
      if (mode === "text") this.announce("Edit text mode. Click text to edit it in place, or use arrow keys and Enter. Enter saves, Esc cancels.");
      this.schedule();
    }
    // The catcher blocks the page while a mode is on; it steps aside while a text edit is open.
    syncCatcher() {
      this.catcher.toggleAttribute("data-on", !!this.mode && !this.editing);
    }
    elementAt(x, y) {
      for (const el of document.elementsFromPoint(x, y)) {
        if (el === this.host || el === document.documentElement) continue;
        return el;
      }
      return null;
    }
    onCatcherMove(e) {
      if (this.drag && this.drag.pointerId !== e.pointerId) return;
      if (this.drag?.ann) return this.trackArea(e);
      const x = e.clientX;
      const y = e.clientY;
      if (this.drag && !this.drag.text) {
        const dx = x - this.drag.x;
        const dy = y - this.drag.y;
        if (!this.drag.area && Math.hypot(dx, dy) > 5) this.drag.area = true;
        if (this.drag.area) {
          const r = { left: Math.min(x, this.drag.x), top: Math.min(y, this.drag.y), w: Math.abs(dx), h: Math.abs(dy) };
          Object.assign(this.drawing.style, { width: `${r.w}px`, height: `${r.h}px`, transform: `translate(${r.left}px, ${r.top}px)` });
          this.drawing.setAttribute("data-on", "");
          this.setChip(`${Math.round(r.w)} \xD7 ${Math.round(r.h)}`, "", r.left, r.top, r.top + r.h);
        }
        return;
      }
      this.setHoverArea(e.altKey ? null : this.areaAt(x, y));
      const el = this.elementAt(x, y);
      this.pointer = { x, y };
      if (el !== this.hoverEl || this.mode === "point") {
        this.hoverEl = el;
        this.schedule();
      }
    }
    onCatcherDown(e) {
      e.preventDefault();
      if (e.button !== 0 || !this.mode || this.drag || this.pinDown) return;
      const { clientX: x, clientY: y, pointerId, altKey: altKey2 } = e;
      this.setHoverArea(null);
      this.hoverEl = null;
      const d = { x, y, pointerId, altKey: altKey2, text: this.mode === "text" };
      if (!d.text) {
        const handle = e.target.dataset.handle;
        const ann = !altKey2 && (handle ? this.batch.annotations.find((a) => a.id === this.selectedArea) : this.areaAt(x, y));
        this.selectedArea = null;
        if (this.movable(ann) && !ann.detached) {
          this.selectedArea = ann.id;
          d.ann = ann;
          d.origin = this.geom(ann);
          if (handle) {
            const distance = ([, u, v]) => Math.hypot(x - d.origin.x - d.origin.w * u / 100, y - d.origin.y - d.origin.h * v / 100);
            const nearest = AREA_HANDLES.reduce((a, b) => distance(a) <= distance(b) ? a : b);
            d.side = nearest[0];
            this.catcher.style.cursor = nearest[3] + "-resize";
          } else this.catcher.style.cursor = "grabbing";
        }
      }
      if (!d.ann && this.active) this.closeActive(true, true);
      this.drag = d;
      this.catcher.setPointerCapture(pointerId);
      this.schedule();
    }
    cancelDrag() {
      const d = this.drag;
      if (!d) return;
      this.drag = null;
      if (this.catcher.hasPointerCapture(d.pointerId)) this.catcher.releasePointerCapture(d.pointerId);
      this.catcher.style.removeProperty("cursor");
      this.drawing.removeAttribute("data-on");
      this.retryRefresh();
      this.schedule();
    }
    adjustArea({ x, y, w, h: h2 }, side, dx, dy) {
      if (this.guest) {
        if (!side || side.includes("w")) dx = Math.max(dx, -scrollX - x);
        if (!side || side.includes("n")) dy = Math.max(dy, -scrollY - y);
      }
      if (!side) return { x: x + dx, y: y + dy, w, h: h2 };
      if (side.includes("w")) {
        const right = x + w;
        x = Math.min(x + dx, right - AREA_MIN);
        w = right - x;
      } else if (side.includes("e")) w = Math.max(AREA_MIN, w + dx);
      if (side.includes("n")) {
        const bottom = y + h2;
        y = Math.min(y + dy, bottom - AREA_MIN);
        h2 = bottom - y;
      } else if (side.includes("s")) h2 = Math.max(AREA_MIN, h2 + dy);
      return { x, y, w, h: h2 };
    }
    // Preview only. The saved note and its undo history stay untouched until pointerup.
    trackArea(e) {
      const d = this.drag;
      const { ann } = d;
      if (!this.batch.annotations.includes(ann) || !this.movable(ann) || ann.detached) return this.cancelDrag();
      d.dx = e.clientX - d.x;
      d.dy = e.clientY - d.y;
      if (Math.hypot(d.dx, d.dy) >= 4) d.moved = true;
      if (e.type !== "pointerup") return this.schedule();
      const g = this.geom(ann);
      this.cancelDrag();
      if (!d.moved) {
        if (!d.side && this.active?.ann !== ann) this.openPop(ann);
        return;
      }
      const original = this.geom(ann);
      if (g.x === original.x && g.y === original.y && g.w === original.w && g.h === original.h) return;
      if (this.active) this.closeActive(true, true);
      this.moveAnn(ann, g.x, g.y, g);
      this.focusArea(ann);
      this.setHoverArea(this.areaAt(e.clientX, e.clientY));
    }
    onCatcherUp(e) {
      const d = this.drag;
      if (!d || d.pointerId !== e.pointerId) return;
      if (d.ann) return this.trackArea(e);
      this.drag = null;
      this.drawing.removeAttribute("data-on");
      const travel = Math.hypot(e.clientX - d.x, e.clientY - d.y);
      if (!d.area && travel < 4 && !d.altKey && !e.altKey) {
        const hit = this.areaAt(d.x, d.y);
        if (hit) return this.openPop(hit);
      }
      if (this.mode === "text" && d.text) {
        this.startEditAt(d.x, d.y, travel > 4 ? { x: e.clientX, y: e.clientY } : null);
        return;
      }
      if (this.mode === "point") {
        if (d.area) {
          const r = { left: Math.min(e.clientX, d.x), top: Math.min(e.clientY, d.y), w: Math.abs(e.clientX - d.x), h: Math.abs(e.clientY - d.y) };
          this.openPop(this.draft("area", { rect: r }));
        } else this.openPop(this.draft("point", { x: d.x, y: d.y }));
      }
    }
    // Prefer the selected area in Point mode, then the smallest visible area.
    areaAt(x, y) {
      if (this.ui.marksHidden || this.peek || this.settling) return null;
      let best = null;
      let size = Infinity;
      for (const a of this.batch.annotations) {
        if (a.kind !== "area" || a.detached || !this.isHere(a)) continue;
        const g = this.geom(a);
        if (!g || x < g.x - 1 || x > g.x + g.w + 1 || y < g.y - 1 || y > g.y + g.h + 1) continue;
        if (this.mode === "point" && a.id === this.selectedArea) return a;
        if (g.w * g.h <= size) best = a, size = g.w * g.h;
      }
      return best;
    }
    setHoverArea(a) {
      const id = a ? a.id : null;
      if (id === (this.hoverArea || null)) return;
      this.hoverArea = id;
      this.catcher.toggleAttribute("data-area", !!id);
      this.schedule();
    }
    // Outside modes the area rectangle is its own hit target (see css.js): click opens, drag does nothing.
    bindMark(m) {
      m.addEventListener("pointerdown", (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        this.markDown = { x: e.clientX, y: e.clientY };
      });
      m.addEventListener("pointerup", (e) => {
        const d = this.markDown;
        this.markDown = null;
        if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) >= 4) return;
        const a = this.areaAt(d.x, d.y) || this.batch.annotations.find((x) => x.id === m.dataset.id);
        if (!a) return;
        this.active?.ann === a ? this.closeActive(true) : this.openPop(a);
      });
    }
    onCatcherWheel(e) {
      let el = this.elementAt(e.clientX, e.clientY);
      while (el && el !== document.body && el !== document.documentElement) {
        const cs = getComputedStyle(el);
        if (/(auto|scroll)/.test(cs.overflowY + cs.overflowX) && (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)) {
          el.scrollBy(e.deltaX, e.deltaY);
          e.preventDefault();
          return;
        }
        el = el.parentElement;
      }
    }
    // Build a draft annotation. Coordinates are viewport (clientX/Y) on input.
    draft(kind, o) {
      if (this.ui.marksHidden) this.setMarksHidden(false);
      const ann = { id: uid(), v: NOTE_VERSION, kind, route: this.route, draft: true, note: "", created: Date.now(), attachments: [], targets: [] };
      this.setAnchor(ann, o);
      return ann;
    }
    setAnchor(ann, o) {
      const { kind } = ann;
      delete ann._els;
      delete ann._anchor;
      delete ann.anchor;
      delete ann.container;
      if (this.guest) ann.reviewViewport = { width: innerWidth, height: innerHeight };
      if (kind === "point") {
        const el = o.el || this.elementAt(o.x, o.y);
        ann.point = { x: Math.round(o.x + scrollX), y: Math.round(o.y + scrollY), vx: Math.round(o.x), vy: Math.round(o.y) };
        if (el) {
          this.pointDetails(ann, el, o.x, o.y);
          const r = el.getBoundingClientRect();
          ann.anchor = { selector: ann.targets[0].selector, dx: Math.round(o.x - r.left), dy: Math.round(o.y - r.top) };
          ann._anchor = el;
        }
      } else if (kind === "area") {
        const r = o.rect;
        ann.area = { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.w), h: Math.round(r.h), vx: Math.round(r.left), vy: Math.round(r.top) };
        const container = this.areaContainer(r);
        if (container) {
          ann.container = describe(container);
          const cr = container.getBoundingClientRect();
          ann.anchor = { selector: ann.container.selector, dx: Math.round(r.left - cr.left), dy: Math.round(r.top - cr.top) };
          ann._anchor = container;
        }
        this.areaDetails(ann, container, r);
      } else {
        ann.targets = o.elements.map((el) => describe(el, { style: true }));
        ann._els = o.elements;
        if (this.guest) ann.reviewSelectors = o.elements.map(this.guest.selector);
      }
    }
    tapGrip({ ann, x, y }, e) {
      if (!this.mode) return this.active?.ann === ann ? this.closeActive(true) : this.openPop(ann);
      this.setHoverArea(null);
      if (this.active) this.closeActive(true, true);
      if (this.mode === "point") this.drag = { x, y, area: false };
      if (this.mode === "text") this.drag = { x, y, text: true };
      this.onCatcherUp({ clientX: x, clientY: y, altKey: e.altKey, shiftKey: e.shiftKey, metaKey: e.metaKey });
    }
    trackPin(e) {
      const d = this.pinDown;
      if (!d || d.pointerId !== e.pointerId) return;
      if (e.type === "pointercancel") return this.cancelMove(true);
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      const up = e.type === "pointerup";
      const moved = Math.hypot(dx, dy) >= 4;
      if (!this.moving) {
        if (!moved) {
          if (up) {
            this.pinDown = null;
            if (d.handle !== d.pin) this.tapGrip(d, e);
          }
          return;
        }
        if (!this.movable(d.ann) || !d.pin.isConnected) return this.cancelMove();
        this.draggedPin = d.pin;
        if (d.ann.kind === "point" && d.handle === d.pin) {
          this.pinDown = null;
          return;
        }
        if (!up && d.handle === d.pin) d.pin.setPointerCapture(e.pointerId);
        if (this.active?.ann === d.ann) this.closeActive(true, true);
        this.hoverEl = null;
        this.setHoverArea(null);
        this.root.setAttribute("data-dragging", "");
        d.pin.setAttribute("data-dragging", "");
        this.moving = { ann: d.ann, pin: d.pin };
        this.animatePin(d.pin, d.box);
      }
      const x = d.origin.x + dx;
      const y = d.origin.y + dy;
      if (up) {
        this.cancelMove(true);
        if (moved) this.moveAnn(d.ann, x, y);
        return;
      }
      this.moving.x = x;
      this.moving.y = y;
      this.pinMotion.move(d.box.ax + dx, d.box.ay + dy);
      this.schedule();
    }
    animatePin(pin, box2) {
      if (this.pinMotion?.pin === pin) return this.pinMotion.resume(box2);
      this.pinMotion?.stop();
      const PIN_SPRING = {
        track: { k: 700, c: 37, lift: 1.08 },
        release: { k: 520, c: 27, lift: 1, squashPerSec: -3, maxPxPerSec: 300 },
        leanDeg: 6,
        restPx: 0.3,
        restPxPerSec: 10,
        restScale: 2e-3,
        settleMs: 900
      };
      const dot = h("span", { class: "drag-dot", "aria-hidden": "true" });
      const line = h("span", { class: "drag-line", "aria-hidden": "true" });
      this.root.append(line, dot);
      const rigid = prefersReducedMotion();
      let x = box2.x, y = box2.y, vx = 0, vy = 0;
      let ax = box2.ax, ay = box2.ay, lift = 1, vl = 0;
      let raf, previous, releasedAt = null, resumed = false;
      const origin = () => pin.style.transformOrigin = `${box2.cx}px ${box2.cy}px`;
      const draw = () => {
        const dx = x + box2.cx - ax;
        const dy = y + box2.cy - ay;
        const lean = -clamp(vx * 0.014, -PIN_SPRING.leanDeg, PIN_SPRING.leanDeg);
        pin.style.transform = `translate(${x - box2.x}px, ${y - box2.y}px) rotate(${lean}deg) scale(${lift})`;
        line.style.transform = `translate(${ax}px, ${ay}px) rotate(${Math.atan2(dy, dx)}rad) scaleX(${Math.hypot(dx, dy)})`;
        dot.style.transform = `translate(${ax}px, ${ay}px) scale(${rigid ? 1 : releasedAt !== null ? 1 + (lift - 1) * 5 : 1.5})`;
      };
      const stop = () => {
        cancelAnimationFrame(raf);
        dot.remove();
        line.remove();
        pin.style.transform = "";
        pin.style.transformOrigin = "";
        pin.removeAttribute("data-settling");
        this.pinMotion = null;
      };
      const wake = () => {
        if (!rigid && raf == null) raf = requestAnimationFrame(tick);
      };
      const tick = (now) => {
        if (resumed) {
          previous = now;
          resumed = false;
        }
        const ms = previous == null ? 1e3 / 60 : clamp(now - previous, 0, 50);
        previous = now;
        const released = releasedAt !== null;
        if (released && now - releasedAt >= PIN_SPRING.settleMs) return stop();
        const { k, c, lift: targetLift } = released ? PIN_SPRING.release : PIN_SPRING.track;
        const tx = ax + box2.x - box2.ax;
        const ty = ay + box2.y - box2.ay;
        const steps = Math.ceil(ms / (1e3 / 120));
        for (let i = 0; i < steps; i++) {
          const dt = ms / steps / 1e3;
          vx += (k * (tx - x) - c * vx) * dt;
          vy += (k * (ty - y) - c * vy) * dt;
          vl += (k * (targetLift - lift) - c * vl) * dt;
          x += vx * dt;
          y += vy * dt;
          lift += vl * dt;
        }
        if (released && Math.hypot(tx - x, ty - y) < PIN_SPRING.restPx && Math.hypot(vx, vy) < PIN_SPRING.restPxPerSec && Math.abs(lift - 1) < PIN_SPRING.restScale) return stop();
        draw();
        if (!released && Math.hypot(tx - x, ty - y, vx, vy, vl, targetLift - lift) < 0.01) {
          raf = previous = null;
          return;
        }
        raf = requestAnimationFrame(tick);
      };
      this.pinMotion = {
        pin,
        stop,
        resume(rest) {
          releasedAt = null;
          resumed = true;
          pin.removeAttribute("data-settling");
          this.place(rest);
          wake();
        },
        move(px, py) {
          ax = px;
          ay = py;
          if (rigid) {
            x = ax + box2.x - box2.ax;
            y = ay + box2.y - box2.ay;
          }
          draw();
          wake();
        },
        release() {
          if (rigid) return stop();
          const speed = Math.hypot(vx, vy);
          if (speed > PIN_SPRING.release.maxPxPerSec) {
            const scale = PIN_SPRING.release.maxPxPerSec / speed;
            vx *= scale;
            vy *= scale;
          }
          releasedAt = performance.now();
          vl = PIN_SPRING.release.squashPerSec;
          pin.setAttribute("data-settling", "");
          wake();
        },
        place(rest) {
          box2 = rest;
          ax = box2.ax;
          ay = box2.ay;
          origin();
          draw();
        }
      };
      origin();
      draw();
      wake();
    }
    cancelMove(settle = false) {
      this.cancelDrag();
      if (this.tipHandle) this.hideTip();
      const d = this.pinDown;
      this.pinDown = null;
      if (settle && this.moving) this.pinMotion?.release();
      else this.pinMotion?.stop();
      if (d?.handle.hasPointerCapture(d.pointerId)) d.handle.releasePointerCapture(d.pointerId);
      if (!this.moving) return;
      this.moving.pin.removeAttribute("data-dragging");
      this.root.removeAttribute("data-dragging");
      this.moving = null;
      this.retryRefresh();
      this.schedule();
    }
    movable(ann) {
      return ann && !ann.draft && ann.kind !== "text" && !this.archiving && this.isHere(ann);
    }
    moveAnn(ann, x, y, directArea) {
      if (!this.batch.annotations.includes(ann) || !this.movable(ann)) return;
      const size = directArea || ann.area;
      const rect = ann.kind === "area" && { left: x, top: y, w: size.w, h: size.h };
      if (rect && (x >= innerWidth || y >= innerHeight || x + rect.w <= 0 || y + rect.h <= 0)) return;
      const el = !rect && this.elementAt(x, y);
      const next = { ...ann };
      if (!rect && !el || ann.kind === "element" && ann.targets.length === 1 && this.elementsOf(next)[0] === el) return;
      this.setAnchor(next, { x, y, el, rect, elements: [el] });
      const placement = (a) => {
        const p = a.point || a.area;
        return JSON.stringify([
          a.anchor?.selector,
          a.anchor?.dx,
          a.anchor?.dy,
          p?.x,
          p?.y,
          p?.vx,
          p?.vy,
          p?.w,
          p?.h,
          a.container?.selector,
          a.targets.map((t) => t.selector)
        ]);
      };
      if (placement(next) === placement(ann)) return;
      const resized = rect && (rect.w !== ann.area.w || rect.h !== ann.area.h);
      const entry = this.record(`${resized ? "Resize" : "Move"} note ${ann.number}`, [this.stateOf(ann)]);
      for (const key of Object.keys(ann)) if (!(key in next)) delete ann[key];
      Object.assign(ann, next);
      delete ann.detached;
      if (!directArea) delete ann.changed;
      ann.fp = this.fingerprint(ann);
      const moves = this.ui.moves ?? 0;
      if (!directArea && moves < MOVE_HINT_LIMIT) {
        this.ui.moves = moves + 1;
        this.store.saveUI(this.ui);
      }
      this.persist();
      this.flush();
      this.schedule();
      this.showToast({ msg: resized ? "Area resized" : "Note moved", undo: () => this.undoEntry(entry) });
    }
    // Target of a point (viewport x, y). On a background, a big container or a container's padding /
    // gap: the container (short text), the nearest element, and the siblings the point sits between.
    pointDetails(ann, el, x, y) {
      const skip = (n) => n === this.host || n.localName === "hitmark-overlay";
      const hollow = isContainer(el) || isHollowHit(el, x, y, { skip });
      ann.targets = [describe(el, { style: true, container: hollow })];
      delete ann.nearest;
      delete ann.insertion;
      if (!hollow) return;
      const near = nearestMeaningful(x, y, { skip });
      if (near) ann.nearest = { ...describe(near.el, { style: true }), distance: near.distance, within: near.within };
      if (el === document.body || el === document.documentElement) return;
      const ins = insertionAt(el, x, y, { skip });
      if (ins) ann.insertion = ins;
    }
    // Elements fully inside the area; with fewer than two meaningful ones, what the box overlaps.
    areaDetails(ann, container, r) {
      const covered = this.coveredIn(container || document.body, r);
      ann.targets = covered.map((el, i) => describe(el, { style: i < 3 }));
      for (const k of ["overlaps", "common", "contained"]) delete ann[k];
      const meaningful = covered.filter(isMeaningful);
      if (meaningful.length >= 2) return;
      const ov = overlapsIn(container || document.body, r, { skip: (n) => n === this.host || n.localName === "hitmark-overlay" });
      if (!ov) return;
      const outside2 = ov.items.filter((_, i) => !ov.itemEls[i].every((el) => meaningful.some((c) => c === el || c.contains(el))));
      if (!outside2.length) return;
      const extra = ov.els.filter((el) => !covered.some((c) => c === el || c.contains(el) || el.contains(c)));
      ann.overlaps = outside2;
      ann.common = describe(ov.common);
      ann.contained = meaningful.length;
      ann.targets = [...meaningful, ...extra].slice(0, 12).map((el, i) => describe(el, { style: i < 3 }));
    }
    // The smallest element containing the rectangle (null = body).
    areaContainer(r) {
      let container = this.elementAt(r.left + r.w / 2, r.top + r.h / 2);
      while (container && container !== document.body) {
        const b = container.getBoundingClientRect();
        if (b.left <= r.left && b.top <= r.top && b.right >= r.left + r.w && b.bottom >= r.top + r.h) break;
        container = container.parentElement;
      }
      return container && container !== document.body ? container : null;
    }
    // The top-most elements fully inside the rectangle.
    coveredIn(container, r) {
      const inside2 = (b) => b.left >= r.left - 1 && b.top >= r.top - 1 && b.right <= r.left + r.w + 1 && b.bottom <= r.top + r.h + 1;
      const kept = /* @__PURE__ */ new Set();
      const all = container.querySelectorAll("*");
      for (let i = 0; i < all.length && i < 4e3; i++) {
        const el = all[i];
        if (el === this.host || el.closest("hitmark-overlay")) continue;
        const b = el.getBoundingClientRect();
        if (!b.width || !b.height || !inside2(b)) continue;
        let p = el.parentElement;
        let nested = false;
        while (p && p !== container) {
          if (kept.has(p)) {
            nested = true;
            break;
          }
          p = p.parentElement;
        }
        if (!nested) kept.add(el);
        if (kept.size >= 8) break;
      }
      return [...kept];
    }
    elementsOf(ann) {
      if (!ON_ELEMENT(ann)) return ann.targets.length ? [this.anchorOf(ann)].filter(Boolean) : [];
      if (!ann._els || ann._els.some((e) => !e.isConnected)) ann._els = ann.targets.map((t) => resolve(t.selector)).filter(Boolean);
      return ann._els;
    }
    anchorOf(ann) {
      if (!ann.anchor) return null;
      if (!ann._anchor || !ann._anchor.isConnected) ann._anchor = resolve(ann.anchor.selector);
      return ann._anchor;
    }
    // Current viewport geometry of an annotation: {x, y, w, h}.
    geom(ann) {
      if (ann.kind === "text") {
        const r = this.editRect(ann);
        if (r) return r;
      }
      if (ON_ELEMENT(ann)) {
        const el = this.elementsOf(ann)[0];
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (!r.width && !r.height) return null;
        return { x: r.left, y: r.top, w: r.width, h: r.height };
      }
      const a = this.anchorOf(ann);
      let x;
      let y;
      if (a) {
        const r = a.getBoundingClientRect();
        x = r.left + ann.anchor.dx;
        y = r.top + ann.anchor.dy;
      } else {
        const p = ann.point || ann.area;
        x = p.x - scrollX;
        y = p.y - scrollY;
      }
      if (ann.kind !== "area") return { x, y, w: 0, h: 0 };
      const g = { x, y, w: ann.area.w, h: ann.area.h };
      const d = this.drag;
      if (d?.ann !== ann || !d.moved) return g;
      return this.adjustArea(g, d.side, d.dx + (d.origin.x - x), d.dy + (d.origin.y - y));
    }
    // ================================================================ Keyboard
    focusArea(ann) {
      if (ann.id === this.selectedArea) this.pins.querySelector(`.pin[data-id="${ann.id}"]`)?.focus({ preventScroll: true });
    }
    adjustFocusedArea(e, id) {
      if (this.active || this.drag || this.pinDown || this.peek || this.ui.marksHidden) return;
      const ann = this.batch.annotations.find((a) => a.id === id);
      if (!this.movable(ann) || ann.detached || ann.kind !== "area") return;
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
      const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
      if (!dx && !dy) return;
      e.preventDefault();
      e.stopPropagation();
      this.selectedArea = id;
      const g = this.adjustArea(this.geom(ann), e.altKey ? dx ? "e" : "s" : null, dx, dy);
      this.moveAnn(ann, g.x, g.y, g);
    }
    onKey(e) {
      if (e.isComposing || e.keyCode === 229) return;
      if (!this.loaded || this.archiving || this.guest?.isIdle() || this.guest?.isDialogOpen()) return;
      if (this.cancelDelete) {
        e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          this.escape();
        }
        return;
      }
      if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === "KeyD") {
        e.preventDefault();
        e.stopPropagation();
        this.setHiddenAll(!this.ui.hidden);
        return;
      }
      if (this.ui.hidden) return;
      const path = e.composedPath();
      if (e.key === " " || e.key === "Enter") {
        if (e.repeat && path.includes(this.toast)) return e.preventDefault();
        if (path.includes(this.host) && (path[0] === this.lResolve || path[0]?.matches?.('[data-fx="resolve"]'))) {
          if (e.repeat || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) e.preventDefault();
          if (!e.metaKey && !e.ctrlKey) return;
        }
      }
      if (path.includes(this.toolbar) && (e.key.startsWith("Arrow") || e.key === "Enter" && !e.metaKey && !e.ctrlKey)) return;
      if (this.editing) return this.onEditKey(e);
      if (e.altKey && !e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === "KeyD") {
        e.preventDefault();
        this.setCollapsed(!this.ui.collapsed);
        return;
      }
      if (this.ui.collapsed) return;
      if ((this.pinDown || this.drag?.ann) && e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        return this.cancelMove(true);
      }
      if (isEditableEvent(e)) return;
      if (this.mode === "point" && !e.metaKey && !e.ctrlKey && e.key.startsWith("Arrow") && path.includes(this.pins)) {
        return this.adjustFocusedArea(e, this.focusPin);
      }
      const stop = () => (e.preventDefault(), e.stopPropagation());
      const ur = isUndoKey(e);
      if (ur) {
        const f = document.activeElement;
        if (f && f !== document.body && f !== document.documentElement && f !== this.host) return;
        stop();
        if (ur === "undo") this.undo();
        else this.redo();
        return;
      }
      const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
      const blocked = this.active || this.panel === "menu";
      if (blocked && mod && e.key === "Enter" && path.includes(this.host)) return void stop();
      if (!blocked && mod && !e.shiftKey && !e.altKey && !e.repeat && !path.includes(this.pop)) {
        if (e.key === "Enter") return void (stop(), this.primaryAction());
        if (isMac && e.code === "KeyE" && !this.guest) return void (stop(), this.runTarget(this.targets.get("zip")));
      }
      if (e.key === "Escape") {
        if (this.escape()) stop();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (path.includes(this.menu)) return;
      if (this.mode === "text" && e.key === "Enter" && this.editSelection()) return void stop();
      if (this.mode === "text" && this.navigatePick(e)) return;
      if (path.includes(this.pop)) return;
      if (e.key === ".") return void (stop(), e.repeat || this.setPeek(true));
      const k = e.code;
      if (blocked && (k === "KeyE" || k === "KeyC" && e.shiftKey)) return;
      if (k === "KeyC" && e.shiftKey && !e.repeat) stop(), this.primaryAction();
      else if (e.shiftKey) return;
      else if (k === "KeyC" || k === "KeyP") stop(), this.toggleMode("point");
      else if (k === "KeyT") stop(), this.toggleMode("text");
      else if (k === "KeyL") stop(), this.togglePanel("list", "batch");
      else if (k === "KeyH") stop(), this.setMarksHidden(!this.ui.marksHidden);
      else if (k === "KeyE" && !e.repeat && !this.guest) stop(), this.runTarget(this.targets.get("zip"));
    }
    navigatePick(e) {
      const k = e.key;
      if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(k)) return false;
      let el = this.hoverEl;
      if (k === "Enter") {
        if (!el) return false;
        this.startEditEl(el);
      } else if (!el) el = document.querySelector("main") || document.body.firstElementChild;
      else if (k === "ArrowUp") el = el.parentElement && el.parentElement !== document.documentElement ? el.parentElement : el;
      else if (k === "ArrowDown") el = el.firstElementChild || el;
      else if (k === "ArrowLeft") el = el.previousElementSibling || el;
      else if (k === "ArrowRight") el = el.nextElementSibling || el;
      if (k !== "Enter" && el) {
        this.hoverEl = el;
        el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        this.announce(shortLabel(el));
        this.schedule();
      }
      e.preventDefault();
      e.stopPropagation();
      return true;
    }
    escape() {
      if (this.cancelDelete) return this.cancelDelete(), true;
      if (this.panel) return this.togglePanel(null), true;
      if (this.active) return this.closeActive(false), true;
      if (this.mode) return this.setMode(null), true;
      return false;
    }
    onOutside(e) {
      if (this.ui.hidden) return;
      const path = e.composedPath();
      if (path.includes(this.host)) {
        if (this.panel === "menu" && !path.includes(this.menu) && !path.includes(this.more)) this.togglePanel(null);
        if (this.panel === "overflow" && !path.includes(this.omenu) && !path.includes(this.btn.overflow)) this.togglePanel(null);
        return;
      }
      if (this.panel) this.togglePanel(null);
      if (this.active && !this.mode) this.closeActive(true);
    }
    setCollapsed(c, { from } = {}) {
      if (c === !!this.ui.collapsed) return;
      this.ui.collapsed = c;
      this.store.saveUI(this.ui);
      if (c) {
        this.closeActive(true, true);
        this.togglePanel(null);
        this.setMode(null);
        this.hideTip();
      }
      this.applyCollapsed(c);
      this.placeToolbar();
      this.schedule();
      (c || from === this.dot ? this.dot : this.btn.point).focus({ preventScroll: true });
    }
    // ================================================================ Visibility
    // ⌥⇧D: hide everything (persisted per origin; while hidden only ⌥⇧D is ours).
    setHiddenAll(v) {
      if (v === !!this.ui.hidden) return;
      if (v) {
        if (this.editing) this.commitEdit();
        this.closeActive(true, true);
        this.togglePanel(null);
        this.setMode(null);
        this.hideTip();
        this.hideToast?.();
        this.setPeek(false);
        if (this.shadow.activeElement) this.shadow.activeElement.blur();
      }
      this.ui.hidden = v;
      this.store.saveUI(this.ui);
      this.applyVisibility();
      this.placeToolbar();
      this.schedule();
    }
    // H / eye button: hide the annotations drawn on the page (pins, areas, edit markers), keep the toolbar.
    setMarksHidden(v) {
      if (v === !!this.ui.marksHidden) return;
      if (v) this.cancelMove();
      this.ui.marksHidden = v;
      this.store.saveUI(this.ui);
      if (v && this.hoverArea) this.setHoverArea(null);
      this.applyVisibility();
      this.announce(v ? "Annotations hidden" : "Annotations shown");
    }
    // Hold '.': a temporary hide, back on release.
    setPeek(v) {
      if (!!this.peek === v) return;
      if (v) this.cancelMove();
      this.peek = v;
      if (v) this.setHoverArea(null);
      this.root.toggleAttribute("data-peek", v);
    }
    applyVisibility() {
      const hide = !!this.ui.marksHidden;
      this.root.toggleAttribute("data-hidden-all", !!this.ui.hidden);
      this.root.toggleAttribute("data-marks-hidden", hide);
      this.ind.toggleAttribute("data-muted", hide);
      const label = hide ? "Show annotations" : "Hide annotations";
      this.btn.eye.setAttribute("aria-label", label);
      this.btn.eye.setAttribute("aria-pressed", String(hide));
      this.btn.eye.dataset.tip = label;
    }
    applyCollapsed(c, instant) {
      this.toolbar.toggleAttribute("data-collapsed", c);
      this.root?.toggleAttribute("data-collapsed", c);
      this.tools.inert = c;
      this.dot.setAttribute("aria-expanded", String(!c));
      this.dot.setAttribute("aria-label", `${c ? "Open" : "Collapse"} hitmark \xB7 drag or Shift+arrow keys to move`);
      this.dot.dataset.tip = this.dotTip();
      if (instant) this.instant();
    }
    // Counts roll vertically with a blur: the old value leaves upward, the new one rises from below
    // (reversed when the count goes down). The badge width follows.
    setCount(el, n) {
      const next = n ? String(n) : "";
      const prev = el.dataset.n || "";
      if (prev === next) return;
      el.dataset.n = next;
      if (!next) return el.replaceChildren();
      const num = h("span", { class: "digit" }, next);
      const old = el.querySelector(".digit:not([data-out])");
      const visible = el.isConnected && el.offsetParent !== null && getComputedStyle(el).visibility === "visible";
      if (!prev || !old || !visible || prefersReducedMotion()) return el.replaceChildren(num);
      const w0 = el.offsetWidth;
      el.querySelectorAll(".digit[data-out]").forEach((x) => x.remove());
      el.style.setProperty("--dir", n > Number(prev) ? "1" : "-1");
      old.removeAttribute("data-in");
      old.setAttribute("data-out", "");
      num.setAttribute("data-in", "");
      num.addEventListener("animationend", () => num.removeAttribute("data-in"), { once: true });
      el.append(num);
      const w1 = el.offsetWidth;
      if (w0 !== w1) el.animate([{ width: `${w0}px` }, { width: `${w1}px` }], { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
      old.addEventListener("animationend", () => old.remove(), { once: true });
    }
    // ================================================================ Batch & annotations
    creationDraft() {
      const b = this.batch;
      return !b.annotations.length && this.history.some((h2) => h2.id === roundId(b)) ? newDraft(b.round + 1) : b;
    }
    addNote(ann) {
      this.batch = this.creationDraft();
      ann.number = this.batch.nextNumber++;
      this.batch.annotations.push(ann);
    }
    changed(ann) {
      if (ann.draft && (ann.note.trim() || ann.attachments.length)) {
        delete ann.draft;
        ann.fp = this.fingerprint(ann);
        this.addNote(ann);
        this.record(`Add note ${ann.number}`, [{ id: ann.id, index: this.batch.annotations.length - 1, state: null }]);
      }
      this.persist();
      this.schedule();
    }
    persist(save = true) {
      if (save) {
        this.clearAfter(this.saveT);
        this.saveT = this.after(() => this.flush(), 150);
      }
      const n = this.batch.annotations.length;
      this.setCount(this.listBadge, n);
      this.setCount(this.dotBadge, n);
      this.setCount(this.moreBadge, n);
      this.toolbar.toggleAttribute("data-has-open", n > 0);
      this.flagFixed();
      this.updateFixPrompt();
      this.updateBatchActions(n);
      this.dot.dataset.tip = this.dotTip();
      if (this.panel === "list") {
        const hadHistoryRows = this.list.hasAttribute("data-history");
        this.renderList();
        if (this.tab === "batch" || hadHistoryRows !== this.list.hasAttribute("data-history")) this.placeNear(this.list);
      }
    }
    retryRefresh() {
      if (this.refreshPending) queueMicrotask(() => this.refreshNotes());
    }
    async refreshNotes() {
      const clean = () => {
        if (this.loaded && !this.destroyed && !this.saving && !this.saveFailed && !this.saveT && !this.archiving && !this.active && !this.editing && !this.moving && !this.drag?.ann && !this.busy) return true;
        this.refreshPending = true;
        return false;
      };
      if (!clean()) return;
      this.refreshPending = false;
      try {
        const latest = await this.store.refresh(clean);
        if (latest) this.adoptNotes(latest);
      } catch (e) {
        console.warn("[hitmark] refresh failed", e);
      }
    }
    adoptNotes({ draft, history: history2, mine, renumbered = [] }) {
      if (mine && this.saveT) {
        const newer = mergeDrafts(mine, this.snapshot(), draft);
        draft = newer.draft;
        renumbered = [...renumbered, ...newer.renumbered];
      }
      const live = new Map(this.batch.annotations.map((a) => [a.id, a]));
      const changed = new Set(live.keys());
      draft.annotations = draft.annotations.map((a) => {
        const old = live.get(a.id);
        if (!old) {
          changed.add(a.id);
          return a;
        }
        if (JSON.stringify({ ...cloneAnn(old), number: a.number }) !== JSON.stringify(a)) return a;
        changed.delete(a.id);
        old.number = a.number;
        return old;
      });
      for (const id of changed) if (live.has(id)) this.unapplyEdit(live.get(id));
      for (const entry of [...this.undoStack, ...this.redoStack]) {
        const historyId = entry.change?.id;
        const snapshotChanged = historyId && JSON.stringify(this.history.find((b) => b.id === historyId)) !== JSON.stringify(history2.find((b) => b.id === historyId));
        if (snapshotChanged || entry.boundary || entry.meta || entry.items.some((it) => changed.has(it.id))) entry.stale = true;
        for (const item of entry.items) {
          const move = renumbered.find((r) => r.id === item.id);
          if (move && item.state) item.state.number = move.to;
        }
      }
      this.batch = draft;
      this.history = history2;
      if (this.active) {
        const { ann } = this.active;
        if (changed.has(ann.id)) {
          this.pop.removeAttribute("data-open");
          this.active = null;
        } else {
          if (this.active.before) {
            this.active.before.index = draft.annotations.indexOf(ann);
            this.active.before.state.number = ann.number;
          }
          this.popNum.textContent = String(ann.number ?? this.creationDraft().nextNumber);
          this.popDelete.setAttribute("aria-label", "Delete note " + this.popNum.textContent);
        }
      }
      this.applyEdits();
      this.persist(false);
      this.cancelDelete?.();
      this.layout();
      if (renumbered.length) this.showToast({
        msg: "Notes changed in another tab \u2014 merged",
        detail: renumbered.map((r) => `Your note #${r.from} is now #${r.to}`).join(". ")
      });
    }
    flush() {
      this.clearAfter(this.saveT);
      this.saveT = 0;
      if (!this.loaded || this.destroyed || this.archiving) return this.lastSave;
      const save = this.store.saveDraft(this.batch).then((result) => {
        this.saveFailed = false;
        if (result?.draft && !this.destroyed && this.saving === save) this.adoptNotes(result);
      }).catch((e) => {
        this.saveFailed = true;
        console.warn("[hitmark] save failed", e);
        if (!this.destroyed) this.showToast({ msg: "Could not save notes \u2014 your changes are still open", error: true });
      }).finally(() => {
        if (this.saving === save) this.saving = null;
        this.retryRefresh();
      });
      this.saving = this.lastSave = save;
      return save;
    }
    confirmDelete(trigger, ann, rowIndex) {
      if (this.cancelDelete || this.archiving || ann?.draft) return;
      const surface = trigger.closest(".panel, .pop");
      const count = this.batch.annotations.length;
      const files = ann ? attIds(ann).length : allAtts(this.batch).length;
      const withFiles = files ? " and " + plural(files, "file") : "";
      const title2 = ann ? `Delete note ${ann.number}?` : `Delete ${plural(count, "open note")}${withFiles}?`;
      const detail = ann ? `This removes the note${withFiles} from this batch.` : "This removes all open notes from this batch.";
      const cancel = h("button", { type: "button", class: "btn ghost", autofocus: true }, "Cancel");
      const remove = h("button", { type: "button", class: "btn danger" }, ann ? "Delete note" : "Delete " + plural(count, "note"));
      const dialog = h(
        "dialog",
        {
          class: "surface delete-confirm",
          role: "alertdialog",
          "aria-modal": "true",
          "aria-labelledby": "hm-delete-title",
          "aria-describedby": "hm-delete-detail"
        },
        h("b", { id: "hm-delete-title" }, title2),
        h("p", { id: "hm-delete-detail" }, detail + " You can undo right away."),
        h("div", { class: "actions" }, cancel, remove)
      );
      const dismiss = () => {
        this.cancelDelete = null;
        dialog.close();
        dialog.remove();
        if (rowIndex == null) trigger.focus({ preventScroll: true });
        else {
          const row = [...this.lBody.querySelectorAll(".item")].find((el) => el.dataset.id === ann.id);
          (row || this.tabBatch).focus();
        }
      };
      this.cancelDelete = dismiss;
      cancel.addEventListener("click", dismiss);
      dialog.addEventListener("cancel", dismiss);
      dialog.addEventListener("click", (e) => {
        if (e.target !== dialog) return;
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dismiss();
      });
      remove.addEventListener("click", () => {
        dismiss();
        if (!ann) return this.clearBatch();
        this.deleteAnn(ann);
        if (rowIndex == null) return this.focusNotes();
        const rows = this.lBody.querySelectorAll(".item");
        (rows[Math.min(rowIndex, rows.length - 1)] || this.tabBatch).focus();
      });
      dialog.style.width = surface.offsetWidth - 16 + "px";
      dialog.style.setProperty("--anchor-height", surface.offsetHeight + "px");
      surface.append(dialog);
      dialog.showModal();
    }
    deleteAnn(ann) {
      if (this.active?.ann === ann) this.closeActive(false, true);
      const wasDraft = ann.draft;
      const ids = attIds(ann);
      if (wasDraft) return void this.store.deleteBlobs(ids);
      if (!this.batch.annotations.includes(ann)) return;
      const entry = this.record(`Delete note ${ann.number}`, [this.stateOf(ann)]);
      this.batch.annotations = this.batch.annotations.filter((a) => a !== ann);
      this.persist();
      this.flush();
      this.schedule();
      this.unapplyEdit(ann);
      this.releaseBlobs(ids);
      this.showToast({ msg: "Note deleted", undo: () => this.undoEntry(entry) });
    }
    clearBatch() {
      const b = this.batch;
      if (!b.annotations.length) return this.showToast({ msg: "Nothing to clear" });
      this.closeActive(true, true);
      const entry = this.record("Clear open notes", b.annotations.map((a) => this.stateOf(a)), { meta: true });
      const ids = blobIds(b);
      const n = b.annotations.length;
      this.togglePanel(null);
      if (this.editing) this.cancelEdit();
      for (const a of b.annotations) this.unapplyEdit(a);
      this.batch = { ...newDraft(b.round), nextNumber: b.nextNumber };
      this.persist();
      this.flush();
      this.schedule();
      this.releaseBlobs(ids);
      this.showToast({ msg: `Cleared ${plural(n, "note")}`, undo: () => this.undoEntry(entry) });
    }
    snapshot() {
      return JSON.parse(JSON.stringify(this.batch, (k, v) => k.startsWith("_") || k === "draft" ? void 0 : v));
    }
    // ================================================================ Undo / redo
    // An entry lists the annotations an action touched as they were before it: { id, index, state }
    // (state null = the note did not exist). Undo swaps those states back in and keeps the current
    // ones for redo, so other notes (and later copies) are left alone.
    stateOf(ann) {
      return { id: ann.id, index: this.batch.annotations.indexOf(ann), state: cloneAnn(ann) };
    }
    roundMeta() {
      return Object.fromEntries(ROUND_META.map((k) => [k, this.batch[k] === void 0 ? null : JSON.parse(JSON.stringify(this.batch[k]))]));
    }
    record(label, items, { meta } = {}) {
      const entry = { label, items, round: this.batch.round, meta: meta ? this.roundMeta() : null };
      this.undoStack.push(entry);
      if (this.undoStack.length > UNDO_CAP) this.undoStack.shift();
      this.redoStack = [];
      this.gcBlobs();
      return entry;
    }
    // Construct the inverse without changing live notes or the page before IDB commits.
    async applyStates(entry) {
      if (entry.stale) {
        this.showToast({ msg: "Notes changed in another tab \u2014 this action can no longer be undone" });
        return;
      }
      if (entry.round !== this.batch.round || entry.boundary && entry.boundary.round < entry.round && (this.batch.annotations.length || this.batch.nextNumber !== 1 || this.batch.copiedAt)) {
        this.showToast({ msg: "Can\u2019t undo \u2014 notes changed since", detail: "Your newer work was kept. Restore from History instead." });
        return;
      }
      const anns = this.batch.annotations;
      const inverse = {
        label: entry.label,
        round: entry.boundary?.round ?? entry.round,
        items: entry.items.map((it) => {
          const cur = anns.find((a) => a.id === it.id);
          return cur ? { id: it.id, index: anns.indexOf(cur), state: cloneAnn(cur) } : { id: it.id, index: it.index, state: null };
        }),
        meta: entry.meta ? this.roundMeta() : null
      };
      const ids = new Set(entry.items.map((it) => it.id));
      const next = anns.filter((a) => !ids.has(a.id));
      for (const it of entry.items.filter((x) => x.state).sort((a, b) => a.index - b.index)) {
        const a = JSON.parse(JSON.stringify(it.state));
        next.splice(clamp(it.index, 0, next.length), 0, a);
        a.fp ||= this.fingerprint(a);
      }
      const draft = { ...entry.boundary || this.batch, annotations: next };
      if (entry.boundary) inverse.boundary = this.draftFields();
      if (entry.meta) for (const k of ROUND_META) entry.meta[k] == null ? delete draft[k] : draft[k] = entry.meta[k];
      const change = entry.change || { id: roundId(this.batch) };
      if (entry.change) inverse.change = this.inverseChange(change);
      if (!await this.commit(draft, change, "Could not update notes")) return;
      for (const a of anns) if (ids.has(a.id)) {
        this.unapplyEdit(a);
        if (change.batch) this.fadeNote(a.id);
      }
      this.batch = draft;
      this.applyEdits();
      this.persist(false);
      this.layout();
      return inverse;
    }
    // Leave a text edit, and the popover when its note is about to be swapped. Closing may itself
    // record a step (an edited note); that step is then the one undone.
    settleForHistory(entry) {
      this.cancelMove();
      if (this.editing) this.cancelEdit();
      if (entry && this.active && entry.items.some((it) => it.id === this.active.ann.id)) this.closeActive(true, true);
    }
    undo() {
      return this.swapHistory(this.undoStack, this.redoStack, "Undid", redoKeys);
    }
    redo() {
      return this.swapHistory(this.redoStack, this.undoStack, "Redid", undoKeys);
    }
    async swapHistory(from, to, verb, shortcut) {
      if (this.archiving) return;
      this.settleForHistory(from.at(-1));
      const entry = from.at(-1);
      if (!entry) return this.showToast({ msg: "Nothing to " + (verb === "Undid" ? "undo" : "redo") });
      const inverse = await this.applyStates(entry);
      if (!inverse) return;
      from.pop();
      to.push(inverse);
      this.showToast({ msg: `${verb}: ${entry.label}`, detail: `${shortcut} to ${verb === "Undid" ? "redo" : "undo"}` });
      this.announce(`${verb}: ${entry.label}`);
    }
    // A toast's Undo button undoes its own action, and only while it is still the latest one.
    undoEntry(entry) {
      if (this.undoStack.at(-1) === entry) return this.undo();
      this.showToast({ msg: "Can\u2019t undo \u2014 notes changed since", detail: "Your newer work was kept. Restore from History instead." });
    }
    // Blobs leave IndexedDB only when nothing can bring their note back: not the round, not History,
    // not an undo/redo entry (on pagehide the history is gone, so only the round and History count).
    releaseBlobs(ids) {
      for (const id of ids) this.orphans.add(id);
      this.gcBlobs();
    }
    gcBlobs(final = false) {
      if (!this.orphans.size) return;
      const keep = /* @__PURE__ */ new Set([...blobIds(this.batch), ...this.history.flatMap(blobIds), ...attIds(this.active?.ann)]);
      if (!final) for (const e of [...this.undoStack, ...this.redoStack]) for (const it of e.items) for (const id of attIds(it.state)) keep.add(id);
      const free = [...this.orphans].filter((id) => !keep.has(id));
      for (const id of free) this.orphans.delete(id);
      if (free.length) this.store.deleteBlobs(free);
    }
    // ================================================================ Fingerprints and resolution
    // The element an annotation is anchored to (point target, area container, picked element).
    targetEl(ann) {
      if (ON_ELEMENT(ann)) return this.elementsOf(ann)[0] || null;
      return this.anchorOf(ann) || (ann.kind === "area" && ann.targets[0] ? resolve(ann.targets[0].selector) : null);
    }
    // Anchor fingerprint: selector + visible text + size. Position is left out on purpose:
    // sticky headers and scroll-linked layouts move without the code changing.
    fingerprint(ann) {
      const el = this.targetEl(ann);
      const sel = ann.anchor?.selector || ann.targets[0]?.selector;
      if (!el || !sel) return sel ? { sel, missing: true } : null;
      if (ann.kind === "area") return { sel, text: this.areaText(ann), w: null, h: null, vw: innerWidth };
      const r = el.getBoundingClientRect();
      return { sel, text: isContainer(el) ? null : visibleText(el, 80), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth };
    }
    areaText(ann) {
      return ann.targets.map((t) => {
        const el = resolve(t.selector);
        return el ? visibleText(el, 80) : "\u2205";
      }).join(" | ");
    }
    // Selector-only snapshots need their first live description and fingerprint together.
    restoreElementTarget(a, el) {
      delete a._els;
      a.targets[0] = describe(el, { style: true });
      a.fp = this.fingerprint(a);
    }
    // Never clears anything: flags `changed` (sticky until the note is opened or resolved) and
    // `detached` (target gone; the note moves to the list's Detached section until it comes back).
    checkTargets() {
      if (!this.batch || this.settling || this.archiving) return;
      let dirty = false;
      for (const a of this.batch.annotations) {
        if (!a.fp || !this.isHere(a)) continue;
        if (a.fp.missing && !a.anchor && !needsElementDescription(a)) continue;
        if (a.kind === "text" && this.editing) continue;
        const el = resolve(a.fp.sel);
        const detached = !el;
        if (el && a.fp.missing) {
          if (a.anchor) a.fp = this.fingerprint(a);
          else this.restoreElementTarget(a, el);
          dirty = true;
        }
        if (!!a.detached !== detached) {
          a.detached = detached || void 0;
          dirty = true;
        }
        if (a.kind === "text") {
          if (el && this.syncEdit(a)) dirty = true;
          continue;
        }
        if (!el || a.changed) continue;
        const r = el.getBoundingClientRect();
        const text = a.fp.text == null ? null : a.kind === "area" ? this.areaText(a) : visibleText(el, 80);
        const sized = a.fp.w != null && a.fp.vw === innerWidth && (Math.abs(Math.round(r.width) - a.fp.w) > 1 || Math.abs(Math.round(r.height) - a.fp.h) > 1);
        if (text !== a.fp.text || sized) {
          a.changed = Date.now();
          dirty = true;
        }
      }
      if (dirty) {
        this.persist();
        this.schedule();
      }
    }
    draftFields() {
      const { annotations, ...fields } = this.snapshot();
      return fields;
    }
    inverseChange(change) {
      if (!change.batch && !change.remove) return change;
      const batch = this.history.find((b) => b.id === change.id);
      return { id: change.id, batch, remove: !batch };
    }
    updateBatchActions(n = this.batch.annotations.length) {
      this.lClear.disabled = !n || !!this.archiving;
      if (!this.lResolve) return;
      this.lResolve.disabled = this.lClear.disabled;
      this.lResolve.setAttribute("aria-label", "Resolve all " + plural(n, "note"));
    }
    async commit(draft, change, failure) {
      this.cancelDelete?.();
      if (this.saveT) this.flush();
      this.archiving = true;
      const focused = this.shadow.activeElement;
      this.updateBatchActions();
      this.host.inert = true;
      try {
        const saved = await this.store.commitDraft(draft, change);
        if (this.destroyed) return false;
        if (!saved) {
          this.showToast({ msg: "Notes changed in another tab \u2014 refreshing notes", error: true });
          const latest = await this.store.saveDraft(this.batch, true);
          if (!this.destroyed) this.adoptNotes(latest);
          return false;
        }
        if (change.batch || change.remove) {
          this.history = this.history.filter((b) => b.id !== change.id);
          if (change.batch) this.history.unshift(change.batch);
          this.history.sort((a, b) => (b.completedAt || b.copiedAt || 0) - (a.completedAt || a.copiedAt || 0));
        }
        return true;
      } catch {
        if (!this.destroyed) this.showToast({ msg: failure, error: true });
        return false;
      } finally {
        this.archiving = false;
        this.retryRefresh();
        this.updateBatchActions();
        this.host.inert = false;
        focused?.focus({ preventScroll: true });
      }
    }
    copySignature(note) {
      return copySignature(note);
    }
    async resolveAnn(ann, opts = {}) {
      if (!ann || ann.draft || this.archiving || !this.batch.annotations.includes(ann)) return 0;
      return this.archiveNotes([ann], { ...opts, single: true });
    }
    async resolveAll({ fromBatch = false } = {}) {
      if (this.archiving || !this.loaded || this.destroyed) return 0;
      this.endReview();
      this.closeActive(true, true);
      if (!this.batch.annotations.length) {
        this.showToast({ msg: "No open notes" });
        return 0;
      }
      if (fromBatch) this.tabBatch.focus({ preventScroll: true });
      else this.togglePanel(null);
      this.setMode(null);
      return this.archiveNotes(this.batch.annotations);
    }
    async resolveCopied(signatures) {
      if (!signatures.size || this.archiving || this.destroyed) return 0;
      const notes = this.batch.annotations.filter((a) => signatures.get(a.id) === copySignature(a));
      return notes.length ? this.archiveNotes(notes, { copied: true }) : 0;
    }
    async archiveNotes(notes, { single, fixed, copied, input } = {}) {
      if (this.archiving || !notes.length || this.destroyed) return 0;
      const focus = this.shadow.activeElement;
      const row = focus?.closest(".irow");
      const moveFocus = row || focus?.closest(".pin") || this.pop.contains(focus);
      if (notes.includes(this.active?.ann)) {
        this.reviewing = true;
        this.closeActive(true, true);
        this.reviewing = false;
      }
      const b = this.batch;
      const selected = new Set(notes);
      notes = b.annotations.filter((a) => selected.has(a));
      if (!notes.length) return 0;
      const states = notes.map((a) => this.stateOf(a));
      const at = Date.now();
      const archived = appendResolved(
        this.snapshot(),
        this.history.find((h2) => h2.id === roundId(b)),
        states.map(({ state }) => ({ ...state, route: state.route || this.route, resolved: at }))
      );
      const remaining = b.annotations.filter((a) => !selected.has(a));
      const rolled = !remaining.length;
      const next = rolled ? newDraft(b.round + 1) : { ...b, annotations: remaining };
      const change = { id: archived.id, batch: archived };
      const inverse = this.inverseChange(change);
      const boundary = rolled && this.draftFields();
      if (!await this.commit(next, change, "Could not resolve note \u2014 it is still open")) return 0;
      const n = notes[0].number;
      const label = single ? "note " + n : plural(notes.length, fixed ? "fixed note" : "note");
      const entry = this.record("Resolve " + label, states);
      Object.assign(entry, { change: inverse, boundary, round: next.round });
      for (const a of notes) {
        this.unapplyEdit(a);
        this.fadeNote(a.id);
      }
      this.batch = next;
      this.persist(false);
      this.layout();
      const kept = remaining.length;
      const msg = (copied ? "Copied and resolved " : "Resolved ") + label;
      const detail = copied && kept ? `${plural(kept, "note")} changed while copying and ${kept === 1 ? "was" : "were"} kept open` : "Moved to History";
      this.showToast({ msg, detail, actions: [{ label: "Undo", fn: () => this.undoEntry(entry) }] });
      this.announce((single ? `Note ${n} resolved` : msg) + (rolled ? ". All notes resolved" : ""));
      if (input === "keyboard") this.toast.querySelector(".btn").focus({ preventScroll: true });
      else if (moveFocus || input) {
        const candidates2 = [...row ? this.lBody.querySelectorAll(".item") : this.pins.querySelectorAll(".pin:not([data-hidden])")];
        const neighbour = remaining.filter((a) => a.number > n).sort((a, b2) => a.number - b2.number).map((a) => candidates2.find((el) => el.dataset.id === a.id)).find(Boolean);
        if (neighbour) neighbour.focus({ preventScroll: true });
        else this.focusNotes();
      }
      if (notes.some((a) => this.review?.current === a.id)) this.reviewNext();
      return notes.length;
    }
    // Only decorative copies animate. Layout removes the interactive originals immediately.
    fadeNote(id) {
      if (this.hoverPin?.id === id) this.hoverPin = null;
      if (this.hoverArea === id) this.setHoverArea(null);
      if (prefersReducedMotion()) return;
      for (const layer of [this.pins, this.marks]) {
        const el = [...layer.children].find((node) => node.dataset.id === id);
        if (!el || el.hasAttribute("data-hidden")) continue;
        const ghost = el.cloneNode(true);
        ghost.inert = true;
        ghost.dataset.exitId = id;
        ghost.removeAttribute("data-id");
        ghost.removeAttribute("data-mark");
        ghost.className = layer === this.pins ? "exit-pin" : "exit-area";
        ghost.style.pointerEvents = "none";
        this.root.append(ghost);
        ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" }).onfinish = () => ghost.remove();
      }
    }
    // ================================================================ Clear fixed items
    // Copied notes whose target changed after a reload / HMR / DOM edit are flagged once:
    // 'fixed' (a text edit whose 'after' text is now on the page) or 'changed' (check it).
    // The flag outlives opening the popover; it clears on Resolve (kept for Undo), Not fixed, or a new copy.
    flagFixed() {
      for (const a of this.batch.annotations) {
        if (!a.copiedAt || !a.changed || a.fixed) continue;
        a.fixed = { level: a.kind === "text" && a.edit?.landed ? "fixed" : "changed", at: a.changed };
      }
    }
    fixState() {
      const b = this.batch;
      const pending = b.annotations.filter((a) => a.fixed && this.isHere(a));
      if (pending.length) {
        const fixed = pending.filter((a) => a.fixed.level === "fixed");
        return { kind: "fixed", pending, fixed, changed: pending.length - fixed.length, sig: "f:" + pending.map((a) => `${a.id}.${a.fixed.level}`).sort().join(",") };
      }
      return null;
    }
    updateFixPrompt() {
      if (!this.fixp) return;
      const st = this.fixState();
      const show = st && this.batch.fixDismissed !== st.sig && !this.panel;
      if (!show) {
        if (this.fixp.contains(this.shadow.activeElement)) this.focusNotes();
        this.fixp.removeAttribute("data-open");
        if (!st || this.batch.fixDismissed === st.sig) this.fixSig = null;
        return;
      }
      if (this.fixSig !== st.sig || !this.fixp.hasAttribute("data-open")) this.renderFixPrompt(st);
      this.fixSig = st.sig;
    }
    renderFixPrompt(st) {
      const focusedAction = this.fixp.contains(this.shadow.activeElement) ? this.shadow.activeElement.dataset.fx : null;
      const btn = (fx, label, { primary, aria, title: title3 } = {}) => {
        const b = h("button", { class: `btn${primary ? " primary" : ""}`, type: "button", "data-fx": fx, "aria-label": aria || null, title: title3 || null }, label);
        b.addEventListener("click", (e) => this.onFixAction(fx, e.detail === 0 ? "keyboard" : "pointer"));
        return b;
      };
      const close = h("button", { class: "ib sm", type: "button", "aria-label": "Dismiss", title: "Dismiss until something else changes", "data-fx": "dismiss" }, icon("close"));
      close.addEventListener("click", () => this.onFixAction("dismiss"));
      const n = st.pending.length;
      const f = st.fixed.length;
      const title2 = f ? `${n} ${n === 1 ? "note looks" : "notes look"} fixed` : `${n} ${n === 1 ? "note" : "notes"} changed`;
      const sub = [f && `${f} fixed`, st.changed && `${st.changed} changed`].filter(Boolean).join(" \xB7 ") + (f ? "" : ", check it");
      const actions = [btn("review", "Review")];
      if (f) actions.push(btn("resolve", "Resolve all", { primary: true, aria: `Resolve all ${plural(f, "fixed note")}${st.changed ? `; ${st.changed} changed stays for review` : ""}` }));
      this.fixp.dataset.kind = st.kind;
      this.fixp.replaceChildren(
        h("span", { class: "fx-ic", "aria-hidden": "true" }, icon("check")),
        h("span", { class: "fx-tx" }, h("b", null, title2), h("span", null, sub)),
        ...actions,
        close
      );
      const opening = !this.fixp.hasAttribute("data-open");
      this.placeFixPrompt();
      if (opening) {
        this.fixp.style.transition = "none";
        getComputedStyle(this.fixp).opacity;
        this.fixp.style.transition = "";
        this.fixp.setAttribute("data-open", "");
        this.announce(`${title2}. ${sub}. Review from the prompt above the toolbar.`);
      }
      if (focusedAction) this.fixp.querySelector(`[data-fx="${focusedAction}"]`)?.focus({ preventScroll: true });
    }
    placeFixPrompt() {
      if (!this.tb) return;
      const pw = this.fixp.offsetWidth;
      const ph = this.fixp.offsetHeight;
      const { x, y, w, h: th, corner } = this.tb;
      const px = corner[1] === "r" ? x + w - pw : x;
      const below = corner[0] === "t";
      const py = below ? y + th + 8 : y - ph - 8;
      this.setXY(this.fixp, clamp(px, 8, innerWidth - pw - 8), clamp(py, 8, innerHeight - ph - 8));
      this.fixp.style.setProperty("--dy", below ? "-6px" : "6px");
    }
    onFixAction(fx, input) {
      const st = this.fixState();
      if (fx === "dismiss") {
        this.endReview();
        if (st) this.batch.fixDismissed = st.sig;
        this.persist();
        this.flush();
        return;
      }
      if (!st || st.kind !== "fixed") return;
      if (fx === "review") return this.startReview(st.pending);
      if (fx === "resolve") {
        return this.archiveNotes(st.fixed, { fixed: true, input });
      }
    }
    // Review: step through the flagged notes by number; each opens at its pin with Resolve / Not fixed.
    startReview(pending) {
      this.review = { ids: pending.slice().sort((a, b) => a.number - b.number).map((a) => a.id), current: null };
      this.reviewNext();
    }
    reviewNext() {
      const rv = this.review;
      if (!rv) return;
      const live = (a) => a && a.fixed && !a.detached && a.id !== rv.current;
      const anns = rv.ids.map((id) => this.batch.annotations.find((a) => a.id === id));
      const at = rv.ids.indexOf(rv.current);
      const next = anns.find((a, i) => i > at && live(a)) || anns.find(live);
      if (!next) return this.endReview();
      rv.current = next.id;
      this.togglePanel(null);
      const g = this.geom(next);
      const el = ON_ELEMENT(next) ? this.elementsOf(next)[0] : null;
      const smooth = !prefersReducedMotion();
      const offscreen = !g || g.y < 0 || g.y + g.h > innerHeight;
      if (offscreen && el) el.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
      else if (offscreen) scrollTo({ top: (next.point || next.area).y - innerHeight / 3, behavior: smooth ? "smooth" : "auto" });
      const openIt = () => {
        if (this.review?.current !== next.id || !this.batch.annotations.includes(next)) return;
        this.reviewing = true;
        this.openPop(next);
        this.reviewing = false;
      };
      if (offscreen && smooth) this.after(openIt, 300);
      else openIt();
    }
    endReview() {
      if (!this.review) return;
      const cur = this.review.current;
      this.review = null;
      if (this.active && this.active.ann.id === cur) this.closeActive(true, true);
    }
    renderReview(ann) {
      const rv = this.review;
      const on = !!rv && rv.current === ann.id && !!ann.fixed;
      this.popReview.style.display = on ? "" : "none";
      this.popResolve.classList.toggle("primary", on);
      if (on) this.popReview.append(this.popResolve);
      else this.popRevert.after(this.popResolve);
      if (!on) return;
      const k = rv.ids.indexOf(ann.id) + 1;
      this.popReview.dataset.level = ann.fixed.level;
      this.revLabel.textContent = `${ann.fixed.level === "fixed" ? "Fixed" : "Changed, check it"} \xB7 ${k} of ${rv.ids.length}`;
    }
    // The user checked it and it isn't fixed: drop the flags, re-baseline, keep the note open.
    notFixed(ann) {
      delete ann.fixed;
      delete ann.changed;
      if (ann.edit) delete ann.edit.landed;
      ann.fp = this.fingerprint(ann);
      const reviewing = this.review?.current === ann.id;
      if (reviewing) {
        this.reviewing = true;
        this.closeActive(true, true);
        this.reviewing = false;
      }
      this.persist();
      this.flush();
      this.schedule();
      this.announce(`Note ${ann.number} kept open`);
      if (reviewing) this.reviewNext();
    }
    // ================================================================ Attachments
    async addFiles(ann, files, source) {
      let added = 0;
      const problems = [];
      for (const f of files) {
        if (this.destroyed) return;
        const name = f.name || "file";
        if (this.guest && (!["image/png", "image/jpeg"].includes(f.type) || f.size > 5 * 1024 * 1024)) {
          problems.push("Attach a PNG or JPEG up to 5 MiB.");
          continue;
        }
        if (f.size > MAX_FILE) {
          problems.push(`${name} is over 50 MB (${fmtSize(f.size)}) \xB7 not attached`);
          continue;
        }
        const att = { id: uid(), type: f.type || TYPE_BY_EXT[extOf(name)] || "application/octet-stream", size: f.size, name, source };
        try {
          await f.slice(0, 1).arrayBuffer();
          await this.readDocument(att, f);
          await this.measure(att, f);
          if (this.destroyed) return;
          await this.store.putBlob(att.id, f);
          if (this.destroyed) {
            await this.store.deleteBlobs([att.id]);
            return;
          }
        } catch (e) {
          problems.push(`Could not read ${name} \xB7 not attached${e?.message ? ` (${e.message})` : ""}`);
          continue;
        }
        this.urls.set(att.id, URL.createObjectURL(f));
        ann.attachments.push(att);
        added++;
      }
      if (added) {
        this.changed(ann);
        if (this.active?.ann === ann) this.renderThumbs(ann);
        this.announce(`${plural(added, "attachment")} added`);
      }
      if (problems.length) this.showToast({ msg: problems[0], detail: problems.slice(1).join(" \xB7 ") || null, error: true });
    }
    // Text files: the first TEXT_INLINE bytes go inline in the copy. PDFs: page count when it is cheap.
    async readDocument(att, file) {
      const ext = extOf(att.name);
      if (TEXT_EXT.test(ext) || /^text\//.test(att.type) || att.type === "application/json") {
        let text = await file.slice(0, TEXT_INLINE).text();
        if (file.size > TEXT_INLINE) {
          const cut = text.lastIndexOf("\n");
          if (cut > TEXT_INLINE / 2) text = text.slice(0, cut);
          att.textTruncated = true;
          att.textBytes = new Blob([text]).size;
        }
        att.text = text.replace(/\uFFFD$/, "");
      } else if ((ext === "pdf" || att.type === "application/pdf") && file.size <= 20 * 1024 * 1024) {
        const raw = new TextDecoder("latin1").decode(await file.arrayBuffer());
        const pages = (raw.match(/\/Type\s*\/Page(?![a-zA-Z])/g) || []).length;
        if (pages) att.pages = pages;
      }
    }
    async measure(att, blob) {
      try {
        if (att.type.startsWith("image/")) {
          const bmp = await createImageBitmap(blob);
          att.width = bmp.width;
          att.height = bmp.height;
          bmp.close?.();
        } else if (att.type.startsWith("video/")) {
          const v = document.createElement("video");
          v.preload = "metadata";
          v.muted = true;
          const url = URL.createObjectURL(blob);
          v.src = url;
          await new Promise((r) => {
            const signal2 = this.lifetime.signal;
            const done = () => {
              this.clearAfter(timeout);
              signal2.removeEventListener("abort", done);
              v.onloadedmetadata = v.onerror = null;
              r();
            };
            const timeout = this.after(done, 1500);
            if (signal2.aborted) return done();
            v.onloadedmetadata = v.onerror = done;
            signal2.addEventListener("abort", done, { once: true });
          });
          if (v.videoWidth) {
            att.width = v.videoWidth;
            att.height = v.videoHeight;
          }
          if (Number.isFinite(v.duration) && !att.duration) att.duration = Math.round(v.duration * 10) / 10;
          URL.revokeObjectURL(url);
        }
      } catch {
      }
    }
    async urlFor(att) {
      if (this.urls.has(att.id)) return this.urls.get(att.id);
      const blob = await this.store.getBlob(att.id);
      if (!blob || this.destroyed) return null;
      if (this.urls.has(att.id)) return this.urls.get(att.id);
      const u = URL.createObjectURL(blob);
      this.urls.set(att.id, u);
      return u;
    }
    thumb(att, { onRemove, onCopy, small } = {}) {
      const isVideo = att.type.startsWith("video/");
      const isImage = att.type.startsWith("image/");
      const doc = !isMedia(att);
      const media = doc ? null : isVideo ? h("video", { muted: true, preload: "metadata", playsinline: true }) : h("img", { alt: "" });
      if (media) this.urlFor(att).then((u) => u && (media.src = u));
      const tools = h("span", { class: "tools" });
      if (onCopy && isImage) {
        const b = h("button", { type: "button", "aria-label": "Copy image", title: "Copy image" }, icon("copy", 12));
        b.addEventListener("click", onCopy);
        tools.append(b);
      }
      if (onRemove) {
        const b = h("button", { type: "button", "aria-label": "Remove attachment", title: "Remove" }, icon("close", 12));
        b.addEventListener("click", onRemove);
        tools.append(b);
      }
      const label = isVideo ? att.duration ? `${att.duration.toFixed(0)}s` : "VID" : (att.type.split("/")[1] || "IMG").toUpperCase().slice(0, 4);
      if (doc) {
        const ext = (extOf(att.name) || extFor(att.type, att.name)).toUpperCase();
        const sub = `${ext} \xB7 ${fmtSize(att.size)}`;
        return h(
          "span",
          { class: "thumb", "data-file": "", title: `${att.name || "file"} \xB7 ${att.type} \xB7 ${fmtSize(att.size)}${att.pages ? ` \xB7 ${plural(att.pages, "page")}` : ""}` },
          icon("file"),
          h("span", { class: "fmeta" }, h("span", { class: "fname" }, att.name || "file"), small ? null : h("span", { class: "fsub" }, sub)),
          tools
        );
      }
      return h("span", { class: "thumb", title: `${att.type} ${att.width ? `${att.width}\xD7${att.height}` : ""}`.trim() }, media, small ? null : h("span", { class: "kind" }, label), tools);
    }
    renderThumbs(ann) {
      this.popThumbs.replaceChildren(
        ...ann.attachments.map(
          (att) => this.thumb(att, {
            onCopy: this.guest ? null : () => this.copyAttachment(att),
            onRemove: () => {
              ann.attachments = ann.attachments.filter((a) => a !== att);
              this.releaseBlobs([att.id]);
              this.renderThumbs(ann);
              this.changed(ann);
              this.placePop();
            }
          })
        )
      );
      this.placePop();
    }
    copyAttachment(att) {
      const p = this.clipboardWrite({ "image/png": toPNG(this.store.getBlob(att.id)) });
      p.then(() => this.showToast({ msg: "Copied image", ok: true })).catch((e) => this.showToast({ msg: `Could not copy image: ${e.message}`, error: true }));
    }
    // ================================================================ Edit text
    // The editable thing under a hovered element: an input/textarea, or the element's own text.
    editTarget(el) {
      if (!el || el === document.body || el.closest?.("hitmark-overlay")) return null;
      if (this.guest && el.closest('input, textarea, select, [contenteditable], [role="textbox"]')) return null;
      if (fieldAttr(el)) return el;
      return ownText(el) ? el : null;
    }
    caretAt(x, y) {
      const prev = this.catcher.style.display;
      this.catcher.style.display = "none";
      let node = null;
      let offset = 0;
      try {
        if (document.caretPositionFromPoint) {
          const p = document.caretPositionFromPoint(x, y);
          if (p) node = p.offsetNode, offset = p.offset;
        } else if (document.caretRangeFromPoint) {
          const r = document.caretRangeFromPoint(x, y);
          if (r) node = r.startContainer, offset = r.startOffset;
        }
      } finally {
        this.catcher.style.display = prev;
      }
      return node && node.nodeType === 3 && node.getRootNode() === document ? { node, offset } : null;
    }
    // Click (or drag from (x, y) to `to`) in Edit text mode.
    startEditAt(x, y, to) {
      const el = this.elementAt(x, y);
      const target = this.editTarget(el);
      if (!target) return this.announce("No text here to edit. Point at a heading, label, link or field.");
      if (fieldAttr(target)) return this.beginFieldEdit(target);
      let node = null;
      let a = 0;
      const c = this.caretAt(x, y);
      if (c && c.node.parentElement === target && c.node.data.trim()) node = c.node, a = c.offset;
      else if (node = textNodeAt(target, x, y)) a = offsetAt(node, x, y);
      if (!node) return;
      let b = a;
      if (to) {
        const c2 = this.caretAt(to.x, to.y);
        b = c2 && c2.node === node ? c2.offset : offsetAt(node, to.x, to.y);
      } else [a, b] = wordAt(node.data, a);
      this.beginTextEdit(node, Math.min(a, b), Math.max(a, b));
    }
    // Keyboard path: Enter on the element chosen with the arrow keys edits its first text (all selected).
    startEditEl(el) {
      const target = this.editTarget(el);
      if (!target) return this.announce(`${shortLabel(el)} has no text of its own. Use the arrow keys to move to one that does.`);
      if (fieldAttr(target)) return this.beginFieldEdit(target);
      const node = ownText(target);
      this.beginTextEdit(node, 0, node.data.length);
    }
    // Enter with a text selection on the page edits that selection (clamped to its first text node).
    editSelection() {
      const sel = document.getSelection();
      if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
      const r = sel.getRangeAt(0);
      const node = r.startContainer;
      if (node.nodeType !== 3 || !node.data.trim() || !this.editTarget(node.parentElement)) return false;
      const end = r.endContainer === node ? r.endOffset : node.data.length;
      this.beginTextEdit(node, r.startOffset, end);
      return true;
    }
    // Wrap the trimmed core of ONE text node in a plaintext-only editing host. Leading/trailing
    // whitespace stays outside, so the raw text (and the original node object) round-trips exactly.
    beginTextEdit(node, a, b) {
      if (this.editing) this.commitEdit();
      this.closeActive(true, true);
      const el = node.parentElement;
      const D = node.data;
      const lead = D.match(/^\s*/)[0];
      const trail = D.slice(lead.length).match(/\s*$/)[0];
      const core = D.slice(lead.length, D.length - trail.length);
      if (!core) return;
      const existing = this.textAnnFor(el, node, null);
      const desc = existing ? null : describe(el, { style: true });
      const source = existing ? null : this.sourceOf(el);
      const textIndex = directTexts(el).indexOf(node);
      const wrap = document.createElement("hitmark-edit");
      wrap.style.cssText = "outline:none;cursor:text;white-space:inherit";
      wrap.contentEditable = "plaintext-only";
      if (wrap.contentEditable !== "plaintext-only") wrap.contentEditable = "true";
      wrap.spellcheck = false;
      wrap.textContent = core;
      const leadN = lead ? document.createTextNode(lead) : null;
      const trailN = trail ? document.createTextNode(trail) : null;
      node.replaceWith(...[leadN, wrap, trailN].filter(Boolean));
      this.editing = { el, node, wrap, leadN, trailN, lead, trail, core, target: wrap, textIndex, desc, source, ann: existing, elBefore: el.textContent, multiline: multiline(el) };
      this.afterBegin();
      wrap.focus({ preventScroll: true });
      const t = wrap.firstChild;
      const s = clamp(a - lead.length, 0, core.length);
      const e = clamp(b - lead.length, 0, core.length);
      const sel = document.getSelection();
      sel.removeAllRanges();
      const r = document.createRange();
      r.setStart(t, s);
      r.setEnd(t, e);
      sel.addRange(r);
    }
    // Inputs: edit the value in place; a placeholder is edited as a temporary value, then written back.
    beginFieldEdit(field) {
      if (this.editing) this.commitEdit();
      this.closeActive(true, true);
      const attr = fieldAttr(field);
      const existing = this.textAnnFor(field, null, attr);
      const desc = existing ? null : describe(field, { style: true });
      const source = existing ? null : this.sourceOf(field);
      const origValue = field.value;
      const before = elementText(field, attr);
      if (attr === "placeholder") field.value = before;
      this.editing = { el: field, field, attr, origValue, core: before, target: field, desc, source, ann: existing, elBefore: before, multiline: multiline(field) };
      this.afterBegin();
      field.focus({ preventScroll: true });
      field.select?.();
    }
    afterBegin() {
      this.root.setAttribute("data-editing", "");
      this.syncCatcher();
      this.hoverEl = null;
      this.announce("Editing. Enter saves, Escape cancels.");
      this.schedule();
    }
    onEditKey(e) {
      const ed = this.editing;
      if (e.isComposing) return;
      const own = e.composedPath().includes(ed.target);
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        return this.cancelEdit();
      }
      if (e.key === "Enter") {
        e.stopImmediatePropagation();
        if (e.shiftKey && !e.metaKey && !e.ctrlKey) {
          if (!ed.multiline) e.preventDefault();
          else if (!ed.field) e.preventDefault(), document.execCommand("insertText", false, "\n");
          return;
        }
        e.preventDefault();
        return this.commitEdit();
      }
      if (own) e.stopPropagation();
    }
    fenceEdit(e) {
      const path = e.composedPath();
      if (this.swallow && !path.includes(this.host)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.type === "click") this.swallow = false;
        return;
      }
      const ed = this.editing;
      if (!ed) return;
      if (path.includes(ed.target)) {
        e.stopImmediatePropagation();
        if (e.type === "click" || e.type === "auxclick") e.preventDefault();
        return;
      }
      if (path.includes(ed.el)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (e.type !== "pointerdown") return;
      if (path.includes(this.host)) return void this.commitEdit();
      e.preventDefault();
      e.stopImmediatePropagation();
      this.swallow = true;
      this.clearAfter(this.swallowT);
      this.swallowT = this.after(() => this.swallow = false, 800);
      this.commitEdit();
    }
    // Put the page back together (one original text node) and return the edited raw text.
    endEditDom(ed, keep) {
      this.editing = null;
      this.retryRefresh();
      this.root.removeAttribute("data-editing");
      this.syncCatcher();
      if (ed.field) {
        const now = ed.field.value;
        if (ed.attr === "placeholder") ed.field.value = ed.origValue;
        if (!keep) {
          if (ed.attr === "value") ed.field.value = ed.origValue;
        } else if (ed.attr === "placeholder") ed.field.setAttribute("placeholder", now);
        ed.field.blur();
        return now;
      }
      let core = ed.wrap.textContent;
      if (!ed.core.includes("\xA0")) core = core.replace(/\u00a0/g, " ");
      const raw = ed.lead + (keep ? core : ed.core) + ed.trail;
      if (document.activeElement === ed.wrap) ed.wrap.blur();
      document.getSelection()?.removeAllRanges();
      ed.node.data = raw;
      if (ed.wrap.isConnected) ed.wrap.replaceWith(ed.node);
      ed.leadN?.remove();
      ed.trailN?.remove();
      return raw;
    }
    cancelEdit() {
      const ed = this.editing;
      if (!ed) return;
      this.endEditDom(ed, false);
      this.announce("Edit cancelled");
      this.schedule();
    }
    // Commit never opens the popover: the edit is recorded (pin + red marker) and the user stays in
    // Edit text mode with focus on the page, ready for the next piece of text. The note, diff and
    // Revert live behind the pin / list entry.
    commitEdit() {
      const ed = this.editing;
      if (!ed) return;
      const raw = this.endEditDom(ed, true);
      const field = !!ed.field;
      const before = field ? ed.core : ed.lead + ed.core + ed.trail;
      const coreAfter = field ? raw : raw.slice(ed.lead.length, raw.length - ed.trail.length);
      const same2 = field ? raw === before : norm(coreAfter) === norm(ed.core) && coreAfter.trim() === ed.core.trim();
      if (same2) {
        this.announce("No change");
        this.schedule();
        return;
      }
      let ann = ed.ann;
      const prior = ann && this.batch.annotations.includes(ann) ? this.stateOf(ann) : null;
      if (ann) {
        const e = ann.edit;
        if (raw === e.nodeBefore || norm(raw) === norm(e.nodeBefore)) {
          if (!field) ed.node.data = e.nodeBefore;
          ann._applied = true;
          ann._node = field ? ed.field : ed.node;
          return this.revertEdit(ann, { msg: "Back to the original text \xB7 edit removed", before: prior });
        }
        e.nodeAfter = raw;
        e.after = norm(field ? raw : ed.el.textContent);
        const segBefore = field ? e.nodeBefore : e.nodeBefore.trim();
        e.segment = changedSegment(segBefore, field ? raw : coreAfter.trim());
        e.edited = Date.now();
        delete ann.changed;
        if (e.landed) delete e.landed;
      } else {
        const segBefore = field ? before : ed.core.trim();
        ann = {
          id: uid(),
          v: NOTE_VERSION,
          kind: "text",
          route: this.route,
          note: "",
          created: Date.now(),
          attachments: [],
          targets: [ed.desc],
          edit: {
            attr: field ? ed.attr : null,
            textIndex: field ? null : ed.textIndex,
            before: norm(ed.elBefore),
            after: norm(field ? raw : ed.el.textContent),
            nodeBefore: before,
            nodeAfter: raw,
            segment: changedSegment(segBefore, field ? raw : coreAfter.trim()),
            ...ed.source
          }
        };
        if (this.guest) {
          ann.reviewViewport = { width: innerWidth, height: innerHeight };
          ann.reviewSelectors = [this.guest.selector(ed.el)];
        }
        if (this.ui.marksHidden) this.setMarksHidden(false);
        this.addNote(ann);
      }
      this.record(prior ? `Edit text ${ann.number}` : `Add text edit ${ann.number}`, [prior || { id: ann.id, index: this.batch.annotations.indexOf(ann), state: null }]);
      if (!field) ann.edit.occurrences = this.occurrencesOf(ann, ed.node);
      ann._applied = true;
      ann._node = field ? ed.field : ed.node;
      delete ann._lost;
      ann.fp = this.fingerprint(ann);
      this.persist();
      this.flush();
      this.schedule();
      this.announce(`Text edit saved as note ${ann.number}`);
    }
    // Where an edit lives in source: the element's markup before the edit and its parent.
    sourceOf(el) {
      const p = el.parentElement;
      return { html: snippet(el), parent: p ? { tag: p.localName, selector: robustSelector(p) } : null };
    }
    // How often the edit's 'before' string shows in the page's visible text, counted against the
    // pre-edit page: live edits (this one and any others applied) are read as their 'before' text.
    occurrencesOf(ann, node) {
      const before = /* @__PURE__ */ new Map([[node, ann.edit.nodeBefore]]);
      for (const a of this.batch.annotations) if (a.kind === "text" && a._applied && a._node && !a.edit.attr && a !== ann) before.set(a._node, a.edit.nodeBefore);
      const needle = ann.edit.segment.before;
      const visible = countVisible(needle, { skip: (n) => n === this.host || n.localName === "hitmark-overlay", textFor: (n) => before.has(n) ? before.get(n) : n.data });
      return { visible, title: !!needle.trim() && norm(document.title).includes(norm(needle)) };
    }
    // The unresolved text annotation already recorded for this text node / field, if any.
    textAnnFor(el, node, attr) {
      return this.batch.annotations.find((a) => {
        if (a.kind !== "text" || !this.isHere(a)) return false;
        if (attr) return a.edit.attr === attr && this.elementsOf(a)[0] === el;
        if (a.edit.attr) return false;
        const loc = this.locateEdit(a);
        return loc && loc.node === node;
      });
    }
    // Find what an edit points at now: { el, node?, value } (value = raw current text).
    locateEdit(a) {
      if (a._applied && a._node?.isConnected) {
        const v = a.edit.attr ? elementText(a._node, a.edit.attr) : a._node.data;
        return { el: a.edit.attr ? a._node : a._node.parentElement, node: a.edit.attr ? null : a._node, value: v };
      }
      const el = this.elementsOf(a)[0];
      if (!el) return null;
      if (a.edit.attr) return { el, node: null, value: elementText(el, a.edit.attr) };
      const texts = directTexts(el);
      const e = a.edit;
      const at = texts[e.textIndex];
      const node = at && (at.data === e.nodeBefore || at.data === e.nodeAfter) && at || texts.find((t) => t.data === e.nodeAfter) || texts.find((t) => t.data === e.nodeBefore) || at || null;
      return { el, node, value: node ? node.data : el.textContent };
    }
    writeEdit(a, loc, raw) {
      if (a.edit.attr === "value") loc.el.value = raw;
      else if (a.edit.attr === "placeholder") loc.el.setAttribute("placeholder", raw);
      else if (loc.node) loc.node.data = raw;
      else return false;
      return true;
    }
    // On load / undo / late render: apply edits whose target shows the 'before' text. If the page shows
    // the 'after' text instead, the source was likely fixed: flag it through the changed flow.
    applyEdits() {
      let dirty = false;
      for (const a of this.batch.annotations) if (this.isHere(a) && this.syncEdit(a)) dirty = true;
      if (dirty) this.persist();
      this.schedule();
    }
    // Returns true when a flag changed. A live edit whose node was replaced or reset (framework
    // re-render, HMR) is flagged, never re-applied over the framework and never dropped.
    syncEdit(a) {
      if (a.kind !== "text" || this.editing || this.guest?.isIdle()) return false;
      const e = a.edit;
      if (a._applied) {
        const n = a._node;
        const v = n && n.isConnected ? e.attr ? elementText(n, e.attr) : n.data : null;
        if (v === e.nodeAfter) return false;
        a._applied = false;
        a._node = null;
        a._lost = true;
        const loc2 = this.locateEdit(a);
        if (loc2 && norm(loc2.value) === norm(e.nodeAfter)) e.landed ||= Date.now();
        a.changed = Date.now();
        return true;
      }
      const loc = this.locateEdit(a);
      if (!loc) return false;
      if (!a._lost && loc.value === e.nodeBefore && this.writeEdit(a, loc, e.nodeAfter)) {
        a._applied = true;
        a._node = e.attr ? loc.el : loc.node;
        if (!a.fp || a.fp.missing) a.fp = this.fingerprint(a);
        return false;
      }
      if (a.changed) return false;
      if (norm(loc.value) === norm(e.nodeAfter)) e.landed ||= Date.now();
      a.changed = Date.now();
      return true;
    }
    // Only text we wrote ourselves is put back: when the page shows the 'after' text because the source
    // was fixed (landed), that text belongs to the page and must survive archive / delete / revert.
    unapplyEdit(a) {
      if (a.kind !== "text") return;
      const loc = a._applied ? this.locateEdit(a) : null;
      if (loc && loc.value === a.edit.nodeAfter) this.writeEdit(a, loc, a.edit.nodeBefore);
      a._applied = false;
      a._node = null;
    }
    revertEdit(ann, { msg, before } = {}) {
      if (this.active?.ann === ann) this.closeActive(false, true);
      const n = ann.number;
      const entry = this.record(`Revert text edit ${n}`, [before || this.stateOf(ann)]);
      this.unapplyEdit(ann);
      this.batch.annotations = this.batch.annotations.filter((a) => a !== ann);
      this.persist();
      this.flush();
      this.schedule();
      this.showToast({ msg: msg || "Text reverted \xB7 edit removed", undo: () => this.undoEntry(entry) });
    }
    // Viewport rect of the edited text (its line boxes), falling back to the element.
    editRect(ann) {
      const rects = this.editRects(ann);
      if (!rects.length) return null;
      const l = Math.min(...rects.map((r2) => r2.left));
      const t = Math.min(...rects.map((r2) => r2.top));
      const r = Math.max(...rects.map((r2) => r2.right));
      const b = Math.max(...rects.map((r2) => r2.bottom));
      return { x: l, y: t, w: r - l, h: b - t, last: rects[rects.length - 1] };
    }
    editRects(ann) {
      if (ann.kind !== "text") return [];
      const loc = this.locateEdit(ann);
      if (!loc) return [];
      if (ann.edit.attr || !loc.node || !loc.node.data.trim()) {
        const r = loc.el.getBoundingClientRect();
        return r.width || r.height ? [r] : [];
      }
      const range = document.createRange();
      const d = loc.node.data;
      range.setStart(loc.node, d.length - d.trimStart().length);
      range.setEnd(loc.node, d.trimEnd().length);
      return [...range.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5).slice(0, 60);
    }
    renderDiff(ann) {
      if (ann.kind !== "text") return this.popDiff.replaceChildren();
      const s = ann.edit.segment;
      const line = (sign, text, cls) => h("div", { class: `dl ${cls}` }, h("span", { class: "sg", "aria-hidden": "true" }, sign), h("span", { class: "tx" }, text || "\u2205"));
      this.popDiff.replaceChildren(
        h("span", { class: "sr" }, "Before:"),
        line("\u2212", norm(s.before), "del"),
        h("span", { class: "sr" }, "After:"),
        line("+", norm(s.after), "ins"),
        ...ann.edit.attr ? [h("div", { class: "dattr" }, `${ann.edit.attr} attribute`)] : []
      );
    }
    // Red marks under every live edit; a neutral ring around the text being edited; the hover outline.
    drawEdits() {
      const boxes = [];
      for (const a of this.batch.annotations) {
        if (a.kind !== "text" || a.detached || !a._applied || this.ui.collapsed || this.settling || !this.isHere(a)) continue;
        for (const r of this.editRects(a)) {
          if (r.bottom < 0 || r.top > innerHeight) continue;
          boxes.push([r, this.active?.ann === a]);
        }
      }
      sync(this.emarks, boxes.length, () => h("div", { class: "emark" }));
      boxes.forEach(([r, on], i) => place(this.emarks.children[i], { x: r.left, y: r.top, w: r.width, h: r.height }, on));
      const ed = this.editing;
      if (ed && ed.target.isConnected) {
        const r = ed.target.getBoundingClientRect();
        place(this.ering, { x: r.left - 5, y: r.top - 2, w: r.width + 10, h: r.height + 4 });
        this.ering.setAttribute("data-on", "");
      } else this.ering.removeAttribute("data-on");
    }
    // ================================================================ Popover
    syncPopStatus(ann) {
      this.popRevert.style.display = ann.kind === "text" ? "" : "none";
      this.popResolve.style.display = ann.draft ? "none" : "";
      this.pop.setAttribute("aria-label", "Note");
      this.renderReview(ann);
    }
    openPop(ann) {
      this.cancelMove();
      if (this.active && this.active.ann !== ann) this.closeActive(true, true);
      this.selectedArea = this.mode === "point" && ann.kind === "area" && !ann.draft ? ann.id : null;
      this.togglePanel(null);
      this.active = { ann, before: ann.draft || !this.batch.annotations.includes(ann) ? null : this.stateOf(ann) };
      this.popNum.textContent = String(ann.number ?? this.creationDraft().nextNumber);
      this.popDelete.setAttribute("aria-label", "Delete note " + this.popNum.textContent);
      const t = ann.targets[0];
      let titleText = KIND_LABEL[ann.kind];
      let sub = "";
      if (ann.kind === "point") {
        titleText += t ? ` on ${t.component?.name || t.tag}${t.text ? ` \u201C${t.text.slice(0, 28)}\u201D` : ""}` : "";
        sub = `${ann.point.x}, ${ann.point.y}${t ? ` \xB7 ${t.selector}` : ""}`;
      } else if (ann.kind === "area") {
        titleText += ` \xB7 ${plural(ann.targets.length, "element")}`;
        sub = `${ann.area.w} \xD7 ${ann.area.h} at ${ann.area.x}, ${ann.area.y}${ann.container ? ` \xB7 ${ann.container.selector}` : ""}`;
      } else if (ann.kind === "text") {
        const ed = ann.edit;
        titleText = `${ed.attr === "placeholder" ? "Placeholder edit" : "Text edit"} on ${t.tag} \u201C${norm(ed.segment.before).slice(0, 28) || "\u2205"}\u201D`;
        sub = t.selector;
      } else {
        titleText = `${t.component?.name ? t.component.name + " \xB7 " : ""}${shortLabel(this.elementsOf(ann)[0] || { localName: t.tag || KIND_LABEL.element, id: "", classList: t.classes || [] })}`;
        sub = t.selector + (ann.targets.length > 1 ? `  +${ann.targets.length - 1}` : "");
      }
      this.popTitle.textContent = titleText;
      this.popSub.textContent = sub;
      this.popSub.title = sub;
      this.popNote.value = ann.note || "";
      const isText = ann.kind === "text";
      this.popDelete.style.visibility = ann.draft ? "hidden" : "visible";
      this.popDelete.style.display = isText ? "none" : "";
      this.renderDiff(ann);
      this.syncPopStatus(ann);
      this.popNote.placeholder = isText ? "Optional note: why this wording? Paste or drop images or files here." : "What should change? Paste or drop images, videos or files here.";
      if (ann.changed) {
        delete ann.changed;
        ann.fp = this.fingerprint(ann);
        this.popSub.textContent = ann.edit?.landed ? `Page already shows the new text: likely fixed \xB7 ${sub}` : `Target changed, check it \xB7 ${sub}`;
        this.persist();
      }
      this.renderThumbs(ann);
      this.autosize();
      this.pop.setAttribute("data-open", "");
      this.placePop();
      this.schedule();
      this.popNote.focus({ preventScroll: true });
    }
    placePop() {
      const ann = this.active?.ann;
      if (!ann) return;
      const g = this.geom(ann);
      const pw = this.pop.offsetWidth;
      const ph = this.pop.offsetHeight;
      let x = innerWidth / 2 - pw / 2;
      let y = innerHeight / 2 - ph / 2;
      let ax = x + pw / 2;
      let ay = y + ph / 2;
      if (g) {
        const pb = ann.kind === "point" && this.pinBoxes?.get(ann.id);
        const bottom = Math.max(g.y + g.h, pb ? pb.b - 14 + 6 : -Infinity);
        const gap = ann.id === this.selectedArea ? 24 : 8;
        x = ann.kind === "point" ? g.x - 12 : g.x;
        ax = g.x;
        if (innerHeight - bottom >= ph + gap + 12) y = bottom + (ann.kind === "point" ? 14 : gap), ay = bottom;
        else if (g.y >= ph + 32) y = g.y - ph - (ann.kind === "point" ? 32 : gap), ay = g.y;
        else {
          y = clamp(g.y, 8, innerHeight - ph - 8);
          ay = g.y + g.h / 2;
          const sideGap = Math.max(gap, 16);
          const right = g.x + g.w + sideGap + pw < innerWidth;
          x = right ? g.x + g.w + sideGap : g.x - pw - sideGap;
          ax = right ? g.x + g.w : g.x;
          if (ann.id === this.selectedArea && x < 8) {
            x = g.x + gap;
            y = g.y + gap;
          }
        }
      }
      x = clamp(x, 8, innerWidth - pw - 8);
      y = clamp(y, 8, innerHeight - ph - 8);
      this.setXY(this.pop, x, y);
      this.pop.style.setProperty("--origin", `${Math.round(clamp(ax - x, 0, pw))}px ${Math.round(clamp(ay - y, 0, ph))}px`);
    }
    autosize() {
      const ta = this.popNote;
      ta.style.height = "auto";
      ta.style.height = `${Math.min(180, Math.max(48, ta.scrollHeight))}px`;
    }
    // save=true keeps edits; drafts with nothing in them vanish either way.
    closeActive(save, silent) {
      const a = this.active;
      if (!a) return;
      this.cancelDelete?.();
      const ann = a.ann;
      if (save) ann.note = this.popNote.value;
      if (this.review && !this.reviewing && this.review.current === ann.id) this.review = null;
      this.pop.removeAttribute("data-open");
      if (this.pop.contains(this.shadow.activeElement)) this.shadow.activeElement.blur();
      this.active = null;
      if (!silent) this.focusArea(ann);
      const empty = !ann.note.trim() && !ann.attachments.length && ann.kind !== "text";
      const b = a.before;
      const edited = b && this.batch.annotations.includes(ann) && (b.state.note !== ann.note || JSON.stringify(attIds(b.state)) !== JSON.stringify(attIds(ann)));
      if (edited) this.record(`${!ann.draft && empty && save ? "Delete" : "Edit"} note ${ann.number}`, [b]);
      if (ann.draft && !empty && save) this.changed(ann);
      else if (!ann.draft && empty && save) this.batch.annotations = this.batch.annotations.filter((x) => x !== ann);
      this.persist();
      this.flush();
      this.schedule();
      if (!silent && this.mode) this.announce("Saved. Keep pointing, or Esc to stop.");
    }
    // ================================================================ Panels: list + menu
    toggleNotes() {
      if (this.panel === "list") return this.togglePanel(null);
      this.togglePanel("list", this.batch.annotations.length ? "batch" : "history");
    }
    togglePanel(name, tab = "batch") {
      this.cancelDelete?.();
      if (name === "list" && this.panel === "list" && this.tab !== tab) {
        this.setTab(tab);
        return (tab === "history" ? this.tabHist : this.tabBatch).focus({ preventScroll: true });
      }
      if (this.guest && name === "menu") return;
      const next = name && this.panel === name ? null : name;
      if (this.panel === next) return;
      const focus = this.shadow.activeElement;
      const back = (el) => (this.compact ? this.btn.overflow : el).focus({ preventScroll: true });
      if (focus && this.panel === "menu" && this.menu.contains(focus)) back(this.more);
      if (focus && this.panel === "list" && this.list.contains(focus)) back(this.btn.history);
      if (focus && this.panel === "overflow" && this.omenu.contains(focus)) back(this.btn.history);
      this.previewHistory();
      this.historySelection = null;
      this.list.removeAttribute("data-open");
      this.menu.removeAttribute("data-open");
      this.omenu.removeAttribute("data-open");
      this.btn.history.setAttribute("aria-pressed", String(next === "list"));
      this.btn.history.setAttribute("aria-expanded", String(next === "list"));
      this.more.setAttribute("aria-expanded", "false");
      this.btn.overflow.setAttribute("aria-expanded", "false");
      this.panel = next;
      if (next === "list") {
        this.closeActive(true, true);
        this.setMode(null);
        this.list.setAttribute("data-open", "");
        this.setTab(tab);
        if (this.toast.hasAttribute("data-open")) this.placeToast();
        (this.lBody.querySelector(".history-note, .item, .btn") || (tab === "history" ? this.tabHist : this.tabBatch)).focus({ preventScroll: true });
      } else if (next === "menu") {
        this.renderMenu();
        this.more.setAttribute("aria-expanded", "true");
        this.menu.setAttribute("data-open", "");
        this.placeNear(this.menu, this.send);
        this.focusChoice();
      } else if (next === "overflow") {
        this.renderOverflow();
        this.btn.overflow.setAttribute("aria-expanded", "true");
        this.omenu.setAttribute("data-open", "");
        this.placeNear(this.omenu, this.btn.overflow);
        this.omenuList.querySelector(".mi:not([disabled])")?.focus({ preventScroll: true });
      }
      this.updateFixPrompt();
    }
    setTab(tab) {
      this.previewHistory();
      this.historySelection = null;
      this.tab = tab;
      this.tabBatch.setAttribute("aria-selected", String(tab === "batch"));
      this.tabHist.setAttribute("aria-selected", String(tab === "history"));
      this.renderList();
      this.placeNear(this.list);
    }
    renderList() {
      const b = this.batch;
      const open = b.annotations;
      const n = open.length;
      const nAtt = allAtts(b).length;
      const nNew = open.filter((a) => isNewSinceCopy(b, a)).length;
      this.lCount.textContent = `${plural(n, "note")}${nNew ? ` \xB7 ${nNew} new since copy` : ""} \xB7 ${plural(nAtt, "file")}`;
      this.lFoot.style.display = this.tab === "batch" ? "" : "none";
      this.list.toggleAttribute("data-history", this.tab === "history" && !!this.history.length);
      if (this.tab === "history") return this.renderHistory();
      const nodes = [];
      if (!b.annotations.length) {
        nodes.push(
          h(
            "div",
            { class: "empty" },
            h("b", null, this.guest ? "Point, describe, share" : "Point, describe, copy"),
            this.guest ? "Notes stay here until you choose to share them." : "Open notes appear here. Resolved notes move to History.",
            this.guest ? h(
              "div",
              { class: "steps" },
              h("div", { class: "row" }, h("span", { class: "n" }, "1"), "Point at a spot or drag an area", h("kbd", null, "C")),
              h("div", { class: "row" }, h("span", { class: "n" }, "2"), "Describe it, optionally attach an image", h("kbd", null, `${modKey}V`)),
              h("div", { class: "row" }, h("span", { class: "n" }, "3"), "Preview and share feedback", h("kbd", null, modEnter))
            ) : null
          )
        );
      } else {
        const row = (a) => {
          const t = a.targets[0];
          const where = a.kind === "point" ? `Point ${a.point.x},${a.point.y}${t ? " \xB7 " + t.selector : ""}` : a.kind === "area" ? `Area ${a.area.w}\xD7${a.area.h} \xB7 ${plural(a.targets.length, "element")}` : a.kind === "text" ? `Text edit \xB7 ${t.selector}` : (t.component?.name ? t.component.name + " \xB7 " : "") + t.selector;
          const edited = a.kind === "text" ? `\u201C${norm(a.edit.segment.before)}\u201D \u2192 \u201C${norm(a.edit.segment.after)}\u201D` : null;
          const tags = [];
          if (a.changed) tags.push(h("span", { class: "tag", "data-tone": "changed" }, a.edit?.landed ? "Likely fixed, check it" : "Changed, check it"));
          if (isNewSinceCopy(b, a)) tags.push(h("span", { class: "tag" }, "New since copy"));
          else if (a.copiedAt) tags.push(h("span", { class: "tag" }, "Copied"));
          const item = h(
            "button",
            { class: "item", type: "button", "data-id": a.id, "data-detached": a.detached ? "" : null },
            h("span", { class: "num" }, String(a.number)),
            h(
              "span",
              { class: "meta" },
              edited ? h("span", { class: "n edit" }, edited) : null,
              edited && !a.note ? null : h("span", { class: a.note ? "n" : "n muted" }, a.note || "No note"),
              h("span", { class: "s" }, where),
              tags.length ? h("span", { class: "tags" }, tags) : null,
              a.attachments.length ? h("span", { class: "thumbs sm" }, a.attachments.slice(0, 6).map((att) => this.thumb(att, { small: true }))) : null
            )
          );
          if (!a.detached) item.addEventListener("click", () => this.goToNote(a));
          else item.addEventListener("click", () => this.openPopDetached(a));
          const act = h("button", { class: "ib sm", type: "button", "aria-label": `Resolve note ${a.number}`, title: "Resolve", "data-resolve": a.id }, icon("check"));
          act.addEventListener("click", (e) => {
            e.stopPropagation();
            this.resolveAnn(a);
          });
          return h("div", { class: "irow" }, item, act);
        };
        const active = b.annotations.filter((a) => !a.detached);
        const detached = b.annotations.filter((a) => a.detached);
        const routeOf = (a) => a.route || this.route;
        const groups = /* @__PURE__ */ new Map([[this.route, []]]);
        for (const a of active) (groups.get(routeOf(a)) || groups.set(routeOf(a), []).get(routeOf(a))).push(a);
        if (groups.size > 1 || b.annotations.some((a) => routeOf(a) !== this.route)) {
          for (const [route, list] of groups) {
            if (!list.length && route !== this.route) continue;
            const here = route === this.route;
            nodes.push(
              h("div", { class: "sec route", "data-route": route, "data-current": here ? "" : null, title: here ? "This page" : `On ${route}: click a note to go there` }, h("span", { class: "rt" }, route), h("span", { class: "rc" }, String(list.length)), here ? h("span", { class: "rh" }, "here") : null),
              ...list.map(row)
            );
          }
        } else nodes.push(...active.map(row));
        if (detached.length) nodes.push(h("div", { class: "sec", "data-sec": "detached" }, `Detached \xB7 target not found (${detached.length})`), ...detached.map(row));
      }
      this.lBody.replaceChildren(...nodes);
    }
    // Detached notes have no pin: open the popover centred so the note stays editable.
    openPopDetached(ann) {
      this.togglePanel(null);
      this.openPop(ann);
    }
    historyGeometry(a) {
      if (!this.isHere(a)) return null;
      const element = ON_ELEMENT(a);
      if (!element && !canRestore(a)) return null;
      if (!element && !a.anchor) return this.geom(a);
      if (!element && (!Number.isFinite(a.anchor.dx) || !Number.isFinite(a.anchor.dy))) return null;
      let fallback;
      for (const target of element ? a.targets : [a.anchor]) {
        const el = resolve(target?.selector);
        if (!el || getComputedStyle(el).visibility !== "visible" || el.checkVisibility?.({ opacityProperty: true }) === false) continue;
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const g = element ? { x: r.left, y: r.top, w: r.width, h: r.height, target } : { x: r.left + target.dx, y: r.top + target.dy, w: a.area?.w || 0, h: a.area?.h || 0 };
        g.clip = this.historyClip(el, g);
        if (!g.clip && this.historyInView(g)) return g;
        if (!fallback || fallback.clip && !g.clip) fallback = g;
      }
      return fallback || null;
    }
    historyInView({ x, y, w, h: h2 }) {
      return (w ? x + w > 0 : x >= 0) && x < innerWidth && (h2 ? y + h2 > 0 : y >= 0) && y < innerHeight;
    }
    // Measure from the inside out. The spot may be far from the edge of a large anchor,
    // so reveal the actual point or rectangle, not just its containing element.
    historyClip(el, { x, y, w, h: h2 }) {
      const steps = [];
      const delta = (pos, size, start, span, overflow) => {
        if (overflow === "visible") return 0;
        const end = start + span;
        if (pos >= start && pos + size <= end && pos < end) return 0;
        if (!["auto", "scroll"].includes(overflow) || size > span) return null;
        const pad2 = Math.min(10, (span - size) / 2);
        return pos - clamp(pos, start + pad2, end - size - pad2);
      };
      for (let p = el.parentElement; p && p !== document.scrollingElement; p = p.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(p);
        if (overflowX === "visible" && overflowY === "visible") continue;
        const r = p.getBoundingClientRect();
        const dx = delta(x, w, r.left + p.clientLeft, p.clientWidth, overflowX);
        const dy = delta(y, h2, r.top + p.clientTop, p.clientHeight, overflowY);
        if (dx === null || dy === null) return { blocked: true };
        if (!dx && !dy) continue;
        const left = clamp(dx, -p.scrollLeft, p.scrollWidth - p.clientWidth - p.scrollLeft);
        const top = clamp(dy, -p.scrollTop, p.scrollHeight - p.clientHeight - p.scrollTop);
        steps.push({ el: p, left, top });
        x -= left;
        y -= top;
      }
      return steps.length ? { steps, x, y } : null;
    }
    historyStatus(a, g) {
      if (!this.isHere(a)) return "On " + a.route;
      if (!g) return "Target not found";
      return g.clip ? "Target is outside the visible area" : "";
    }
    historyIdentity(v, full = false) {
      return v.round ? (full ? "Round " : "R") + v.round + " \xB7 #" + v.number : snapshotLabel(v);
    }
    previewHistory(v, status, g) {
      this.historyPreview?.remove();
      this.historyPreview = null;
      this.previewAnn = v ? { v, status } : null;
      if (v) this.positionHistoryPreview(g);
    }
    revealHistorySpot({ x, y, w, h: h2, clip }) {
      if (clip?.blocked) return;
      const behavior = prefersReducedMotion() ? "instant" : "smooth";
      if (clip) {
        for (const { el, left, top } of clip.steps) el.scrollBy({ left, top, behavior });
        x = clip.x;
        y = clip.y;
      }
      const obstacles = [this.list, this.toolbar].map((el) => el.getBoundingClientRect());
      if (this.historyInView({ x, y, w, h: h2 }) && !obstacles.some((r) => Math.max(0, x) >= r.left && Math.min(innerWidth, x + w) <= r.right && Math.max(0, y) >= r.top && Math.min(innerHeight, y + h2) <= r.bottom)) return;
      const doc = document.scrollingElement;
      const distances = (centre, span, start, end, scroll, extent) => [centre, span / 2, ...obstacles.flatMap((r) => [r[start] / 2, (span + r[end]) / 2])].map((pos) => clamp(centre - pos, -scroll, extent - span - scroll));
      const xs = distances(x + w / 2, innerWidth, "left", "right", scrollX, doc.scrollWidth);
      const ys = distances(y + h2 / 2, innerHeight, "top", "bottom", scrollY, doc.scrollHeight);
      const halfW = Math.max(8, w / 2), halfH = Math.max(8, h2 / 2);
      let best = 0, move;
      for (const left of xs) for (const top of ys) {
        const cx = x + w / 2 - left, cy = y + h2 / 2 - top;
        const l = Math.max(0, cx - halfW), r = Math.min(innerWidth, cx + halfW);
        const t = Math.max(0, cy - halfH), b = Math.min(innerHeight, cy + halfH);
        if (r <= l || b <= t) continue;
        let visible = (r - l) * (b - t);
        for (const box2 of obstacles) visible -= Math.max(0, Math.min(r, box2.right) - Math.max(l, box2.left)) * Math.max(0, Math.min(b, box2.bottom) - Math.max(t, box2.top));
        if (visible > best) {
          best = visible;
          move = { left, top, behavior };
        }
      }
      if (move && (move.left || move.top)) scrollBy(move);
    }
    positionHistoryPreview(g = this.historyGeometry(this.previewAnn.v.ann)) {
      const { v, status } = this.previewAnn;
      const a = v.ann;
      if (status) {
        const message = this.historyStatus(a, g);
        if (status.textContent !== message) status.textContent = message;
      }
      if (!g || g.clip) {
        this.historyPreview?.remove();
        this.historyPreview = null;
        return;
      }
      if (!this.historyPreview) {
        this.historyPreview = h(
          "div",
          { class: "history-preview", "aria-hidden": "true", "data-kind": a.kind },
          h("span", { class: "num" }, this.historyIdentity(v))
        );
        this.root.insertBefore(this.historyPreview, this.list);
      }
      const label = this.historyPreview.firstChild;
      const r = a.kind === "point" ? 8 : 0;
      const x = g.x - r, y = g.y - r;
      Object.assign(this.historyPreview.style, {
        left: x + "px",
        top: y + "px",
        width: (2 * r || g.w) + "px",
        height: (2 * r || g.h) + "px"
      });
      label.hidden = !this.historyInView(g);
      if (label.hidden) return;
      const width = label.offsetWidth, height = label.offsetHeight;
      const panel = this.list.getBoundingClientRect();
      const right = g.x + r + width + 6;
      const left = right > innerWidth || right > panel.left && g.x < panel.left && g.y >= panel.top && g.y <= panel.bottom;
      const lx = left ? x - width - 2 : x + 2 * r;
      const ly = y < height + 10 ? y + 2 * r + 5 : y - height - 5;
      Object.assign(label.style, {
        left: clamp(lx, 4, innerWidth - width - 4) - x + "px",
        top: clamp(ly, 4, innerHeight - height - 4) - y + "px"
      });
    }
    historyContent(a, row = false) {
      const note = a.note.trim();
      const muted = !note && !a.edit?.segment;
      return h(
        row ? "span" : "div",
        { class: (row ? "n" : "history-content") + (muted ? " muted" : "") },
        row && note ? note : snapshotText(a)
      );
    }
    historyRow(group) {
      const v = group.versions[0];
      const a = v.ann;
      const clear = () => {
        if (this.previewAnn?.v === v) this.previewHistory();
      };
      return h(
        "button",
        {
          class: "history-note",
          type: "button",
          "data-history-key": group.key,
          // A stationary pointer over a newly rendered list (e.g. Back) isn't a new preview request.
          onpointermove: (e) => {
            if (e.pointerType !== "touch" && this.previewAnn?.v !== v && matchMedia("(hover: hover) and (pointer: fine)").matches)
              this.previewHistory(v);
          },
          onpointerleave: clear,
          onblur: clear,
          onfocus: (e) => {
            if (e.target.matches(":focus-visible") || matchMedia("(pointer: fine)").matches) this.previewHistory(v);
          },
          onclick: () => {
            this.historySelection = { key: group.key, version: v, scroll: this.lBody.scrollTop };
            this.renderHistory("open");
          }
        },
        this.historyContent(a, true),
        h(
          "span",
          { class: "when" },
          h("b", null, this.historyIdentity(v)),
          v.at ? " \xB7 " + fmtTime(v.at) : "",
          a.attachments.length ? " \xB7 " + plural(a.attachments.length, "file") : ""
        ),
        icon("chevron")
      );
    }
    keepHistoryFocusVisible(control) {
      const panel = this.lBody.getBoundingClientRect();
      const r = control.getBoundingClientRect();
      const scale = panel.height / this.lBody.offsetHeight;
      const top = (r.top - panel.top) / scale - 4;
      const bottom = (r.bottom - panel.bottom) / scale + 4;
      if (top < 0) this.lBody.scrollTop += top;
      else if (bottom > 0) this.lBody.scrollTop += bottom;
    }
    renderHistoryDetail(group, index, v, reveal) {
      const selection = this.historySelection;
      const a = v.ann;
      const focused = this.shadow.activeElement;
      const action = (label, onclick, attrs) => h("button", { type: "button", class: "btn", onclick, ...attrs }, label);
      const back = action(icon("chevron"), () => {
        this.historySelection = null;
        this.renderHistory();
        this.lBody.scrollTop = selection.scroll;
        this.lBody.querySelectorAll(".history-note")[index]?.focus({ preventScroll: true });
        this.previewHistory();
      }, { class: "ib", "aria-label": "Back", title: "Back" });
      const existing = this.batch.annotations.find((n) => n.id === restoreId(v));
      let geometry = this.historyGeometry(a);
      if (reveal && !existing && geometry) {
        this.revealHistorySpot(geometry);
        geometry = this.historyGeometry(a);
      }
      const message = this.historyStatus(a, geometry);
      const status = h("div", { class: "history-status", role: "status", "aria-live": "polite" }, reveal ? null : message);
      const go = !this.isHere(a) && sameOriginPath(a.route, location.origin) ? action(h("span", null, "Go to " + a.route), () => this.goToNote({ route: a.route }), { title: a.route }) : null;
      let primary;
      if (existing) primary = action("Focus note", () => this.focusHistoryNote(existing), { class: "btn primary" });
      else if (canRestore(a)) primary = action("Restore as #" + this.restoreNumber(v), () => this.restoreHistory(v), { class: "btn primary" });
      const labels = group.versions.map(snapshotLabel);
      const repeated = new Set(labels).size < labels.length;
      const versions = group.versions.map((version, i) => {
        const label = labels[i] + (repeated ? " \xB7 v" + (labels.length - i) : "");
        return action(label, () => {
          selection.version = version;
          this.renderHistory("version");
        }, {
          "data-version": version.batchId + ":" + version.index,
          "aria-pressed": String(version === v),
          title: version.at ? fmtTime(version.at) : null
        });
      });
      const detail = h(
        "div",
        { class: "history-detail" },
        h("div", { class: "history-heading" }, back, h("h3", null, this.historyIdentity(v, true))),
        this.historyContent(a),
        a.attachments.length ? h(
          "ul",
          { class: "history-files", "aria-label": "Attachments" },
          a.attachments.map((file) => h("li", null, icon("clip"), file.name || file.id || "Attachment"))
        ) : null,
        h(
          "div",
          { class: "history-dates" },
          a.created ? h("div", null, "Created ", fmtTime(a.created)) : null,
          v.at ? h("div", null, v.resolved ? "Resolved " : "Archived ", fmtTime(v.at)) : null
        ),
        status,
        versions.length > 1 ? h(
          "div",
          { class: "history-actions", role: "group", "aria-label": "Versions" },
          h("b", null, "Versions"),
          versions
        ) : null,
        h(
          "div",
          { class: "history-actions" },
          go,
          existing ? h("small", null, "Open as #" + existing.number) : null,
          primary || h("small", null, "This snapshot is incomplete and can\u2019t be restored.")
        )
      );
      let focus;
      if (reveal === "open") focus = back;
      else if (reveal === "version") focus = versions[group.versions.indexOf(v)];
      else if (this.lBody.contains(focused)) {
        if (focused.matches(".primary")) focus = primary || back;
        else if (focused.dataset.version && versions.length > 1) focus = versions.find((b) => b.dataset.version === focused.dataset.version) || back;
        else focus = focused.matches(".btn") && go ? go : back;
      }
      this.lBody.replaceChildren(detail);
      if (reveal === "open") this.lBody.scrollTop = 0;
      focus?.focus({ preventScroll: true });
      if (reveal && message) status.textContent = message;
      if (reveal === "version") this.keepHistoryFocusVisible(focus);
      if (!existing && this.isHere(a)) this.previewHistory(v, status, geometry);
    }
    focusHistoryNote(a) {
      if (a.detached || !this.isHere(a) && !sameOriginPath(a.route, location.origin)) return this.openPopDetached(a);
      this.goToNote(a);
    }
    restoreNumber(v, b = this.creationDraft()) {
      const original = this.history.find((h2) => h2.id === roundId(b))?.annotations.find((a) => a.id === restoreId(v));
      return original?.number ?? b.nextNumber;
    }
    async restoreHistory(v) {
      if (this.archiving || !canRestore(v.ann)) return;
      const existing = this.batch.annotations.find((a2) => a2.id === restoreId(v));
      if (existing) return this.showToast({
        msg: "Open as #" + existing.number,
        action: { label: "Focus note", fn: () => this.focusHistoryNote(existing) }
      });
      const b = this.creationDraft();
      const a = restoredNote(v, Date.now());
      if (ON_ELEMENT(a) && a.targets.length > 1) {
        const i = a.targets.indexOf(this.historyGeometry(a)?.target);
        if (i > 0) a.targets.unshift(...a.targets.splice(i, 1));
      }
      if (a.anchor && !ON_ELEMENT(a) && this.isHere(a) && !this.anchorOf(a)) {
        a.detached = true;
        a.fp = { sel: a.anchor.selector, missing: true };
      } else if (needsElementDescription(a)) {
        const sel = a.targets[0].selector;
        const el = this.isHere(a) && resolve(sel);
        if (el) this.restoreElementTarget(a, el);
        else {
          if (this.isHere(a)) a.detached = true;
          a.fp = { sel, missing: true };
        }
      } else a.fp = this.fingerprint(a);
      a.number = this.restoreNumber(v, b);
      const annotations = [...b.annotations, a].sort((a2, b2) => a2.number - b2.number);
      const next = { ...b, annotations, nextNumber: Math.max(b.nextNumber, a.number + 1) };
      const change = { id: roundId(b), sourceId: v.batchId };
      if (!await this.commit(next, change, "Could not restore note")) return;
      this.batch = next;
      const entry = this.record("Restore note " + a.number, [{ id: a.id, index: annotations.indexOf(a), state: null }]);
      entry.change = change;
      if (a.kind === "text" && this.isHere(a)) this.syncEdit(a);
      this.persist(false);
      this.layout();
      this.showToast({ msg: "Restored as #" + a.number, detail: v.earlier ? "Was #" + v.number : "Was " + snapshotLabel(v), undo: () => this.undoEntry(entry) });
    }
    renderHistory(reveal) {
      const focusKey = this.shadow.activeElement?.dataset.historyKey;
      const hadPreview = !!this.previewAnn;
      this.previewHistory();
      if (!this.history.length) {
        this.historySelection = null;
        this.lBody.replaceChildren(h("div", { class: "empty" }, h("b", null, "No notes in History yet"), "Resolved notes appear here."));
        return;
      }
      const groups = historyNotes(this.history, this.batch.round);
      const selected = this.historySelection;
      const index = selected ? groups.findIndex((g) => g.key === selected.key) : -1;
      const version = groups[index]?.versions.find((v) => v.batchId === selected.version.batchId && v.index === selected.version.index);
      if (version) return this.renderHistoryDetail(groups[index], index, version, reveal);
      this.historySelection = null;
      this.lBody.replaceChildren(...groups.map((group) => this.historyRow(group)));
      if (focusKey) {
        const i = groups.findIndex((g) => g.key === focusKey);
        const row = this.lBody.children[i];
        if (!row) return this.tabHist.focus({ preventScroll: true });
        row.focus({ preventScroll: true });
        this.keepHistoryFocusVisible(row);
        if (!hadPreview) this.previewHistory();
        else if (!this.previewAnn) this.previewHistory(groups[i].versions[0]);
      }
    }
    focusAnn(ann) {
      this.togglePanel(null);
      const g = this.geom(ann);
      const pageY = ann.kind === "point" ? ann.point.y : ann.kind === "area" ? ann.area.y : null;
      const el = ON_ELEMENT(ann) ? this.elementsOf(ann)[0] : null;
      const smooth = !prefersReducedMotion();
      if (el) el.scrollIntoView({ block: "center", behavior: smooth ? "smooth" : "auto" });
      else if (pageY != null && (!g || g.y < 0 || g.y > innerHeight)) scrollTo({ top: pageY - innerHeight / 3, behavior: smooth ? "smooth" : "auto" });
      this.after(() => {
        if (this.batch.annotations.includes(ann) && this.isHere(ann)) this.openPop(ann);
      }, smooth ? 300 : 0);
    }
    async checkCompanion() {
      if (!this.companionUrl) return this.companion = { ok: false, disabled: true, at: Date.now() };
      if (this.companion && Date.now() - this.companion.at < 5e3) return this.companion;
      let info = { ok: false, at: Date.now() };
      const lifetime = this.lifetime.signal;
      if (lifetime.aborted) return info;
      const ac = new AbortController();
      const abort = () => ac.abort();
      lifetime.addEventListener("abort", abort, { once: true });
      const t = this.after(abort, 1500);
      try {
        const r = await fetch(`${this.companionUrl}/api/health`, { signal: ac.signal });
        info = { ...await r.json(), ok: r.ok, at: Date.now() };
      } catch {
      } finally {
        this.clearAfter(t);
        lifetime.removeEventListener("abort", abort);
      }
      return this.companion = info;
    }
    defaultTarget() {
      return this.targets.get(!this.guest && this.ui.target === chatResolve.id ? "chat" : this.ui.target);
    }
    defaultChoice() {
      return this.ui.target === chatResolve.id ? chatResolve : this.defaultTarget() || this.targets.get("chat");
    }
    focusChoice() {
      const selected = this.menuList.querySelector('[aria-checked="true"]:enabled');
      (selected || this.menuList.querySelector(".mi:enabled"))?.focus({ preventScroll: true });
    }
    renderMenu(checked) {
      const comp = this.companion;
      const targets = this.targets.list().filter(inMenu);
      if (!checked && targets.some((t) => t.requires)) {
        this.checkCompanion().then(() => !this.destroyed && this.panel === "menu" && this.renderMenu(true));
      }
      const choice = (t) => {
        let note = t.description;
        let disabled = !!t.requires;
        if (checked && t.requires) {
          if (comp?.disabled) note = "Needs the local companion \xB7 not on this page";
          else if (!comp?.ok) note = "Companion offline \xB7 npm run serve";
          else if (t.requires === "companion-mac" && comp.platform !== "darwin") note = "macOS companion only";
          else disabled = false;
        }
        const sel = t.id === this.ui.target;
        const b = h(
          "button",
          { class: "mi", type: "button", role: "menuitemradio", "aria-label": t.label, "aria-checked": String(sel), disabled, "data-target": t.id, title: note },
          icon(t.icon),
          h("span", { class: "tx" }, h("span", { class: "t" }, t.label), h("span", { class: "d" }, note)),
          h("span", { class: "ck" }, sel ? icon("check") : null)
        );
        if (t === chatResolve) b.dataset.action = "copy-resolve";
        b.addEventListener("click", () => {
          if (b.disabled) return;
          this.ui.target = t.id;
          this.store.saveUI(this.ui);
          this.renderGo();
          this.togglePanel(null);
        });
        return b;
      };
      const items = targets.map(choice);
      if (!this.guest) items.push(h("div", { class: "menu-sep", role: "separator" }), choice(chatResolve));
      const focused = this.shadow.activeElement;
      const fallback = focused === this.menuList.querySelector(".mi:enabled") && this.menuList.querySelector('[aria-checked="true"]:disabled');
      this.menuList.replaceChildren(...items);
      if (fallback) this.focusChoice();
      else if (focused?.dataset?.target) items.find((b) => b.dataset.target === focused.dataset.target)?.focus({ preventScroll: true });
    }
    // '⋯ More' (compact toolbar): the secondary toolbar actions as menu items, plus the theme row.
    renderOverflow() {
      const n = this.batch.annotations.length;
      const hidden = !!this.ui.marksHidden;
      const item = (attrs, ic, t, d, ck) => h("button", { class: "mi", type: "button", role: "menuitem", ...attrs }, icon(ic), h("span", { class: "tx" }, h("span", { class: "t" }, t), h("span", { class: "d" }, d)), h("span", { class: "ck" }, ck ? icon("check") : null));
      const go = this.defaultChoice();
      const items = [
        [item({ "data-more": "eye", role: "menuitemcheckbox", "aria-checked": String(hidden) }, hidden ? "eyeOff" : "eye", hidden ? "Show annotations" : "Hide annotations", hidden ? "Pins and areas are hidden \xB7 H" : "Pins and areas stay on the page \xB7 H", hidden), () => (this.setMarksHidden(!hidden), this.togglePanel(null))],
        [item({ "data-more": "history" }, "history", "Batch and History", `${n} open \xB7 Batch (L)`), () => this.toggleNotes()]
      ];
      const target = this.guest ? [item({ "data-more": "share" }, "file", "Share feedback", "Preview before downloading or sending"), () => this.primaryAction()] : [item({ "data-more": "targets" }, "chevron", "Copy or export", `Now: ${go.label} \xB7 ${modEnter}`), () => this.togglePanel("menu")];
      for (const [b, fn] of [...items, target]) b.addEventListener("click", fn);
      this.omenuList.replaceChildren(...items.map(([b]) => b), h("div", { class: "menu-sep", role: "separator" }), target[0]);
    }
    renderGo() {
      if (this.guest) {
        this.goLabel.textContent = "Share feedback";
        this.go.setAttribute("aria-label", "Share feedback");
        this.go.setAttribute("aria-haspopup", "dialog");
        this.go.dataset.tip = "Share feedback";
        this.goIcon.firstChild.replaceWith(icon("file"));
        this.placeToolbar();
        return;
      }
      const t = this.defaultChoice();
      this.goLabel.textContent = t.label;
      this.go.setAttribute("aria-label", `${t.label} (${modEnter})`);
      this.go.dataset.tip = t.description;
      this.goIcon.firstChild.replaceWith(icon(t.icon));
      this.placeToolbar();
    }
    // ================================================================ Notes from older builds
    // Notes saved by an older version lack newer fields (HTML snippet, occurrences, overlaps, insertion
    // context). On Copy, fill them from the live DOM when the target is still
    // there (text edits: only while the page shows the 'before' or the live edited text); otherwise
    // the note is marked legacy and the copy says its details are unavailable.
    backfill(anns) {
      let dirty = false;
      for (const a of anns) {
        if (a.v >= NOTE_VERSION && !a.legacy) continue;
        let ok = false;
        try {
          ok = this.backfillOne(a);
        } catch (e) {
          console.warn("[hitmark] backfill failed", e);
        }
        a.v = NOTE_VERSION;
        if (ok) delete a.legacy;
        else a.legacy = true;
        dirty = true;
      }
      if (dirty) this.persist();
    }
    backfillOne(a) {
      if (a.kind === "text") {
        const e = a.edit;
        if (!e) return false;
        const loc = this.locateEdit(a);
        if (!loc || !loc.el) return false;
        const shows = (v) => v === e.nodeBefore || v === e.nodeAfter || norm(v) === norm(e.nodeBefore) || norm(v) === norm(e.nodeAfter);
        if (!shows(loc.value)) return false;
        if (!e.html) {
          e.html = e.attr ? snippet(loc.el) : snippet(loc.el, { textFor: (n) => n === loc.node ? e.nodeBefore : n.data });
          const p = loc.el.parentElement;
          e.parent = p ? { tag: p.localName, selector: robustSelector(p) } : null;
        }
        if (!e.attr && !e.occurrences && loc.node) e.occurrences = this.occurrencesOf(a, loc.node);
        return true;
      }
      if (a.kind === "point") {
        const el = this.anchorOf(a);
        if (!el || !a.anchor) return false;
        const r = el.getBoundingClientRect();
        this.pointDetails(a, el, r.left + a.anchor.dx, r.top + a.anchor.dy);
        return true;
      }
      if (a.kind === "area") {
        const el = a.anchor ? this.anchorOf(a) : null;
        if (a.anchor && !el) return false;
        const g = this.geom(a);
        if (!g) return false;
        this.areaDetails(a, el, { left: g.x, top: g.y, w: g.w, h: g.h });
        return true;
      }
      return this.elementsOf(a).length > 0;
    }
    // ================================================================ Targets
    makeContext(batch) {
      const names = assignNames(batch);
      const atts = allAtts(batch);
      let filesP = null;
      const ctx = {
        batch,
        names,
        signal: this.lifetime.signal,
        slug: slugFor(batch),
        stamp: stamp(),
        markdown: (o) => toMarkdown(batch, o),
        html: (o) => toHTML(batch, o),
        json: (o) => toJSON(batch, o),
        files: () => filesP ||= Promise.all(atts.map(async (att) => ({ name: names.get(att.id), type: att.type, att, blob: await this.store.getBlob(att.id) }))).then((fs) => fs.filter((f) => f.blob)),
        getBlob: (att) => this.store.getBlob(att.id),
        clipboard: { write: (map) => this.clipboardWrite(map) },
        companion: { url: this.companionUrl, check: () => this.checkCompanion(), save: (o) => this.companionSave(batch, ctx, o) },
        download: (blob, name) => {
          if (!this.destroyed) download(blob, name);
        }
      };
      return ctx;
    }
    // Must be called synchronously inside the user gesture; values may be promises.
    clipboardWrite(map) {
      const entries = Object.entries(map).map(([type, v]) => [type, Promise.resolve(v).then((x) => x instanceof Blob ? x : new Blob([String(x)], { type }))]);
      const text = entries.find(([t]) => t === "text/plain");
      const fallback = async (err) => {
        if (!text) throw err;
        const s = await (await text[1]).text();
        if (navigator.clipboard?.writeText) {
          try {
            await navigator.clipboard.writeText(s);
            return;
          } catch {
          }
        }
        if (!execCopy(s, this.shadow)) throw err || new Error("Clipboard unavailable");
      };
      if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") return fallback(new Error("Clipboard API unavailable"));
      try {
        const write = navigator.clipboard.write([new ClipboardItem(Object.fromEntries(entries))]);
        return write.catch(async (e) => {
          for (const [, p] of entries) await p;
          if (map["image/png"]) throw e;
          return fallback(e);
        });
      } catch (e) {
        return fallback(e);
      }
    }
    async companionSave(batch, ctx, { pasteboard = false } = {}) {
      if (!this.companionUrl) throw new Error("This target needs the local companion, which is not available on this page. Use Copy or Export.");
      const files = await ctx.files();
      const fd = new FormData();
      fd.append("batch", JSON.stringify(batch, (k, v) => k.startsWith("_") ? void 0 : v));
      if (pasteboard) fd.append("pasteboard", "1");
      for (const f of files) fd.append("file", f.blob, f.name);
      let res;
      try {
        res = await fetch(`${this.companionUrl}/api/save`, { method: "POST", body: fd, signal: this.lifetime.signal });
      } catch {
        throw new Error(`Companion not running at ${this.companionUrl}. Start it with: npm run serve`);
      }
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.ok) throw new Error(j.error || `Companion error (HTTP ${res.status})`);
      return j;
    }
    primaryAction(input = "keyboard") {
      if (!this.guest) {
        if (this.ui.target === chatResolve.id) {
          return this.runTarget(this.defaultTarget(), this.batch, { resolve: true, input });
        }
        return this.runTarget(this.defaultTarget());
      }
      if (!this.loaded || this.destroyed) return;
      this.closeActive(true, true);
      this.togglePanel(null);
      this.setMode(null);
      this.guest.share(this.batch);
    }
    async runTarget(target, batch = this.batch, opts = {}) {
      if (this.guest || !target || this.busy || !this.loaded || this.destroyed || this.archiving) return;
      if (target.requires && !this.companionUrl) {
        this.showToast({ msg: `${target.label} is unavailable here`, detail: "It needs the local companion. Use Copy or Export.", error: true });
        return;
      }
      if (batch !== this.batch) return;
      const round = batch.round;
      if (this.active) this.closeActive(true, true);
      batch.page = pageMeta();
      const open = batch.annotations.slice();
      const blank = target.finishes && !opts.allowBlank ? open.filter((a) => a.kind !== "text" && !(a.note || "").trim() && !(a.attachments || []).length) : [];
      if (blank.length) {
        const n = blank.length;
        this.showToast({
          msg: `${plural(n, "note")} ${n === 1 ? "has" : "have"} no description`,
          detail: n === 1 ? `Note ${blank[0].number}` : `Notes ${blank.map((a) => a.number).join(", ")}`,
          actions: [
            { label: "Add", fn: () => this.focusAnn(blank[0]) },
            { label: "Copy anyway", fn: () => this.runTarget(target, batch, { ...opts, allowBlank: true }) }
          ]
        });
        return;
      }
      this.backfill(open);
      const payload = { ...batch, scope: "all", annotations: open.map((a) => ({ ...a, route: a.route || this.route })) };
      if (opts.resolve && !payload.annotations.length) return this.showToast({ msg: "No notes to copy." });
      if (target.finishes && !payload.annotations.length && !opts.force) {
        this.showToast({ msg: "No notes to copy.", action: { label: "Copy anyway", fn: () => this.runTarget(target, batch, { ...opts, force: true }) } });
        return;
      }
      const signatures = opts.resolve && new Map(open.map((a) => [a.id, copySignature(a)]));
      if (signatures) payload.annotations = payload.annotations.map(cloneAnn);
      this.busy = true;
      this.send.setAttribute("data-busy", "");
      let res;
      try {
        res = await target.run(this.makeContext(payload));
        if (res?.ok === false) throw new Error(res.detail || res.message || "The target reported a failure.");
      } catch (e) {
        if (!this.destroyed) this.showToast({ msg: `${target.label} failed`, detail: e?.message || String(e), error: true });
        return;
      } finally {
        this.busy = false;
        this.send.removeAttribute("data-busy");
        this.retryRefresh();
      }
      if (this.destroyed) return;
      const entry = { target: target.id, label: target.label, at: Date.now(), detail: res?.detail || "", scope: payload.scope, n: payload.annotations.length };
      let msg = res?.message || "Done";
      if (target.finishes) {
        if (!res?.message) msg = `Copied ${plural(entry.n, "note")}`;
        if (this.batch.round !== round || this.archiving) {
          this.showToast({ msg, ok: true });
          return res;
        }
        batch = this.batch;
        batch.copies = [...batch.copies || [], entry];
        batch.copiedAt = entry.at;
        const sent = signatures ? batch.annotations.filter((a) => signatures.get(a.id) === copySignature(a)) : open;
        for (const a of sent) {
          a.copiedAt = entry.at;
          a.fp = this.fingerprint(a);
          delete a.changed;
          delete a.fixed;
        }
        delete batch.fixDismissed;
        this.persist();
        if (signatures) {
          this.lastResult = { target: target.id, ...res };
          const count = await this.resolveCopied(signatures);
          if (!sent.length) {
            await this.flush();
            const kept = batch.annotations.length;
            this.showToast({ msg, detail: `${plural(kept, "note")} changed while copying and ${kept === 1 ? "was" : "were"} kept open` });
          } else if (count && opts.input === "keyboard") this.toast.querySelector(".btn").focus({ preventScroll: true });
          return res;
        }
        await this.flush();
        this.schedule();
        if (this.panel === "list") this.renderList();
      }
      if (this.destroyed) return;
      this.goIcon.setAttribute("data-done", "");
      this.clearAfter(this.goT);
      this.goT = this.after(() => this.goIcon.removeAttribute("data-done"), 1600);
      this.lastResult = { target: target.id, ...res };
      this.showToast({ msg, detail: res?.detail, ok: true });
      return res;
    }
    // ================================================================ Layout loop
    schedule() {
      if (!this.raf) this.raf = this.frame(() => (this.raf = 0, this.layout()));
    }
    layout() {
      if (this.previewAnn) this.positionHistoryPreview();
      this.drawHighlight();
      this.drawEdits();
      this.drawOutlines();
      this.drawPins();
      if (this.active) this.placePop();
    }
    setChip(label, dims, left, top, bottom) {
      this.chip.firstChild.textContent = label;
      this.chip.lastChild.textContent = dims;
      this.chip.setAttribute("data-on", "");
      const cw = this.chip.offsetWidth;
      const y = top - 28 >= 4 ? top - 28 : Math.min(bottom + 6, innerHeight - 28);
      this.chip.style.transform = `translate(${clamp(left, 4, innerWidth - cw - 4)}px, ${Math.max(4, y)}px)`;
    }
    drawHighlight() {
      if (this.drag?.area) return;
      const el = this.mode && !this.drag && !this.editing ? this.hoverEl : null;
      this.ehl.removeAttribute("data-on");
      if (!el || !el.isConnected || this.active) {
        this.chip.removeAttribute("data-on");
        return;
      }
      const r = el.getBoundingClientRect();
      if (this.mode === "text") {
        const t = this.editTarget(el);
        if (!t) return this.chip.removeAttribute("data-on");
        const tr = t.getBoundingClientRect();
        place(this.ehl, { x: tr.left - 3, y: tr.top - 2, w: tr.width + 6, h: tr.height + 4 });
        this.ehl.setAttribute("data-on", "");
        this.setChip(shortLabel(t), fieldAttr(t) === "placeholder" ? "Click to edit placeholder" : "Click to edit", tr.left - 3, tr.top - 2, tr.bottom + 2);
        return;
      }
      if (this.mode === "point") {
        const p = this.pointer || { x: r.left, y: r.top };
        this.setChip(shortLabel(el), `${Math.round(p.x + scrollX)}, ${Math.round(p.y + scrollY)}`, p.x + 14, p.y + 18, p.y + 18);
        this.chip.style.transform = `translate(${clamp(p.x + 14, 4, innerWidth - this.chip.offsetWidth - 4)}px, ${clamp(p.y + 18, 4, innerHeight - 28)}px)`;
        return;
      }
    }
    drawOutlines() {
      const want = /* @__PURE__ */ new Map();
      for (const a of this.batch.annotations.concat(this.active?.ann.draft ? [this.active.ann] : [])) {
        if (a.detached || a.kind !== "area" || this.settling || !this.isHere(a)) continue;
        const g = this.geom(a);
        if (g && this.moving?.ann === a) Object.assign(g, { x: this.moving.x, y: this.moving.y });
        if (g) want.set(a.id, [a, g]);
      }
      for (const m of [...this.marks.children]) if (!want.has(m.dataset.id)) m.remove();
      for (const [id, [a, g]] of want) {
        let m = this.marks.querySelector(`[data-id="${id}"]`);
        if (!m) {
          m = h("div", { class: "outline", "data-mark": "", "data-id": id });
          this.bindMark(m);
          this.marks.append(m);
        }
        place(m, g, this.active?.ann === a || id === this.selectedArea);
        m.toggleAttribute("data-hover", !a.draft && (this.hoverArea === id || this.hoverPin?.id === id || this.focusPin === id));
      }
      const selected = want.get(this.selectedArea);
      this.areaHandles.hidden = !selected;
      if (selected) place(this.areaHandles, selected[1]);
      else {
        this.selectedArea = null;
        if (this.drag?.ann) this.cancelDrag();
      }
      const els = [];
      if (this.active && this.active.ann.kind === "element") els.push(...this.elementsOf(this.active.ann));
      if (this.moving) {
        const { ann, x, y } = this.moving;
        const el = this.elementAt(x, y);
        if (el) els.push(ann.area && this.areaContainer({ left: x, top: y, w: ann.area.w, h: ann.area.h }) || el);
      }
      if (!this.moving && this.hoverPin && this.hoverPin.kind !== "area") els.push(...this.elementsOf(this.hoverPin));
      const uniq = [...new Set(els)].filter((e) => e.isConnected);
      sync(this.outlines, uniq.length, () => h("div", { class: "outline" }));
      uniq.forEach((el, i) => {
        const r = el.getBoundingClientRect();
        const o = this.outlines.children[i];
        place(o, { x: r.left, y: r.top, w: r.width, h: r.height });
      });
    }
    scrollToPin(button) {
      if (!button.nearest) return;
      const { pin, ann } = button.nearest;
      const g = this.geom(ann);
      if (!g) return;
      const behavior = prefersReducedMotion() ? "instant" : "smooth";
      const el = ON_ELEMENT(ann) && this.elementsOf(ann)[0];
      if (el) el.scrollIntoView({ block: "center", behavior });
      else scrollBy({ top: g.y + Math.min(g.h, innerHeight / 2) / 2 - innerHeight / 2, behavior });
      this.edgeTarget = pin;
      this.clearAfter(this.edgeTimer);
      this.edgeTimer = this.after(() => this.edgeTarget = null, 2500);
      this.schedule();
    }
    nearestGrip(x, y) {
      let best = null;
      let distance = Infinity;
      for (const grip of this.pins.getRootNode().elementsFromPoint(x, y)) {
        if (!grip.matches(".grip")) continue;
        const box2 = this.pinBoxes.get(grip.dataset.id);
        if (!box2) continue;
        const d = Math.hypot(box2.ax - x, box2.ay - y);
        if (d >= distance) continue;
        const ann = this.batch.annotations.find((a) => a.id === grip.dataset.id);
        if (!this.movable(ann) || ann.kind !== "point") continue;
        best = { pin: grip.previousElementSibling, handle: grip, ann, box: box2 };
        distance = d;
      }
      return best;
    }
    drawPins() {
      const anns = this.batch.annotations.slice();
      if (this.active?.ann.draft) anns.push(this.active.ann);
      const counts = [0, 0];
      const nearest = [null, null];
      const want = new Map(anns.filter((a) => !a.detached && !this.settling && this.isHere(a)).map((a) => [a.id, a]));
      for (const pin of [...this.pins.children]) {
        if (want.has(pin.dataset.id)) continue;
        if (this.tipHandle === pin) this.hideTip();
        if (this.pinMotion?.pin === pin) this.cancelMove();
        pin.remove();
      }
      const todo = [];
      for (const [id, ann] of want) {
        let pin = this.pins.querySelector(`.pin[data-id="${id}"]`);
        if (!pin) {
          pin = h("button", { class: "pin", type: "button", "data-id": id, "data-kind": ann.kind }, h("span"), h("i", { class: "pin-badge", "aria-hidden": "true" }), h("i", { class: "cd", "aria-hidden": "true" }));
          pin.addEventListener("keydown", (e) => {
            if (e.code !== "KeyR" || this.moving || this.drag?.ann || e.metaKey || e.ctrlKey || e.altKey) return;
            e.preventDefault();
            e.stopPropagation();
            this.resolveAnn(this.batch.annotations.find((x) => x.id === id));
          });
          const down = (e) => {
            e.stopPropagation();
            this.hideTip();
            if (e.button !== 0 || this.pinDown || this.drag) return;
            this.draggedPin = null;
            if (this.ui.collapsed || this.ui.marksHidden || this.peek || this.ui.hidden) return;
            let target2;
            if (e.currentTarget !== pin) {
              target2 = this.nearestGrip(e.clientX, e.clientY);
              if (!target2) return;
              target2.handle.setPointerCapture(e.pointerId);
            } else {
              const ann3 = this.batch.annotations.find((a) => a.id === id);
              const box3 = this.pinBoxes.get(id);
              if (!this.movable(ann3) || !box3) return;
              target2 = { pin, handle: pin, ann: ann3, box: box3 };
            }
            const { ann: ann2, box: box2 } = target2;
            const origin = ann2.kind === "area" ? this.geom(ann2) : { x: box2.ax, y: box2.ay };
            this.pinDown = { ...target2, pointerId: e.pointerId, x: e.clientX, y: e.clientY, origin };
          };
          const click = (e) => {
            if (this.moving || this.drag?.ann || this.draggedPin === pin && e.detail) return;
            const a = this.batch.annotations.find((x) => x.id === id);
            if (a) this.active?.ann === a ? this.closeActive(true) : this.openPop(a);
          };
          pin.addEventListener("pointerdown", down);
          pin.addEventListener("click", click);
          this.pins.append(pin);
          const handle = ann.kind === "point" ? h("span", { class: "grip", "data-id": id, "aria-hidden": "true" }) : pin;
          if (handle !== pin) {
            handle.addEventListener("pointerdown", down);
            handle.addEventListener("click", (e) => {
              e.preventDefault();
              e.stopPropagation();
            });
            this.pins.append(handle);
          }
          handle.addEventListener("pointerenter", (e) => {
            if (e.buttons || this.ui.moves >= MOVE_HINT_LIMIT || !pin.hasAttribute("data-movable") || this.pinDown || this.pinMotion || this.drag || this.endDrag) return;
            if (!this.ui.collapsed && !this.ui.hidden && !this.ui.marksHidden && !this.peek) this.showTip(handle, true, pin);
          });
          handle.addEventListener("pointerleave", () => {
            if (this.tipHandle === handle) this.hideTip();
          });
          pin.addEventListener("pointerenter", () => (this.hoverPin = this.batch.annotations.find((x) => x.id === id), this.schedule()));
          pin.addEventListener("focus", () => (this.focusPin = id, this.schedule()));
          pin.addEventListener("blur", () => (this.focusPin = null, this.schedule()));
          pin.addEventListener("pointerleave", () => (this.hoverPin = null, this.schedule()));
        }
        const copied = !!ann.copiedAt;
        const state = copied ? "Copied" : "";
        const number = ann.number ?? this.creationDraft().nextNumber;
        pin.firstChild.textContent = String(number);
        pin.toggleAttribute("data-movable", !!this.movable(ann));
        pin.toggleAttribute("data-copied", copied);
        pin.toggleAttribute("data-changed", !!ann.changed);
        pin.toggleAttribute("data-new", isNewSinceCopy(this.batch, ann));
        pin.title = ann.changed ? "Changed, check it" : state;
        pin.setAttribute("aria-label", `Note ${number}${state ? " (" + state.toLowerCase() + ")" : ""}${ann.changed ? " (changed, check it)" : ""}${ann.note ? ": " + ann.note.slice(0, 60) : ""}. Press R to resolve.`);
        if (this.mode === "point" && ann.kind === "area") pin.setAttribute("aria-description", `Arrows move, ${altKey} and arrows resize. Hold Shift for 10 pixels.`);
        else pin.removeAttribute("aria-description");
        pin.toggleAttribute("data-active", this.active?.ann === ann);
        const g = this.geom(ann);
        if (g && !ann.draft && (g.y + g.h < 0 || g.y >= innerHeight)) {
          const dir = g.y < 0 ? 0 : 1;
          const distance = dir ? g.y - innerHeight : -g.y - g.h;
          counts[dir]++;
          if (!nearest[dir] || distance < nearest[dir].distance) nearest[dir] = { pin, ann, distance };
        }
        const visible = this.moving?.pin === pin || g && g.y + g.h > -24 && g.y < innerHeight + 24 && g.x + g.w > -24 && g.x < innerWidth + 24;
        pin.toggleAttribute("data-hidden", !visible || !!this.ui.collapsed);
        if (!visible && this.pinMotion?.pin === pin) this.pinMotion.stop();
        if (visible && g && !this.ui.collapsed) todo.push([pin, ann, g]);
      }
      this.edges.forEach((button, dir) => {
        const n = counts[dir];
        button.nearest = nearest[dir];
        if (button.count === n) return;
        button.count = n;
        button.hidden = !n;
        button.textContent = `${dir ? "\u2193" : "\u2191"} ${n}`;
        button.setAttribute("aria-label", `${plural(n, "note")} ${button.dataset.dir}, scroll to the nearest`);
      });
      this.placePins(todo);
      const target = this.edgeTarget;
      if (target && !this.ui.hidden && !this.ui.marksHidden && !this.peek && todo.some(([pin, , g]) => pin === target && g.y < innerHeight && g.y + g.h >= 0)) {
        this.edgeTarget = null;
        target.focus({ preventScroll: true });
        target.setAttribute("data-highlight", "");
        this.after(() => target.removeAttribute("data-highlight"), 1200);
      }
    }
    // Bodies go next to their anchor (tip dot / box corner), never over the text or controls it marks,
    // and never on another pin. Writes only --x/--y (translate) and the tip offset: no transitions.
    placePins(todo) {
      const vw = innerWidth;
      const vh = innerHeight;
      const coarse = matchMedia("(pointer: coarse)").matches;
      const gap = coarse ? 18 : 14;
      const sizes = todo.map(([pin]) => [pin.offsetWidth || 18, pin.offsetHeight || 18]);
      const selection = this.selectedArea && todo.find(([, ann]) => ann.id === this.selectedArea)?.[2];
      const radius = coarse ? 22 : 12;
      const placed = selection ? AREA_HANDLES.map(([, u, v]) => {
        const x = selection.x + selection.w * u / 100;
        const y = selection.y + selection.h * v / 100;
        return { l: x - radius, t: y - radius, r: x + radius, b: y + radius };
      }) : [];
      this.pinBoxes = /* @__PURE__ */ new Map();
      const cache = this.obsCache ||= /* @__PURE__ */ new Map();
      const live = /* @__PURE__ */ new Set();
      todo.forEach(([pin, ann, g], i) => {
        const [w, hh] = sizes[i];
        const anchor = ann.kind === "point" ? { kind: "point", x: g.x, y: g.y, gap } : { kind: "box", box: { l: g.x, t: g.y, r: g.x + g.w, b: g.y + g.h } };
        const { near, samples } = neighbourhood(anchor, w, hh);
        const complete = near.l >= 0 && near.t >= 0 && near.r <= vw && near.b <= vh;
        const key = [Math.round(g.x + scrollX), Math.round(g.y + scrollY), Math.round(g.w), Math.round(g.h), w, vw, vh, anchor.gap, this.domVersion || 0, complete ? "" : `${scrollX},${scrollY}`].join(",");
        live.add(ann.id);
        let hit = cache.get(ann.id);
        if (!hit || hit.key !== key) {
          const o = measureObstacles(samples, near, (el) => el === this.host || el.localName === "hitmark-overlay");
          const toDoc = (r) => ({ l: r.l + scrollX, t: r.t + scrollY, r: r.r + scrollX, b: r.b + scrollY });
          hit = { key, text: o.text.map(toDoc), inter: o.inter.map(toDoc) };
          cache.set(ann.id, hit);
        }
        const toVp = (r) => ({ l: r.l - scrollX, t: r.t - scrollY, r: r.r - scrollX, b: r.b - scrollY });
        const obs = { text: hit.text.map(toVp), inter: hit.inter.map(toVp) };
        const { q, body, ax, ay } = choose(anchor, w, hh, obs, placed, vw, vh);
        placed.push(body);
        const x = Math.round(body.l);
        const y = Math.round(body.t);
        const cx = q[1] === "r" ? 0 : w;
        const cy = q[0] === "d" ? 0 : hh;
        const box2 = { ...body, x, y, ax, ay, cx, cy };
        this.pinBoxes.set(ann.id, box2);
        if (this.moving?.pin === pin) return;
        if (ann.kind === "point") {
          const grip = pin.nextElementSibling;
          grip.dataset.q = q;
          grip.style.translate = `${ax}px ${ay}px`;
        }
        if (this.pinMotion?.pin === pin) this.pinMotion.place(box2);
        pin.dataset.q = q;
        pin.style.setProperty("--x", `${x}px`);
        pin.style.setProperty("--y", `${y}px`);
        const tx = Math.round((ax - x) * 2) / 2;
        const ty = Math.round((ay - y) * 2) / 2;
        pin.style.setProperty("--tx", `${tx}px`);
        pin.style.setProperty("--ty", `${ty}px`);
        const len = Math.hypot(tx - cx, ty - cy);
        const lead = ann.kind === "point" && len > (anchor.gap ?? GAP) * 1.5 + 2;
        pin.toggleAttribute("data-lead", lead);
        if (lead) {
          pin.style.setProperty("--lx", `${cx}px`);
          pin.style.setProperty("--ly", `${cy}px`);
          pin.style.setProperty("--ll", `${Math.max(0, len - 3).toFixed(1)}px`);
          pin.style.setProperty("--la", `${Math.atan2(ty - cy, tx - cx).toFixed(4)}rad`);
        }
      });
      for (const id of cache.keys()) if (!live.has(id)) cache.delete(id);
    }
    // ================================================================ Toast
    focusNotes() {
      (this.ui.collapsed ? this.dot : this.compact ? this.btn.overflow : this.btn.history).focus({ preventScroll: true });
    }
    showToast({ msg, detail, ok, error, undo, undoLabel, action, actions, onExpire }) {
      this.clearAfter(this.toastT);
      this.hideTip();
      if (this.pendingExpire) this.pendingExpire();
      this.pendingExpire = onExpire || null;
      const kids = [];
      if (ok) kids.push(icon("check"));
      if (error) kids.push(icon("close"));
      kids.push(h("span", { class: "msg" }, msg, detail ? h("small", null, detail) : null));
      const addBtn = (label, ic, fn, keys2) => {
        const b = h("button", { class: "btn", type: "button", title: keys2 ? `${label} (${keys2})` : null }, ic ? icon(ic) : null, label, keys2 ? h("kbd", null, keys2) : null);
        b.addEventListener("click", () => {
          this.pendingExpire = null;
          this.hideToast();
          fn();
        });
        kids.push(b);
      };
      if (undo) addBtn(undoLabel || "Undo", "undo", undo, undoKeys);
      if (action) addBtn(action.label, null, action.fn);
      for (const a of actions || []) addBtn(a.label, null, a.fn);
      if (this.toast.contains(this.shadow.activeElement)) this.focusNotes();
      this.toast.replaceChildren(...kids);
      this.toast.toggleAttribute("data-tone", false);
      if (error) this.toast.setAttribute("data-tone", "error");
      this.toast.setAttribute("data-open", "");
      this.toast.setAttribute("role", error ? "alert" : "status");
      this.placeToast();
      const duration = undo || action || actions || error ? 6e3 : 2600;
      const expire = () => {
        if ((undo || action || actions) && this.toast.matches(":hover, :focus-within")) this.toastT = this.after(expire, duration);
        else this.hideToast();
      };
      this.toastT = this.after(expire, duration);
    }
    placeToast() {
      const tw = this.toast.offsetWidth;
      const th = this.toast.offsetHeight;
      const { x, y, w, h: tbh, corner } = this.tb;
      const tx = corner[1] === "r" ? x + w - tw : x;
      const ty = corner[0] === "b" ? y - th - 8 : y + tbh + 8;
      const covered = this.panel === "list";
      let y2 = covered ? corner[0] === "b" ? 8 : innerHeight - th - 8 : ty;
      if (!covered && this.fixp.hasAttribute("data-open")) {
        const pr = this.fixp.getBoundingClientRect();
        y2 = corner[0] === "b" ? pr.top - th - 8 : pr.bottom + 8;
      }
      this.setXY(this.toast, clamp(tx, 8, innerWidth - tw - 8), y2);
      this.toast.style.setProperty("--origin", corner[0] === "b" ? "bottom center" : "top center");
    }
    hideToast() {
      this.clearAfter(this.toastT);
      if (this.toast.contains(this.shadow.activeElement)) this.focusNotes();
      this.toast.removeAttribute("data-open");
      if (this.pendingExpire) {
        const f = this.pendingExpire;
        this.pendingExpire = null;
        f();
      }
    }
    announce(msg) {
      this.live.textContent = "";
      this.after(() => this.live.textContent = msg, 30);
    }
    after(fn, ms) {
      if (this.destroyed) return 0;
      const id = setTimeout(() => {
        this.timers.delete(id);
        fn();
      }, ms);
      this.timers.add(id);
      return id;
    }
    clearAfter(id) {
      clearTimeout(id);
      this.timers.delete(id);
    }
    frame(fn) {
      if (this.destroyed) return 0;
      const id = requestAnimationFrame(() => {
        this.frames.delete(id);
        fn();
      });
      this.frames.add(id);
      return id;
    }
    destroy() {
      if (this.destroyed) return;
      this.previewHistory();
      this.cancelMove();
      if (this.active) this.closeActive(true, true);
      else if (this.saveT) this.flush();
      this.destroyed = true;
      this.lifetime.abort();
      this.endDrag?.();
      this.stopSettling?.();
      if (this.editing) this.endEditDom(this.editing, false);
      for (const ann of this.batch.annotations) this.unapplyEdit(ann);
      this.gcBlobs(true);
      (this.offs || []).forEach((f) => f());
      this.mo.disconnect();
      this.themeMo?.disconnect();
      for (const id of this.timers) clearTimeout(id);
      this.timers.clear();
      for (const id of this.frames) cancelAnimationFrame(id);
      this.frames.clear();
      for (const u of this.urls.values()) URL.revokeObjectURL(u);
      this.urls.clear();
      this.host.remove();
    }
  };
  function sync(container, n, make) {
    while (container.children.length < n) container.append(make());
    while (container.children.length > n) container.lastChild.remove();
  }
  function place(el, g, active) {
    Object.assign(el.style, { width: `${g.w}px`, height: `${g.h}px`, transform: `translate(${g.x}px, ${g.y}px)` });
    if (active !== void 0) el.toggleAttribute("data-active", !!active);
  }
  function download(blob, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.style.display = "none";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
  }
  async function toPNG(blobOrPromise) {
    const blob = await blobOrPromise;
    if (!blob) throw new Error("Image not found");
    if (blob.type === "image/png") return blob;
    const bmp = await createImageBitmap(blob);
    const c = document.createElement("canvas");
    c.width = bmp.width;
    c.height = bmp.height;
    c.getContext("2d").drawImage(bmp, 0, 0);
    return new Promise((r) => c.toBlob(r, "image/png"));
  }
  function execCopy(text, shadow) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none";
      shadow.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  // src/index.js
  var VERSION = "0.5.0-rc.1";
  var mountKey = /* @__PURE__ */ Symbol.for("hitmark.mount");
  function mountHitmark({ companion, projectKey, targets } = {}) {
    if (typeof window === "undefined" || !window.document.body) throw new Error("Hitmark needs a browser document with a body.");
    const active = window[mountKey];
    if (active?.instance.host.isConnected && !active.instance.destroyed) return active;
    active?.destroy();
    const companionUrl2 = companion === true ? "http://127.0.0.1:4999" : typeof companion === "string" ? companion.trim().replace(/\/+$/, "") || null : null;
    const instance = new Hitmark({ companion: companionUrl2, projectKey, targets });
    const live = (fn) => (...args) => window[mountKey] === api && !instance.destroyed ? fn(...args) : void 0;
    const api = {
      version: VERSION,
      instance,
      ready: instance.ready,
      open: live(() => instance.setCollapsed(false)),
      close: live(() => instance.setCollapsed(true)),
      // The bookmarklet calls toggle(): it brings a hidden hitmark back, otherwise collapses/expands it.
      toggle: live(() => instance.ui.hidden ? instance.setHiddenAll(false) : instance.setCollapsed(!instance.ui.collapsed)),
      show: live(() => instance.setHiddenAll(false)),
      hide: live(() => instance.setHiddenAll(true)),
      setAnnotationsHidden: live((v) => instance.setMarksHidden(!!v)),
      destroy: () => {
        if (window[mountKey] !== api) return;
        instance.destroy();
        delete window[mountKey];
        if (window.__hitmark === api) delete window.__hitmark;
      },
      batch: () => instance.batch,
      history: () => instance.history,
      getMarkdown: () => toMarkdown({ ...instance.batch, page: instance.batch.page || pageMetaSafe() }),
      getJSON: () => toJSON(instance.batch),
      copy: (targetId, opts) => instance.runTarget(targetId ? instance.targets.get(targetId) : instance.defaultTarget(), void 0, opts),
      round: () => ({ round: instance.batch.round, copied: !!instance.batch.copiedAt, copies: (instance.batch.copies || []).length }),
      resolve: live((n) => instance.resolveAnn(instance.batch.annotations.find((a) => a.number === n))),
      resolveAll: live(() => instance.resolveAll()),
      resolveCopied: live((signatures) => instance.resolveCopied(signatures)),
      copySignature: (note) => instance.copySignature(note),
      completeRound: live(() => instance.resolveAll()),
      checkTargets: live(() => instance.checkTargets()),
      targets: instance.targets.list,
      registerTarget: (t) => {
        if (instance.destroyed) throw new Error("Cannot register a target on a destroyed Hitmark mount.");
        const off = instance.targets.register(t);
        instance.renderGo();
        return () => {
          if (!off() || instance.destroyed) return;
          if (!instance.defaultTarget()) instance.ui.target = "chat";
          instance.renderGo();
        };
      },
      getBlob: instance.store.getBlob,
      selectorFor: (el) => robustSelector(el),
      get lastResult() {
        return instance.lastResult;
      }
    };
    window[mountKey] = api;
    return api;
  }
  function pageMetaSafe() {
    return { url: location.href, route: location.pathname, title: document.title, viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio || 1 }, scroll: { x: scrollX, y: scrollY } };
  }

  // src/legacy.js
  var DEFAULT_COMPANION = "http://127.0.0.1:4999";
  var OFF = /^(off|none|false|0)$/i;
  function companionUrl(script) {
    if (window.HITMARK_COMPANION === false) return null;
    const cfg = window.HITMARK_COMPANION || window.DIAL_NOTES_COMPANION || script?.dataset.companion;
    if (cfg && OFF.test(String(cfg).trim())) return null;
    if (cfg) return String(cfg).replace(/\/$/, "");
    try {
      if (script?.src) {
        const u = new URL(script.src);
        if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) return u.origin;
      }
    } catch {
    }
    return DEFAULT_COMPANION;
  }
  if (typeof window !== "undefined" && typeof document !== "undefined") {
    const companion = companionUrl(document.currentScript);
    const mount = () => window.__hitmark = mountHitmark({ companion });
    try {
      Object.defineProperty(window, "__dialNotes", { get: () => window.__hitmark, configurable: true });
    } catch {
    }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount, { once: true });
    else mount();
  }
})();
