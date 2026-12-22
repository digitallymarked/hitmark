<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/lockup-dark.svg">
    <img src="assets/brand/lockup-light.svg" alt="hitmark" height="40">
  </picture>
</h1>

Point at UI, describe it, attach images, then copy the notes for an LLM. Pins stay on the page until you resolve them.

hitmark is a drop-in overlay for any localhost page or static HTML file. You drop numbered pins on exact points, drag rectangles over areas, or edit text in place. In the regular overlay, notes can include pasted, dropped or picked files: images, videos, PDFs, Markdown, anything up to 50 MB. **Copy** puts all open notes across the project’s routes on your clipboard as Markdown, with inline images for rich text. It leaves pins in place and flags them when the code under them changes. There is no automatic sending.

- A typed ESM package for app integration and a self-contained `dist/hitmark.js` for script tags and bookmarklets. Zero runtime dependencies.
- All UI lives in an open Shadow DOM with a `!important` `:host` reset. Host CSS can't get in and our CSS can't get out. The tests check both directions.
- The look borrows DialKit's dense row panels and follows a Geist-like palette: hairlines, blur, 12–13px type and tabular numbers. The tool chrome is neutral grayscale (near-black primary in light, near-white in dark, gray focus rings with a 2px offset); red (`--hm-annotation*` tokens in `src/css.js`) is reserved for annotations: pins, area rectangles, page highlights. The chrome takes the **inverse of the page's theme** (dark on light pages, light on dark pages; see [Theme](#theme)). Springs run 150–300ms and are dropped under `prefers-reduced-motion`.
- The optional companion (`npm run serve`) is a zero-dependency Node server on port **4999**. It serves the script for the bookmarklet and handles the two targets that need the filesystem or the macOS pasteboard.

## Install / run

This package lives in the hitmark monorepo at `packages/hitmark` (npm workspaces; the website is `apps/web`). Run the commands below from the repository root, which forwards them to this package, or from `packages/hitmark` itself.

```bash
cd ~/Projects/hitmark
npm install            # the SDK's dev deps are only esbuild + @playwright/test; the site's deps stay in apps/web
npm run build          # -> packages/hitmark/dist/hitmark.js, dist/hitmark.min.js
npm run serve          # companion on http://127.0.0.1:4999 (script, demo, /api)
open http://127.0.0.1:4999/demo/
```

The CLI is `hitmark` (`bin/hitmark.mjs`): `hitmark serve` starts the companion. Run `npm run serve` from this clone, or `npm exec -- hitmark serve` from an app where you installed the package locally. It is not published: the npm name is reserved with an empty `0.0.1` placeholder, so don't `npm install hitmark` from the registry.

Companion options: `node bin/hitmark.mjs serve --port 4999 --host 127.0.0.1`. Its home is `~/.hitmark/` (override with `HITMARK_HOME`; the old `DIAL_NOTES_HOME` is still read as a fallback), and it creates `~/.hitmark/config.json` on first run:

```json
{ "port": 4999, "host": "127.0.0.1", "inboxDir": "~/.hitmark/inbox", "allowOrigins": [], "allowFileOrigin": true, "maxUploadMB": 500 }
```

## Try guest review locally

```bash
npm ci
npm run review
```

1. Open the **Reviewer** link (`http://127.0.0.1:4998/`) in one browser window and the **Owner** link (`http://127.0.0.1:4996/`) in another. No account, companion, or pasted token is needed for this demo.
2. In Reviewer, choose **Add feedback**. Press **C** to click a point or drag an area or **T** to suggest visible copy. Save a note, then choose **Share feedback**. Inspect the preview; your name and any attached PNG/JPEG references are optional.
3. Choose **Download feedback** to save a portable `.hitmark` JSON file. In Owner, choose **Open feedback file** and pick it. Or choose **Send feedback** in Reviewer, then **Check inbox** in Owner to load the same packet via the temporary receiver. Importing both paths does not duplicate it.
4. Choose **View on page** to inspect a mark, **Copy for agent** to copy just that note and its context, or **Resolve** / **Reopen** to change its state locally. Imported text suggestions are never applied to the app.

Stop the demo with **Ctrl+C**. The temporary receiver is loopback-only, and expiry stops uploads; accepted files stay in the private session directory printed by the CLI until you remove them. See [Guest review](docs/guest-review.md) for receiver, retention, and revocation details.

### Add guest review to a preview build

Use the opt-in `hitmark/review` subpath on the appropriate client page, after `document.body` exists. Use the same `projectKey`, `reviewId`, and `buildId` on both pages. Mount guest instead of the regular annotation overlay on the guest page. Call `destroy()` when tearing down the mount.

```js
const scope = { projectKey: 'acme', reviewId: 'billing', buildId: 'preview-42' };

// Guest client entry: file-only unless an explicit receiver is configured.
const { mountGuestReview } = await import('hitmark/review');
const guest = mountGuestReview(scope);
await guest.ready;
```

```js
// Owner client entry: file import works with no receiver.
const { mountReviewInbox } = await import('hitmark/review');
const owner = mountReviewInbox(scope);
await owner.ready;
```

For temporary delivery, pass `receiver: { url, token }` to the guest and an owner-controlled `loadPackets: async () => rawPackets` callback to the inbox. The callback runs only on **Check inbox**. Keep the bearer out of URLs, logs, and committed code; don't expose the owner packet source to guests. Only explicitly opted-in PNG/JPEG files travel, each at most 5 MiB, with up to 100 notes and 20 MiB per packet. Do not include sensitive information in feedback or references you choose to share. Review does not capture screenshots.

Drafts and inbox resolution use browser-local storage; moving browsers/origins does not move that state. Preview and replay use pathnames; query and fragment state do not travel, and hash-router and encoded paths aren't supported. Coordinate marks require the recorded viewport size; element and text marks require a unique selector on the same route/build. Different builds are kept apart without replay. Guest text suggestions do not edit form fields or export link text containing URLs.

## Install in another app

**Tarball (recommended):** from the Hitmark clone, build and pack. Then install the archive from your app:

```bash
cd ~/Projects/hitmark
npm ci
npm run pack:sdk       # build + npm pack -w hitmark into ./artifacts

# From your app's root:
npm install -D ~/Projects/hitmark/artifacts/hitmark-0.5.0-rc.1.tgz
```

**Local folder (linked, useful while developing Hitmark):** from your app's root, run `npm install -D --no-install-links ~/Projects/hitmark/packages/hitmark`. Build the clone with `npm ci && npm run build` first if you need its CLI or classic bundles. The archive is a snapshot; rebuilding the clone doesn't update an app that installed the archive. Neither method publishes anything. Absolute `file:` dependencies aren't portable to other machines or CI; keep the install local or use a private artifact path available to every intended installer.

### Vite, including vanilla apps

Put this in your browser entry, after the app has a document body. Select a stable key per project, not per route or per run.

```js
if (import.meta.env.DEV || import.meta.env.VITE_HITMARK_PREVIEW === '1') {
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

- **Dev:** `npm run dev`. Hitmark mounts automatically.
- **Opt-in preview build:** `VITE_HITMARK_PREVIEW=1 npm run build`, then `npm run preview`. The flag must be set at **build** time; do not deploy this artifact as production.
- **Normal production build:** unset the preview flag and run `npm run build`. With the guard around the dynamic import and no other Hitmark imports, Vite eliminates it from the build. A runtime check alone can suppress mounting but still ship the SDK chunk. Check the final output (e.g. `rg -l 'hitmark-overlay' dist`; expect no matches in the normal build).

### React StrictMode and Next.js App Router

Mount one owner near the app root. For Next.js, render this client component once from the root layout; for Vite React, use the Vite flag expression above in the `if`. The cancellation flag handles cleanup before the import resolves; `destroy()` also handles cleanup after mount but before storage loads.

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

In `next.config.mjs`, supply a build-time default so an unset flag is a literal `'0'`, not a runtime check. Merge this into your existing config:

```js
export default {
  env: {
    NEXT_PUBLIC_HITMARK_PREVIEW: process.env.NEXT_PUBLIC_HITMARK_PREVIEW === '1' ? '1' : '0',
  },
};
```

For a Next.js preview, set `NEXT_PUBLIC_HITMARK_PREVIEW=1` for `next build`, then run `next start`. Leave it unset for normal production. The inline guard and config above exclude Hitmark from `.next/static` in a normal Turbopack build; check your own output if you use a different bundler or setup. If the deployment omits dev dependencies before building, install them in the build stage even when the branch will be eliminated. For plain HTML without a bundler, use the classic script below or map `hitmark` to the SDK entry via an import map on a local-only page; the import map also needs the relative `src/` modules to be served together. Don't deploy those files if you want production absence.

### Storage and the companion

- A `projectKey` isolates drafts, history, attachments, toolbar preferences and pending navigation state **within one browser origin**. Use different keys for different repos running at the same `localhost` port. Omitting it uses the original (including migrated) data; setting one starts a separate workspace rather than moving existing notes. Keys are not an access-control boundary. `localhost`, `127.0.0.1`, a different port, or another browser profile have separate storage. Idle tabs for the same key refresh when another tab saves. Concurrent saves merge by note ID. If both tabs edit the same note, the tab saving last keeps its edit. A toast identifies any renumbered notes.
- The SDK never contacts a companion by default, even with legacy window config set. Add `companion: true` to opt in to `http://127.0.0.1:4999`, or pass a base URL such as `companion: 'http://127.0.0.1:4997'`. Start it separately with `npm exec -- hitmark serve`; if it's already running, reuse it. With the companion off, **Copy** and **Export** still work. With it on, explicit copy actions can write to the companion's inbox; browser project isolation does not partition that inbox.
- Saved note metadata is recoverable across a quick reload or HMR while IndexedDB commits, using a localStorage recovery snapshot that is removed on commit. Attachment bytes remain in IndexedDB. This is not a guarantee against browser/process crashes, quota or storage restrictions, or closing the page before an attachment finishes saving. Export a ZIP for a portable backup.

## Classic script tag and bookmarklet

**(a) Script tag**

```html
<script src="http://127.0.0.1:4999/hitmark.js" defer></script>
```

**(b) Bookmarklet.** Start the companion, open http://127.0.0.1:4999/ and drag the "hitmark" button to your bookmarks bar. Or create a bookmark with this URL:

```
javascript:(()=>{if(window.__hitmark){window.__hitmark.toggle();return}const s=document.createElement('script');s.src='http://127.0.0.1:4999/hitmark.js?'+Date.now();s.onerror=()=>alert('hitmark: companion not running at http://127.0.0.1:4999 (npm run serve)');document.documentElement.appendChild(s)})()
```

Clicking it again toggles the toolbar instead of mounting a second copy. Pages with a strict CSP `script-src` may block it; use a script tag allowed by that policy or the package integration.

If you self-host the file (e.g. `public/hitmark.js`), add `data-companion="http://127.0.0.1:4999"` so the companion targets still find the server.

**Hosted pages with no companion.** On a deployed site that can never reach 127.0.0.1, load it with `data-companion="off"` (or set `window.HITMARK_COMPANION = 'off'` / `false` before the script runs). hitmark then sends no companion requests at all (no failed fetches in the console, and no request to 127.0.0.1 that a browser may block or ask local-network permission for on a public site). SDK calls to `copy('paths')` and `copy('files')` show an unavailable message. The image hint reads *use Export*. **Copy**, **Export** and **Copy & Resolve** work as usual.

Opening the built-in Copy menu sends no request. With a companion configured, **Copy** and **Copy & Resolve** check its health when run. Opening the menu also checks health if a listed custom target has `requires` set. Checks are cached for 5 s. hitmark never polls the companion (`tests/companion-off.spec.mjs`).

## Renamed from Dial Notes

hitmark was called Dial Notes. Nothing you set up for the old name breaks:

- **Old bookmarklets and script tags keep working.** The companion still serves `/dial-notes.js` and `/dial-notes.min.js` as aliases of `/hitmark.js` / `/hitmark.min.js` (same file), and `window.__dialNotes` is a getter for `window.__hitmark`. Swap in the bookmarklet above when convenient. `window.DIAL_NOTES_COMPANION` and `DIAL_NOTES_PORT` are read as fallbacks too.
- **Companion data.** On first run, if `~/.hitmark` doesn't exist and `~/.dial-notes` does, the companion copies `~/.dial-notes` to `~/.hitmark` (config + inbox; an `inboxDir` inside the old home is pointed at the new one). The old folder is left in place; delete it yourself once you're happy. Skipped when `HITMARK_HOME` / `DIAL_NOTES_HOME` is set.
- **Overlay data.** The first time hitmark opens on an origin, it copies the old `dial-notes` IndexedDB (drafts, history, attachment blobs) and the `dial-notes:v2:*` localStorage settings (toolbar corner, collapsed state, chosen target) into the `hitmark` stores. It runs once per origin (marker `hitmark:v2:migrated`), never overwrites hitmark data and never deletes the old database.

## The flow: point → describe / attach → Copy

| Step | How |
| --- | --- |
| Point | Press **C** (or the pin button). **Click** drops a numbered pin at that exact pixel. **Drag** draws a rectangle. |
| Move a note | In any mode, drag the pin's dot or the numbered badge of an area or element note. Hover over the dot to see “Drag to move” for your first three moves. **Esc** cancels the drag. To undo a move, press **⌘Z** / **Ctrl+Z** or click **Undo** in the toast. Areas keep their size. Older element notes still open and can be edited. Dragging one anchors it to the element under the drop point. Text edits stay in place. |
| Open an area | Click inside a saved area in any mode, or Tab to its pin and press Enter. In overlapping areas the selected area wins, then the smallest. **⌥-click** (Alt-click) inside an area drops a pin in Point mode or edits text in Edit text mode. Areas take no clicks while the toolbar is collapsed. |
| Move or resize an area | In Point mode, drag a saved area to move it. Select it to reveal eight resize handles. **Esc** cancels a drag. **⌥-drag** (Alt-drag) draws a nested area. With the area's pin focused, use the arrows to move or **⌥** + arrows to resize from the right or bottom. Hold **Shift** for 10px steps. |
| Edit text | Press **T**. Hovering text shows a neutral outline and *Click to edit*. **Click** a word (it is selected), **drag** across text, or select text and press **Enter**; arrow keys + **Enter** work from the keyboard. The text becomes editable in place (`plaintext-only`, only that one text node, so child elements and markup are untouched; inputs edit their value or placeholder). **Enter** / **⌘↩ / Ctrl+Enter** saves, **Esc** cancels, clicking outside saves; **⇧Enter** adds a line only where the element renders newlines. Links and buttons don't navigate or fire while you edit. A change becomes a **Text edit** note: red pin, the edited text keeps a dashed red underline, and the popover shows the before/after with **Revert** (undo with ⌘Z / Ctrl+Z). Editing the same text again updates that note. Edits persist with their notes and are re-applied on reload while the page still shows the *before* text; if it already shows the *after* text the note is flagged *Likely fixed, check it*; a framework re-render that resets it flags *Changed, check it*. The copy has the element's HTML as it was before the edit (children collapsed, ~200 chars) and its parent, a `diff` block, the exact changed segment, and an instruction to replace the *before* string in that element only. When the *before* string appears more than once in the page's visible text (or in `<title>`), the copy says how many times and to change only the one matching the selector/snippet. |
| Describe | Type in the note popover. **⌘V** pastes images, videos or any file (PDF, Markdown, …, max 50 MB each), or drag-drop them, or use **Attach**. Files show as compact cards; small text files (.md, .txt, .json, .css, .html, .csv) travel inline in the copy (first 16 KB), PDFs with their page count. **Copy** warns first when a note has no description (*Add* / *Copy anyway*). |
| Copy | Use ▾ to set the default to **Copy**, **Export** or **Copy & Resolve**. On a compact toolbar, use **More → Copy or export**. Selecting a target saves it across reloads without running it. Click the main button or press **⌘↩ / Ctrl+Enter** (alias **⇧C**) to run it. Each action includes every open note across all routes, even on repeat runs. **Copy & Resolve** moves unchanged notes to **History** after a successful copy. Notes edited or added during the copy stay open. |

Pins re-anchor to the element under them, so they follow scroll, resize and layout changes. If that element is gone, the pin falls back to its recorded page coordinates.

**What the Markdown says about each element.** Every selector is anchored on a stable ancestor (id, `data-testid`-style attribute, or a landmark tag such as `footer`/`nav`/`main` when it is unique), siblings get parallel `:nth-of-type()` paths, and each one is checked with `querySelectorAll(...).length === 1`. Point and Element notes include a **Computed style** line (color, background resolved through transparent ancestors with the ancestor named, first font family, size/line-height, weight, letter-spacing); Area notes include it for the first 3 covered elements. An area that fully contains fewer than two meaningful elements (a narrow box over a table column, a strip over list bullets) is described by what it **overlaps**: the most specific elements it covers significantly (≥40% of the element, ≥50% of the box, or a run of same-shaped siblings/cousins covering ≥30% of the box), collapsed into one selector pattern (`#usage > table > tbody > tr > td:nth-child(3)` ×3 with sample texts), a hint when only an edge is covered (*leading edge only: the first 23px of each, where the ::before bullet / icon sits*), and the nearest common container. A point that lands in a container's padding or gap reports the container, the **nearest element** and an **insertion point** (*between `#plan > ul.features` (ends 8px above) and `#plan > div.actions` (starts 16px below)*). Notes made with an older version are backfilled from the live page on Copy, or marked *Details unavailable (note made with an older version)*.

**Attachments are references.** Everything you paste, drop or pick is a reference you supplied for the note (an example of the desired result, a brief, a spec), and the copy labels it that way. hitmark does not capture the screen. Attachments stored as area captures or screen recordings by older builds still show and copy like any other attachment (their source label says where they came from). Each image thumbnail has a copy button that puts that image on the clipboard as PNG. A point on `body`/`html` or on a container larger than half the viewport is reported as a container (text cut to ~60 chars) plus the **Nearest element**: the closest text or leaf element, preferring anything within 24px and falling back to 160px with the distance stated. The page URL is in backticks so chat apps don't try to fetch it.

### Note numbering and History

Each open note keeps its number. If you resolve or delete #2 of three, the others stay #1 and #3. The next note is #4. The open notes, number counter and History persist in IndexedDB across reloads.

1. **Copy** and **Export** leave every pin and area in place and mark the included notes **Copied**. Pins switch to a white fill with a red ring and arrow. The toast shows the note count, such as *Copied 2 notes*, or the exported filename. New notes are tagged **New since copy**. The next copy includes them alongside the previously copied notes, with their original pin numbers. Only open notes are included.
2. **Code changes come in.** On a page reload and on DOM mutations (HMR, re-renders; debounced 250ms), each note's anchor is compared with its fingerprint (selector + visible text + size; areas compare the text of the covered elements). Nothing is ever cleared automatically. A changed target gets a small amber **changed, check it** dot on its pin and a tag in the list; opening the note clears the dot. A target that can no longer be found moves to the list's **Detached** section with its note and attachments, and comes back if the element reappears.
   **Clear fixed items.** When copied notes are flagged, one calm prompt appears above the toolbar (neutral, non-modal, never takes focus): *3 notes look fixed · 2 fixed · 1 changed*. **Fixed** = a text edit whose *after* text the page now shows (high confidence); **changed** = any other copied note whose target changed. **Review** steps through them by number: each opens at its pin with **Resolve** / **Not fixed** (Not fixed clears the flag and keeps the note). **Resolve all** resolves only the fixed ones, with Undo. The prompt closes when you finish reviewing. **×** dismisses it until something else changes. Resolving a text edit only puts back text that hitmark wrote itself.
3. **Resolve** a note with the check button in its popover or list row, or press **R** on a focused pin. The note moves to **History** immediately. Its pin, area and list row disappear and the open count drops. Choose **Batch and History** on the toolbar to open **Batch** when you have open notes or **History** when you have none. Press **L** to go straight to **Batch**. In the footer, **Resolve all** moves all open notes to History without copying or asking for confirmation. It is disabled when the batch is empty or saving and hidden in guest review. When you resolve the last open note across all routes, numbering restarts at #1.
4. **History** groups archived versions by note. Each row shows the latest text, original round and number (such as *R1 · #3*), when the note was resolved or archived, and any file count. Hover or focus a row to preview its location without scrolling. Click, tap or press **Enter** to keep the marker visible and bring an offscreen spot into view. For a note on another page on the same origin, use **Go to** to visit that page. Choose a version to see its text, files, dates and location. **Restore as #N** shows the number the note will get. Restoring before numbering restarts keeps the original number. Older notes get the next available number. If the note is already open, **Focus note** takes you to it. If the original anchor is missing on this page, the restored note stays in **Detached** until the anchor returns.

**Undo** reopens resolved notes and removes the corresponding snapshots. After numbering restarts, Undo can restore the previous numbering until you make another change. If you’ve made changes since then, use **Restore** in **History** to keep your newer work. After **Copy & Resolve**, Undo keeps the copy record. **Redo** archives the notes again.

To delete a note, choose **Delete** in its popover or press **Delete** on its row in **Batch**. To delete all open notes, press **L** and choose **Clear open notes** (the trash button). Check the note and file counts, then confirm the deletion or choose **Cancel**. Pressing **Esc** or clicking outside also cancels. **Undo** restores the deleted notes and their files. When you remove the last open note, numbering restarts at #1 only if History already contains a note resolved since numbering last restarted. Otherwise the counter continues. With no open notes, **Copy** shows *No notes to copy.* and offers **Copy anyway**.

### Keyboard

| Key | Action |
| --- | --- |
| ⌥D | Click the hitmark logo or press ⌥D to collapse or expand the toolbar. With the logo focused, Enter or Space does the same. Drag the logo in either state to snap to the nearest corner. The collapsed 36px circle shows a red count of unresolved notes. |
| ⌥⇧D | **Hide everything**: the toolbar or circle, pins, areas, text-edit markers and popovers. Text edits stay applied to the page. While hidden hitmark takes no events or shortcuts except ⌥⇧D. Remembered per origin across reloads until shown again with ⌥⇧D, the bookmarklet, or `window.__hitmark.toggle()` / `.show()`. |
| H (or the eye button) | Hide / show annotations: pins, area outlines and text-edit markers. The toolbar stays; text edits stay applied (only their red markers hide). Remembered per origin. While hidden the collapsed circle's count turns into an outlined badge, and starting a new note shows them again. |
| Hold . | Peek: annotations hide while the period key is held and come back on release (a ≤100 ms fade; instant under reduced motion). Ignored while typing. |
| C (or P) | Point / area mode |
| T | Edit text mode: click text (or drag across it, or select it and press Enter; arrow keys + Enter from the keyboard) to edit it in place. Enter / ⌘↩ / Ctrl+Enter saves it as a **Text edit** note, Esc cancels, clicking outside saves. |
| L | Open **Batch** or switch to it from **History** |
| Tab / Enter (on a pin) | Focus a note's pin (an area's rectangle highlights with it) / open the note |
| R (on a focused pin) | Resolve that note |
| ⌘↩ / Ctrl+Enter | Run the selected target (alias ⇧C). |
| E (⌘E on Mac) | **Export** all open notes as a ZIP file |
| ⌘↩ / Ctrl+Enter / Esc | Save / cancel the note |
| ⌘Z / ⇧⌘Z (macOS) · Ctrl+Z / Ctrl+Y or Ctrl+Shift+Z (Windows, Linux) | Undo / redo the last change to your notes: adding a note or text edit, editing a saved note, move, delete, resolve, Resolve all, reopen, revert a text edit, clear. A short toast says what was undone (*Undid: Delete note 3*). The last 50 steps stay in memory until reload or unmount. Ctrl+Z does nothing on macOS. Inside a text field, the note box, a page input or an Edit text session the browser's own undo runs instead, and focus on a page control leaves the key to the page. |
| Esc | Cancel deletion → close panel → close note → leave mode |
| ↑ ↓ / Delete or ⌘⌫ or Ctrl+Backspace | Move through open notes or ask to delete the focused note. |
| Shift + arrow keys on the logo | Move the expanded or collapsed toolbar to the left, right, top or bottom corner. Focus stays on the logo. Plain ← and → move focus between toolbar buttons. |
| Narrow screens | When the full toolbar cannot fit with 16px margins and safe-area insets, the compact toolbar shows the logo, Point, Edit text, Copy (icon only) and **⋯ More**. Open **More** for **Hide annotations** or **Show annotations**, **Batch and History**, **Copy or export** and theme settings. On touchscreens, both the full and compact toolbars use 44px touch targets. hitmark includes those targets when measuring whether the full toolbar fits. All five compact targets fit at 320px with 8px margins. The toolbar refits on resize, rotation and corner changes. Menus, the list panel and the note popover are capped at the viewport width minus 16px. |

Single-letter shortcuts (and the `.` peek) only work while the toolbar is expanded and focus isn't in a text field, the note box or an Edit text session.

### Routes

All pages on the same origin share one set of notes. Every note remembers its route: path + query, plus the hash for hash routers (`#/...`, `#!/...`).

- **Navigation.** hitmark wraps `history.pushState` / `replaceState` (it calls straight through and never changes arguments, state or return values) and listens to `popstate` and `hashchange`. On a route change it closes the popovers, takes the previous route's live text edits off the page, waits for the new view (DOM quiet for 120 ms, at most 1 s) and then shows that route's pins, areas and edit markers. Multi-page sites need nothing special: every full load shows the current route's notes.
- **List.** When notes span multiple routes, the list groups them by route: a section per route with its open-note count, the current route first and marked *here*. Clicking a note on another route goes there and opens it: apps that use the History API get `pushState` + `popstate` (no reload), other sites a normal `location.assign` and the note opens after the load.
- **Numbers** are global across the site, so note 3 is note 3 on every route.
- **Copy** covers every route: the header lists *Routes covered* with a count each, and each route's notes follow under a `## /route` heading with their global numbers (each note's own Markdown is unchanged). JSON carries `route` on every annotation.
- **Count.** The collapsed circle counts unresolved notes across the site; its tooltip says *N here · M on other routes · drag to move* when some are elsewhere.
- **Changed / fixed detection** only checks the current route's notes; notes on other routes are checked when you visit them, so they're never flagged as detached just because you're on another page.
- **Migration.** Older builds kept one draft per route. On first load per origin those drafts are merged into the site draft once: notes in creation order, renumbered, with the old→new numbers kept on the draft (`migrated[].map`); History entries are re-keyed to the origin and their notes get their route. The old drafts are removed in the same transaction.

### Theme

hitmark's chrome (toolbar, collapsed circle, popovers, menus, list panel, toasts, tooltips, the clear-fixed prompt, focus rings) is the **inverse of the host page's theme**, so it never blends into the page. Marks drawn on the page (pins, area and selection outlines, hover outlines, text-edit markers, the selector chip) use the **page's** own theme so they contrast with the page; outlines stay at ≥3:1 against light and dark pages (measured in `tests/theme.spec.mjs`). Annotation red stays red. The OS setting (`prefers-color-scheme`) only matters when the page itself follows it.

Chrome surfaces are tinted glass (design spec `chrome-tokens-spec.md`): panels at 0.84 (dark) / 0.90 (light) alpha, the toolbar at 0.72 / 0.80, over `backdrop-filter: blur(24px) saturate(1.8)` plus a tone filter (`brightness(0.4)` for dark chrome, `contrast(0.5) brightness(1.5)` for light) that pins how far the page can shift the surface, so text contrast never depends on the page. Browsers that blur but don't support the tone filter fall back to the near-opaque 0.94 / 0.96 surfaces; no blur at all, `prefers-reduced-transparency: reduce` and `prefers-contrast: more` use solid surfaces. `--fg2` / `--fg3` stay ≥4.5:1 on the rendered panel and hover rows over white, black and #808080 pages (`tests/contrast.spec.mjs`). Not verified in Safari or Firefox.

Detection order (`src/theme.js`):

1. **Painted background.** `body`'s computed `background-color` composited over `html`'s over the canvas default (dark when html's `color-scheme` is only `dark`, or `light dark` on a dark OS; else white). If body or html paints anything and the result is clearly light or dark (relative luminance ≥ 0.6 or < 0.4), that decides.
2. **Explicit signals**, only when nothing is painted or the background is a mid-grey (0.4–0.6); first match wins: class `dark` / `light` on html, then body; `data-theme`, `data-mode`, `data-bs-theme`, `data-color-mode`, `data-color-scheme` on html, then body; html's computed `color-scheme` naming one scheme; `<meta name="color-scheme">` naming one scheme.
3. **Fallback:** the composite's luminance, < 0.5 = dark.

It re-checks live: a MutationObserver on html/body `class`, `style` and `data-*` (and `<head>` children), a `prefers-color-scheme` change listener, and `visibilitychange`/`pageshow`. Checks are debounced (80 ms, confirmed again at 420 ms so a page's background transition settles) and the switch is instant (transitions are off for the swap frame), so there is no flicker or crossfade.

**Override:** *Theme: Auto (inverse) · Light · Dark* at the bottom of the Copy menu (▾ next to Copy), stored in `localStorage` (`hitmark:v2:ui`). Auto is the default. The override changes only the chrome; marks on the page always follow the page.

## Copy targets

The built-in menu offers **Copy**, **Export** and **Copy & Resolve**. The companion targets remain available through the SDK. A saved choice of `paths` or `files` falls back to **Copy**.

| Target | Needs | What lands where |
| --- | --- | --- |
| **Copy** (default, `chat`) | nothing (companion optional) | Writes Markdown as `text/plain` and rich text with inline images as `text/html`. When the companion is reachable, it saves the notes and attachments to `~/.hitmark/inbox/<stamp>-<slug>/` and the plain text points to the files by absolute path. Offline, the text keeps relative names such as `attachments/01-a.png` and explains how to include the files with **Export**. |
| **Export** (`zip`) | nothing | Downloads `hitmark-<slug>-<stamp>.zip` with `notes.md`, `batch.json` and `attachments/`. It uses a store-only zip writer with no dependencies (`src/zip.js`). |
| **Copy & Resolve** (menu choice `chat-resolve`) | same as the registered `chat` target | Runs whichever target is registered as `chat`, including overrides. Unchanged notes move to **History** only after that target completes without throwing, rejecting or returning `ok: false`. A target with `finishes: false` leaves notes open. |
| **Copy with file paths** (`copy('paths')`) | companion | Saves the batch to `~/.hitmark/inbox/<stamp>-<slug>/` (`notes.md`, `batch.json`, `attachments/`) and copies Markdown with **absolute** paths, for local agents that read files. |
| **Copy files** (`copy('files')`) | companion on macOS | Saves the batch, then puts `notes.md` and every attachment on the system pasteboard as file URLs (`NSPasteboard writeObjects` via `osascript -l JavaScript`). The companion reads the pasteboard back to confirm. ⌘V in Finder or a chat app pastes the files. |

A copy starts from the open notes loaded in the current tab. If that tab missed an update, the clipboard or ZIP can contain an older snapshot. When Hitmark saves the copy record, it keeps edits and resolutions made in another tab. A newer version of a note stays open and does not receive the older version’s copy mark.

Calling a companion target while the companion is down shows a toast: *"Companion not running at http://127.0.0.1:4999. Start it with: npm run serve"*.

### Writing a target

Pass targets as `mountHitmark({ targets: [...] })` to restore a saved choice at startup. You can also register them on the handle at runtime.

```js
const unregister = hitmark.registerTarget({
  id: 'linear',
  label: 'Copy as Linear issue',
  description: 'Title + body',
  icon: 'copy',            // any name from src/icons.js
  finishes: true,          // mark sent notes as copied and leave them open
  requires: null,          // or 'companion' / 'companion-mac'
  async run(ctx) {
    // Write to the clipboard BEFORE the first await (user-activation rule); values may be promises.
    await ctx.clipboard.write({ 'text/plain': new Blob([ctx.markdown()], { type: 'text/plain' }) });
    return { message: 'Copied for Linear', detail: `${ctx.batch.annotations.length} notes` };
  },
});
```

`ctx` gives you `batch` (the notes being copied; each has its pin `number`), `names` (attachment id → file name), `markdown(opts)`, `html(opts)`, `json(opts)`, `files()` (→ `[{ name, type, blob, att }]`), `getBlob(att)`, `clipboard.write(map)`, `companion.check()`, `companion.save({ pasteboard })`, `download(blob, name)`, `slug`, `stamp` and `signal` (aborted on destroy). `unregister()` removes the registration from this mount only. The classic script exposes the same registration method via `window.__hitmark`. For a built-in target, add a file next to `chat.js` and list it in `src/targets/index.js`.

Await delivery in `run(ctx)`. On failure, throw, reject or return a `CopyResult` such as `{ ok: false, message: 'Delivery failed' }`. Hitmark shows `detail` as the error when available, otherwise `message`. It does not mark notes copied or resolve them.

The `ok` field is optional. Returning `undefined` or just `{ message }` signals success. Hitmark relies on the target to confirm delivery because it cannot independently verify a clipboard write or other delivery. By default, success marks notes copied. **Copy & Resolve** runs the registered `chat` target, including any override, and resolves unchanged notes on success. For previews, use `finishes: false` to skip both marking and resolving.

## Example: copied Markdown

The exact `text/plain` from **Copy** for `node scripts/repro-mark-round.mjs`: a replay of real feedback on the frozen demo at 1920×963 (two text edits, a point in `#plan`'s gap, an area over the Amount column, an area with only a dropped reference video, and a note with a PDF brief and a Markdown spec attached). The script starts its own companion on 4998; this run used `HITMARK_HOME=$TMPDIR/hm-repro-home`, which is why the absolute attachment paths point there. The e2e suite writes its own copy to `$TMPDIR/hitmark-test-home/test-output/copied-for-chat.md` on every run.

````markdown
# UI feedback (hitmark)

Apply each annotation below in the source code. Locate elements by selector, classes, text and component name. Coordinates are CSS pixels; "page" coordinates include scroll, "viewport" coordinates do not. Open the attachments before editing: they are references the user supplied (examples of the desired result, briefs or specs), not the current page. Text edits were typed live on the page: for each one, find the element by its selector and HTML snippet, then replace the exact "before" string with the "after" string in that element only (the same string can appear elsewhere on the page).

- Page: `http://127.0.0.1:4998/demo/`
- Route: `/demo/`
- Title: Acme · Billing
- Viewport: 1920×963 @1x, light scheme, scrolled to y=0
- Annotations: 6 · Attachments: 3

## 1. Text edit on h1 "Billing"

- Type: Text edit
- Selector: `main > h1`
- Element: `<h1>`
- Computed style: color #111111 · background #fafafa (from `body`) · font -apple-system 28px/42px weight 700 · letter-spacing -0.56px
- Box: x=472 y=100 w=976 h=42 (CSS px, page coordinates)
- HTML before the edit: `<h1>Billing</h1>`
- Parent: `main` (<main>)

```diff
- Billing
+ Billing page
```

Changed segment: "Billing" → "Billing page"

In the source of the element above, replace the exact before string `Billing` with `Billing page`.

Note: "Billing" appears 2 times on this page; change only the one matching the selector/snippet above. It is also in the document <title>.

## 2. Text edit on p "Manage your plan, usage and invoices."

- Type: Text edit
- Selector: `main > p.lede`
- Element: `<p class="lede">`
- Computed style: color #6b7280 · background #fafafa (from `body`) · font -apple-system 15px/22.5px weight 400 · letter-spacing normal
- Box: x=472 y=146 w=976 h=23 (CSS px, page coordinates)
- HTML before the edit: `<p class="lede">Manage your plan, usage and invoices.</p>`
- Parent: `main` (<main>)

```diff
- Manage your plan, usage and invoices.
+ Your plan, seats and invoices in one place.
```

Changed segment: "Manage your plan, usage and invoices." → "Your plan, seats and invoices in one place."

In the source of the element above, replace the exact before string `Manage your plan, usage and invoices.` with `Your plan, seats and invoices in one place.`.

## 3. Point on section (background), near li "Email support within 24h"

**Note:** Add payment methods here

- Type: Point
- Where: page (510, 493) · viewport (510, 493)
- Under the pointer:
  - Selector: `#plan`
  - Element: `<section id="plan" class="card plan-card">`
  - Text (container, truncated): "Pro plan Current $20 / month per seat Everything in Hobby,…"
  - Computed style: color #111111 · background #ffffff · font -apple-system 15px/22.5px weight 400 · letter-spacing normal
  - Box: x=472 y=201 w=538 h=483 (CSS px, page coordinates)
- Nearest element (8px away):
  - Selector: `#plan > ul.features > li:nth-of-type(4)`
  - Element: `<li>`
  - Text: "Email support within 24h"
  - Computed style: color #111111 · background #ffffff (from `#plan`) · font -apple-system 14px/21px weight 400 · letter-spacing normal
  - Box: x=497 y=464 w=488 h=21 (CSS px, page coordinates)
- Insertion point: inside `#plan`, between `#plan > ul.features` (ends 8px above) and `#plan > div.actions` (starts 16px below). New content for this note goes there.

## 4. Area over 4 elements (partial overlap) inside #usage

**Note:** Needs a breakdown of the amount becuse this is the total

- Type: Area
- Where: page x=1274 y=317 w=87 h=164 · viewport x=1274 y=317
- Inside: `#usage`
- Fully contains no meaningful element; the box only overlaps parts of the elements below.
- Overlaps (most specific elements under the box; repeated ones collapsed into one selector):
  - `#usage > table > thead > tr > th:nth-of-type(3)` "Amount" · covers 54% of the width
  - `#usage > table > tbody > tr > td:nth-child(3)` ×3 (every match on the page): "$140.00", "$140.00", "$120.00" · covers 54% of the width of each
- Nearest common container: `#usage > table` "Invoice Date Amount #1042 Nov 30 $140.00 #1031 …"

## 5. Area covering 1 element inside #plan

**Note:** (none, see attachments)

- Type: Area
- Where: page x=823 y=561 w=176 h=113 · viewport x=823 y=561
- Inside: `#plan`
- Covers 1 element:
  - `#plan > div.stats > div.stat:nth-of-type(3)` "7 Seats used"
    - Computed style: color #111111 · background #ffffff (from `#plan`) · font -apple-system 15px/22.5px weight 400 · letter-spacing normal
- Attachments:
  - `/var/folders/_9/p53fdv7176vc017q452xqw_m0000gn/T/hm-repro-home/inbox/20261210-165045-acme-billing/attachments/05-a.mp4` (video/mp4, 1280×720, 6.0s, dropped) — reference: example of the desired result

## 6. Point on body (background)

**Note:** Follow the brief and the copy spec for the billing page

- Type: Point
- Where: page (1500, 760) · viewport (1500, 760)
- Under the pointer:
  - Selector: `body`
  - Element: `<body>`
  - Text (container, truncated): "Acme Overview Projects Billing Settings MM Billing page You…"
  - Computed style: color #111111 · background #fafafa · font -apple-system 15px/22.5px weight 400 · letter-spacing normal
  - Box: x=0 y=0 w=1920 h=871 (CSS px, page coordinates)
- Attachments:
  - `/var/folders/_9/p53fdv7176vc017q452xqw_m0000gn/T/hm-repro-home/inbox/20261210-165045-acme-billing/attachments/06-a.pdf` (billing-brief.pdf, application/pdf, 100 KB, 2 pages, dropped) — reference: supporting file for this note (brief, spec or example), not the current page
  - `/var/folders/_9/p53fdv7176vc017q452xqw_m0000gn/T/hm-repro-home/inbox/20261210-165045-acme-billing/attachments/06-b.md` (billing-copy-spec.md, text/markdown, 614 B, dropped) — reference: supporting file for this note (brief, spec or example), not the current page

Contents of `/var/folders/_9/p53fdv7176vc017q452xqw_m0000gn/T/hm-repro-home/inbox/20261210-165045-acme-billing/attachments/06-b.md` (billing-copy-spec.md):

```md
# Billing page: copy spec (test file)

Reference for the Acme Billing demo. Use as an attachment test.

## Header
- Title: **Billing** → keep
- Lede: "Manage your plan, usage and invoices." → "Your plan, seats and invoices in one place."

## Plan card
| Field | Current | Wanted |
|---|---|---|
| Plan name | Pro plan | Pro plan (billed yearly) |
| Stat label | Seats used | Seats taken |
| Bandwidth | 182 GB | 182 GB of 1 TB |

## Usage table
- Right-align the **Amount** column.
- Add a "View all invoices →" link under the table.

- [ ] Copy approved
- [ ] Icons for the feature list (green check, 16px)
```

Saved batch: `/var/folders/_9/p53fdv7176vc017q452xqw_m0000gn/T/hm-repro-home/inbox/20261210-165045-acme-billing/notes.md`
````

## Programmatic API

`mountHitmark(options)` is safe to import during SSR but must be called in a browser after `document.body` exists. It returns a `HitmarkHandle` without adding a window alias. `ready` is a promise for the initial storage load; await it before reading notes or copying. Repeated mounts return the same live handle, so the first mount's options win. To switch projects or companion settings, destroy the current handle, then mount with new options. Use one lifecycle owner: duplicate mounts are not separate leases. `destroy()` is synchronous, safe before `ready`, and safe to repeat on a stale handle. It removes the overlay and releases route hooks, restores text owned by the overlay and retains saved notes.

The handle exposes `open()`, `close()`, `toggle()`, `show()`, `hide()`, `setAnnotationsHidden()`, `batch()`, `history()`, `getMarkdown()`, `getJSON()` (a JSON string), `copy(targetId?, options?)`, `round()`, `resolve(n)`, `resolveAll()`, `resolveCopied(signatures)`, `copySignature(note)`, `checkTargets()`, `selectorFor(el)`, `getBlob(id)`, `targets()`, `registerTarget(t)` and `lastResult`. Call `copy()` directly from a click if the target writes to the clipboard. The classic script publishes the handle as `window.__hitmark` and keeps the `window.__dialNotes` alias.

The `chat-resolve` menu choice runs `chat` and then checks which notes can be resolved. For the equivalent SDK flow, see [Resolving from a host](#resolving-from-a-host).

The legacy `scope` option is still accepted. Both `'new'` and `'all'` now copy every open note. New target payloads and copy records use `scope: 'all'`. Older records keep their original scope.

### Resolving from a host

After `await handle.ready`, `batch().annotations` contains only open notes. Read each saved note’s `number` directly. `round()` returns the numbering group, copied flag and copy count. `history()` includes resolved notes even when other notes are still open.

| Method | Effect |
| --- | --- |
| `resolve(noteNumber: number): Promise<number>` | Resolve the open note with this stable number. Returns 1 or 0. |
| `resolveAll(): Promise<number>` | Resolve all open notes across the project’s routes without copying. Returns the count. |
| `copySignature(note: Annotation): string` | Capture the note’s content at the start of a copy. Also available on the instance. |
| `resolveCopied(signatures: ReadonlyMap<string, string>): Promise<number>` | Resolve matching open notes after a confirmed copy. Returns the count, including 0 for an empty map. |
| `completeRound(): Promise<number>` | Deprecated alias for `resolveAll()`. |

For a custom clipboard action, capture signatures before writing and resolve only after success.

```js
const signatures = new Map(handle.batch().annotations.map(a => [a.id, handle.copySignature(a)]))
await navigator.clipboard.writeText(handle.getMarkdown())
await handle.resolveCopied(signatures)
```

## Tests

All tests are headless Chromium via Playwright, so no windows open. The companion runs on port **4997** with a throwaway home (`$TMPDIR/hitmark-test-home`). It never touches `~/.hitmark` or a companion already running on 4999.

The tests, `scripts/repro-mark-round.mjs`, `scripts/record-motion.mjs` and `scripts/record-clear-fixed.mjs` run against a frozen copy of the demo, `tests/fixtures/demo/` (served at `/demo/` via `HITMARK_DEMO_DIR`), so `demo/index.html` can change, e.g. by applying feedback, without moving their coordinates. Without a URL argument the two scripts start their own companion on the fixture (`scripts/fixture-companion.mjs`).

Run these in `packages/hitmark`; from the repository root, `npm test` runs the same full suite through the workspace.

```bash
npm test               # review protocol/receiver tests + build + all browser specs
node --test tests/*.test.mjs              # protocol/receiver only (ephemeral ports)
npx playwright test tests/review.spec.mjs # guest and inbox browser flows only
npm run test:e2e       # flows + targets
npm run test:leak      # style isolation (demo, hostile CSS, live tailwindcss.com)
npm run screenshots    # light/dark screenshots -> screenshots/
```

Set `HITMARK_SCREENSHOTS_DIR` to write fresh screenshots elsewhere without changing the tracked examples.

- `tests/e2e.spec.mjs` covers the following:
  - script-tag mount and open shadow root;
  - two point pins and an area rectangle, with exact coordinates asserted in the output;
  - saved multi-element notes and their selectors
  - pasted and dropped images (and the per-thumbnail image copy), no capture controls anywhere;
  - IndexedDB contents (draft batch and 3 blobs) and restore after a reload;
  - the three menu choices and both SDK-only companion targets, including `unzip -l` / `unzip -t` on the zip, path resolution in the inbox, and an independent JXA read-back of the pasteboard;
  - Copy with the companion (absolute paths that exist) and offline (relative paths, the not-included line and toast hint);
  - Mark's first set of notes: area over `#usage`, area over the footer links (parallel `footer > a:nth-of-type(n)` selectors), a point on the page background (container text, nearest element, computed style), and `querySelectorAll(selector).length === 1` for every selector;
  - the note lifecycle: pins persist after copy, the **New since copy** tag, repeat copies include old and new notes, the changed flag after a DOM mutation, Detached, resolve + undo + R on a pin, numbering restarting at #1, and notes across reloads;
  - Resolve all in Batch, History and the empty-batch **Copy anyway** toast, plus the offline-companion error;
  - bookmarklet injection into a different localhost origin (CORS);
  - 403 for non-localhost origins.
- `tests/textedit.spec.mjs`: Edit text: hover hint, click-to-edit and commit, before/after + diff in chat / paths / zip / JSON, re-edit updates one note, Esc cancel, click-outside commit, links/buttons never fire, keyboard path, shortcuts inert while typing, revert + undo, reload re-apply, source-fixed and re-render flags, input placeholder/value, mixed children, raw whitespace, long-text segments.
- `tests/copyfix.spec.mjs`: Mark's two boxes at 1920×963 (Amount column → `td:nth-child(3)` ×3 with sample texts; bullets → `ul.features > li` ×4 with a leading-edge / bullet hint; nearest common container), saving an area attaches nothing and never asks for a tab share, text-edit HTML snippet / parent / occurrence warning, snippet truncation, attachments as references (no role chip) and older builds' capture/recording attachments and batch screenshot rendering, copying and being freed on clear.
- `tests/area-edit.spec.mjs` covers direct area moves and resizes, cancellation, overlap priority, anchors, undo, persistence, keyboard and touch.
- `tests/areas.spec.mjs`: areas as click targets (no mode, Point and Edit text modes; hover border + cursor with no geometry change; Alt-click pins inside; Alt-drag draws a nested area and a click opens the innermost; Tab/Enter; collapsed and outside-the-shape clicks reach the page), and exits that stay in place: every pin and area mark sampled per animation frame across Resolve, two resolved together, delete, Resolve all, undo re-entry and redo (centre within 1px), plus instant resolve under reduced motion.
- `tests/undo.spec.mjs`: keyboard undo/redo with macOS and Windows emulated (`navigator.platform` / `userAgentData` overridden in an init script): undo/redo of add, delete (toast and tooltip show ⌘Z vs Ctrl+Z), resolve and a note edit, the alternate redo key, focus kept, Ctrl+Z ignored on macOS, the shortcut left alone while collapsed; native undo untouched in a page input, the note textarea and an Edit text session (no `preventDefault`, and on macOS the browser's own undo visibly runs); a text edit undone off the page and redone onto it, Clear open notes from Batch and Revert undone, the 50-step cap and undo after numbering restarts.
- `tests/copy-default.spec.mjs` and `tests/copy-resolve.spec.mjs` cover target selection, repeated copies across routes, custom targets, stale tabs, clipboard failures and changes during a copy.
- `tests/shortcuts.spec.mjs` covers Copy, saving a note, browser shortcuts and zip downloads.
- `tests/toolbar.spec.mjs`: logo clicks, pointer jitter, mouse and touch dragging, corner snapping, keyboard movement, focus, shortcuts, accessible labels and collapse animations.
- `tests/narrow.spec.mjs`: both sides at 320, 375, 414 and 768px, including 44px touch targets, compact menu actions, Clear open notes through Batch, popover placement and resizing.
- `tests/hold.spec.mjs` covers keyboard, touch and pointer activation, Undo and cross-tab safeguards.
- `tests/lifecycle.spec.mjs` and `tests/lifecycle.test.mjs` cover numbering, partial History, migration, copy signatures, rollover, recovery and conflicts.
- `tests/clearfixed.spec.mjs`: the fixed-items prompt after a source change (served as an edited copy of the demo): *2 fixed · 1 changed*, non-modal and neutral, Review with Resolve / Not fixed, Resolve all + Undo, automatic rollover, the collapsed count, dismissal that holds across reloads until something new changes, archive never reverting a real fix, and the entry motion sampled per frame (no sideways travel, ≤6px rise, opacity only under reduced motion).
- `scripts/record-clear-fixed.mjs`: records the end-to-end demo (real-time and frame-stepped 30 fps mp4, contact sheets) from a temporary copy of the demo whose source file is edited on disk before review.
- `tests/migrate.spec.mjs`: the rename: saved drafts, history, an attachment blob and toolbar settings written under the old `dial-notes` IndexedDB/localStorage names come back identical under hitmark, once (a note deleted afterwards stays deleted), the old database stays; `window.__dialNotes` and `/dial-notes.js` aliases; the real CLI with `HOME` in a temp dir copies `~/.dial-notes` → `~/.hitmark` (config `inboxDir` rewritten, old folder untouched, no second copy).
- `tests/theme.spec.mjs`: inverse theme: light demo → dark chrome, `tests/fixtures/dark/` → light chrome, transparent body over a dark html, explicit signals with nothing painted, a painted background beating a stale class (each under both OS settings); live flips on a class toggle and a transitioning background (one switch, no transition frames), the OS flip for a page that follows it, no flip from `prefers-color-scheme` alone, CSSOM edits picked up on `visibilitychange`; the Theme override (mouse, arrow keys, persistence); ≥3:1 for on-page marks against the page.
- `tests/visibility.spec.mjs`: ⌥⇧D hides everything (persisted across reloads, page keys and clicks untouched while hidden, back with ⌥⇧D or `toggle()`), H / the eye button (persisted, hidden areas don't catch clicks, outlined collapsed count, a new note shows them again), the `.` peek and shortcuts ignored while typing, fade ≤120 ms / none under reduced motion.
- `tests/routes.spec.mjs`: routes, on a History-API SPA fixture (`tests/fixtures/spa/`, async renders) and a multi-page fixture (`tests/fixtures/mpa/`): pins swap on pushState/popstate and notes keep their route, other routes never flagged, the host router's state and popstate handler intact, the site-wide count and *N here · M on other routes · drag to move* tooltip, one draft across reloads on any route; the popover closes on navigation and pins wait for the new DOM; Copy grouped under `## /route` with global numbers and *Routes covered* even with a legacy route preference; the grouped list and clicking a note on another route (SPA: no reload; multi-page: full load, then it opens); the per-route → per-origin migration (order, numbering map, History re-keyed, runs once).
- `tests/pins.spec.mjs`: pin placement: point pins on *Upgrade to Team*, a list line, the lede and the dark fixture's button/heading leave the target's text rects uncovered (≤1px²) with the tip dot within 1px of the click; pins at the viewport edges stay inside and flip quadrant; a 6-pin cluster has no overlapping bodies; element and area pins sit outside a box corner; no position transitions and the tip holds through scroll; hover lifts about the tip. `node scripts/shot-pins.mjs [suffix]` renders `screenshots/pins-*.png`.
- `tests/contrast.spec.mjs`: `--fg2` / `--fg3` contrast measured on real screenshot pixels of the menu panel and a hovered row over white, black and #808080 pages in Auto, Light and Dark chrome (≥4.5:1; full Chromium and the headless shell give identical pixels on these flat pages), plus the tone-filter `@supports` fallback.
- `tests/float.spec.mjs`: popover, list and menu never travel: sampled every frame, the first painted frame is already at the final position (new pin, far pin, pin A→B, scroll, after snapping, after collapse/expand).
- The SDK **Copy files** test writes to the real macOS pasteboard; the test restores your previous text clipboard afterwards.

## Known limitations

- **Pin placement** picks among four quadrants around the anchor (pushed outward along the diagonal, with a thin leader, when all of them would cover text). On dense text a body may still touch a neighbouring line; it never covers the line under the point unless every option does. Obstacles are measured with `elementsFromPoint` + `Range.getClientRects` near the anchor and cached until the page's text or structure changes.
- **Copy** can show inline images only when the paste target supports rich text. Videos are referenced by name only, never inlined. Images over 8 MB are not inlined.
- Change detection compares selector, visible text and size, not position (sticky and scroll-linked elements move without code changes). A style-only change that keeps the size (e.g. colour) is not flagged. HMR is detected through the DOM mutations it causes; there is no bundler hook.
- **Copy files** is macOS-only and has only been verified headless through the companion. Pasting into specific chat apps was not tested.
- React component names come from `__reactFiber$` (best effort, minified in production), `data-component` or `data-sentry-component`. Vue 3 and Svelte dev builds are detected; this was not exercised in the tests because the demo is vanilla.
- The companion accepts `Origin: null` (file:// pages) by default. Sandboxed iframes on any site also send `null`, so set `"allowFileOrigin": false` if that worries you.
- Edit text edits one text node (or one input's value/placeholder) at a time: a drag across several elements is clamped to the text node where it starts. Shift+Enter inserts a newline only in `textarea`s and elements with `white-space: pre*`. Live edits are not reconciled with frameworks: if React/Vue re-renders the node, the page shows the source text again and the note is flagged, not re-applied.
- In Point or Edit text mode a transparent catcher covers the page, so page hover effects don't fire. The wheel scrolls nested scroll containers manually.
