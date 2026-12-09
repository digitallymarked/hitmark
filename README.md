# Dial Notes

Point at UI, describe it, attach images, then copy one batch for an LLM.

Dial Notes is a drop-in overlay for any localhost page or static HTML file. You drop numbered pins on exact points, drag rectangles over areas, or pick elements. Each note can carry pasted, dropped or captured images and short screen clips. Nothing is sent anywhere. When you're done, **Copy** puts the whole batch on your clipboard in the shape the target needs. It is copy-first and has no automatic sending.

- One self-contained file, `dist/dial-notes.js` (~136 KB unminified, ~97 KB min). Zero runtime dependencies.
- All UI lives in an open Shadow DOM with a `!important` `:host` reset. Host CSS can't get in and our CSS can't get out. The tests check both directions.
- The look borrows DialKit's dense row panels and follows a Geist-like palette: hairlines, blur, 12–13px type and tabular numbers. Light and dark follow `prefers-color-scheme`. Springs run 150–300ms and are dropped under `prefers-reduced-motion`.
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
| Describe | Type in the note popover. **⌘V** pastes images or videos, or drag-drop them, or use **Attach**. |
| Capture | **Capture** grabs a PNG of the spot (Chromium, `getDisplayMedia` with `preferCurrentTab`, cropped to the pin, area or element). **Record** records a webm clip (≤30s, cropped for areas and elements, full tab for points). **Pins in capture: On/Off** decides whether the numbered pins appear in the image. |
| Annotated screenshot | List panel → **Screenshot** captures the whole viewport with every pin and area mark. |
| Copy | The split button in the toolbar. The main part runs the chosen target, ▾ picks another one. **⌘⇧C** (or **⇧C**) runs it from the keyboard. |

Pins re-anchor to the element under them, so they follow scroll, resize and layout changes. If that element is gone, the pin falls back to its recorded page coordinates. Notes, attachments and the draft batch persist in **IndexedDB** per URL (origin + path + query) across reloads. Toolbar position and the chosen target are kept in localStorage.

**Batches.** Everything you annotate goes into the current draft batch. A *finishing* copy (chat, paths, files, zip) marks it **copied**, archives it under **History**, and starts a fresh batch. The toast offers **Keep editing**, which reopens the batch. History batches keep their blobs and can be copied again with any target. Copying an empty batch asks first; nothing else asks for confirmation. **Clear** and **Delete** have Undo.

### Keyboard

| Key | Action |
| --- | --- |
| ⌥D | Show / collapse toolbar (collapses to a dot) |
| C (or P) | Point / area mode |
| S (or V) | Element pick mode |
| L | Notes & History panel |
| ⌘⇧C / ⇧C | Run the chosen Copy target. Chrome may claim ⌘⇧C for DevTools; ⇧C always works. |
| E | Export .zip |
| ⌘↵ / Esc | Save / cancel the note |
| Esc | Close panel → close note → clear selection → leave mode |
| ↑ ↓ / ⌘⌫ | Move through / delete notes in the list |
| Grip + arrow keys | Move the toolbar between corners. You can also drag it; it snaps to the nearest corner. |

Single-letter shortcuts only work while the toolbar is expanded and focus isn't in a text field.

## Copy targets

| Target | Needs | What lands where |
| --- | --- | --- |
| **Copy for chat** (default) | nothing | One clipboard item with `text/plain` (Markdown with `attachments/NN-x.png` refs) and `text/html` (the same content with every image inlined as a `data:` URI). Rich-paste targets get the pictures; plain fields get the text. |
| **Copy with file paths** | companion | Saves the batch to `~/.dial-notes/inbox/<stamp>-<slug>/` (`notes.md`, `batch.json`, `attachments/`) and copies Markdown with **absolute** paths, for local agents that read files. |
| **Copy files** | companion on macOS | Saves the batch, then puts `notes.md` and every attachment on the system pasteboard as file URLs (`NSPasteboard writeObjects` via `osascript -l JavaScript`). The companion reads the pasteboard back to confirm. ⌘V in Finder or a chat app pastes the files. |
| **Copy image** | nothing | One PNG: the annotated screenshot, or the first image. Each thumbnail also has its own copy button. The batch is not archived. |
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
  finishes: true,          // archive the batch to History on success
  requires: null,          // or 'companion' / 'companion-mac'
  async run(ctx) {
    // Write to the clipboard BEFORE the first await (user-activation rule); values may be promises.
    await ctx.clipboard.write({ 'text/plain': new Blob([ctx.markdown()], { type: 'text/plain' }) });
    return { message: 'Copied for Linear', detail: `${ctx.batch.annotations.length} notes` };
  },
});
```

`ctx` gives you `batch`, `names` (attachment id → file name), `markdown(opts)`, `html(opts)`, `json(opts)`, `files()` (→ `[{ name, type, blob, att }]`), `getBlob(att)`, `clipboard.write(map)`, `companion.save({ pasteboard })`, `download(blob, name)`, `toPNG(blob)`, `pickImage()`, `slug` and `stamp`. For a built-in target, add a file next to `chat.js` and list it in `src/targets/index.js`.

## Example: copied Markdown

This is the exact text/plain that the e2e test copied with **Copy for chat**. It is regenerated on every run in `$TMPDIR/dial-notes-test-home/test-output/copied-for-chat.md`.

````markdown
# UI feedback (Dial Notes)

Apply each annotation below in the source code. Locate elements by selector, classes, text and component name. Coordinates are CSS pixels; "page" coordinates include scroll, "viewport" coordinates do not. Attachments show what each note points at; open them before editing.

- Page: http://127.0.0.1:4997/demo/
- Route: `/demo/`
- Title: Acme · Billing
- Viewport: 1280×800 @1x, light scheme, scrolled to y=0
- Annotations: 4 · Attachments: 5
- Annotated screenshot (numbered pins match the list below): `attachments/annotated-screenshot.png`

## 1. Point on button "Upgrade to Team"

**Note:** Make "Upgrade to Team" the obvious primary action; it competes with Compare plans.

- Type: Point
- Where: page (222, 527) · viewport (222, 527)
- Under the pointer:
  - Selector: `button[data-testid="upgrade"]`
  - Element: `<button class="btn btn-primary" data-testid="upgrade" type="button">`
  - Text: "Upgrade to Team"
  - Box: x=177 y=509 w=149 h=43 (CSS px, page coordinates)
- Attachments:
  - `attachments/01-a.png` (image/png, 160×100, pasted)
  - `attachments/01-b.png` (image/png, 462×300, area capture)

## 2. Point on div "$20 / month per seat"

**Note:** Price is too heavy, drop it to 32px and align the "/ month" baseline.

- Type: Point
- Where: page (197, 295) · viewport (197, 295)
- Under the pointer:
  - Selector: `div.price`
  - Element: `<div class="price">`
  - Text: "$20 / month per seat"
  - Box: x=177 y=265 w=488 h=60 (CSS px, page coordinates)
- Attachments:
  - `attachments/02-a.jpg` (image/jpeg, 90×60, dropped)

## 3. Area covering 1 element inside #plan

**Note:** These stats need more breathing room and a quieter label colour.

- Type: Area
- Where: page x=169 y=568 w=504 h=99 · viewport x=169 y=568
- Inside: `#plan`
- Covers 1 element:
  - `div.stats` "4,812 Builds 182 GB Bandwidth 7 Seats used"
- Attachments:
  - `attachments/03-a.webm` (video/webm, 536×131, 1.6s, screen recording)

## 4. Element a "Overview" (+1 more)

**Note:** Nav items need a visible focus ring and more horizontal padding.

- Type: Element
- Element 1:
  - Selector: `nav[data-testid="top-nav"] > ul > li:nth-of-type(1) > a`
  - Element: `<a href="#">`
  - Text: "Overview"
  - Box: x=126 y=13 w=84 h=33 (CSS px, page coordinates)
- Element 2:
  - Selector: `a.active`
  - Element: `<a class="active" href="#">`
  - Text: "Billing"
  - Box: x=295 y=13 w=63 h=33 (CSS px, page coordinates)
````

## Programmatic API

`window.__dialNotes` exposes `open()`, `close()`, `toggle()`, `destroy()`, `batch()`, `history()`, `getMarkdown()`, `getJSON()`, `copy(targetId)`, `targets()`, `registerTarget(t)`, `setStreamProvider(fn)` (swap the capture source; the tests use a canvas stream), `lastResult` and `ready` (a promise).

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
  - History, the empty-batch prompt and the offline-companion error;
  - bookmarklet injection into a different localhost origin (CORS);
  - 403 for non-localhost origins.
- The **Copy files** test writes to the real macOS pasteboard; the test restores your previous text clipboard afterwards.

## Known limitations

- **Capture/Record** need Chromium's `getDisplayMedia` and a secure context (localhost counts). Each new capture session shows Chrome's "Share this tab?" prompt; the stream stays alive for 90s so captures in a row don't prompt again. The headless tests use a fake canvas stream, so the real prompt path has not been exercised. During a recording the toolbar stays visible, so it appears in full-tab clips.
- **Copy for chat** HTML flavour: whether images show up depends on the paste target's rich-text support. Videos are referenced by name only, never inlined. Images over 8 MB are not inlined.
- **Copy files** is macOS-only and has only been verified headless through the companion. Pasting into specific chat apps was not tested.
- React component names come from `__reactFiber$` (best effort, minified in production), `data-component` or `data-sentry-component`. Vue 3 and Svelte dev builds are detected; this was not exercised in the tests because the demo is vanilla.
- The companion accepts `Origin: null` (file:// pages) by default. Sandboxed iframes on any site also send `null`, so set `"allowFileOrigin": false` if that worries you.
- In point/element mode a transparent catcher covers the page, so page hover effects don't fire. The wheel scrolls nested scroll containers manually.
