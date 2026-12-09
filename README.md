# Dial Notes

Point at UI, describe it, attach images, then copy the round for an LLM. Pins stay on the page until you resolve them.

Dial Notes is a drop-in overlay for any localhost page or static HTML file. You drop numbered pins on exact points, drag rectangles over areas, or pick elements. Each note can carry pasted, dropped or captured images and short screen clips. Nothing is sent anywhere. When you're done, **Copy** puts the round on your clipboard in the shape the target needs. Copying never clears the screen: pins stay put, get flagged when the code under them changes, and leave when you resolve them or complete the round. It is copy-first and has no automatic sending.

- One self-contained file, `dist/dial-notes.js` (~136 KB unminified, ~97 KB min). Zero runtime dependencies.
- All UI lives in an open Shadow DOM with a `!important` `:host` reset. Host CSS can't get in and our CSS can't get out. The tests check both directions.
- The look borrows DialKit's dense row panels and follows a Geist-like palette: hairlines, blur, 12–13px type and tabular numbers. The tool chrome is neutral grayscale (near-black primary in light, near-white in dark, gray focus rings with a 2px offset); red (`--dn-annotation*` tokens in `src/css.js`) is reserved for annotations: pins, area rectangles, page highlights. Light and dark follow `prefers-color-scheme`. Springs run 150–300ms and are dropped under `prefers-reduced-motion`.
- The optional companion (`npm run serve`) is a zero-dependency Node server on port **4999**. It serves the script for the bookmarklet and handles the two targets that need the filesystem or the macOS pasteboard.

## Install / run

```bash
cd ~/Projects/dial-notes
npm install            # dev deps only: esbuild + @playwright/test
npm run build          # -> dist/dial-notes.js, dist/dial-notes.min.js
npm run serve          # companion on http://127.0.0.1:4999 (script, demo, /api)
open http://127.0.0.1:4999/demo/
```

Companion options: `node bin/dial-notes.mjs serve --port 4999 --host 127.0.0.1`. Its home is `~/.dial-notes/` (override with `DIAL_NOTES_HOME`), and it creates `~/.dial-notes/config.json` on first run:

```json
{ "port": 4999, "host": "127.0.0.1", "inboxDir": "~/.dial-notes/inbox", "allowOrigins": [], "allowFileOrigin": true, "maxUploadMB": 500 }
```

## Three ways to load it

**(a) Script tag**

```html
<script src="http://127.0.0.1:4999/dial-notes.js" defer></script>
```

**(b) Bookmarklet.** Start the companion, open http://127.0.0.1:4999/ and drag the "Dial Notes" button to your bookmarks bar. Or create a bookmark with this URL:

```
javascript:(()=>{if(window.__dialNotes){window.__dialNotes.toggle();return}const s=document.createElement('script');s.src='http://127.0.0.1:4999/dial-notes.js?'+Date.now();s.onerror=()=>alert('Dial Notes: companion not running at http://127.0.0.1:4999 (npm run serve)');document.documentElement.appendChild(s)})()
```

Clicking it again toggles the toolbar instead of mounting a second copy. Pages with a strict CSP `script-src` will block it; use (a) or (c) there.

**(c) React / Next.js, dev only (one line).** In a client component or your root layout:

```tsx
{process.env.NODE_ENV === 'development' && <script src="http://127.0.0.1:4999/dial-notes.js" defer />}
```

With the Next.js `<Script>` component: `{process.env.NODE_ENV === 'development' && <Script src="http://127.0.0.1:4999/dial-notes.js" strategy="afterInteractive" />}`.
If you self-host the file (e.g. `public/dial-notes.js`), add `data-companion="http://127.0.0.1:4999"` so the companion targets still find the server.

## The flow: point → describe / attach → Copy

| Step | How |
| --- | --- |
| Point | Press **C** (or the pin button). **Click** drops a numbered pin at that exact pixel. **Drag** draws a rectangle. |
| Pick elements | Press **S**. Hover shows a box-model highlight and a selector chip. **Click** picks, **Shift/Alt-click** multi-selects, then click or **Enter** to write the note. **Arrow keys** walk the DOM (↑ parent, ↓ child, ←/→ siblings). |
| Edit text | Press **T**. Hovering text shows a neutral outline and *Click to edit*. **Click** a word (it is selected), **drag** across text, or select text and press **Enter**; arrow keys + **Enter** work from the keyboard. The text becomes editable in place (`plaintext-only`, only that one text node, so child elements and markup are untouched; inputs edit their value or placeholder). **Enter** / **⌘↵** saves, **Esc** cancels, clicking outside saves; **⇧Enter** adds a line only where the element renders newlines. Links and buttons don't navigate or fire while you edit. A change becomes a **Text edit** note: red pin, the edited text keeps a dashed red underline, and the popover shows the before/after with **Revert** (undo available). Editing the same text again updates that note. Edits persist with the round and are re-applied on reload while the page still shows the *before* text; if it already shows the *after* text the note is flagged *Likely fixed, check it*; a framework re-render that resets it flags *Changed, check it*. The copy has a `diff` block, the exact changed segment and a hint to search the source for the *before* string. |
| Describe | Type in the note popover. **⌘V** pastes images or videos, or drag-drop them, or use **Attach**. |
| Capture | **Capture** grabs a PNG of the spot (Chromium, `getDisplayMedia` with `preferCurrentTab`, cropped to the pin, area or element). **Record** records a webm clip (≤30s, cropped for areas and elements, full tab for points). Captures always include the numbered pins and area outlines; the toolbar and popovers are hidden from the frame. |
| Annotated screenshot | List panel → **Screenshot** captures the whole viewport with every pin and area mark. |
| Copy | The split button in the toolbar. The main part runs the chosen target, ▾ picks another one. **⌘⇧C** (or **⇧C**) runs it from the keyboard. |

Pins re-anchor to the element under them, so they follow scroll, resize and layout changes. If that element is gone, the pin falls back to its recorded page coordinates. Notes, attachments and the draft batch persist in **IndexedDB** per URL (origin + path + query) across reloads. Toolbar position and the chosen target are kept in localStorage.

**What the Markdown says about each element.** Every selector is anchored on a stable ancestor (id, `data-testid`-style attribute, or a landmark tag such as `footer`/`nav`/`main` when it is unique), siblings get parallel `:nth-of-type()` paths, and each one is checked with `querySelectorAll(...).length === 1`. Point and Element notes include a **Computed style** line (color, background resolved through transparent ancestors with the ancestor named, first font family, size/line-height, weight, letter-spacing); Area notes include it for the first 3 covered elements. A point on `body`/`html` or on a container larger than half the viewport is reported as a container (text cut to ~60 chars) plus the **Nearest element**: the closest text or leaf element, preferring anything within 24px and falling back to 160px with the distance stated. The page URL is in backticks so chat apps don't try to fetch it.

**Rounds.** Everything you annotate goes into the current round (Round 1, 2, ...). The round, its notes and their states persist in IndexedDB across reloads.

1. **Copy** (any target) leaves every pin and area in place and marks the round **copied**: pins switch to a quiet dimmed red with a small check, and the list shows *Round 1 · copied*. The toast just says *Copied · Round 1* (the target's summary goes underneath). You can keep adding notes; they are tagged **New since copy**, and the next copy asks **Copy only new** (default) or **Copy all**. Copies keep the pin numbers, so "note 5" means the same thing in chat and on the page.
2. **Code changes come in.** On a page reload and on DOM mutations (HMR, re-renders; debounced 250ms), each note's anchor is compared with its fingerprint (selector + visible text + size; areas compare the text of the covered elements). Nothing is ever cleared automatically. A changed target gets a small amber **changed, check it** dot on its pin and a tag in the list; opening the note clears the flag. A target that can no longer be found moves to the list's **Detached** section with its note and attachments, and comes back if the element reappears.
3. **Resolve** a note with the check button in its popover or list row, or **R** on a focused pin. The pin fades out (instantly under reduced motion) and the note moves under **Resolved**, with Undo in the toast and in the row.
4. **Complete round** (list panel) archives the round to **History**, where it can be copied again with any target, and starts the next round with a short exit fade. If notes are still unresolved it asks: **Carry unresolved into next round** (default) or **Archive all**.

**Clear** and **Delete** have Undo. Copying a round with nothing in it asks first.

### Keyboard

| Key | Action |
| --- | --- |
| ⌥D | Show / collapse the toolbar. It folds into a 36px circle at its corner (also: click the circle, or the – button). A red count on the circle means the round still has unresolved notes. Drag the circle to move it. |
| C (or P) | Point / area mode |
| S (or V) | Element pick mode |
| T | Edit text mode: click text (or drag across it, or select it and press Enter; arrow keys + Enter from the keyboard) to edit it in place. Enter / ⌘↵ saves it as a **Text edit** note, Esc cancels, clicking outside saves. |
| L | Notes & History panel |
| R (on a focused pin) | Resolve that note |
| ⌘⇧C / ⇧C | Run the chosen Copy target. Chrome may claim ⌘⇧C for DevTools; ⇧C always works. |
| E | Export .zip |
| ⌘↵ / Esc | Save / cancel the note |
| Esc | Close panel → close note → clear selection → leave mode |
| ↑ ↓ / ⌘⌫ | Move through / delete notes in the list |
| Grip + arrow keys | Move the toolbar between corners. You can also drag it (grip or the Dial Notes glyph); it snaps to the nearest corner. |

Single-letter shortcuts only work while the toolbar is expanded and focus isn't in a text field.

## Copy targets

| Target | Needs | What lands where |
| --- | --- | --- |
| **Copy for chat** (default) | nothing (companion optional) | One clipboard item with `text/plain` (Markdown) and `text/html` (the same content with every image inlined as a `data:` URI). Plain text cannot carry images, so when the companion is reachable the round is also saved to `~/.dial-notes/inbox/<stamp>-<slug>/` and the plain text points at the files by **absolute** path. Offline, the plain text keeps `attachments/NN-x.png` names, says in one line that the attachments were not included, and the toast hints *Image not included in plain-text paste - start companion or use Copy image/Export*. |
| **Copy with file paths** | companion | Saves the batch to `~/.dial-notes/inbox/<stamp>-<slug>/` (`notes.md`, `batch.json`, `attachments/`) and copies Markdown with **absolute** paths, for local agents that read files. |
| **Copy files** | companion on macOS | Saves the batch, then puts `notes.md` and every attachment on the system pasteboard as file URLs (`NSPasteboard writeObjects` via `osascript -l JavaScript`). The companion reads the pasteboard back to confirm. ⌘V in Finder or a chat app pastes the files. |
| **Copy image** | nothing | One PNG: the annotated screenshot, or the first image. Each thumbnail also has its own copy button. Does not mark the round as copied. |
| **Export .zip** | nothing | Downloads `dial-notes-<slug>-<stamp>.zip` with `notes.md`, `batch.json` and `attachments/`. It uses a store-only zip writer with no dependencies (`src/zip.js`). |

If a companion target is chosen while the companion is down, the menu shows *"Companion offline · npm run serve"* and running it shows a toast: *"Companion not running at http://127.0.0.1:4999. Start it with: npm run serve"*.

### Writing a target

Targets are small modules registered in `src/targets/`. The interface is in `src/targets/registry.js`:

```js
window.__dialNotes.registerTarget({
  id: 'linear',
  label: 'Copy as Linear issue',
  description: 'Title + body',
  icon: 'copy',            // any name from src/icons.js
  finishes: true,          // mark the round (and the notes sent) as copied; never clears it
  requires: null,          // or 'companion' / 'companion-mac'
  async run(ctx) {
    // Write to the clipboard BEFORE the first await (user-activation rule); values may be promises.
    await ctx.clipboard.write({ 'text/plain': new Blob([ctx.markdown()], { type: 'text/plain' }) });
    return { message: 'Copied for Linear', detail: `${ctx.batch.annotations.length} notes` };
  },
});
```

`ctx` gives you `batch` (the notes being copied; each has its pin `number`), `names` (attachment id → file name), `markdown(opts)`, `html(opts)`, `json(opts)`, `files()` (→ `[{ name, type, blob, att }]`), `getBlob(att)`, `clipboard.write(map)`, `companion.check()`, `companion.save({ pasteboard })`, `download(blob, name)`, `toPNG(blob)`, `pickImage()`, `slug` and `stamp`. For a built-in target, add a file next to `chat.js` and list it in `src/targets/index.js`.

## Example: copied Markdown

The exact `text/plain` from **Copy for chat** for a scripted replay of a real first round on `demo/index.html` (area over the `#usage` table, area over the footer Terms + Privacy links, a point on the page background at viewport (81, 100) with a pasted image), with the companion running on 4999. The attachment path is absolute because the companion saved the round to the inbox. The e2e suite writes its own copy to `$TMPDIR/dial-notes-test-home/test-output/copied-for-chat.md` on every run.

````markdown
# UI feedback (Dial Notes)

Apply each annotation below in the source code. Locate elements by selector, classes, text and component name. Coordinates are CSS pixels; "page" coordinates include scroll, "viewport" coordinates do not. Attachments show what each note points at; open them before editing.

- Page: `http://127.0.0.1:4999/demo/`
- Route: `/demo/`
- Title: Acme · Billing
- Viewport: 1280×800 @1x, light scheme, scrolled to y=0
- Round: 1
- Annotations: 3 · Attachments: 1

## 1. Area covering 1 element inside #usage

**Note:** Invoice table: rows feel cramped and the amounts should right-align.

- Type: Area
- Where: page x=733 y=305 w=376 h=179 · viewport x=733 y=305
- Inside: `#usage`
- Covers 1 element:
  - `#usage > table` "Invoice Date Amount #1042 Nov 30 $140.00 #1031 …"
    - Computed style: color #111111 · background #ffffff (from `#usage`) · font -apple-system 14px/21px weight 400 · letter-spacing normal

## 2. Area covering 2 elements inside main

**Note:** Terms and Privacy links need more contrast and a visible hover state.

- Type: Area
- Where: page x=269 y=729 w=100 h=24 · viewport x=269 y=729
- Inside: `main`
- Covers 2 elements:
  - `footer > a:nth-of-type(1)` "Terms"
    - Computed style: color #6b7280 · background #fafafa (from `body`) · font -apple-system 13px/19.5px weight 400 · letter-spacing normal
  - `footer > a:nth-of-type(2)` "Privacy"
    - Computed style: color #6b7280 · background #fafafa (from `body`) · font -apple-system 13px/19.5px weight 400 · letter-spacing normal

## 3. Point on body (background), near a "Acme"

**Note:** This color and these fonts

- Type: Point
- Where: page (81, 100) · viewport (81, 100)
- Under the pointer:
  - Selector: `body`
  - Element: `<body>`
  - Text (container, truncated): "Acme Overview Projects Billing Settings MM Billing Manage y…"
  - Computed style: color #111111 · background #fafafa · font -apple-system 15px/22.5px weight 400 · letter-spacing normal
  - Box: x=0 y=0 w=1280 h=871 (CSS px, page coordinates)
- Nearest element (62px away, nothing within 24px):
  - Selector: `nav[data-testid="top-nav"] > a.logo`
  - Element: `<a class="logo" href="#">`
  - Text: "Acme"
  - Computed style: color #111111 · background #ffffff (from `nav[data-testid="top-nav"]`) · font -apple-system 15px/22.5px weight 700 · letter-spacing -0.3px
  - Box: x=32 y=18 w=70 h=23 (CSS px, page coordinates)
- Attachments:
  - `/Users/markmarkov/.dial-notes/inbox/20261209-133922-acme-billing/attachments/03-a.png` (image/png, 320×200, pasted)

Saved batch: `/Users/markmarkov/.dial-notes/inbox/20261209-133922-acme-billing/notes.md`
````

## Programmatic API

`window.__dialNotes` exposes `open()`, `close()`, `toggle()`, `destroy()`, `batch()`, `history()`, `getMarkdown()`, `getJSON()`, `copy(targetId, { scope: 'new' | 'all' })`, `round()`, `resolve(n)`, `completeRound()`, `checkTargets()`, `selectorFor(el)`, `targets()`, `registerTarget(t)`, `setStreamProvider(fn)` (swap the capture source; the tests use a canvas stream), `lastResult` and `ready` (a promise).

## Tests

All tests are headless Chromium via Playwright, so no windows open. The companion runs on port **4997** with a throwaway home (`$TMPDIR/dial-notes-test-home`). It never touches `~/.dial-notes` or a companion already running on 4999.

```bash
npm test               # build + all specs
npm run test:e2e       # flows + targets
npm run test:leak      # style isolation (demo, hostile CSS, live tailwindcss.com)
npm run screenshots    # light/dark screenshots -> screenshots/
```

- `tests/e2e.spec.mjs` covers the following:
  - script-tag mount and open shadow root;
  - two point pins and an area rectangle, with exact coordinates asserted in the output;
  - Shift multi-select element pick;
  - pasted and dropped images, a fake tab capture and a fake recording;
  - IndexedDB contents (draft batch and 5 blobs) and restore after a reload;
  - targets 1, 2, 3 (macOS), 4 and 5, including `unzip -l` / `unzip -t` on the zip, path resolution in the inbox, and an independent JXA read-back of the pasteboard;
  - Copy for chat with the companion (absolute paths that exist) and offline (relative paths, the not-included line and toast hint);
  - Mark's first round: area over `#usage`, area over the footer links (parallel `footer > a:nth-of-type(n)` selectors), a point on the page background (container text, nearest element, computed style), and `querySelectorAll(selector).length === 1` for every selector;
  - the round lifecycle: pins persist after copy, new-since-copy and *Copy only new*, the changed flag after a DOM mutation, Detached, resolve + undo + R on a pin, Complete round with carry-over, and rounds across reloads;
  - Complete round (archive all), History and the empty-round prompt, plus the offline-companion error;
  - bookmarklet injection into a different localhost origin (CORS);
  - 403 for non-localhost origins.
- `tests/textedit.spec.mjs`: Edit text: hover hint, click-to-edit and commit, before/after + diff in chat / paths / zip / JSON, re-edit updates one note, Esc cancel, click-outside commit, links/buttons never fire, keyboard path, shortcuts inert while typing, revert + undo, reload re-apply, source-fixed and re-render flags, input placeholder/value, mixed children, raw whitespace, long-text segments.
- `tests/float.spec.mjs`: popover, list and menu never travel: sampled every frame, the first painted frame is already at the final position (new pin, far pin, pin A→B, scroll, after snapping, after collapse/expand).
- The **Copy files** test writes to the real macOS pasteboard; the test restores your previous text clipboard afterwards.

## Known limitations

- **Capture/Record** need Chromium's `getDisplayMedia` and a secure context (localhost counts). Each new capture session shows Chrome's "Share this tab?" prompt; the stream stays alive for 90s so captures in a row don't prompt again. The headless tests use a fake canvas stream, so the real prompt path has not been exercised. During a recording the toolbar stays visible, so it appears in full-tab clips.
- **Copy for chat** HTML flavour: whether images show up depends on the paste target's rich-text support. Videos are referenced by name only, never inlined. Images over 8 MB are not inlined.
- Change detection compares selector, visible text and size, not position (sticky and scroll-linked elements move without code changes). A style-only change that keeps the size (e.g. colour) is not flagged. HMR is detected through the DOM mutations it causes; there is no bundler hook.
- **Copy files** is macOS-only and has only been verified headless through the companion. Pasting into specific chat apps was not tested.
- React component names come from `__reactFiber$` (best effort, minified in production), `data-component` or `data-sentry-component`. Vue 3 and Svelte dev builds are detected; this was not exercised in the tests because the demo is vanilla.
- The companion accepts `Origin: null` (file:// pages) by default. Sandboxed iframes on any site also send `null`, so set `"allowFileOrigin": false` if that worries you.
- Edit text edits one text node (or one input's value/placeholder) at a time: a drag across several elements is clamped to the text node where it starts. Shift+Enter inserts a newline only in `textarea`s and elements with `white-space: pre*`. Live edits are not reconciled with frameworks: if React/Vue re-renders the node, the page shows the source text again and the note is flagged, not re-applied.
- In point/element/text mode a transparent catcher covers the page, so page hover effects don't fire. The wheel scrolls nested scroll containers manually.
