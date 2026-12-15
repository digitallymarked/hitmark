import { h, clamp } from './dom.js';
import { avatar } from './review-links.js';
import { button, noteContext } from './review-ui.js';
import { initials, REVIEWER_COLORS, OWNER_COLOR } from './review-identity.js';
import { choose, neighbourhood, measureObstacles } from './pinplace.js';

export function placeFor(note) {
  if (note.route !== location.pathname || /^#!?\//.test(location.hash)) return { reason: `Open ${note.route} in the app to view this mark.` };
  if (note.point || note.area) {
    if (innerWidth !== note.viewport.width || innerHeight !== note.viewport.height) {
      return { reason: `Resize to ${note.viewport.width} × ${note.viewport.height} to show this coordinate mark.` };
    }
    const location = note.point || note.area;
    if (location.x >= document.documentElement.scrollWidth || location.y >= document.documentElement.scrollHeight) return { reason: 'The saved coordinates are outside this page.' };
    return { position: { ...location, x: location.x - scrollX, y: location.y - scrollY } };
  }
  if (!note.selector) return { reason: 'Missing anchor.' };
  let matches;
  try { matches = document.querySelectorAll(note.selector); } catch { return { reason: 'This target cannot be located.' }; }
  if (!matches.length) return { reason: 'Missing anchor.' };
  if (matches.length > 1) return { reason: 'Selector not unique.' };
  const el = matches.length === 1 ? matches[0] : null;
  if (!el || el.closest('hitmark-overlay, hitmark-review') || el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return { reason: 'This target cannot be located uniquely.' };
  const { x, y, width: w, height: h } = el.getBoundingClientRect();
  if (!(w && h) || (note.edit?.before && !el.textContent.replace(/\s+/g, ' ').includes(note.edit.before.replace(/\s+/g, ' ')))) {
    return { reason: 'The target no longer matches the feedback.' };
  }
  return { el, position: { x, y, w, h } };
}

export function createPin(open) {
  const tip = h('span', { class: 'tip' });
  const outline = h('span', { class: 'outline' });
  const badge = h('span', { class: 'badge' });
  const letters = h('span');
  const control = button([letters, badge], open, { class: 'pin', 'aria-haspopup': 'dialog' });
  const node = h('div', { class: 'annotation' }, outline, tip, control);

  function update(author, note, number, total, resolved, reactions) {
    node.style.color = resolved ? '#737373' : REVIEWER_COLORS[author.color] || OWNER_COLOR;
    control.style.backgroundColor = node.style.color;
    letters.textContent = resolved ? '✓' : initials(author.name);
    control.setAttribute('aria-label', `Note ${number} of ${total} by ${author.name}: ${note.note.slice(0, 60)}${resolved ? ' (resolved)' : ''}`);
    badge.hidden = !reactions.length;
    if (reactions.length) badge.textContent = reactions[0].emoji + ' ' + reactions.reduce((n, item) => n + item.count, 0);
    outline.hidden = !note.area;
  }

  let cache;
  function place({ x, y, w = 0, h = 0 }, placed, remeasure) {
    const box = { l: x, t: y, r: x + w, b: y + h };
    const anchor = w ? { box } : { kind: 'point', x, y };
    const outside = x + w < 0 || y + h < 0 || x > innerWidth || y > innerHeight;
    let result;
    if (!outside) {
      if (!cache || remeasure) {
        const { near, samples } = neighbourhood(anchor, 24, 24);
        cache = { x, y, ...measureObstacles(samples, near, el => el.closest('hitmark-review, hitmark-overlay')) };
      }
      const shift = rect => ({ l: rect.l + x - cache.x, r: rect.r + x - cache.x, t: rect.t + y - cache.y, b: rect.b + y - cache.y });
      result = choose(anchor, 24, 24, { text: cache.text.map(shift), inter: cache.inter.map(shift) }, placed, innerWidth, innerHeight);
      placed.push(result.body);
    }
    const { body, ax, ay } = result || { body: { l: x, t: y }, ax: x, ay: y };
    Object.assign(control.style, { left: body.l + 'px', top: body.t + 'px' });
    Object.assign(tip.style, { left: ax + 'px', top: ay + 'px' });
    Object.assign(outline.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  }
  return { node, control, update, place };
}

export function layOutPins(pins, placed, measure, openNote) {
  placed.sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
  const bodies = [];
  placed.forEach((item, index) => {
    item.pin ??= createPin(() => openNote(item));
    const { pin } = item;
    if (!pin.node.isConnected) pins.append(pin.node);
    if (measure || item.number !== index + 1 || item.total !== placed.length) {
      item.number = index + 1;
      item.total = placed.length;
      pin.update(item.author, item.note, item.number, item.total, item.resolved, item.reactions);
    }
    pin.place(item.position, bodies, measure);
  });
}

export function positionPanel(pop, selected, launch) {
  const { offsetWidth: w, offsetHeight: height } = pop;
  const anchor = selected.pin?.node.isConnected ? selected.pin.control : launch;
  const rect = anchor.getBoundingClientRect();
  const gap = selected.reactions.length ? 34 : 14;
  const right = rect.right + w + gap + 10 <= innerWidth;
  const x = right ? rect.right + gap : rect.left - w - 14;
  let top = rect.top - 12;
  if (!right && x < 10) {
    // On narrow screens prefer a free vertical side of the pin.
    top = rect.bottom + height + gap + 10 <= innerHeight ? rect.bottom + gap : rect.top - height - 14;
  }
  pop.style.left = clamp(x, 10, innerWidth - w - 10) + 'px';
  pop.style.top = clamp(top, 10, innerHeight - height - 12) + 'px';
}

export function notePanel() {
  return h('section', { class: 'panel pop', role: 'dialog', 'aria-label': 'Feedback note', tabindex: '-1', hidden: true });
}

export function noteHeader({ author, note }, close, counter, detail, build) {
  const context = noteContext(note);
  if (build) context[0].append(' · Build ' + build);
  return [h('div', { class: 'line byline' }, avatar(author),
    h('div', { class: 'grow' }, h('strong', { dir: 'auto' }, author.name), detail && h('p', { class: 'meta' }, detail)),
    counter, button('×', close, { 'aria-label': 'Close note' })),
    context[1], context[0], ...context.slice(2).filter(Boolean)];
}
