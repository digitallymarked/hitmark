import { h } from './dom.js';
import { button } from './review-ui.js';
import { categories } from './emoji-data.js';

export const quick = ['👍', '👀', '✅', '❤️', '🎉', '🤔'];
const names = new Map();
const groups = Object.entries(categories).map(([title, data]) => {
  const entries = data.split(/[|\n]/).map(row => {
    const [emoji, ...words] = row.split(' ');
    const name = words.join(' ');
    names.set(emoji, name[0].toUpperCase() + name.slice(1));
    return { emoji, name };
  });
  return { title, entries };
});

export const emojiName = emoji => names.get(emoji) || emoji;

export function openEmojiPicker(trigger, select) {
  const search = h('input', { type: 'text', placeholder: 'Search emoji', 'aria-label': 'Search emoji', oninput: render });
  const grid = h('div', { class: 'emoji-grid', onkeydown: move });
  const dialog = h('dialog', { 'aria-label': 'Choose emoji', class: 'emoji-picker' },
    h('style', null, `
      .emoji-picker { width:min(340px, calc(100vw - 24px)); padding:12px; }
      .emoji-grid { overflow:auto; max-height:min(350px, 60dvh); padding:5px; }
      .emoji-grid h3 { margin:10px 0 4px; color:var(--muted); }
      .emoji-grid section { display:grid; grid-template-columns:repeat(8, minmax(0,1fr)); }
      .emoji-grid button { border:0; background:transparent; padding:0; font-size:19px; }
    `),
    h('div', { class: 'header' }, search, button('×', () => dialog.close(), { 'aria-label': 'Close picker' })), grid);
  let cells;
  function render() {
    cells = [];
    grid.replaceChildren();
    const term = search.value.trim().toLowerCase();
    for (const { title, entries } of groups) {
      const row = h('section', { 'aria-label': title });
      for (const { name, emoji } of entries) {
        if (!name.includes(term) && emoji !== term) continue;
        const cell = button(emoji, () => { dialog.close(); select(emoji); },
          { tabindex: cells.length ? '-1' : '0', title: emojiName(emoji), 'aria-label': emojiName(emoji) });
        cells.push(cell);
        row.append(cell);
      }
      if (row.childElementCount) grid.append(h('h3', null, title), row);
    }
    if (!cells.length) grid.append(h('p', { class: 'meta' }, 'No matches'));
    grid.scrollTop = 0;
  }
  function move(event) {
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 8, ArrowUp: -8 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = cells.indexOf(event.target);
    const next = cells[Math.max(0, Math.min(cells.length - 1, index + step))];
    event.target.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  }
  search.onkeydown = event => {
    if (event.key === 'ArrowDown' || event.key === 'Enter') {
      event.preventDefault();
      if (event.key === 'Enter') cells[0]?.click();
      else cells[0]?.focus();
    }
  };
  dialog.onclose = () => { dialog.remove(); trigger.focus(); };
  trigger.parentElement.append(dialog);
  render();
  dialog.showModal();
}
