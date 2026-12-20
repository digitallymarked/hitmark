// Copy-target registry. A target is a small object:
//
//   {
//     id: 'chat',                       // unique id, stored as the user's choice
//     label: 'Copy',                    // menu + split-button label
//     description: 'Markdown + images', // one line under the label
//     icon: 'copy',                     // name from src/icons.js
//     finishes: true,                   // true = marks the round (and the notes sent) as copied; never clears it
//     requires: null | 'companion' | 'companion-mac',
//     run(ctx) -> CopyResult | void | Promise<CopyResult | void>
//   }
//
// Throw, reject or return { ok: false, message } on failure. Returning void signals success.
// IMPORTANT: if run() writes to the clipboard it must call ctx.clipboard.write(...) before its
// first `await`, passing promises for anything slow. Browsers only allow clipboard writes during
// the click's user activation; ClipboardItem accepts promises so the data can resolve later.
// See README "Writing a target" and src/app.js makeContext() for everything ctx offers.

function normalize(t) {
  if (!t || !t.id || typeof t.run !== 'function') throw new Error('hitmark: a target needs an id and a run(ctx) function');
  return { finishes: true, requires: null, icon: 'copy', description: '', ...t };
}

export function createRegistry(builtins, custom = []) {
  const defaults = new Map(builtins.map((t) => [t.id, normalize(t)]));
  const targets = new Map();
  const register = (t) => {
    const target = normalize(t);
    const { id } = target;
    targets.set(id, target);
    return () => targets.get(id) === target && targets.delete(id);
  };
  custom.forEach(register);
  return {
    register,
    get: (id) => targets.get(id) || defaults.get(id),
    list: () => [...new Map([...defaults, ...targets]).values()],
  };
}
