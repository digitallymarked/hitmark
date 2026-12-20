# hitmark

Point at your running UI, annotate it, and hand the round to your coding agent.

hitmark is a drop-in browser overlay for localhost pages, preview builds and static HTML files. Drop numbered pins, drag areas, pick elements or edit text in place, attach reference files, then copy the whole round as Markdown for an LLM. Pins stay on the page after you copy, get flagged when the code under them changes, and leave when you resolve them.

**Website: [hitmark.dev](https://hitmark.dev)**

[Quick start](#quick-start) · [Frameworks](#frameworks) · [Using hitmark](#using-hitmark) · [Copy targets](#copy-targets) · [Companion](#companion) · [API](#api) · [Guest review](#guest-review) · [Limitations](#known-limitations)

- Typed ESM package plus a self-contained classic script (`dist/hitmark.js`). Zero runtime dependencies.
- All UI lives in an open Shadow DOM with a `!important` `:host` reset, so host CSS can't reach it and its CSS can't leak out.
- Never contacts a server unless you opt in to the local [companion](#companion). No screen capture, no automatic sending.

## Quick start

Install it as a dev dependency:

```sh
npm install -D hitmark
```

Mount it once in your browser entry, after `document.body` exists. This Vite example loads hitmark only in development, so normal production builds don't include it:

```js
if (import.meta.env.DEV) {
  let disposed = false;
  let hitmark;

  void import('hitmark').then(({ mountHitmark }) => {
    if (!disposed) hitmark = mountHitmark({ projectKey: 'billing-app' });
  }).catch(console.error);

  import.meta.hot?.dispose(() => {
    disposed = true;
    hitmark?.destroy();
  });
}
```

Start your dev server. The toolbar appears in the bottom corner. Press **C** and click to drop a pin, type a note, then press **⇧C** to copy the round and paste it into your agent.

Use one stable `projectKey` per project, not per route or per run. Requires a browser for the overlay and Node.js 18+ for the CLIs.

## Frameworks

### Vite (vanilla, React, Vue, Svelte)

Use the Quick start snippet in your browser entry. To include hitmark in a preview build as well, widen the guard to `import.meta.env.DEV || import.meta.env.VITE_HITMARK_PREVIEW === '1'`, then:

- **Preview build:** `VITE_HITMARK_PREVIEW=1 npm run build`. The flag must be set at build time. Don't deploy this artifact as production.
- **Production build:** leave the flag unset. With the guard around the dynamic import and no other hitmark imports, Vite drops hitmark from the output. A runtime check alone can stop the mount but still ship the chunk. To confirm, `rg -l hitmark-overlay dist` should find nothing.

### React and Next.js App Router

Render one client component near the app root (for Next.js, from the root layout). The `disposed` flag covers React StrictMode's double effects and unmounts before the import resolves.

```tsx
'use client';

import { useEffect } from 'react';
import type { HitmarkHandle } from 'hitmark';

export function DevHitmark() {
  useEffect(() => {
    if (process.env.NODE_ENV === 'development' || process.env.NEXT_PUBLIC_HITMARK_PREVIEW === '1') {
      let disposed = false;
      let hitmark: HitmarkHandle | undefined;
      void import('hitmark').then(({ mountHitmark }) => {
        if (!disposed) hitmark = mountHitmark({ projectKey: 'billing-app' });
      }).catch(console.error);

      return () => {
        disposed = true;
        hitmark?.destroy();
      };
    }
  }, []);
  return null;
}
```

For Vite React, use the Vite guard instead of `process.env`. For Next.js, give the preview flag a build-time default in `next.config.mjs` so an unset flag becomes the literal `'0'`:

```js
export default {
  env: {
    NEXT_PUBLIC_HITMARK_PREVIEW: process.env.NEXT_PUBLIC_HITMARK_PREVIEW === '1' ? '1' : '0',
  },
};
```

Set `NEXT_PUBLIC_HITMARK_PREVIEW=1` for `next build` to get a preview, and leave it unset for production; a normal Turbopack build then has no hitmark code in `.next/static`. Check your own output with other bundlers. If your build stage omits dev dependencies, install them there anyway, even though the branch is eliminated.

### Script tag, no bundler

The package ships a classic build that mounts itself and exposes the handle as `window.__hitmark`. Copy `node_modules/hitmark/dist/hitmark.js` (or `hitmark.min.js`) into a local-only static folder and load it:

```html
<script src="/hitmark.js" data-companion="off" defer></script>
```

- `data-companion="off"` keeps hitmark from contacting the companion, so a page that can't reach `127.0.0.1` gets no failed requests or local-network prompts. Omit it to use the companion at `http://127.0.0.1:4999`, or set `data-companion="http://127.0.0.1:4997"` for another port. Setting `window.HITMARK_COMPANION` (a URL, `'off'` or `false`) before the script runs does the same.
- Loaded from the companion itself (`<script src="http://127.0.0.1:4999/hitmark.js" defer></script>`), it uses that companion automatically.
- Loading it twice doesn't mount a second toolbar. Pages with a strict CSP `script-src` need a script source that the policy allows.

### Bookmarklet

Run the [companion](#companion), open `http://127.0.0.1:4999/` and drag the **hitmark** button to your bookmarks bar, or save this URL as a bookmark:

```text
javascript:(()=>{if(window.__hitmark){window.__hitmark.toggle();return}const s=document.createElement('script');s.src='http://127.0.0.1:4999/hitmark.js?'+Date.now();s.onerror=()=>alert('hitmark: companion not running at http://127.0.0.1:4999 (npx hitmark serve)');document.documentElement.appendChild(s)})()
```

Clicking it again toggles the toolbar.

## Using hitmark

| Mode | How |
| --- | --- |
| **Point** (**C**) | Click to drop a numbered pin at that exact pixel. Drag to draw an area. Click inside a saved area to open its note; a drag inside it draws a nested area. **⌥-click** ignores areas. |
| **Element** (**S**) | Hover shows a box-model highlight and a selector chip. Click to pick, **Shift/⌥-click** to multi-select, **Enter** to write the note. Arrow keys walk the DOM. |
| **Edit text** (**T**) | Click or select text and type the new copy in place. **Enter** saves a before/after **Text edit** note, **Esc** cancels. Only that text node changes; links and buttons don't fire while editing. **Revert** undoes it. |
| **Describe** | Type in the note popover. Paste, drop or attach files up to 50 MB each (images, video, PDF, Markdown…). Small text files travel inline in the copy. Attachments are references you supply; hitmark never captures the screen. |
| **Move** | Drag a pin's dot or an area's badge. **Esc** cancels, **⌘Z** / **Ctrl+Z** undoes. |
| **Copy** (**⇧C**) | Runs the chosen [copy target](#copy-targets). ▾ picks another one. |

### Rounds

Everything you annotate goes into the current round, stored in IndexedDB across reloads.

1. **Copy** leaves every pin in place and marks the round *copied*. Notes added afterwards are tagged *New since copy*, and the next copy offers **Copy only new** or **Copy all**. Pin numbers stay the same in chat and on the page.
2. When code changes (reload, HMR or re-render), each note's anchor is compared with its fingerprint: selector, visible text and size. Changed targets get an amber *changed, check it* dot. Missing targets move to **Detached** and come back if the element reappears. Nothing is cleared automatically.
3. When copied notes look fixed, a non-modal prompt offers **Review** (step through with **Resolve** / **Not fixed**) and **Resolve all** for text edits the page now shows.
4. **Resolve** a note from its popover or list row, or press **R** on a focused pin. **Complete round** archives it to **History** and starts the next one, optionally carrying unresolved notes over.

Undo and redo cover adding, editing, moving, deleting, resolving and clearing notes: up to 50 steps per round, in memory only.

### Routes

One round covers the whole origin. Each note remembers its route (path and query, plus the hash for hash routers). hitmark follows `pushState`, `replaceState`, `popstate` and `hashchange` without changing their behaviour, and shows only the current route's marks. The list groups notes by route, numbers are global, and Copy groups notes under `## /route` headings. **This route only** in the Copy menu limits the copy to the current route.

### Keyboard

Single-letter shortcuts work while the toolbar is expanded and focus isn't in a text field.

| Key | Action |
| --- | --- |
| ⌥D | Collapse or expand the toolbar. Drag the logo, or press Shift + arrow keys on it, to move it to another corner. |
| ⌥⇧D | Hide everything until pressed again. Remembered per origin. |
| H | Hide or show annotations. Hold **.** to peek under them. |
| C · S · T | Point · Element · Edit text |
| L | Notes and history |
| ⇧C or ⌘⇧C | Copy with the chosen target |
| E | Export .zip |
| Tab, Enter, R | Focus a pin, open its note, resolve it |
| ⌘↵ · Esc | Save · cancel a note. Esc also closes panels and leaves the current mode. |
| ⌘Z · ⇧⌘Z (Ctrl+Z · Ctrl+Y on Windows/Linux) | Undo · redo |

On narrow screens a compact toolbar keeps Point, Element, Edit text and Copy, and moves the rest into **More**. Touch targets are 44px on touchscreens.

### Theme

The toolbar, menus and popovers take the inverse of the page's theme (dark on light pages, light on dark pages), so they never blend in. Marks drawn on the page follow the page's own theme. hitmark reads the painted background first, then explicit signals (`dark`/`light` classes, `data-theme` and similar attributes, `color-scheme`), and re-checks live when they change (full order in `src/theme.js`). Override it under **Theme** at the bottom of the Copy menu. Animations are removed under `prefers-reduced-motion`; `prefers-reduced-transparency` and `prefers-contrast: more` get solid surfaces.

## Copy targets

| Target | Needs | Result |
| --- | --- | --- |
| **Copy for chat** (default) | nothing | Markdown as `text/plain` and HTML with images inlined. With the companion running, attachments are also saved to disk and the Markdown points at their absolute paths. |
| **Copy with file paths** | companion | Saves `notes.md`, `batch.json` and `attachments/` to the companion's inbox and copies Markdown with absolute paths, for agents that read local files. |
| **Copy files** | companion on macOS | Saves the batch and puts `notes.md` and every attachment on the pasteboard as files. |
| **Export .zip** | nothing | Downloads `notes.md`, `batch.json` and `attachments/` as a zip. |

Every note in the copy includes a selector that is verified to match exactly one element, the element's text, computed style and box. Points in padding or gaps report the nearest element and an insertion point; areas list what they cover or overlap; text edits include the original HTML, a diff and the exact before/after strings. An excerpt:

````markdown
# UI feedback (hitmark)

- Page: `http://127.0.0.1:4998/demo/`
- Route: `/demo/`
- Viewport: 1920×963 @1x, light scheme, scrolled to y=0
- Round: 1

## 2. Text edit on p "Manage your plan, usage and invoices."

- Type: Text edit
- Selector: `main > p.lede`
- Element: `<p class="lede">`
- Computed style: color #6b7280 · background #fafafa (from `body`) · font -apple-system 15px/22.5px weight 400 · letter-spacing normal
- HTML before the edit: `<p class="lede">Manage your plan, usage and invoices.</p>`

```diff
- Manage your plan, usage and invoices.
+ Your plan, seats and invoices in one place.
```

## 3. Point on section (background), near li "Email support within 24h"

**Note:** Add payment methods here

- Type: Point
- Where: page (510, 493) · viewport (510, 493)
- Nearest element (8px away):
  - Selector: `#plan > ul.features > li:nth-of-type(4)`
  - Text: "Email support within 24h"
- Insertion point: inside `#plan`, between `#plan > ul.features` (ends 8px above) and `#plan > div.actions` (starts 16px below). New content for this note goes there.
````

To add your own target, see [`registerTarget`](#custom-targets).

## Companion

The companion is an optional, zero-dependency local server. It serves the classic script and bookmarklet, and enables the targets that need the filesystem or the macOS pasteboard.

```sh
npx hitmark serve                      # http://127.0.0.1:4999
npx hitmark serve --port 4997 --host 127.0.0.1
```

Opt in from the package with `mountHitmark({ companion: true })` (port 4999) or a base URL such as `companion: 'http://127.0.0.1:4997'`. Without it, **Copy for chat** and **Export .zip** still work. When enabled, hitmark checks the companion only when the Copy menu opens or a copy runs, and never polls.

Its home is `~/.hitmark/` (override with `HITMARK_HOME`). The first run creates `~/.hitmark/config.json`:

```json
{ "port": 4999, "host": "127.0.0.1", "inboxDir": "~/.hitmark/inbox", "allowOrigins": [], "allowFileOrigin": true, "maxUploadMB": 500 }
```

Its `/api` endpoints accept only localhost origins and any listed in `allowOrigins`. `allowFileOrigin` admits `Origin: null` (`file://` pages, but also sandboxed iframes); set it to `false` if you don't need it. Never expose the companion beyond loopback.

## API

### `mountHitmark(options?)`

Importing `hitmark` is SSR-safe; call `mountHitmark` in a browser after `document.body` exists. It returns a `HitmarkHandle`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `projectKey` | `string` | shared legacy store | Isolates notes, history, attachments and preferences within one origin. Not an access-control boundary. |
| `companion` | `boolean \| string \| null` | off | `true` for `http://127.0.0.1:4999`, or a companion base URL. |
| `targets` | `CopyTarget[]` | none | Custom copy targets, registered before the saved target choice is restored. |

Repeated calls return the same live handle, so the first call's options win. To change options, `destroy()` the handle and mount again. `destroy()` is synchronous, safe before `ready` and safe to repeat; it removes the overlay, releases route hooks, restores text it edited and keeps saved notes.

### `HitmarkHandle`

| Member | Description |
| --- | --- |
| `ready` | Promise for the initial storage load. Await it before reading rounds or copying. |
| `open()` · `close()` · `toggle()` | Expand, collapse or toggle the toolbar. |
| `show()` · `hide()` | Show or hide all hitmark UI. |
| `setAnnotationsHidden(hidden)` | Hide or show pins, areas and edit markers. |
| `batch()` · `history()` · `round()` | Current round, archived rounds, round status. |
| `getMarkdown()` · `getJSON()` | The current round as Markdown or a JSON string. |
| `copy(targetId?, { scope })` | Run a copy target. `scope` is `'new'` or `'all'`. Call it directly from a click for clipboard targets. |
| `resolve(n)` · `completeRound()` | Resolve note `n`; archive the round. |
| `checkTargets()` | Re-run change detection now. |
| `selectorFor(element)` | The unique selector hitmark would record for an element. |
| `getBlob(id)` | An attachment's bytes. |
| `targets()` · `registerTarget(target)` | List copy targets; add one. |
| `lastResult` · `version` | Result of the last copy; package version. |
| `destroy()` | Unmount. See above. |

### Custom targets

```js
const unregister = hitmark.registerTarget({
  id: 'linear',
  label: 'Copy as Linear issue',
  description: 'Title + body',
  icon: 'copy',
  finishes: true,     // mark the copied notes as copied
  requires: null,     // or 'companion' / 'companion-mac'
  async run(ctx) {
    // Write to the clipboard before the first await to keep user activation.
    await ctx.clipboard.write({ 'text/plain': new Blob([ctx.markdown()], { type: 'text/plain' }) });
    return { message: 'Copied for Linear', detail: `${ctx.batch.annotations.length} notes` };
  },
});
```

`ctx` provides `batch`, `names` (attachment id → file name), `markdown()`, `html()`, `json()`, `files()`, `getBlob()`, `clipboard.write()`, `companion.check()`, `companion.save()`, `download(blob, name)`, `slug`, `stamp` and `signal` (aborted on destroy). `unregister()` removes the target from this mount. Full types ship in `src/index.d.ts`.

## Guest review

`hitmark/review` lets someone without your tooling review a preview build and send feedback back as a portable `.hitmark` file, with an optional temporary upload receiver. It is a separate, opt-in entry point; mount it instead of the regular overlay on the guest page.

```js
const scope = { projectKey: 'acme', reviewId: 'billing', buildId: 'preview-42' };

// Guest page
const { mountGuestReview } = await import('hitmark/review');
const guest = mountGuestReview(scope);

// Owner page
const { mountReviewInbox } = await import('hitmark/review');
const owner = mountReviewInbox(scope);
```

Use the same scope on both pages. For temporary delivery, pass `receiver: { url, token }` to the guest and a `loadPackets: async () => packets` callback to the inbox. Keep the token out of URLs, logs and committed code. Packets hold up to 100 notes and 20 MiB, with opt-in PNG/JPEG references of up to 5 MiB each.

Try the two-person demo with `npx hitmark-review demo`. Receiver setup, limits, retention and the trust model are in `docs/guest-review.md` in this package.

## Storage and privacy

- Notes, history and attachments live in the browser (IndexedDB and localStorage) for the current origin. `localhost`, `127.0.0.1`, other ports and other browser profiles each have separate storage. Two tabs editing the same project aren't synchronized.
- Saved notes survive a quick reload or HMR, but this isn't a backup against crashes or storage limits. Use **Export .zip** for a portable copy.
- Attachments only leave the browser through a copy target you run.

## Migrating from Dial Notes

hitmark was previously called Dial Notes. Old bookmarklets and script tags keep working: the companion still serves `/dial-notes.js`, `window.__dialNotes` points at `window.__hitmark`, and `DIAL_NOTES_HOME`, `DIAL_NOTES_PORT` and `window.DIAL_NOTES_COMPANION` are still read. On first run the companion copies `~/.dial-notes` to `~/.hitmark`, and the overlay copies the old `dial-notes` browser data once per origin. Old data is never deleted.

## Known limitations

- Change detection compares selector, visible text and size, not position or style. A colour change that keeps the size isn't flagged. HMR is detected through the DOM mutations it causes.
- Text edits change one text node or input value at a time and aren't reconciled with frameworks: if React or Vue re-renders the node, the note is flagged instead of re-applied.
- In Point, Element and Edit text modes a transparent layer covers the page, so page hover effects don't fire.
- **Copy for chat** HTML images depend on the paste target. Videos are referenced by name, and images over 8 MB aren't inlined.
- **Copy files** is macOS only.
- Component names come from React fibers (best effort, minified in production), `data-component` or `data-sentry-component`.
- Automated tests run in Chromium. Safari and Firefox aren't covered by the test suite.

## License

MIT © 2026 Mark Markov
