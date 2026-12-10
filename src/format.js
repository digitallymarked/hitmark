// Pure batch -> Markdown / HTML / JSON renderers. No DOM access, so the Node companion
// imports this same module to render notes.md with absolute paths.

const pad = (n) => String(n).padStart(2, '0');
const EXT = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg',
  'video/webm': 'webm', 'video/mp4': 'mp4', 'video/quicktime': 'mov',
};
export const extFor = (type, name) => EXT[(type || '').split(';')[0]] || (name && name.includes('.') ? name.split('.').pop().toLowerCase() : 'bin');
export const SCREENSHOT_NAME = 'annotated-screenshot.png';
export const isMedia = (att) => /^(image|video)\//.test((att && att.type) || '');
export const fmtSize = (n) => (n == null ? '? B' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const FENCE = { md: 'md', markdown: 'md', txt: 'text', json: 'json', css: 'css', html: 'html', htm: 'html', csv: 'csv' };

// Deterministic file names: 01-a.png, 01-b.webm, 02-a.png ... plus the page-level screenshot.
export function assignNames(batch) {
  const names = new Map();
  batch.annotations.forEach((a, i) => {
    // `number` = the note's pin number in its round (copies may hold a subset, e.g. only new notes).
    const num = a.number || i + 1;
    (a.attachments || []).forEach((att, j) => names.set(att.id, `${pad(num)}-${String.fromCharCode(97 + (j % 26))}${j >= 26 ? Math.floor(j / 26) : ''}.${extFor(att.type, att.name)}`));
  });
  if (batch.screenshot) names.set(batch.screenshot.id, SCREENSHOT_NAME);
  return names;
}

const KIND = { point: 'Point', area: 'Area', element: 'Element', text: 'Text edit' };
const nrm = (s) => String(s ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
// Exact strings for search: never truncated, quotes kept as-is.
const exact = (s) => `"${s}"`;
const SOURCE = { capture: 'area capture', clip: 'screen recording', paste: 'pasted', drop: 'dropped', file: 'file', screenshot: 'annotated screenshot' };
const CAPTURE_MISSING = {
  denied: 'tab capture was declined: the share prompt was dismissed or blocked',
  off: 'tab capture is off for this session',
  legacy: 'note made with an older version',
  unsupported: 'screen capture is not available in this browser or context',
  failed: 'the capture failed',
};

// Attachment role. capture: auto/area capture, clip, screenshot (shows the spot as it is now).
// reference: pasted, dropped or picked files (an example of what is wanted).
export const roleOf = (att) => att.role || (/^(paste|drop|file)$/.test(att.source || '') ? 'reference' : 'capture');
const ROLE_TEXT = { capture: 'capture: shows the annotated spot', reference: 'reference: example of the desired result' };
const DOC_ROLE_TEXT = { capture: 'capture: shows the annotated spot', reference: 'reference: supporting file for this note (brief, spec or example), not the current page' };
const attRuns = (pathFor, names) => (att) => [{ code: pathFor(names.get(att.id)) }, ` (${attLabel(att)}) — ${(isMedia(att) ? ROLE_TEXT : DOC_ROLE_TEXT)[roleOf(att)]}`];

// Text files carry their content (first 16 KB) so the copy works without opening them.
function fileContentBlocks(B, atts, pathFor, names) {
  for (const att of atts) {
    if (att.text == null) continue;
    const path = pathFor(names.get(att.id));
    const cut = att.textTruncated ? `, truncated: first ${fmtSize(att.textBytes)} of ${fmtSize(att.size)}; open the file for the rest` : '';
    B.push({ p: ['Contents of ', { code: path }, ` (${att.name || 'file'}${cut}):`] });
    const ext = (/\.([a-z0-9]+)$/i.exec(att.name || '') || [])[1];
    B.push({ pre: String(att.text).replace(/\s+$/, ''), lang: FENCE[(ext || '').toLowerCase()] || 'text' });
  }
}

function attLabel(att) {
  if (!isMedia(att)) {
    const parts = [];
    if (att.name) parts.push(att.name);
    parts.push(att.type || 'file', fmtSize(att.size));
    if (att.pages) parts.push(`${att.pages} page${att.pages === 1 ? '' : 's'}`);
    if (att.source && SOURCE[att.source]) parts.push(SOURCE[att.source]);
    return parts.join(', ');
  }
  const parts = [att.type || 'file'];
  if (att.width && att.height) parts.push(`${att.width}×${att.height}`);
  if (att.duration) parts.push(`${att.duration.toFixed(1)}s`);
  if (att.source && SOURCE[att.source]) parts.push(SOURCE[att.source]);
  return parts.join(', ');
}

function quote(t, max = 60) {
  if (!t) return '';
  return `"${t.length > max ? t.slice(0, max - 1) + '…' : t}"`;
}

function elementTag(t) {
  let s = `<${t.tag}`;
  if (t.id) s += ` id="${t.id}"`;
  if (t.classes && t.classes.length) s += ` class="${t.classes.join(' ')}"`;
  for (const [k, v] of Object.entries(t.attrs || {})) if (k !== 'aria-label' || !t.text) s += ` ${k}="${v}"`;
  return s + '>';
}

function componentLine(c) {
  if (!c) return null;
  let s = [{ code: c.stack || c.name || '?' }];
  if (c.framework) s.push(` (${c.framework})`);
  if (c.source) s.push(' at ', { code: c.source });
  return s;
}

function title(a) {
  const t = a.targets[0];
  const what = t ? `${t.component?.name ? t.component.name + ' · ' : ''}${t.tag}${t.text ? ' ' + quote(t.text, 48) : ''}` : 'page';
  if (a.kind === 'point') {
    const n = a.nearest;
    if (t && t.container && n) return `Point on ${t.tag} (background), near ${n.tag}${n.text ? ' ' + quote(n.text, 40) : ''}`;
    return `Point on ${t && t.container ? t.tag + ' (background)' : what}`;
  }
  if (a.kind === 'text') {
    const e = a.edit || {};
    const what = e.attr === 'placeholder' ? 'Placeholder edit' : e.attr === 'value' ? 'Value edit' : 'Text edit';
    return `${what} on ${t ? t.tag : 'element'} ${quote(nrm(e.segment?.before ?? e.before), 48) || '""'}`;
  }
  if (a.kind === 'area') {
    const inside = a.container ? ` inside ${a.container.selector}` : '';
    if (a.overlaps && a.overlaps.length) {
      const n = a.overlaps.reduce((s, o) => s + o.count, 0);
      return `Area over ${n} element${n === 1 ? '' : 's'} (partial overlap)${inside}`;
    }
    return `Area covering ${a.targets.length} element${a.targets.length === 1 ? '' : 's'}${inside}`;
  }
  return `Element ${what}${a.targets.length > 1 ? ` (+${a.targets.length - 1} more)` : ''}`;
}

// One compact line: colour, resolved background (and where it comes from), type.
export function styleRuns(s) {
  if (!s) return null;
  const runs = [`Computed style: color ${s.color} · background ${s.background}`];
  if (s.backgroundImage) runs.push(` + ${s.backgroundImage}`);
  if (s.bgFrom) {
    if (/^canvas/.test(s.bgFrom)) runs.push(` (${s.bgFrom})`);
    else runs.push(' (from ', { code: s.bgFrom }, ')');
  }
  runs.push(` · font ${s.fontFamily} ${s.fontSize}/${s.lineHeight} weight ${s.fontWeight} · letter-spacing ${s.letterSpacing}`);
  return runs;
}

// One overlapped element or pattern: `sel` ×N (all matches): "a", "b", "c" · hint.
function overlapRuns(o) {
  const runs = [{ code: o.selector }];
  if (o.count > 1) runs.push(` ×${o.count}${o.matches === o.count ? ' (every match on the page)' : ` (of ${o.matches} matches)`}`);
  const texts = (o.samples || []).filter(Boolean);
  if (texts.length) runs.push(o.count > 1 ? `: ${texts.map((t) => quote(t, 40)).join(', ')}${o.count > texts.length ? ', …' : ''}` : ` ${quote(texts[0], 48)}`);
  if (o.hint) runs.push(` · ${o.hint}`);
  return runs;
}

// Inline runs: strings or { code } / { b }.
function targetBullets(t, opts = {}) {
  const out = [];
  out.push(['Selector: ', { code: t.selector }]);
  out.push(['Element: ', { code: elementTag(t) }]);
  if (t.text) out.push([t.container ? `Text (container, truncated): ${quote(t.text, 60)}` : `Text: ${quote(t.text, 80)}`]);
  const st = styleRuns(t.style);
  if (st) out.push(st);
  const c = componentLine(t.component);
  if (c) out.push(['Component: ', ...c]);
  if (t.box && !opts.noBox) out.push([`Box: x=${t.box.x} y=${t.box.y} w=${t.box.w} h=${t.box.h} (CSS px, page coordinates)`]);
  return out;
}

// Build a neutral block list, then render it to Markdown or HTML.
// attachmentsMissing: the copy is plain text and the attachment files did not travel with it.
export function buildBlocks(batch, { pathFor = (n) => `attachments/${n}`, inlineImages = false, attachmentsMissing = false } = {}) {
  const names = assignNames(batch);
  const meta = batch.page || {};
  const B = [];
  const nAtt = batch.annotations.reduce((s, a) => s + (a.attachments || []).length, 0) + (batch.screenshot ? 1 : 0);
  B.push({ h: 1, text: 'UI feedback (Dial Notes)' });
  B.push({
    p: [
      'Apply each annotation below in the source code. Locate elements by selector, classes, text and component name. ' +
        'Coordinates are CSS pixels; "page" coordinates include scroll, "viewport" coordinates do not.' +
        (nAtt ? ' Open the attachments before editing: "capture" attachments show the annotated spot as it is now; "reference" attachments are examples of the desired result (not the current page).' : '') +
        (batch.annotations.some((a) => a.kind === 'text')
          ? ' Text edits were typed live on the page: for each one, find the element by its selector and HTML snippet, then replace the exact "before" string with the "after" string in that element only (the same string can appear elsewhere on the page).'
          : ''),
    ],
  });
  const head = [];
  if (meta.url) head.push(['Page: ', { code: meta.url }]); // code span: chat apps must not auto-fetch it
  if (meta.route) head.push(['Route: ', { code: meta.route }]);
  if (meta.title) head.push([`Title: ${meta.title}`]);
  if (meta.viewport) head.push([`Viewport: ${meta.viewport.width}×${meta.viewport.height} @${meta.viewport.dpr}x, ${meta.colorScheme || 'light'} scheme, scrolled to y=${meta.scroll ? meta.scroll.y : 0}`]);
  if (batch.round) head.push([`Round: ${batch.round}${batch.scope === 'new' ? ' · only notes added since the last copy (earlier notes were sent before)' : ''}`]);
  head.push([`Annotations: ${batch.annotations.length} · Attachments: ${nAtt}`]);
  if (batch.screenshot) head.push(['Annotated screenshot (numbered pins match the list below): ', { code: pathFor(names.get(batch.screenshot.id)) }]);
  B.push({ ul: head });
  if (attachmentsMissing && nAtt)
    B.push({ p: [{ b: 'Attachments not included:' }, ` this plain-text copy only names the ${nAtt === 1 ? 'file' : 'files'} below (relative paths); the ${nAtt === 1 ? 'image is' : 'images are'} not attached. Ask for them, or re-send with the companion running, Copy image, or Export .zip.`] });
  if (batch.screenshot && inlineImages) B.push({ img: names.get(batch.screenshot.id), alt: 'Annotated screenshot' });

  batch.annotations.forEach((a, i) => {
    B.push({ h: 2, text: `${a.number || i + 1}. ${title(a)}` });
    const note = (a.note || '').trim();
    if (a.kind === 'text') return textEditBlocks(B, a, note, { pathFor, names, inlineImages, n: a.number || i + 1 });
    B.push({ note: note || null, atts: (a.attachments || []).length });
    const L = [];
    L.push([`Type: ${KIND[a.kind] || a.kind}`]);
    if (a.kind === 'point' && a.point) {
      L.push([`Where: page (${a.point.x}, ${a.point.y}) · viewport (${a.point.vx}, ${a.point.vy})`]);
      const t = a.targets[0];
      if (t) {
        L.push(['Under the pointer:', { sub: targetBullets(t) }]);
      }
      const n = a.nearest;
      if (n) L.push([`Nearest element (${n.distance}px away${n.within ? '' : ', nothing within 24px'}):`, { sub: targetBullets(n) }]);
      if (a.insertion) L.push(insertionRuns(a.insertion));
    } else if (a.kind === 'area' && a.area) {
      const r = a.area;
      L.push([`Where: page x=${r.x} y=${r.y} w=${r.w} h=${r.h} · viewport x=${r.vx} y=${r.vy}`]);
      if (a.container) L.push(['Inside: ', { code: a.container.selector }, a.container.component?.name ? ` (${a.container.component.name})` : '']);
      if (a.overlaps && a.overlaps.length) {
        const nc = a.contained || 0;
        if (nc) {
          L.push(['Contains (fully inside the box):', { sub: a.targets.slice(0, nc).map((t) => [{ code: t.selector }, t.text ? ` ${quote(t.text, 48)}` : '', t.component?.name ? ` · ${t.component.name}` : '']) }]);
          L.push(['Also overlaps parts of (most specific elements under the box; repeated ones collapsed into one selector):', { sub: a.overlaps.map(overlapRuns) }]);
        } else {
          L.push(['Fully contains no meaningful element; the box only overlaps parts of the elements below.']);
          L.push(['Overlaps (most specific elements under the box; repeated ones collapsed into one selector):', { sub: a.overlaps.map(overlapRuns) }]);
        }
        if (a.common) L.push(['Nearest common container: ', { code: a.common.selector }, a.common.text ? ` ${quote(a.common.text, 48)}` : '']);
      } else if (a.targets.length) {
        L.push([
          `Covers ${a.targets.length} element${a.targets.length === 1 ? '' : 's'}:`,
          {
            sub: a.targets.map((t) => {
              const runs = [{ code: t.selector }, t.text ? ` ${quote(t.text, 48)}` : '', t.component?.name ? ` · ${t.component.name}` : ''];
              const st = styleRuns(t.style);
              if (st) runs.push({ sub: [st] });
              return runs;
            }),
          },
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
        'Attachments:',
        { sub: atts.map(attRuns(pathFor, names)) },
      ]);
    }
    const cap = a.kind === 'area' && a.autoCapture && CAPTURE_MISSING[a.autoCapture.status];
    if (cap) L.push([`Area capture: not attached (${cap}).`]);
    if (a.legacy) L.push([LEGACY]);
    B.push({ ul: L });
    fileContentBlocks(B, atts, pathFor, names);
    if (inlineImages) for (const att of atts) if ((att.type || '').startsWith('image/')) B.push({ img: names.get(att.id), alt: `Annotation ${a.number || i + 1} attachment` });
  });
  return { blocks: B, names };
}

// Text edit: Type, Selector, Element (+ style), Note if any, a diff block, the exact changed segment.
function textEditBlocks(B, a, note, { pathFor, names, inlineImages, n }) {
  const e = a.edit || {};
  const t = a.targets[0];
  const L = [[`Type: ${KIND.text}`]];
  if (t) L.push(...targetBullets({ ...t, text: null }));
  if (e.html) L.push(['HTML before the edit: ', { code: e.html }]);
  if (e.parent) L.push(['Parent: ', { code: e.parent.selector }, ` (<${e.parent.tag}>)`]);
  if (e.attr) L.push([`Attribute: ${e.attr} (the change is to the element's ${e.attr}, not its text content)`]);
  if (a.legacy) L.push([LEGACY]);
  if (e.landed) L.push(['Status: the page now shows the "after" text, so this is likely already fixed in source. Verify, then resolve.']);
  const atts = a.attachments || [];
  if (atts.length) L.push(['Attachments:', { sub: atts.map(attRuns(pathFor, names)) }]);
  B.push({ ul: L });
  fileContentBlocks(B, atts, pathFor, names);
  if (note) B.push({ note });
  // Whole element text when it is short enough to read; otherwise just the changed segment.
  const seg = e.segment || { before: e.before, after: e.after };
  const full = (e.before || '').length <= 300 && (e.after || '').length <= 300;
  const before = full ? e.before : nrm(seg.before);
  const after = full ? e.after : nrm(seg.after);
  B.push({ pre: [...String(before).split('\n').map((l) => `- ${l}`), ...String(after).split('\n').map((l) => `+ ${l}`)].join('\n'), lang: 'diff' });
  B.push({ p: [`Changed segment: ${exact(seg.before)} → ${exact(seg.after)}`] });
  B.push({ p: [t ? 'In the source of the element above, replace the exact before string ' : 'Replace the exact before string ', { code: seg.before }, ' with ', { code: seg.after }, '.'] });
  const occ = e.occurrences;
  if (occ && occ.visible > 1) B.push({ p: [`Note: ${exact(nrm(seg.before))} appears ${occ.visible} times on this page; change only the one matching the selector/snippet above.${occ.title ? ' It is also in the document <title>.' : ''}`] });
  else if (occ && occ.title) B.push({ p: [`Note: ${exact(nrm(seg.before))} is also in the document <title>; change only the one matching the selector/snippet above.`] });
  if (inlineImages) for (const att of atts) if ((att.type || '').startsWith('image/')) B.push({ img: names.get(att.id), alt: `Annotation ${n} attachment` });
}

const LEGACY = 'Details unavailable (note made with an older version): its target is no longer on the page, so the HTML snippet, occurrence count and layout details could not be filled in.';

// 'between `a` (ends 8px above) and `b` (starts 16px below)', inside the hit container.
function insertionRuns(ins) {
  const x = ins.axis === 'x';
  const [before, after] = x ? ['to the left', 'to the right'] : ['above', 'below'];
  const p = ins.prev;
  const n = ins.next;
  const runs = ['Insertion point: inside ', { code: ins.container }, ', '];
  if (p && n) runs.push('between ', { code: p.selector }, ` (ends ${p.gap}px ${before}) and `, { code: n.selector }, ` (starts ${n.gap}px ${after})`);
  else if (p) runs.push('after ', { code: p.selector }, ` (ends ${p.gap}px ${before}; nothing follows it ${x ? 'to the right of' : 'below'} the point)`);
  else runs.push('before ', { code: n.selector }, ` (starts ${n.gap}px ${after}; nothing comes before it ${x ? 'to the left of' : 'above'} the point)`);
  runs.push('. New content for this note goes there.');
  return runs;
}

// Note: strings have String.prototype.sub, so check for objects explicitly.
const isSub = (r) => r !== null && typeof r === 'object' && Array.isArray(r.sub);

function mdInline(runs) {
  return runs
    .map((r) => (typeof r === 'string' ? r : r.code != null ? '`' + String(r.code).replace(/`/g, 'ˋ') + '`' : r.b ? `**${r.b}**` : ''))
    .join('');
}

function mdList(items, depth = 0) {
  const ind = '  '.repeat(depth);
  const out = [];
  for (const runs of items) {
    const sub = runs.find(isSub);
    out.push(`${ind}- ${mdInline(runs.filter((r) => !isSub(r)))}`);
    if (sub) out.push(...mdList(sub.sub, depth + 1));
  }
  return out;
}

export function toMarkdown(batch, opts) {
  const { blocks } = buildBlocks(batch, opts);
  const L = [];
  for (const b of blocks) {
    if (b.h) L.push(`${'#'.repeat(b.h)} ${b.text}`, '');
    else if (b.p) L.push(mdInline(b.p), '');
    else if (b.ul) L.push(...mdList(b.ul), '');
    else if (b.pre != null) L.push('```' + (b.lang || ''), b.pre.replace(/```/g, 'ˋˋˋ'), '```', '');
    else if ('note' in b) {
      if (!b.note) L.push(b.atts ? '**Note:** (none, see attachments)' : '**Note:** _(none)_', '');
      else if (!b.note.includes('\n')) L.push(`**Note:** ${b.note}`, '');
      else L.push('**Note:**', ...b.note.split('\n').map((l) => `> ${l}`), '');
    } else if (b.img) L.push(`![${b.alt}](${(opts && opts.pathFor ? opts.pathFor : (n) => `attachments/${n}`)(b.img)})`, '');
  }
  return L.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n';
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function htmlInline(runs) {
  return runs.map((r) => (typeof r === 'string' ? esc(r) : r.code != null ? `<code>${esc(r.code)}</code>` : r.b ? `<strong>${esc(r.b)}</strong>` : '')).join('');
}
function htmlList(items) {
  return (
    '<ul>' +
    items
      .map((runs) => {
        const sub = runs.find(isSub);
        return `<li>${htmlInline(runs.filter((r) => !isSub(r)))}${sub ? htmlList(sub.sub) : ''}</li>`;
      })
      .join('') +
    '</ul>'
  );
}

// srcFor(name) -> data URI (or URL) for inline images; images without a src are skipped.
export function toHTML(batch, { srcFor = () => null, pathFor } = {}) {
  const { blocks } = buildBlocks(batch, { pathFor, inlineImages: true });
  const out = [];
  for (const b of blocks) {
    if (b.h) out.push(`<h${b.h}>${esc(b.text)}</h${b.h}>`);
    else if (b.p) out.push(`<p>${htmlInline(b.p)}</p>`);
    else if (b.ul) out.push(htmlList(b.ul));
    else if (b.pre != null) out.push(`<pre><code${b.lang ? ` class="language-${b.lang}"` : ''}>${esc(b.pre)}</code></pre>`);
    else if ('note' in b) out.push(`<p><strong>Note:</strong> ${b.note ? esc(b.note).replace(/\n/g, '<br>') : b.atts ? '(none, see attachments)' : '<em>(none)</em>'}</p>`);
    else if (b.img) {
      const src = srcFor(b.img);
      if (src) out.push(`<p><img src="${src}" alt="${esc(b.alt)} (${esc(b.img)})" style="max-width:100%"></p>`);
    }
  }
  return `<meta charset="utf-8"><div>${out.join('\n')}</div>`;
}

export function toJSON(batch, { pathFor = (n) => `attachments/${n}` } = {}) {
  const names = assignNames(batch);
  const att = (a) => ({ file: pathFor(names.get(a.id)), name: a.name, type: a.type, size: a.size, pages: a.pages, text: a.text, textTruncated: a.textTruncated, width: a.width, height: a.height, duration: a.duration, source: a.source, role: roleOf(a) });
  return JSON.stringify(
    {
      tool: 'dial-notes',
      version: 2,
      batch: { id: batch.id, created: batch.created && new Date(batch.created).toISOString() },
      page: batch.page,
      screenshot: batch.screenshot ? att(batch.screenshot) : null,
      round: batch.round,
      scope: batch.scope,
      annotations: batch.annotations.map((a, i) => ({
        number: a.number || i + 1,
        kind: a.kind,
        note: a.note || '',
        point: a.point,
        area: a.area,
        container: a.container,
        overlaps: a.overlaps,
        common: a.common,
        autoCapture: a.autoCapture,
        targets: a.targets,
        nearest: a.nearest,
        insertion: a.insertion,
        edit: a.edit,
        legacy: a.legacy || undefined,
        attachments: (a.attachments || []).map(att),
        createdAt: a.created && new Date(a.created).toISOString(),
      })),
    },
    null,
    2,
  );
}

export function slugFor(batch) {
  const m = batch.page || {};
  let s = (m.title || m.route || 'page').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return s.slice(0, 40) || 'page';
}
