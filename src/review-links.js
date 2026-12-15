import { h } from './dom.js';
import { button } from './review-ui.js';
import { REVIEWER_COLORS, initials } from './review-identity.js';
import { encodeQR } from './qr.js';

export function qrImage(url) {
  const rows = encodeQR(url);
  const size = rows.length + 8;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 ' + size + ' ' + size);
  svg.setAttribute('shape-rendering', 'crispEdges');
  svg.style.background = 'white';
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', rows.map((row, y) => row.map((dark, x) => dark ? `M${x + 4} ${y + 4}h1v1h-1z` : '').join('')).join(''));
  svg.append(path);
  return svg;
}

export function showQR(parent, url) {
  const svg = qrImage(url);
  const dialog = h('dialog', { 'aria-label': 'Personal link QR code' }, svg, button('Done', () => dialog.close()));
  parent.append(dialog);
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
}

export function avatar({ name, color }) {
  return h('span', { class: 'avatar', style: { backgroundColor: REVIEWER_COLORS[color] || '#dc2626' }, 'aria-hidden': 'true' }, initials(name));
}

export function swatches(selected = 'blue') {
  return Object.entries(REVIEWER_COLORS).map(([key, color]) =>
    h('input', { type: 'radio', name: 'color', value: key, checked: key === selected, style: { backgroundColor: color },
      'aria-label': key[0].toUpperCase() + key.slice(1) }));
}

export function linkPanel(api, report) {
  const list = h('div');
  const name = h('input', { type: 'text', required: true, maxlength: 80, placeholder: 'Name', 'aria-label': 'Name' });
  const colors = swatches();
  const add = h('button', { type: 'submit', class: 'primary' }, 'Add personal link');
  const form = h('form', { class: 'card', onsubmit: async event => {
    event.preventDefault();
    if (!name.value.trim()) return name.focus();
    add.disabled = true;
    try {
      await api.create({ name: name.value.trim(), color: colors.find(input => input.checked).value });
      name.value = '';
      await refresh();
    } catch { report('Could not create personal link.'); }
    finally { add.disabled = false; }
  } }, name, h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Colour' }, colors), add);

  function card(link) {
    const { name, devices, url } = link;
    const state = link.revoked ? 'Revoked' : !link.lastSeenAt ? 'Not opened yet'
      : 'Link opened · ' + devices.length + (devices.length === 1 ? ' device' : ' devices');
    const box = h('div', { class: 'card' }, h('div', { class: 'line' }, avatar(link), h('p', null, name)), h('p', { class: 'meta' }, state));
    if (!link.revoked) box.append(
      h('div', { class: 'actions' }, button('Copy link', async () => {
        try { await navigator.clipboard.writeText(url); report('Link copied.'); }
        catch { report('Could not copy link.'); }
      }), button('Show QR', () => {
        try { showQR(box, url); } catch { report('Link too long for QR. Copy the link instead.'); }
      }), button('Revoke', async () => {
        try { await api.revoke(link.lid); await refresh(); }
        catch { report('Could not revoke link.'); }
      })),
      h('p', { class: 'meta' }, `Anyone holding ${name}'s link posts as ${name}. Send it privately.`));
    return box;
  }
  async function refresh() {
    try { list.replaceChildren(...(await api.list()).map(card)); }
    catch { report('Could not load personal links.'); }
  }
  refresh();
  return h('div', null, form, list, h('p', { class: 'meta' }, 'Anyone with the shared review link can also review (they pick a name and colour).'));
}
