// Site chrome: theme switch, copy buttons, tabs and the two page-level live demos.

const THEME_KEY = 'hitmark-site:theme';
type Theme = 'system' | 'light' | 'dark';

function readTheme(): Theme {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === 'light' || t === 'dark' ? t : 'system';
  } catch {
    return 'system';
  }
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === 'system') delete root.dataset.theme;
  else root.dataset.theme = theme;
  try {
    if (theme === 'system') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {}
  for (const input of document.querySelectorAll<HTMLInputElement>('input[name="site-theme"]')) {
    input.checked = input.value === theme;
  }
}

function effectiveTheme(): 'light' | 'dark' {
  const t = document.documentElement.dataset.theme;
  if (t === 'light' || t === 'dark') return t;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

applyTheme(readTheme());
document.querySelector('[data-theme-switch]')?.addEventListener('change', (event) => {
  const value = (event.target as HTMLInputElement).value as Theme;
  applyTheme(value);
});
for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-flip-theme]')) {
  btn.addEventListener('click', () => applyTheme(effectiveTheme() === 'dark' ? 'light' : 'dark'));
}

// Copy buttons on code blocks.
for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
  btn.addEventListener('click', async () => {
    const block = btn.closest('.code');
    const code = block?.querySelector('pre code')?.textContent ?? '';
    try {
      await navigator.clipboard.writeText(code);
      btn.textContent = 'Copied';
    } catch {
      btn.textContent = 'Press ⌘C';
      const range = document.createRange();
      const node = block?.querySelector('pre code');
      if (node) {
        range.selectNodeContents(node);
        const sel = getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
    }
    setTimeout(() => (btn.textContent = 'Copy'), 1600);
  });
}

// Tabs, following the WAI-ARIA APG pattern: arrows move and select, Home/End jump.
for (const root of document.querySelectorAll<HTMLElement>('[data-tabs]')) {
  const tabs = [...root.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
  const select = (tab: HTMLButtonElement, focus = true) => {
    for (const t of tabs) {
      const on = t === tab;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(t.getAttribute('aria-controls') ?? '');
      if (panel) panel.hidden = !on;
    }
    if (focus) tab.focus();
  };
  for (const tab of tabs) {
    tab.addEventListener('click', () => select(tab, false));
    tab.addEventListener('keydown', (event) => {
      const i = tabs.indexOf(tab);
      let next: HTMLButtonElement | undefined;
      if (event.key === 'ArrowRight') next = tabs[(i + 1) % tabs.length];
      else if (event.key === 'ArrowLeft') next = tabs[(i - 1 + tabs.length) % tabs.length];
      else if (event.key === 'Home') next = tabs[0];
      else if (event.key === 'End') next = tabs[tabs.length - 1];
      if (next) {
        event.preventDefault();
        select(next);
      }
    });
  }
}

// Break this page's CSS: hostile global rules, including ones aimed at the overlay host.
// The overlay's Shadow DOM and :host reset keep it unchanged.
const HOSTILE = `
  html { font-size: 22px !important; }
  *:not(hitmark-overlay) { font-family: "Comic Sans MS", "Chalkboard SE", Papyrus, cursive !important; letter-spacing: 0.06em !important; text-transform: uppercase !important; border-radius: 0 !important; }
  p, li, h1, h2, h3, h4, span, a, code, kbd, button { color: #ff00aa !important; }
  section, article, figure, .code, .mock, .callout { background: #fff36b !important; outline: 4px dashed #00a37a !important; }
  button, .btn { background: #6b00ff !important; color: #ffffff !important; border: 3px solid #00e5ff !important; }
  *::before { content: "\\2605  " !important; }
  hitmark-overlay, [data-hitmark] { display: none !important; opacity: 0 !important; transform: scale(3) rotate(8deg) !important; filter: blur(8px) !important; }
  :host { display: none !important; }
`;
for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-hostile]')) {
  btn.addEventListener('click', () => {
    let style = document.getElementById('hostile-css');
    const on = !style;
    if (on) {
      style = document.createElement('style');
      style.id = 'hostile-css';
      style.textContent = HOSTILE;
      document.head.append(style);
    } else {
      style?.remove();
    }
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-hostile]')) {
      b.setAttribute('aria-pressed', String(on));
    }
  });
}
