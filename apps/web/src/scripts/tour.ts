// The overlay owns a whole document and has no public seed API. Keep the demo controls
// local, using the workspace SDK's DOM inspection, edit, serialization and ZIP modules.
import type { Annotation, Batch } from 'hitmark';
import { describe } from '../../../../packages/hitmark/src/inspect.js';
import { changedSegment } from '../../../../packages/hitmark/src/textedit.js';
import { toMarkdown, toJSON } from '../../../../packages/hitmark/src/format.js';
import zip from '../../../../packages/hitmark/src/targets/zip.js';

const get = <T extends HTMLElement = HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const value = (id: string) => get<HTMLInputElement>(`#${id} input`).value;
const lines = (id: string) => [...document.querySelectorAll<HTMLButtonElement>(`#${id} .line`)];
const point = lines('point');
const area = lines('area');
const sheet = get('#area .sheet');
let pin = 1;
let first = 0;
let last = 1;

point.forEach((row, i) => row.addEventListener('click', () => {
  pin = i;
  point.forEach((el, j) => el.setAttribute('aria-pressed', String(i === j)));
  get('#point .pin').style.top = `${(i + 0.5) * 100 / point.length}%`;
}));

function selectArea(a: number, b: number) {
  first = Math.min(a, b);
  last = Math.max(a, b);
  area.forEach((el, i) => el.setAttribute('aria-pressed', String(first <= i && i <= last)));
  const box = get('#area .box');
  box.style.top = `${first * 100 / area.length}%`;
  box.style.height = `${(last - first + 1) * 100 / area.length}%`;
}

// A tap or keyboard activation extends the range or narrows it to a single row.
let start: number | undefined;
let dragged = false;
area.forEach((row, i) => {
  row.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    start = i;
    dragged = false;
    row.setPointerCapture(event.pointerId);
  });
  row.addEventListener('pointermove', (event) => {
    if (start === undefined || !row.hasPointerCapture(event.pointerId)) return;
    const rect = sheet.getBoundingClientRect();
    const end = Math.max(0, Math.min(area.length - 1, Math.floor((event.clientY - rect.top) * area.length / rect.height)));
    if (end !== start) dragged = true;
    if (dragged) selectArea(start, end);
  });
  row.addEventListener('lostpointercapture', () => { start = undefined; });
  row.addEventListener('click', (event) => {
    if (dragged && event.detail) return;
    selectArea(i, i < first ? last : i > last ? first : i);
  });
});

function coords(el: HTMLElement, center = false) {
  const r = el.getBoundingClientRect();
  const vx = Math.round(r.left + (center ? r.width / 2 : 0));
  const vy = Math.round(r.top + (center ? r.height / 2 : 0));
  return { vx, vy, x: vx + scrollX, y: vy + scrollY };
}

function snapshot(round: number): Batch {
  const created = Date.now();
  const route = '/';
  const base = { created, route, attachments: [] };
  const inspect = (el: HTMLElement) => {
    const target = describe(el, { style: true });
    return { ...target, attrs: { ...target.attrs } };
  };
  const box = get('#area .box');
  const original = get('#original');
  const before = original.innerText;
  const after = value('edit');
  const annotations: Annotation[] = [
    { ...base, id: 'point', kind: 'point', note: value('point'), targets: [inspect(point[pin])], point: coords(get('#point .pin'), true) },
    { ...base, id: 'area', kind: 'area', note: value('area'), targets: area.slice(first, last + 1).map(inspect),
      area: { ...coords(box), w: box.offsetWidth, h: box.offsetHeight } },
  ];
  if (before !== after) annotations.push({ ...base, id: 'edit', kind: 'text', note: '', targets: [inspect(original)],
    edit: { before, after, nodeBefore: before, nodeAfter: after, attr: null, textIndex: 0, html: original.outerHTML, segment: changedSegment(before, after) } });
  return {
    id: `example-${round}`, pageKey: location.origin, created, round, status: 'draft', annotations,
    page: { url: location.origin + route, route, title: 'hitmark live examples', scroll: { x: scrollX, y: scrollY },
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
      colorScheme: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' },
  };
}

async function copy(text: string, status: HTMLElement) {
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = 'Copied';
  } catch {
    status.textContent = 'Clipboard unavailable. Select and copy the text below.';
    const field = document.createElement('textarea');
    field.readOnly = true;
    field.value = text;
    field.setAttribute('aria-label', 'Copy manually');
    status.append(field);
    field.select();
  }
}

const rounds = get('#rounds');
const message = get('#history [role=status]');
let current = 1;
const storageKey = 'hitmark:examples:v1';
const saved: Batch[] = [];
function showRound(batch: Batch) {
  current = batch.round + 1;
  saved.push(batch);
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = `Round ${batch.round} · ${batch.annotations.length} notes`;
  details.append(summary);
  for (const note of batch.annotations) {
    const p = document.createElement('p');
    p.textContent = note.kind === 'text' ? `${note.edit.before} → ${note.edit.after}` : `${note.targets.map(t => t.text).join(', ')}: ${note.note}`;
    details.append(p);
  }
  const button = document.createElement('button');
  button.className = 'btn';
  button.textContent = 'Copy round';
  button.onclick = () => copy(toMarkdown(batch), message);
  details.append(button);
  rounds.prepend(details);
  get('#current').textContent = `Round ${current}`;
}
function archive() {
  showRound({ ...snapshot(current), status: 'round', completedAt: Date.now() });
}
// A direct Agent visit has no geometry until the examples are shown.
const observer = new ResizeObserver(() => {
  if (!sheet.offsetWidth) return;
  observer.disconnect();
  try {
    const previous: Batch[] = JSON.parse(sessionStorage.getItem(storageKey) ?? '[]');
    previous.forEach(showRound);
  } catch { /* Storage may be disabled; keep the example usable in memory. */ }
  if (!saved.length) archive();
});
observer.observe(sheet);
get('#complete').onclick = () => {
  archive();
  try {
    sessionStorage.setItem(storageKey, JSON.stringify(saved));
    message.textContent = `Round ${current - 1} saved`;
  } catch {
    message.textContent = 'Storage unavailable. This round will only last until reload.';
  }
};

const status = get('#handoff [role=status]');
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-format]')) {
  button.onclick = async () => {
    const batch = snapshot(current);
    const markdown = () => toMarkdown(batch);
    const json = () => toJSON(batch);
    if (button.dataset.format !== 'zip') return copy(button.dataset.format === 'json' ? json() : markdown(), status);
    try {
      await zip.run({ markdown, json, files: async () => [], slug: 'examples', stamp: batch.created,
        download(blob: Blob, name: string) {
          const link = document.createElement('a');
          link.href = URL.createObjectURL(blob);
          link.download = name;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 30000);
        },
      });
      status.textContent = 'ZIP download started';
    } catch {
      status.textContent = 'Could not export. Try copying the notes instead.';
    }
  };
}
