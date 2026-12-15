import { h } from './dom.js';
import { button } from './review-ui.js';
import { layOutPins, placeFor, notePanel, noteHeader, positionPanel } from './review-pins.js';
import { reactionRow } from './review-reactions.js';
import { manifest, pack, deliver } from './review-delivery.js';

export function publishedNotes(shell, instance, profile, scope, { state, receiver, pollMs = 10000 }, signal) {
  const pins = h('div', { class: 'pins' });
  const panel = notePanel();
  const notice = h('div', { class: 'notices', role: 'status', 'aria-live': 'polite' });
  const items = new Map(), pending = new Map();
  let selected, row, trigger, frame, polling, revision = 0, viewer = profile.id;
  const draft = button('', () => open(draft.item, draft), { class: 'act', hidden: true });
  instance.popThumbs.after(draft);
  shell.prepend(pins, panel, notice);
  const position = () => { if (selected) positionPanel(panel, selected, trigger); };
  const resize = new ResizeObserver(position);
  resize.observe(panel);
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
  for (const type of ['scroll', 'resize', 'popstate', 'hashchange', 'load']) {
    window.addEventListener(type, schedule, { signal, capture: true, passive: true });
  }
  window.navigation?.addEventListener('currententrychange', schedule, { signal });
  window.addEventListener('keydown', event => {
    if (selected && event.key === 'Escape' && !shell.querySelector('dialog[open]')) {
      event.preventDefault();
      close(true);
    }
  }, { signal });
  window.addEventListener('pointerdown', event => {
    if (!event.composedPath().includes(panel)) close();
  }, { signal });
  window.addEventListener('focus', poll, { signal });
  document.addEventListener('visibilitychange', poll, { signal });
  const timer = setInterval(poll, pollMs);
  signal.addEventListener('abort', () => {
    clearInterval(timer);
    cancelAnimationFrame(frame);
    observer.disconnect();
    resize.disconnect();
  }, { once: true });
  poll();

  function schedule(event) {
    if (frame || signal.aborted) return;
    frame = requestAnimationFrame(() => { frame = 0; layout(event.type !== 'scroll'); });
  }

  function layout(measure) {
    const placed = [];
    const local = new Set();
    if (!instance.guest.isIdle()) {
      for (const ann of instance.batch.annotations) {
        if (ann.resolved) continue;
        local.add(ann.id);
        ann.reviewSelectors?.forEach((_, i) => { if (i) local.add(ann.id + '-' + (i + 1)); });
      }
    }
    for (const item of items.values()) {
      item.position = item.note.mine && local.has(item.id) ? null : placeFor(item.note).position;
      if (item.position) placed.push(item);
      else item.pin?.node.remove();
    }
    layOutPins(pins, placed, measure, open);
    if (selected && !selected.position && trigger !== draft) close();
    if (instance.active) showReactions(instance.active.ann);
    position();
  }

  function showReactions(ann) {
    draft.item = [...items.values()].find(item => item.note.mine && item.id === ann.id);
    draft.hidden = !draft.item;
    if (draft.item) draft.textContent = 'Reactions ' + draft.item.reactions.map(r => r.emoji + ' ' + r.count).join(' ');
  }

  function open(item, anchor = item.pin.control) {
    close();
    selected = item;
    trigger = anchor;
    item.pin?.node.setAttribute('data-active', '');
    pins.setAttribute('data-reading', '');
    row = reactionRow(emoji => react(item, emoji));
    row.update(item.reactions);
    panel.replaceChildren(...noteHeader(item, () => close(true)), row.node);
    panel.hidden = false;
    position();
    panel.focus({ preventScroll: true });
  }

  function close(focus) {
    if (!selected) return;
    selected.pin?.node.removeAttribute('data-active');
    pins.removeAttribute('data-reading');
    panel.hidden = true;
    panel.replaceChildren();
    selected = row = null;
    if (focus) trigger.focus({ preventScroll: true });
  }

  async function poll() {
    if (polling || signal.aborted || document.visibilityState !== 'visible') return;
    polling = true;
    const start = revision;
    try {
      const snapshot = await state(viewer);
      if (signal.aborted || start !== revision) return;
      const hidden = new Set(snapshot.resolved);
      const old = new Set(items.keys());
      for (const note of snapshot.notes) {
        const { ref, author } = note;
        if (hidden.has(ref)) continue;
        old.delete(ref);
        const item = items.get(ref) || { ref, id: ref.split(':')[1] };
        if (selected === item && JSON.stringify(item.note) !== JSON.stringify(note)) {
          panel.replaceChildren(...noteHeader({ note, author }, () => close(true)), row.node);
        }
        Object.assign(item, { author, note, counts: snapshot.reactions[ref] || [] });
        items.set(ref, item);
      }
      for (const ref of old) {
        const item = items.get(ref);
        if (item === selected) close();
        item.pin?.node.remove();
        items.delete(ref);
      }
      refresh();
    } catch { /* Leave the last published view in place while offline. */ }
    finally {
      polling = false;
      if (start !== revision) poll();
    }
  }

  function refresh() {
    for (const item of items.values()) item.reactions = item.counts.map(r => ({ ...r }));
    for (const { note, op, emoji } of pending.values()) {
      const list = items.get(note)?.reactions;
      if (!list) continue;
      const vote = list.find(r => r.emoji === emoji);
      if (!vote && op === 'add') list.push({ emoji, count: 1, mine: true });
      if (vote && vote.mine !== (op === 'add')) {
        vote.mine = !vote.mine;
        vote.count += vote.mine ? 1 : -1;
        if (!vote.count) list.splice(list.indexOf(vote), 1);
      }
    }
    for (const item of items.values()) item.reactions.sort((a, b) => b.count - a.count);
    if (selected) row.update(selected.reactions);
    layout(true);
  }

  async function react(item, emoji) {
    if (!profile.current) return profile.edit(() => react(item, emoji));
    const key = item.ref + ':' + emoji;
    if (receiver && pending.has(key)) return;
    const mine = item.reactions.some(r => r.emoji === emoji && r.mine);
    const vote = { note: item.ref, emoji, op: mine ? 'remove' : 'add', at: new Date().toISOString() };
    pending.set(key, vote);
    refresh();
    if (!receiver) return;
    const user = profile.current;
    try {
      const { zip } = await pack(manifest(scope, user, [], [vote]));
      await deliver(receiver, user, zip, signal);
      if (pending.get(key) === vote) {
        const next = item.reactions.find(r => r.emoji === emoji);
        item.counts = item.counts.filter(r => r.emoji !== emoji);
        if (next) item.counts.push(next);
      }
    } catch (error) {
      if (!signal.aborted) notice.replaceChildren(h('div', { class: 'toast' }, 'Reaction not sent. ' + error.message,
        button('Hide', () => notice.replaceChildren())));
    } finally {
      if (!signal.aborted && pending.get(key) === vote) {
        pending.delete(key);
        revision++;
        refresh();
        poll();
      }
    }
  }

  return {
    showReactions, layout, poll, get open() { return !!selected; },
    queued: () => receiver ? [] : [...pending.values()],
    identityChanged() {
      if (profile.id === viewer) return;
      viewer = profile.id;
      revision++;
      pending.clear();
      close();
      for (const item of items.values()) item.pin?.node.remove();
      items.clear();
      poll();
    },
  };
}
