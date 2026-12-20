import { Hitmark } from '../../../../packages/hitmark/src/app.js';
import { changedSegment } from '../../../../packages/hitmark/src/textedit.js';

const get = selector => document.querySelector(selector);
const week = get('#week');
const duration = get('#duration');
const headline = get('#headline');
const controls = document.querySelectorAll('#examples button');
const json = {
  id: 'json', label: 'Copy JSON', description: 'batch.json',
  async run(ctx) {
    await ctx.clipboard.write({ 'text/plain': ctx.json() });
    return { message: 'Copied JSON' };
  },
};

// Native picking uses elementFromPoint, which cannot see a chart below the fold.
class ExampleOverlay extends Hitmark {
  // Campaign query parameters do not identify separate examples on the Human page.
  isHere(note) {
    return this.route.split('?')[0] === (note.route || this.route).split('?')[0];
  }

  areaContainer(rect) {
    return rect.element ?? super.areaContainer(rect);
  }
}

function chartRect() {
  const { left, top, width, height } = week.getBoundingClientRect();
  return { element: week, left, top, w: width, h: height };
}

function seed(app) {
  const r = duration.getBoundingClientRect();
  const inset = parseFloat(getComputedStyle(duration).paddingLeft) / 2;
  const point = app.draft('point', { el: duration, x: r.left + inset, y: r.top + r.height / 2 });
  point.note = 'Show the full duration, including the fade-out.';
  app.changed(point);

  const area = app.draft('area', { rect: chartRect() });
  area.note = 'Show the exact play count above each bar.';
  app.changed(area);

  const before = headline.textContent;
  const after = 'Live with Mira Sol';
  const text = app.draft('text', { elements: [headline] });
  text.note = 'Lead with the artist’s name.';
  text.edit = {
    ...app.sourceOf(headline), attr: null, textIndex: 0, before, after,
    nodeBefore: before, nodeAfter: after, segment: changedSegment(before, after),
  };
  app.syncEdit(text);
  app.changed(text);
  app.resetHistory();
  app.flush();
}

function reset(app) {
  if (app.archiving || app.busy) return;
  app.setHiddenAll(false);
  app.setCollapsed(false);
  app.setMarksHidden(false);
  if (app.batch.annotations.length) app.clearBatch();
  seed(app);
  app.showToast({ msg: 'Examples restored', detail: 'Completed rounds stay in History.' });
}

let overlay;
async function mount() {
  const app = overlay = new ExampleOverlay({ projectKey: 'hitmark.dev:examples:v2', targets: [json] });
  await app.ready;
  if (app.destroyed) return;
  if (!app.batch.annotations.length && !app.history.length) seed(app);
  const onClick = (button, fn) => button.addEventListener('click', fn, { signal: app.lifetime.signal });
  onClick(get('#reset'), () => reset(app));
  onClick(get('#complete'), () => app.completeRound());
  onClick(get('#rounds'), () => {
    app.setHiddenAll(false);
    app.setCollapsed(false);
    app.setTab('history');
    app.togglePanel('list');
  });
  for (const button of document.querySelectorAll('[data-format]')) {
    onClick(button, () => app.runTarget(app.targets.get(button.dataset.format)));
  }
  for (const button of controls) button.disabled = false;
  fitChart(app);
}

// Areas normally keep their pixel dimensions. Only fit an unmoved, full-chart selection.
function fitChart(app) {
  const rect = chartRect();
  for (const note of app.batch.annotations) {
    if (note.kind !== 'area' || note.anchor?.selector !== '#week' || note.anchor.dx || note.anchor.dy) continue;
    if (note.area.w !== Math.round(rect.w) || note.area.h !== Math.round(rect.h)) {
      app.setAnchor(note, { rect });
    }
  }
  app.schedule();
}

const observer = new ResizeObserver(() => {
  if (!week.offsetWidth) {
    overlay?.destroy();
    overlay = null;
    for (const button of controls) button.disabled = true;
  } else if (!overlay) mount();
  else if (overlay.loaded) fitChart(overlay);
});
document.fonts.ready.then(() => observer.observe(week));
