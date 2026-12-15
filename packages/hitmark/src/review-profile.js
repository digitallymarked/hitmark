import { h } from './dom.js';
import { button, status } from './review-ui.js';
import { avatar, qrImage, swatches } from './review-links.js';
import { validIdentity } from './review-identity.js';

function typedLink({ id, name, color }) {
  const bytes = new TextEncoder().encode(JSON.stringify({ id, name, color }));
  return '#i=' + btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function parseTyped(value) {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/'));
  const { id, name, color } = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0))));
  return { id, name, color, via: 'typed' };
}

function valid(value) {
  return typeof value?.id === 'string' && /^[a-f0-9]{32}$/.test(value.id) && validIdentity(value.name, value.color)
    && (value.via === 'typed' || (value.via === 'link' && typeof value.token === 'string' && !!value.token));
}

export function profile(shell, scope, guestId, api, signal, changed) {
  const key = 'hitmark:reviewer:' + JSON.stringify([scope.projectKey, scope.reviewId]);
  let current;
  const chip = button('', () => edit(), { class: 'line', 'aria-haspopup': 'dialog', title: 'Edit name and colour' });
  function forget() {
    save(null);
    edit();
  }
  const switchUser = button('Not you?', forget);
  const phone = button('Continue on phone', handoff);
  const bar = h('div', { class: 'launch line profile', hidden: true }, chip, switchUser, phone);

  function save(value) {
    current = value;
    try {
      if (value) localStorage.setItem(key, JSON.stringify(value));
      else localStorage.removeItem(key);
    } catch { /* The current visit still works without storage. */ }
    bar.hidden = !value;
    switchUser.hidden = value?.via !== 'link';
    if (value) chip.replaceChildren(avatar(value), h('span', { dir: 'auto' }, 'Reviewing as ' + value.name));
    changed();
  }

  async function restore() {
    const match = /^#([ri])=(.*)$/.exec(location.hash);
    if (!match) {
      let saved;
      try { saved = JSON.parse(localStorage.getItem(key)); } catch {}
      if (valid(saved)) save(saved);
      return;
    }
    history.replaceState(history.state, '', location.origin + location.pathname + location.search);
    const [, kind, token] = match;
    try {
      let value;
      if (kind === 'r') {
        const { rid, name, color } = await api.verify(token);
        value = { id: rid, name, color, via: 'link', token };
      } else value = parseTyped(token);
      if (!valid(value)) throw new Error();
      if (!signal.aborted) save(value);
    } catch {
      if (signal.aborted) return;
      save(null);
      edit(null, 'This link is invalid, revoked or expired. Enter your name to continue.');
    }
  }

  function show(title, ...children) {
    const dialog = h('dialog', { class: 'identity', 'aria-label': title },
      h('div', { class: 'header' }, h('h2', null, title), button('×', () => dialog.close(), { 'aria-label': 'Cancel' })), children);
    shell.append(dialog);
    dialog.onclose = () => dialog.remove();
    dialog.showModal();
    return dialog;
  }

  function edit(done, warning) {
    const name = h('input', { type: 'text', required: true, maxlength: 80, autocomplete: 'name', autofocus: true, value: current?.name || '' });
    const colors = swatches(current?.color);
    const form = h('form', null, warning && h('p', { role: 'status' }, warning),
      h('label', { class: 'field' }, 'Name', name),
      'Colour', h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Colour' }, colors),
      h('button', { type: 'submit', class: 'primary' }, current ? 'Save changes' : 'Continue'));
    const dialog = show(current ? 'Edit name and colour' : "Who's reviewing?", form);
    name.oninput = () => name.setCustomValidity('');
    form.onsubmit = event => {
      event.preventDefault();
      const color = colors.find(c => c.checked).value;
      if (!validIdentity(name.value.trim(), color)) {
        name.setCustomValidity('Enter a name of 1 to 80 characters.');
        return name.reportValidity();
      }
      save({ ...(current || { id: guestId, via: 'typed' }), name: name.value.trim(), color });
      dialog.close();
      done?.();
    };
  }

  function handoff() {
    const url = location.origin + location.pathname + (current.via === 'link' ? '#r=' + current.token : typedLink(current));
    const message = status();
    let code;
    try { code = qrImage(url); } catch { message.textContent = 'Link too long for QR. Copy the link instead.'; }
    show('Continue on phone', code,
      h('p', null, "Carries your name and reviewer ID. Doesn't carry drafts on this computer. Send them from here."),
      h('div', { class: 'actions' }, button('Copy link instead', async () => {
        try { await navigator.clipboard.writeText(url); message.textContent = 'Link copied.'; }
        catch { message.textContent = 'Could not copy the link.'; }
      })), message);
  }

  return { bar, restore, edit, forget, get current() { return current; }, get id() { return current?.id || guestId; } };
}
