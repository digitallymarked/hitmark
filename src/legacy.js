import { mountHitmark } from './index.js';

const DEFAULT_COMPANION = 'http://127.0.0.1:4999';
const OFF = /^(off|none|false|0)$/i;

function companionUrl(script) {
  if (window.HITMARK_COMPANION === false) return null;
  const cfg = window.HITMARK_COMPANION || window.DIAL_NOTES_COMPANION || script?.dataset.companion;
  if (cfg && OFF.test(String(cfg).trim())) return null;
  if (cfg) return String(cfg).replace(/\/$/, '');
  try {
    if (script?.src) {
      const u = new URL(script.src);
      if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname)) return u.origin;
    }
  } catch {}
  return DEFAULT_COMPANION;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const companion = companionUrl(document.currentScript);
  const mount = () => (window.__hitmark = mountHitmark({ companion }));
  try {
    Object.defineProperty(window, '__dialNotes', { get: () => window.__hitmark, configurable: true });
  } catch {}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
}