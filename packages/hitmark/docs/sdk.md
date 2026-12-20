# hitmark SDK

Install with `npm install -D hitmark`. The [quick start](../README.md) mounts the overlay in a Vite app. Importing the module is safe during server rendering; call `mountHitmark()` only in the browser, after `document.body` exists.

## React and Next.js

Render this client component once near the root. The cleanup handles unmounts while the import is pending, including React Strict Mode. For Vite, replace the environment check with `if (!import.meta.env.DEV) return;`.

```tsx
'use client';

import { useEffect } from 'react';
import type { HitmarkHandle } from 'hitmark';

export function DevHitmark() {
  useEffect(() => {
    if (process.env.NODE_ENV !== 'development') return;
    let disposed = false;
    let handle: HitmarkHandle | undefined;
    void import('hitmark').then(({ mountHitmark }) => {
      if (!disposed) handle = mountHitmark({ projectKey: 'billing' });
    }).catch(console.error);
    return () => {
      disposed = true;
      handle?.destroy();
    };
  }, []);
  return null;
}
```

Keep the dynamic import inside a build-time development check. A runtime check alone can still ship the SDK in a production chunk.

## Without a bundler

Copy `node_modules/hitmark/dist/hitmark.min.js` into a local static directory. The classic script mounts itself and exposes `window.__hitmark`.

```html
<script src="/hitmark.min.js" data-companion="off" defer></script>
```

Unlike the module, the classic script can contact the local companion by default. Keep `data-companion="off"` for browser-only use or specify a loopback URL. A strict content security policy must allow the script source.

## Working with notes

| Shortcut | Action |
| --- | --- |
| C | Click to pin a point or drag to mark an area. Drag a pin's dot to move it. |
| S | Pick elements. Shift-click to add more, then press Enter. |
| T | Edit text in place. Enter saves a before/after note; Esc cancels. |
| Cmd/Ctrl+Enter | Save a note. Paste, drop or attach files up to 50 MB each. |
| Shift+C | Run the selected copy target. |
| E | Download a ZIP with `notes.md`, `batch.json` and attachments. |
| L | Open notes and history. |
| H | Toggle marks. Hold the period key to peek underneath. |
| Alt+D / Alt+Shift+D | Collapse the toolbar / hide the entire overlay. Repeat to restore. |

Letter shortcuts work with the toolbar expanded and focus outside text fields.

A round spans routes on the same origin. Copy keeps pins in place. After adding notes, choose between copying only new notes and copying all. Use **This route only** in the Copy menu to narrow the selection.

After a reload or re-render, **Review** steps through possible fixes. Choose **Resolve** or **Not fixed**. Detection compares selectors, visible text and size; position or colour alone may not trigger it. **Complete round** archives notes to History and can carry unresolved notes forward.

Notes and attachments live in browser storage. Different ports, hostnames and browser profiles have separate stores. Tabs don't synchronize. Export a ZIP before clearing site data.

## Optional companion

```sh
npx hitmark serve
```

Open `http://127.0.0.1:4999/` for the bookmarklet or `/demo/` for a sample page. To use the companion from the module, pass `mountHitmark({ companion: true })`. For another port, use `npx hitmark serve --port 5001` and `companion: 'http://127.0.0.1:5001'`.

**Copy for chat** writes Markdown and rich HTML. With the companion, it can also save attachments locally and include absolute paths. **Copy with file paths** saves the batch to the inbox. **Copy files** puts files on the macOS pasteboard. Chat and ZIP export work without a server.

Keep the server on loopback. `HITMARK_HOME` overrides `~/.hitmark`, which contains `config.json` and the default `inbox/`. `allowOrigins` extends the local origin list. Set `allowFileOrigin` to `false` if you don't need `file://` support: a null origin can also come from a sandboxed iframe.

## Module API

`mountHitmark({ projectKey, companion, targets })` takes an optional options object. Use a stable, nonempty `projectKey` to separate projects sharing an origin. This is not access control. Repeated mounts return the active handle; call `destroy()` before changing options.

- Await `handle.ready` before reading `batch()`, `history()`, `round()`, `getMarkdown()` or `getJSON()`.
- `open()`, `close()` and `toggle()` control the toolbar. `show()` and `hide()` control the entire overlay. `setAnnotationsHidden(true)` hides only marks.
- `checkTargets()` checks anchors. `resolve(n)` resolves note number `n`. `completeRound()` starts the archive flow.
- `targets()` lists destinations. Call `copy(targetId, { scope: 'all' })` directly from a click for clipboard access. Use `'new'` for new notes only. Inspect `lastResult` afterward.
- `destroy()` removes the overlay and restores live text edits without deleting saved notes.

### Custom targets

Pass `targets` at mount to restore a saved selection, or register a target on a running handle:

```js
const unregister = handle.registerTarget({
  id: 'plain',
  label: 'Plain text',
  description: 'Copy Markdown without rich HTML',
  icon: 'copy',
  finishes: true,
  requires: null,
  async run(ctx) {
    const text = new Blob([ctx.markdown()], { type: 'text/plain' });
    await ctx.clipboard.write({ 'text/plain': text });
    return { message: 'Copied Markdown' };
  },
});
```

Call `unregister()` to remove the target. For attachments, downloads and cancellation, see the [TypeScript declarations](../src/index.d.ts).
