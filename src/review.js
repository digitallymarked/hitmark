import { profile } from './review-profile.js';
import { publishedNotes } from './review-published.js';
import { manifest, pack, deliver } from './review-delivery.js';
import { ownerStyles } from './review-owner-styles.js';
import { avatar } from './review-links.js';
import { fmtSize } from './format.js';
import { Hitmark, download } from './app.js';
import { h } from './dom.js';
import { validatePacketV2, attachmentName, attachmentType, sha256, MAX_CONTAINER_BYTES } from './review-packet.js';
import { surface, button, status, noteContext } from './review-ui.js';
import { createInbox } from './review-inbox.js';

const activeGuest = Symbol.for('hitmark.guest-review');

function reviewScope({ projectKey, reviewId, buildId } = {}) {
  const scope = { projectKey, reviewId, buildId };
  for (const [key, value] of Object.entries(scope)) {
    if (typeof value !== 'string' || value.length > 96 || !value || /[^A-Za-z0-9._-]/.test(value) || value === '.' || value === '..') {
      throw new TypeError(`${key} must be a safe review identifier.`);
    }
  }
  if (typeof document === 'undefined' || !document.body) throw new Error('Hitmark review needs a browser document with a body.');
  return scope;
}

export function mountReviewInbox(options) {
  return createInbox(reviewScope(options), options);
}

function selectorFor(el) {
  const path = [];
  for (let node = el; node && node !== document.documentElement; node = node.parentElement) {
    if (node.getRootNode() !== document || node.namespaceURI !== 'http://www.w3.org/1999/xhtml' || !/^[a-z][a-z0-9]*$/.test(node.localName)) return null;
    if (!node.parentElement) return null;
    const peers = [...node.parentElement.children].filter((peer) => peer.localName === node.localName);
    path.unshift(peers.length === 1 ? node.localName : `${node.localName}:nth-of-type(${peers.indexOf(node) + 1})`);
  }
  if (!path.length) return null;
  const selector = `html > ${path.join(' > ')}`;
  return selector.length <= 512 ? selector : null;
}

function packetRoute(route) {
  if (/#!?\//.test(route)) throw new Error('This note is on a hash-routed screen. Only pathname-based routes can be shared.');
  return route.split(/[?#]/, 1)[0];
}

function draftEntries(batch) {
  return batch.annotations.filter((ann) => !ann.resolved).flatMap((ann) => {
    const selectors = ann.reviewSelectors?.length ? ann.reviewSelectors : [null];
    const { point, area, edit } = ann;
    const urlText = /\b[a-z][a-z0-9+.-]*:\/\/|\b(?:mailto|tel|data|blob):|(?:^|\s)(?:\/\/\S|\/\S*[?#]\S)/i;
    if (edit && [edit.nodeBefore, edit.nodeAfter].some((text) => urlText.test(text))) {
      throw new Error('Remove the link text suggestion to share this draft. URLs aren’t included in shared text suggestions.');
    }
    return selectors.map((selector, index) => ({
      refs: index === 0 ? ann.attachments : [],
      note: {
        id: index === 0 ? ann.id : `${ann.id}-${index + 1}`, kind: ann.kind, route: packetRoute(ann.route), note: ann.note, viewport: ann.reviewViewport,
        ...(point ? { point: { x: point.x, y: point.y } } : {}),
        ...(area ? { area: { x: area.x, y: area.y, w: area.w, h: area.h } } : {}),
        ...(selector ? { selector } : {}),
        ...(edit ? { edit: { before: edit.segment.before, after: edit.segment.after } } : {}),
        attachments: [],
      },
    }));
  });
}

function receiverConfig(receiver) {
  if (!receiver) return null;
  const { url, token } = receiver;
  const parsed = new URL(url);
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
  if (!(parsed.protocol === 'https:' || (parsed.protocol === 'http:' && loopback)) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new TypeError('Use an HTTPS receiver or a loopback HTTP receiver without credentials, query or fragment.');
  }
  if (typeof token !== 'string' || !token || !/^[A-Za-z0-9._~+\/=-]+$/.test(token)) throw new TypeError('The receiver needs a valid bearer token.');
  return { url, token };
}

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function localGuestId(scope) {
  const storageKey = `hitmark:guest-id:${JSON.stringify([scope.projectKey, scope.reviewId])}`;
  try {
    const saved = localStorage.getItem(storageKey);
    if (saved && /^[a-f0-9]{32}$/.test(saved)) return saved;
    const next = newId();
    localStorage.setItem(storageKey, next);
    return next;
  } catch {
    return newId();
  }
}

function fileTag({ type, name }) {
  if (/svg|xml|html/i.test(type)) return 'FILE';
  if (type.startsWith('image/')) return 'IMG';
  if (type.startsWith('video/')) return 'VID';
  if (type === 'application/pdf' || /\.pdf$/i.test(name)) return 'PDF';
  if (type === 'text/markdown' || /\.(md|markdown)$/i.test(name)) return 'MD';
  return /^(text\/|application\/json)/.test(type) || /\.(txt|csv|json)$/i.test(name) ? 'TXT' : 'FILE';
}

const guestStyles = `
.guest .profile { top:12px; bottom:auto; padding:4px; gap:0; max-width:calc(100vw - 32px); flex-wrap:wrap; }
@media (max-width:600px) { .guest .profile { top:auto; bottom:84px; } }
.profile button { background:transparent; border:none; min-width:0; }
.profile button span:last-child { overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.guest .identity { width:min(340px, calc(100vw - 24px)); }
.identity svg { width:100%; display:block; margin:12px auto; }
.identity .primary { width:100%; margin-top:8px; min-height:36px; }
.guest .opt-in { background:var(--surface); padding:6px 8px; border-radius:7px; cursor:pointer; }
.opt-in strong { font-size:11px; }
.opt-in input { flex:none; }
.guest .launch:not(.profile) { min-height:42px; padding-inline:16px; }
`;

export function mountGuestReview(options) {
  const scope = reviewScope(options);
  const receiver = receiverConfig(options.receiver);
  window[activeGuest]?.destroy();
  const life = new AbortController();
  const { signal } = life;
  const launch = button('Add feedback', start, { class: 'launch', disabled: true });
  let published, preview;
  const instance = new Hitmark({ projectKey: scope.projectKey, guest: {
    scope, selector: selectorFor, share: openShare, fileTag, isIdle: () => !launch.hidden,
    isDialogOpen: () => published?.open || !!ui.shell.querySelector('dialog[open]'),
    showReactions: ann => published?.showReactions(ann),
  } });
  instance.host.setAttribute('data-review-idle', '');
  const ui = surface();
  const user = profile(ui.shell, scope, localGuestId(scope), options.identity, signal, () => {
    published?.identityChanged();
    if (!user.current && launch.hidden) {
      instance.closeActive(true, true);
      instance.setMode(null);
      instance.host.setAttribute('data-review-idle', '');
      launch.hidden = false;
      for (const ann of instance.batch.annotations) instance.unapplyEdit(ann);
      published?.layout(true);
    }
  });
  ui.shell.classList.add('owner', 'guest');
  ui.shell.append(h('style', null, ownerStyles + guestStyles), launch, user.bar);
  const handle = {
    ready: Promise.all([instance.ready, user.restore()]).then(() => {
      if (signal.aborted) return;
      launch.disabled = false;
      if (options.state) published = publishedNotes(ui.shell, instance, user, scope, options, signal);
    }),
    destroy() {
      if (signal.aborted) return;
      life.abort();
      for (const dialog of ui.shell.querySelectorAll('dialog[open]')) dialog.close();
      instance.destroy();
      ui.destroy();
      if (window[activeGuest] === handle) delete window[activeGuest];
    },
  };
  window[activeGuest] = handle;
  return handle;

  function start() {
    if (!user.current) return user.edit(start);
    launch.hidden = true;
    instance.host.removeAttribute('data-review-idle');
    instance.setHiddenAll(false);
    instance.setCollapsed(false);
    instance.applyEdits();
    published?.layout(true);
    instance.btn.point.focus({ preventScroll: true });
  }

  function openShare(batch) {
    if (preview?.open) return;
    if (!user.current) return user.edit(() => openShare(batch));
    const message = status();
    const list = h('ol', { class: 'list' });
    const close = button('Close', () => dialog.close(), { autofocus: true });
    const header = h('div', { class: 'header' }, h('h2', { id: 'hitmark-share-title' }, 'Share feedback'), close);
    const dialog = h('dialog', { 'aria-labelledby': 'hitmark-share-title' }, header);
    const save = button('Download feedback', () => finish(false), { class: receiver ? null : 'primary' });
    const send = receiver ? button('Send feedback', () => finish(true), { class: 'primary' }) : null;
    const byline = h('div', { class: 'line', style: { flexWrap: 'wrap' } });
    const switchUser = button('Not you?', () => { dialog.close(); user.forget(); }, { hidden: user.current.via !== 'link' });
    const edit = button('Edit name and colour', () => user.edit(identify));
    const reactions = published?.queued() || [];
    const budget = h('p', { class: 'meta', 'aria-live': 'polite' });
    const sentAt = new Date().toISOString();
    const request = new AbortController();
    const choices = [];
    let entries, pending = false;
    function identify() {
      byline.replaceChildren(avatar(user.current), h('span', { class: 'grow' }, 'Reviewing as ' + user.current.name), switchUser, edit);
    }
    function total() {
      return choices.reduce((sum, { att, include }) => sum + (include.checked ? att.size : 0), 0);
    }
    function updateBudget() {
      budget.textContent = (total() / 1048576).toFixed(1) + ' MB of 250 MB';
    }
    try {
      entries = draftEntries(batch);
      if (!entries.length && !reactions.length) throw new Error('Add a note first. It will appear here before you share.');
      validatePacketV2({ ...manifest(scope, user.current, entries.map(e => e.note), reactions, sentAt), submissionId: 'preview' });
      identify();
      for (const entry of entries) {
        const card = h('li', { class: 'card' }, noteContext(entry.note),
          !entry.note.selector && ['element', 'text'].includes(entry.note.kind) ? h('p', { class: 'meta' }, 'This target has no portable location. The owner can read the note but cannot replay its mark.') : null);
        for (const att of entry.refs) {
          const name = attachmentName(att.name);
          const include = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Include ' + name, onchange: updateBudget });
          choices.push({ att, include, entry });
          card.append(h('label', { class: 'opt-in' }, include, h('strong', null, fileTag(att)),
            h('span', { class: 'grow', dir: 'auto' }, name), h('span', { class: 'meta' }, fmtSize(att.size))));
        }
        list.append(card);
      }
      if (reactions.length) list.append(h('li', { class: 'card' }, 'Queued reactions · ' + reactions.map(r => r.emoji + ' ' + r.op).join(', ')));
      updateBudget();
      dialog.append(byline, list, budget, h('p', { class: 'meta' },
        !receiver ? 'Download saves a file on this device. Share it privately with the owner.'
          : options.state ? 'Sent notes are visible to the owner and to other reviewers of this review (with your name and colour). Attachments go to the owner only.'
            : 'Send uploads your notes, name, colour and included files to the configured receiver.'),
        h('div', { class: 'actions' }, save, send));
    } catch (error) {
      message.textContent = error.message;
    }
    dialog.append(message);
    preview = dialog;
    ui.shell.append(dialog);
    signal.addEventListener('abort', () => request.abort(), { signal: request.signal });
    dialog.onclose = () => {
      request.abort();
      dialog.remove();
      if (!signal.aborted && preview === dialog && launch.hidden) instance.go.focus({ preventScroll: true });
    };
    dialog.showModal();

    async function finish(upload) {
      if (pending) return;
      pending = true;
      const disabled = [save, send, edit, switchUser, ...choices.map(c => c.include)].filter(Boolean);
      disabled.forEach(element => { element.disabled = true; });
      message.textContent = 'Preparing feedback file…';
      try {
        if (total() > MAX_CONTAINER_BYTES) throw new Error('Feedback exceeds 250 MB. Uncheck some files.');
        const files = new Map();
        const notes = new Map(entries.map(entry => [entry, { ...entry.note, attachments: [] }]));
        const included = choices.filter(c => c.include.checked);
        for (const [i, { att, entry }] of included.entries()) {
          request.signal.throwIfAborted();
          message.textContent = 'Preparing file ' + (i + 1) + ' of ' + included.length + '…';
          const blob = await instance.store.getBlob(att.id);
          if (!blob) throw new Error('A file is missing. Uncheck it to share the other feedback.');
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const hash = await sha256(bytes);
          files.set(hash, bytes);
          notes.get(entry).attachments.push({ name: attachmentName(att.name), type: attachmentType(att.type), size: bytes.length, sha256: hash });
        }
        const packet = manifest(scope, user.current, [...notes.values()], reactions, sentAt);
        const { zip, submissionId } = await pack(packet, files);
        if (!dialog.open || request.signal.aborted) return;
        if (!upload) {
          download(zip, scope.reviewId + '-' + submissionId.slice(0, 8) + '.hitmark');
          message.textContent = 'Feedback file downloaded. Your draft is still here.';
          return;
        }
        message.textContent = 'Sending feedback · ' + fmtSize(zip.size) + '…';
        await deliver(receiver, user.current, zip, request.signal);
        message.textContent = 'Feedback sent. Your draft is still here.';
        published?.poll();
      } catch (error) {
        if (dialog.open) message.textContent = error.message;
      } finally {
        if (dialog.open) disabled.forEach(element => { element.disabled = false; });
        pending = false;
      }
    }
  }
}
