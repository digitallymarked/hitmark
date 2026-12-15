import { h } from './dom.js';
import { button } from './review-ui.js';
import { emojiName, quick, openEmojiPicker } from './emoji.js';

// Guest packets can use a public alias in place of the private author ID.
export function reactionIndex(records, own) {
  const aliases = new Map(), votes = new Map();
  for (const { alias, packet } of records) if (alias) aliases.set(alias, packet.reviewer.id);
  function apply(id, items) {
    for (const { note, emoji, op, at } of items) {
      const [author, target] = note.split(':');
      const ref = (aliases.get(author) || author) + ':' + target;
      if (!votes.has(ref)) votes.set(ref, new Map());
      const group = votes.get(ref);
      if (!group.has(emoji)) group.set(emoji, new Map());
      const people = group.get(emoji);
      if (!people.has(id) || people.get(id).time <= Date.parse(at)) people.set(id, { op, time: Date.parse(at) });
    }
  }
  for (const { packet } of records) apply(packet.reviewer.id, packet.reactions);
  apply(null, own);
  return ref => {
    const result = [];
    for (const [emoji, people] of votes.get(ref) || []) {
      const ids = [...people.keys()].filter(id => people.get(id).op === 'add');
      if (ids.length) result.push({ emoji, ids, count: ids.length, mine: ids.includes(null) });
    }
    return result.sort((a, b) => b.count - a.count);
  };
}

export function reactionRow(toggle) {
  const chips = h('div', { class: 'line chips' });
  const tooltip = h('p', { class: 'who', role: 'tooltip', hidden: true });
  const more = button('More…', () => openEmojiPicker(more, toggle));
  const buttons = quick.map(emoji => button(emoji, () => toggle(emoji), { 'aria-label': emojiName(emoji) }));
  const tray = h('div', { class: 'line quick', hidden: true }, buttons, more);
  const add = button('+', () => {
    tray.hidden = !tray.hidden;
    add.setAttribute('aria-expanded', String(!tray.hidden));
    if (!tray.hidden) buttons[0].focus();
  }, { 'aria-label': 'Add reaction', 'aria-expanded': 'false' });
  const node = h('div', { class: 'reactions' }, chips, tooltip, tray);

  let previous;
  function update(reactions, authors) {
    // Background guest polls should preserve focus and any open picker.
    if (!authors) {
      const signature = JSON.stringify(reactions);
      if (previous === signature) return;
      previous = signature;
    }
    const focused = node.getRootNode().activeElement;
    const restore = focused?.dataset.emoji;
    const controls = reactions.map(({ emoji, count, ids, mine }) => {
      const names = authors && ids.map(id => id === null ? 'you' : authors.get(id).name).join(', ');
      const show = () => { if (!names) return; tooltip.hidden = false; tooltip.textContent = names; };
      const hide = () => { tooltip.hidden = true; };
      return button(emoji + ' ' + count, () => toggle(emoji), {
        'data-emoji': emoji, 'aria-pressed': String(mine), title: names,
        'aria-label': emojiName(emoji) + ', ' + count + (mine ? ', you reacted' : ''),
        onmouseenter: show, onfocus: show, onmouseleave: hide, onblur: hide,
      });
    });
    tooltip.hidden = true;
    chips.replaceChildren(...controls, add);
    if (restore || focused === add) (controls.find(c => c.dataset.emoji === restore) || add).focus();
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(reactions.some(r => r.emoji === quick[i] && r.mine))));
  }
  return { node, update };
}
