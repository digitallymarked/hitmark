import { Hitmark, download } from './app.js';
import { h } from './dom.js';
import { validatePacket, MAX_PACKET_BYTES } from './review-packet.js';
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
  return createInbox(reviewScope(options), options.loadPackets);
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

async function encodeReference(blob, index) {
  if (!blob) throw new Error('A reference is missing. Uncheck it to share the other feedback.');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  return { name: `reference-${index + 1}.${blob.type === 'image/png' ? 'png' : 'jpg'}`, type: blob.type, data: btoa(binary) };
}

function previewReference(att, index, instance) {
  const include = h('input', { type: 'checkbox' });
  const img = h('img', { alt: `Reference ${index + 1}`, hidden: true });
  instance.urlFor(att).then((src) => { if (src) img.src = src, img.hidden = false; }).catch(() => {});
  return { include, node: h('div', null, h('label', { class: 'opt-in' }, include, `Include reference ${index + 1} (${att.type === 'image/png' ? 'PNG' : 'JPEG'})`), img) };
}

export function mountGuestReview(options) {
  const scope = reviewScope(options);
  const receiver = receiverConfig(options.receiver);
  window[activeGuest]?.destroy();
  const guestId = localGuestId(scope);
  const ui = surface();
  const life = new AbortController();
  const launch = button('Add feedback', start, { class: 'launch', disabled: true });
  let preview, previousBody, previousId;
  const instance = new Hitmark({ projectKey: scope.projectKey, guest: {
    scope, selector: selectorFor, share: openShare, isIdle: () => !launch.hidden, isDialogOpen: () => !!preview?.open,
  } });
  instance.host.setAttribute('data-review-idle', '');
  ui.shell.append(launch);
  const handle = {
    ready: instance.ready.then(() => { if (!life.signal.aborted) launch.disabled = false; }),
    destroy() {
      if (life.signal.aborted) return;
      life.abort();
      preview?.close();
      instance.destroy();
      ui.destroy();
      if (window[activeGuest] === handle) delete window[activeGuest];
    },
  };
  window[activeGuest] = handle;
  return handle;

  function start() {
    launch.hidden = true;
    instance.host.removeAttribute('data-review-idle');
    instance.setHiddenAll(false);
    instance.setCollapsed(false);
    instance.placeToolbar();
    instance.applyEdits();
    instance.btn.point.focus({ preventScroll: true });
  }

  async function submissionId(packet) {
    const body = JSON.stringify(packet);
    if (crypto.subtle) {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)));
      return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
    }
    if (body !== previousBody) previousBody = body, previousId = newId();
    return previousId;
  }

  function openShare(batch) {
    if (preview?.open) return;
    const title = h('h2', { id: 'hitmark-share-title' }, 'Share feedback');
    const input = h('input', { type: 'text', maxlength: 80, autocomplete: 'off' });
    const message = status();
    const list = h('ol', { class: 'list' });
    const intro = h('p', { class: 'meta' }, 'Only what’s listed here is shared. Images are excluded unless you include them.');
    const close = button('Close', () => dialog.close(), { autofocus: true });
    const header = h('div', { class: 'header' }, title, close);
    const dialog = h('dialog', { 'aria-labelledby': 'hitmark-share-title' }, header, intro);
    const save = button('Download feedback', () => finish(false), { class: receiver ? null : 'primary' });
    const send = receiver ? button('Send feedback', () => finish(true), { class: 'primary' }) : null;
    const body = (notes) => ({ version: 1, ...scope, guestId, submissionId: 'preview', name: input.value.trim(), notes });
    let entries;
    let pending = false;
    let request;
    try {
      entries = draftEntries(batch);
      if (!entries.length) throw new Error('Add a note first. It will appear here before you share.');
      validatePacket(body(entries.map(({ note }) => note)));
      for (const entry of entries) {
        entry.options = entry.refs.map((att, index) => ({ att, ...previewReference(att, index, instance) }));
        list.append(h('li', { class: 'card' }, noteContext(entry.note),
          !entry.note.selector && ['element', 'text'].includes(entry.note.kind) ? h('p', { class: 'meta' }, 'This target has no portable location. The owner can read the note but cannot replay its mark.') : null,
          entry.options.map(({ node }) => node)));
      }
      dialog.append(list, h('label', { class: 'field' }, 'Name (optional)', input), h('div', { class: 'actions' }, save, send));
    } catch (error) {
      intro.hidden = true;
      message.textContent = error.message;
    }
    dialog.append(message);
    preview = dialog;
    ui.shell.append(dialog);
    dialog.addEventListener('close', () => {
      request?.abort();
      dialog.remove();
      if (!life.signal.aborted && preview === dialog) instance.go.focus({ preventScroll: true });
    }, { once: true });
    dialog.showModal();

    async function finish(upload) {
      if (pending) return;
      pending = true;
      request = new AbortController();
      const disabled = [save, send, input, ...entries.flatMap(({ options }) => options.map(({ include }) => include))].filter(Boolean);
      disabled.forEach((element) => { element.disabled = true; });
      message.textContent = upload ? 'Sending feedback…' : 'Preparing feedback file…';
      try {
        let total = 0;
        let referenceIndex = 0;
        const notes = [];
        for (const entry of entries) {
          const attachments = [];
          for (const { include, att } of entry.options) {
            if (!include.checked) continue;
            total += Math.ceil(att.size / 3) * 4;
            if (total > MAX_PACKET_BYTES) throw new Error('The packet exceeds 20 MiB. Uncheck some references.');
            attachments.push(await encodeReference(await instance.store.getBlob(att.id), referenceIndex++));
          }
          notes.push({ ...entry.note, attachments });
        }
        const packet = validatePacket(body(notes));
        packet.submissionId = await submissionId(packet);
        validatePacket(packet);
        if (life.signal.aborted || request.signal.aborted || !dialog.open) return;
        const json = JSON.stringify(packet);
        if (!upload) {
          download(new Blob([json], { type: 'application/json' }), `${scope.reviewId}-${packet.submissionId.slice(0, 8)}.hitmark`);
          message.textContent = 'Feedback file downloaded. Your draft is still here.';
          return;
        }
        let response, result;
        const timeout = setTimeout(() => request.abort(), 15000);
        try {
          response = await fetch(receiver.url, {
            method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${receiver.token}` }, body: json,
            credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer', signal: request.signal,
          });
          if (response.ok) result = await response.json().catch(() => null);
        } catch {
          throw new Error('Couldn’t reach the receiver. Try again or download the file.');
        } finally {
          clearTimeout(timeout);
        }
        if (!response.ok || result?.ok !== true || typeof result.receipt !== 'string' || !result.receipt.trim()) {
          throw new Error([401, 403, 410].includes(response.status) ? 'This send link has expired or been revoked. Download the file instead.' : 'The receiver did not confirm delivery. Try again or download the file.');
        }
        message.textContent = 'Feedback sent. Your draft is still here.';
      } catch (error) {
        if (dialog.open) message.textContent = error.message;
      } finally {
        if (dialog.open) disabled.forEach((element) => { element.disabled = false; });
        pending = false;
      }
    }
  }
}
