// Copy-target registry. A target is a small object:
//
//   {
//     id: 'chat',                       // unique id, stored as the user's choice
//     label: 'Copy for chat',           // menu + split-button label
//     description: 'Markdown + images', // one line under the label
//     icon: 'copy',                     // name from src/icons.js
//     finishes: true,                   // true = marks the round (and the notes sent) as copied; never clears it
//     requires: null | 'companion' | 'companion-mac',
//     run(ctx) -> Promise<{ message, detail? }>
//   }
//
// IMPORTANT: if run() writes to the clipboard it must call ctx.clipboard.write(...) before its
// first `await`, passing promises for anything slow. Browsers only allow clipboard writes during
// the click's user activation; ClipboardItem accepts promises so the data can resolve later.
// See README "Writing a target" and src/app.js makeContext() for everything ctx offers.

const targets = new Map();

export function registerTarget(t) {
  if (!t || !t.id || typeof t.run !== 'function') throw new Error('dial-notes: a target needs an id and a run(ctx) function');
  targets.set(t.id, { finishes: true, requires: null, icon: 'copy', description: '', ...t });
  return () => targets.delete(t.id);
}

export const getTargets = () => [...targets.values()];
export const getTarget = (id) => targets.get(id);
