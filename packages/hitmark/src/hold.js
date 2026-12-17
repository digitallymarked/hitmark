import { prefersReducedMotion } from './dom.js';

const DURATION = 800;

function vibrate(ms) {
  try { navigator.vibrate?.(ms); } catch {}
}

// A full hold arms the action. Only the matching release can commit it.
export function bindHold(button, { start, cancel, commit, hint }) {
  const status = button.querySelector('.hold-status');
  // The fixed-items prompt can replace its buttons even after the fill is full.
  const observer = new MutationObserver(() => {
    if (!button.isConnected) abort();
  });
  let down;
  let began;
  let frame;
  let full;
  let reduced;
  let ignoreClick = false;
  const paint = (fraction) => button.style.setProperty('--progress', fraction * 100 + '%');
  const advance = () => {
    const fraction = Math.min(1, (performance.now() - began) / DURATION);
    if (!reduced) paint(fraction);
    if (fraction < 1) frame = requestAnimationFrame(advance);
    else if (!full) {
      full = true;
      status.textContent = 'Release ✓';
      vibrate(10);
    }
  };
  const stop = (release = false) => {
    if (!down) return;
    cancelAnimationFrame(frame);
    const fraction = Math.min(1, (performance.now() - began) / DURATION);
    if (release && !full && fraction === 1) advance();
    const success = release && full;
    ignoreClick = success || !release;
    const id = down.pointerId;
    down = null;
    observer.disconnect();
    window.removeEventListener('blur', abort);
    if (id != null && button.isConnected && button.hasPointerCapture(id)) button.releasePointerCapture(id);
    status.textContent = '';
    button.removeAttribute('data-holding');
    if (success || reduced) paint(0);
    else {
      const end = performance.now() + 200;
      const rewind = () => {
        const left = Math.max(0, (end - performance.now()) / 200);
        paint(fraction * left * left);
        if (left) frame = requestAnimationFrame(rewind);
      };
      rewind();
    }
    if (success) {
      vibrate(20);
      commit(id == null ? 'keyboard' : 'pointer');
    } else cancel();
  };
  const abort = () => stop();
  const begin = (e) => {
    if (down) return;
    ignoreClick = true;
    if (!start(abort)) return;
    down = e;
    observer.observe(button.getRootNode(), { childList: true, subtree: true });
    if (e.pointerId != null) {
      try { button.setPointerCapture(e.pointerId); } catch {} // synthetic pointers
    }
    window.addEventListener('blur', abort);
    cancelAnimationFrame(frame);
    began = performance.now();
    full = false;
    reduced = prefersReducedMotion();
    button.dataset.holding = '';
    const coarse = e.pointerType === 'touch' || matchMedia('(pointer: coarse)').matches;
    button.dataset.variant = reduced ? 'still' : coarse ? 'ring' : 'fill';
    if (reduced) status.textContent = 'Keep holding…';
    advance();
  };
  button.addEventListener('contextmenu', (e) => e.preventDefault());
  button.addEventListener('blur', abort);
  button.addEventListener('pointerdown', (e) => {
    if (e.button === 0) begin(e);
  });
  const moved = (e) => Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 10;
  button.addEventListener('pointermove', (e) => {
    if (down?.pointerId === e.pointerId && moved(e)) abort();
  });
  button.addEventListener('pointerup', (e) => {
    if (down?.pointerId === e.pointerId) stop(!moved(e));
  });
  for (const type of ['pointercancel', 'lostpointercapture']) button.addEventListener(type, (e) => {
    if (down?.pointerId === e.pointerId) abort();
  });
  for (const type of ['keydown', 'keyup']) button.addEventListener(type, (e) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) {
      if (down?.key === e.key) abort();
      return;
    }
    if (type === 'keydown') {
      if (!e.repeat) begin(e);
    } else if (down?.key === e.key) stop(true);
  });
  button.addEventListener('click', (e) => {
    e.preventDefault();
    if (!ignoreClick && !down) hint();
    ignoreClick = false;
  });
}
