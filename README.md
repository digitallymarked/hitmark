<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/hitmark/assets/brand/lockup-dark.svg">
    <img src="packages/hitmark/assets/brand/lockup-light.svg" alt="hitmark" height="40">
  </picture>
</h1>

Pin feedback on your running app and copy it as Markdown for your coding agent. Mark a gap between cards, drag around a chart that needs work or type replacement text right on the page. Each note carries the context your agent needs to find the change.

**[hitmark.dev](https://hitmark.dev)** · [Quick start](#quick-start) · [Using hitmark](#using-hitmark) · [Copy and export](#copy-and-export) · [Frameworks](#frameworks) · [Companion](#companion) · [API](#api) · [Contributing](#contributing)

## Quick start

```sh
npm install -D hitmark
```

In a Vite app, mount once in the browser entry after `document.body` exists. Replace `billing` with a stable key for your app, not the current route.

```js
if (import.meta.env.DEV) {
  const { mountHitmark } = await import('hitmark');
  const handle = mountHitmark({ projectKey: 'billing' });
  import.meta.hot?.dispose(() => handle.destroy());
}
```

Start your dev server. Press **C**, click a spot and type a note like “Align this button with the price above it.” Save with **Cmd/Ctrl+Enter**, then press **Cmd/Ctrl+Enter** again (or **Shift+C**) to copy every open note and paste into your agent. The pin stays on the page so you can check the fix.

To try it without changing your app, run `npx hitmark serve` (Node.js 18+) and open `http://127.0.0.1:4999/demo/`.

## Using hitmark

Expand the toolbar and move focus out of text fields for letter shortcuts. Press **Esc** to cancel an edit, close a panel or leave a mode.

| Mode | How to annotate |
| --- | --- |
| Point · **C** | Click to drop a numbered pin. Drag its dot to move it. **Esc** cancels a drag and **Cmd/Ctrl+Z** undoes a move. |
| Area · **C** | Drag a rectangle around a region. Click inside to reopen the note. In Point mode, drag a saved area to move it, or select it and drag one of its handles to resize it. Alt/Option-drag inside draws a nested area and Alt/Option-click pins through it. With its pin focused, use the arrow keys to move it or Alt/Option+arrows to resize it from the right or bottom edge. Hold Shift for 10px steps. **Esc** cancels a drag. |
| Edit text · **T** | Click into text and type the replacement. Enter saves a before/after note. **Revert** restores the original and removes the edit. This changes the live page, not your source files. |

Paste, drop or attach files in the note composer (up to 50 MB each). Click a pin to edit its note and use **Cmd/Ctrl+Enter** to save. Element notes saved by older versions still open, edit and copy.

### Notes and history

1. Collect notes across routes. Only the current route's marks appear on the page. Press **L** to open **Batch**, grouped by route. Each note keeps its number until you resolve or delete it.
2. Copy. Every Copy, Export or Copy & Resolve includes all open notes across routes, including notes you copied before. Copied pins change style and newer notes are tagged **New since copy**.
3. Check the page after a reload or re-render. hitmark compares selectors, visible text and size. A change in colour or position alone can go unnoticed. Missing targets appear under **Detached**. When hitmark finds possible fixes, choose **Review** and step through them with **Resolve** or **Not fixed**.
4. Resolve a note from its pin or row, or focus its pin and press **R**. It moves to **History** right away. **Resolve all** in the Batch footer moves every open note to History without copying. After you resolve the last open note, numbering starts again at #1.
5. Open **History** to preview where a resolved note was, go to its route or choose **Restore as #N** to reopen it.

Deleting a note or clearing open notes asks you to confirm first. **Undo** brings back resolved, deleted and cleared notes with their files.

### Keyboard

| Shortcut | Action |
| --- | --- |
| Tab to a pin, then Enter or R | Open its note or resolve it |
| Cmd/Ctrl+Enter or Shift+C | Run the selected Copy action on all open notes |
| E (also Cmd+E on Mac) | Export a ZIP |
| L | Open Batch |
| ↑ ↓ / Delete | Move through Batch rows / delete the focused note after confirming |
| H / hold `.` | Toggle marks / peek underneath them |
| Alt/Option+D / Alt/Option+Shift+D | Collapse the toolbar / hide the entire overlay. Repeat to restore. |
| Cmd/Ctrl+Z / Cmd/Ctrl+Shift+Z | Undo / redo the last 50 changes, until reload |

Drag the logo to move the toolbar, or focus it and press Shift+Arrow. On phones, the toolbar shows icons only. When even that does not fit, open **More** to show or hide annotations, open Batch and History, choose a Copy action or change the theme.

## Copy and export

Every action includes all open notes across routes. Choose a default from the **▾** menu next to Copy. Choosing saves it without running it. Click the main button or press **Cmd/Ctrl+Enter** to run it. Press **E** for a one-off ZIP without changing that choice. With no open notes, Copy says so and offers **Copy anyway**.

| Action | What you get |
| --- | --- |
| Copy (`chat`, default) | Markdown and rich HTML. Apps that accept HTML can show inline images up to 8 MB each. With a connected companion, hitmark also saves the batch and includes absolute attachment paths. |
| Export (`zip`) | A download with `notes.md`, `batch.json` and any attachments. Works offline, as does Copy. |
| Copy & Resolve | Runs Copy, then moves notes to History once the copy succeeds. Notes edited or added during the copy stay open. |
| Copy with file paths (`copy('paths')`) | The companion saves the batch in its inbox and copies Markdown with absolute paths for an agent that can read local files. Available from the API, not the menu. |
| Copy files (`copy('files')`) | The companion puts `notes.md` and attachments on the macOS pasteboard as files. Available from the API, not the menu. |

The Markdown includes the page URL and viewport. Notes include selectors and computed styles. A point in a gap can identify the nearest element and where to insert content. Areas list what they cover. Text edits include the original HTML when available and a diff, for example:

```diff
- Manage your plan, usage and invoices.
+ Your plan, seats and invoices in one place.
```

## Frameworks

### Vite (vanilla, React, Vue or Svelte)

Use the quick start in a client entry. Keep the dynamic import inside a build-time guard so production builds can drop it. For a separate preview build, use `import.meta.env.DEV || import.meta.env.VITE_HITMARK_PREVIEW === '1'` and run `VITE_HITMARK_PREVIEW=1 npm run build`. Leave the flag unset for production.

### React and Next.js App Router

Instead of mounting in the entry, render `<DevHitmark />` once near the root, for example in your Next.js root layout. Importing the module is safe during server rendering. The effect mounts only in the browser and handles cleanup if React Strict Mode unmounts before the import finishes.

```tsx
'use client';

import { useEffect } from 'react';
import type { HitmarkHandle } from 'hitmark';

export function DevHitmark() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'development') {
      let disposed = false;
      let handle: HitmarkHandle | undefined;
      void import('hitmark').then(({ mountHitmark }) => {
        if (!disposed) handle = mountHitmark({ projectKey: 'billing' });
      }).catch(console.error);
      return () => {
        disposed = true;
        handle?.destroy();
      };
    }
  }, []);
  return null;
}
```

For Vite React, use `if (import.meta.env.DEV) {` as the guard inside the effect.

### Static HTML

Copy `node_modules/hitmark/dist/hitmark.min.js` to the root of your local static server. The classic script mounts itself and exposes `window.__hitmark`.

```html
<script src="/hitmark.min.js" data-companion="off" defer></script>
```

Keep `data-companion="off"` for browser-only use. Without it, the script uses its own origin if served from loopback, otherwise `http://127.0.0.1:4999`. Set `data-companion` to an explicit loopback URL to override it. Your content security policy must allow the script source.

## Companion

Run `npx hitmark serve` for local file access. Open `http://127.0.0.1:4999/` and drag the **hitmark** bookmarklet to your bookmarks bar to use the overlay without editing a page. Click it again to toggle the toolbar.

For the npm module, pass `companion: true` at mount. To change ports, run `npx hitmark serve --port 5001` and pass `companion: 'http://127.0.0.1:5001'` instead.

Keep the server on loopback. `~/.hitmark/` holds `config.json` and the default `inbox/` (override the home with `HITMARK_HOME`). Add only trusted preview origins to `allowOrigins`. Restart the companion after configuration changes.

Serve local HTML on `localhost` when possible. New configurations reject `Origin: null` by default. If you need companion access from `file://`, set `"allowFileOrigin": true` in `config.json`. This also permits other opaque origins, including sandboxed frames, to read companion status and save batches. Older configurations may already have this enabled. Set it to `false` unless needed.

### Storage and privacy

The module runs in the browser by default. Notes, history, attachments and preferences live in IndexedDB and localStorage. Different hosts, ports and browser profiles have separate stores. Idle tabs with the same `projectKey` refresh when another tab saves, and concurrent saves merge by note. Export open notes before clearing site data.

hitmark doesn't send notes to an agent automatically. Saved notes, copies and ZIPs can include full URLs, including query strings and fragments. Avoid annotating pages with secrets in the URL. Before sharing, check every route for sensitive URLs, page text, HTML, local paths and attachments.

## API

`mountHitmark(options?)` returns a `HitmarkHandle`. Repeated calls return the active handle. To change options, call `handle.destroy()` and mount again.

| Option | Default | Use |
| --- | --- | --- |
| `projectKey` | Shared store on this origin | A nonempty string separates projects and preferences. It isn't access control. |
| `companion` | Off | `true` for the default local server or a base URL for another port. |
| `targets` | No custom targets | Register a `CopyTarget[]` before restoring the saved target choice. |

Await `handle.ready` before reading stored notes or copying. Call clipboard actions directly from a click or key event.

| Handle member | Purpose |
| --- | --- |
| `batch()`, `history()`, `round()` | Read open notes, resolved notes and the numbering group with copy status. |
| `getMarkdown()`, `getJSON()` | Format open notes as a string. |
| `targets()`, `copy('chat')`, `lastResult` | List targets, run one on all open notes and inspect the result. `copy()` runs the selected default. |
| `resolve(n)`, `resolveAll()`, `checkTargets()` | Resolve note number `n` or every open note, or check anchors again. `completeRound()` is a deprecated alias for `resolveAll()`. |
| `copySignature(note)`, `resolveCopied(signatures)` | After a custom copy succeeds, resolve only the notes that haven't changed since it started. |
| `selectorFor(element)`, `getBlob(id)` | Get a selector or load an attachment by ID. |
| `open()`, `close()`, `toggle()` | Control the toolbar. |
| `show()`, `hide()`, `setAnnotationsHidden(true)` | Show or hide the overlay, or hide only the marks. |
| `version`, `destroy()` | Read the SDK version or unmount. Unmounting restores live text edits and keeps saved notes. |

### Custom targets

To copy Markdown without rich HTML, register a target on the handle returned by `mountHitmark()`:

```js
const unregister = handle.registerTarget({
  id: 'plain',
  label: 'Plain text',
  finishes: true,
  async run(ctx) {
    const text = new Blob([ctx.markdown()], { type: 'text/plain' });
    await ctx.clipboard.write({ 'text/plain': text });
    return { message: 'Copied Markdown' };
  },
});
```

`finishes: true` marks the included notes as copied on success. To report a failure, throw or return `{ ok: false, message }`; hitmark then leaves the notes as they were. Custom targets appear in the Copy menu. Call `unregister()` to remove the target. For other formats, use `ctx.html()`, `ctx.json()`, `ctx.files()` or `ctx.download(blob, name)`. `ctx.signal` aborts on unmount. See the [TypeScript declarations](packages/hitmark/src/index.d.ts) for the full context.

## Contributing

Follow the [workspace setup instructions](CONTRIBUTING.md), then run `npm test` from the repository root.

[MIT](LICENSE) · Created by [Mark Markov](https://digitallymarked.com)
