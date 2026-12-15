// Original 16px line icons, 1.5 stroke, currentColor. Drawn for hitmark.
const P = {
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
  grip: '<circle cx="6" cy="4" r=".6"/><circle cx="10" cy="4" r=".6"/><circle cx="6" cy="8" r=".6"/><circle cx="10" cy="8" r=".6"/><circle cx="6" cy="12" r=".6"/><circle cx="10" cy="12" r=".6"/>',
  chevron: '<path d="m4.5 6.25 3.5 3.5 3.5-3.5"/>',
  minimize: '<path d="M4 8h8"/>',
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
  resend: '<path d="M13.25 8a5.25 5.25 0 1 1-1.54-3.71"/><path d="M13.25 2.75v2.5h-2.5"/>',
};

export function icon(name, size = 16) {
  const span = document.createElement('span');
  span.className = 'ic';
  span.setAttribute('aria-hidden', 'true');
  const filled = name === 'grip' || name === 'dots';
  span.innerHTML =
    `<svg width="${size}" height="${size}" viewBox="0 0 16 16" fill="${filled ? 'currentColor' : 'none'}" ` +
    `stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
  return span;
}

