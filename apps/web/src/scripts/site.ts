// Site chrome: the Human / Agent switch, copy buttons and tabs.

const choices = document.querySelectorAll<HTMLInputElement>('input[name="audience"]');
function syncAudience() {
  const agent = location.hash === '#agent' || /^\/agent\/?$/.test(location.pathname);
  document.title = agent ? 'hitmark: agent guide' : 'hitmark: point at your UI, hand the notes to your agent';
  for (const input of choices) input.checked = input.value === (agent ? 'agent' : 'human');
}
for (const input of choices) {
  input.addEventListener('change', () => {
    const path = input.value === 'agent' ? '/agent' : '/';
    history.pushState(null, '', path + location.search);
    syncAudience();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    const choice = choices[event.key === 'Home' ? 0 : choices.length - 1];
    choice.focus();
    choice.click();
  });
}
window.addEventListener('popstate', syncAudience);
window.addEventListener('hashchange', syncAudience);
window.addEventListener('pageshow', syncAudience);

// Copy buttons on code blocks.
for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
  btn.addEventListener('click', async () => {
    const node = btn.closest('.code')?.querySelector('pre code');
    try {
      await navigator.clipboard.writeText(node?.textContent ?? '');
      btn.textContent = 'Copied';
    } catch {
      btn.textContent = 'Press ⌘C';
      if (node) getSelection()?.selectAllChildren(node);
    }
    setTimeout(() => (btn.textContent = 'Copy'), 1600);
  });
}

// Copy icons on highlighted code: copy the snippet in the visible panel, confirm or explain a failure.
const pasteKey = /mac|iphone|ipad/i.test(navigator.platform) ? '⌘C' : 'Ctrl+C';
for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-copy-code]')) {
  const card = btn.closest('.code-card')!;
  const note = card.querySelector<HTMLElement>('[data-copy-note]')!;
  let timer = 0;
  btn.addEventListener('click', async () => {
    const node = card.querySelector('pre code');
    const text = [...(node?.querySelectorAll('.line') ?? [])].map((line) => line.textContent).join('\n');
    clearTimeout(timer);
    try {
      await navigator.clipboard.writeText(text);
      btn.dataset.state = 'done';
      note.textContent = 'Copied';
    } catch {
      btn.dataset.state = 'fail';
      note.textContent = `Couldn’t copy. Press ${pasteKey}.`;
      if (node) getSelection()?.selectAllChildren(node);
    }
    timer = window.setTimeout(() => {
      delete btn.dataset.state;
      note.textContent = '';
    }, btn.dataset.state === 'fail' ? 4000 : 1600);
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
