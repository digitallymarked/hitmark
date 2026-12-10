<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/wordmark-dark.svg">
    <img src="assets/brand/wordmark-light.svg" alt="hitmark" height="40">
  </picture>
</h1>

Point at UI, describe it, attach images, then copy the round for an LLM. Pins stay on the page until you resolve them.

hitmark is a drop-in overlay for any localhost page or static HTML file. You drop numbered pins on exact points, drag rectangles over areas, or pick elements. Each note can carry pasted, dropped or captured images and short screen clips. Nothing is sent anywhere. When you're done, **Copy** puts the round on your clipboard in the shape the target needs. Copying never clears the screen: pins stay put, get flagged when the code under them changes, and leave when you resolve them or complete the round. It is copy-first and has no automatic sending.

- One self-contained file, `dist/hitmark.js` (~136 KB unminified, ~97 KB min). Zero runtime dependencies.
- All UI lives in an open Shadow DOM with a `!important` `:host` reset. Host CSS can't get in and our CSS can't get out. The tests check both directions.
- The look borrows DialKit's dense row panels and follows a Geist-like palette: hairlines, blur, 12–13px type and tabular numbers. The tool chrome is neutral grayscale (near-black primary in light, near-white in dark, gray focus rings with a 2px offset); red (`--hm-annotation*` tokens in `src/css.js`) is reserved for annotations: pins, area rectangles, page highlights. Light and dark follow `prefers-color-scheme`. Springs run 150–300ms and are dropped under `prefers-reduced-motion`.
- The optional companion (`npm run serve`) is a zero-dependency Node server on port **4999**. It serves the script for the bookmarklet and handles the two targets that need the filesystem or the macOS pasteboard.

## Install / run

```bash
cd ~/Projects/hitmark
npm install            # dev deps only: esbuild + @playwright/test
npm run build          # -> dist/hitmark.js, dist/hitmark.min.js
npm run serve          # companion on http://127.0.0.1:4999 (script, demo, /api)
open http://127.0.0.1:4999/demo/
```

The CLI is `hitmark` (`bin/hitmark.mjs`): `hitmark serve` starts the companion. Once the package is published that is `npx hitmark serve`; it isn't published yet, so run it from this repo (`npm run serve` or `node bin/hitmark.mjs serve`).

Companion options: `node bin/hitmark.mjs serve --port 4999 --host 127.0.0.1`. Its home is `~/.hitmark/` (override with `HITMARK_HOME`; the old `DIAL_NOTES_HOME` is still read as a fallback), and it creates `~/.hitmark/config.json` on first run:

```json
{ "port": 4999, "host": "127.0.0.1", "inboxDir": "~/.hitmark/inbox", "allowOrigins": [], "allowFileOrigin": true, "maxUploadMB": 500 }
```

## Three ways to load it

**(a) Script tag**

```html
<script src="http://127.0.0.1:4999/hitmark.js" defer></script>
```

**(b) Bookmarklet.** Start the companion, open http://127.0.0.1:4999/ and drag the "hitmark" button to your bookmarks bar. Or create a bookmark with this URL:

```
javascript:(()=>{if(window.__hitmark){window.__hitmark.toggle();return}const s=document.createElement('script');s.src='http://127.0.0.1:4999/hitmark.js?'+Date.now();s.onerror=()=>alert('hitmark: companion not running at http://127.0.0.1:4999 (npm run serve)');document.documentElement.appendChild(s)})()
```

Clicking it again toggles the toolbar instead of mounting a second copy. Pages with a strict CSP `script-src` will block it; use (a) or (c) there.

**(c) React / Next.js, dev only (one line).** In a client component or your root layout:

```tsx
{process.env.NODE_ENV === 'development' && <script src="http://127.0.0.1:4999/hitmark.js" defer />}
```

With the Next.js `<Script>` component: `{process.env.NODE_ENV === 'development' && <Script src="http://127.0.0.1:4999/hitmark.js" strategy="afterInteractive" />}`.
If you self-host the file (e.g. `public/hitmark.js`), add `data-companion="http://127.0.0.1:4999"` so the companion targets still find the server.

## Renamed from Dial Notes

hitmark was called Dial Notes. Nothing you set up for the old name breaks:

- **Old bookmarklets and script tags keep working.** The companion still serves `/dial-notes.js` and `/dial-notes.min.js` as aliases of `/hitmark.js` / `/hitmark.min.js` (same file), and `window.__dialNotes` is a getter for `window.__hitmark`. Swap in the bookmarklet above when convenient. `window.DIAL_NOTES_COMPANION` and `DIAL_NOTES_PORT` are read as fallbacks too.
- **Companion data.** On first run, if `~/.hitmark` doesn't exist and `~/.dial-notes` does, the companion copies `~/.dial-notes` to `~/.hitmark` (config + inbox; an `inboxDir` inside the old home is pointed at the new one). The old folder is left in place; delete it yourself once you're happy. Skipped when `HITMARK_HOME` / `DIAL_NOTES_HOME` is set.
- **Overlay data.** The first time hitmark opens on an origin, it copies the old `dial-notes` IndexedDB (rounds, history, attachment blobs) and the `dial-notes:v2:*` localStorage settings (toolbar corner, collapsed state, chosen target) into the `hitmark` stores. It runs once per origin (marker `hitmark:v2:migrated`), never overwrites hitmark data and never deletes the old database.

## The flow: point → describe / attach → Copy

| Step | How |
| --- | --- |
| Point | Press **C** (or the pin button). **Click** drops a numbered pin at that exact pixel. **Drag** draws a rectangle. |
| Pick elements | Press **S**. Hover shows a box-model highlight and a selector chip. **Click** picks, **Shift/Alt-click** multi-selects, then click or **Enter** to write the note. **Arrow keys** walk the DOM (↑ parent, ↓ child, ←/→ siblings). |
| Edit text | Press **T**. Hovering text shows a neutral outline and *Click to edit*. **Click** a word (it is selected), **drag** across text, or select text and press **Enter**; arrow keys + **Enter** work from the keyboard. The text becomes editable in place (`plaintext-only`, only that one text node, so child elements and markup are untouched; inputs edit their value or placeholder). **Enter** / **⌘↵** saves, **Esc** cancels, clicking outside saves; **⇧Enter** adds a line only where the element renders newlines. Links and buttons don't navigate or fire while you edit. A change becomes a **Text edit** note: red pin, the edited text keeps a dashed red underline, and the popover shows the before/after with **Revert** (undo available). Editing the same text again updates that note. Edits persist with the round and are re-applied on reload while the page still shows the *before* text; if it already shows the *after* text the note is flagged *Likely fixed, check it*; a framework re-render that resets it flags *Changed, check it*. The copy has the element's HTML as it was before the edit (children collapsed, ~200 chars) and its parent, a `diff` block, the exact changed segment, and an instruction to replace the *before* string in that element only. When the *before* string appears more than once in the page's visible text (or in `<title>`), the copy says how many times and to change only the one matching the selector/snippet. |
| Describe | Type in the note popover. **⌘V** pastes images, videos or any file (PDF, Markdown, …, max 50 MB each), or drag-drop them, or use **Attach**. Files show as compact cards; small text files (.md, .txt, .json, .css, .html, .csv) travel inline in the copy (first 16 KB), PDFs with their page count. **Copy** warns first when a note has no description (*Add* / *Copy anyway*). |
| Capture | **Capture** grabs a PNG of the spot (Chromium, `getDisplayMedia` with `preferCurrentTab`, cropped to the pin, area or element). **Record** records a webm clip (≤30s, cropped for areas and elements, full tab for points). Captures always include the numbered pins and area outlines; the toolbar and popovers are hidden from the frame. |
| Annotated screenshot | List panel → **Screenshot** captures the whole viewport with every pin and area mark. |
| Copy | The split button in the toolbar. The main part runs the chosen target, ▾ picks another one. **⌘⇧C** (or **⇧C**) runs it from the keyboard. |

Pins re-anchor to the element under them, so they follow scroll, resize and layout changes. If that element is gone, the pin falls back to its recorded page coordinates. Notes, attachments and the draft batch persist in **IndexedDB** per URL (origin + path + query) across reloads. Toolbar position and the chosen target are kept in localStorage.

**What the Markdown says about each element.** Every selector is anchored on a stable ancestor (id, `data-testid`-style attribute, or a landmark tag such as `footer`/`nav`/`main` when it is unique), siblings get parallel `:nth-of-type()` paths, and each one is checked with `querySelectorAll(...).length === 1`. Point and Element notes include a **Computed style** line (color, background resolved through transparent ancestors with the ancestor named, first font family, size/line-height, weight, letter-spacing); Area notes include it for the first 3 covered elements. An area that fully contains fewer than two meaningful elements (a narrow box over a table column, a strip over list bullets) is described by what it **overlaps**: the most specific elements it covers significantly (≥40% of the element, ≥50% of the box, or a run of same-shaped siblings/cousins covering ≥30% of the box), collapsed into one selector pattern (`#usage > table > tbody > tr > td:nth-child(3)` ×3 with sample texts), a hint when only an edge is covered (*leading edge only: the first 23px of each, where the ::before bullet / icon sits*), and the nearest common container. Every saved Area note also attaches an **area capture** (cropped PNG with its pin and outline) on its own. The browser is asked to share the tab at most once per page session (the first area popover says so before you save; the share prompt uses `preferCurrentTab`, so it offers only this tab); if it is declined or dismissed, capture stays off for the tab's session and the list and toolbar menu show *Capture off · Enable*. Areas without a capture say *Area capture: not attached (…)* in the copy. A point that lands in a container's padding or gap reports the container, the **nearest element** and an **insertion point** (*between `#plan > ul.features` (ends 8px above) and `#plan > div.actions` (starts 16px below)*). Notes made with an older version are backfilled from the live page on Copy, or marked *Details unavailable (note made with an older version)*.

**Attachment roles.** Each attachment is a **capture** (area capture, Capture, Record, screenshot: shows the annotated spot as it is now) or a **reference** (pasted, dropped or picked files: an example of the desired result). The chip on each thumbnail in the popover (*Capture* / *Example*) shows the role and toggles it. The copy labels every attachment with its role. A point on `body`/`html` or on a container larger than half the viewport is reported as a container (text cut to ~60 chars) plus the **Nearest element**: the closest text or leaf element, preferring anything within 24px and falling back to 160px with the distance stated. The page URL is in backticks so chat apps don't try to fetch it.

**Rounds.** Everything you annotate goes into the current round (Round 1, 2, ...). The round, its notes and their states persist in IndexedDB across reloads.

1. **Copy** (any target) leaves every pin and area in place and marks the round **copied**: pins switch to a quiet dimmed red with a small check, and the list shows *Round 1 · copied*. The toast just says *Copied · Round 1* (the target's summary goes underneath). You can keep adding notes; they are tagged **New since copy**, and the next copy asks **Copy only new** (default) or **Copy all**. Copies keep the pin numbers, so "note 5" means the same thing in chat and on the page.
2. **Code changes come in.** On a page reload and on DOM mutations (HMR, re-renders; debounced 250ms), each note's anchor is compared with its fingerprint (selector + visible text + size; areas compare the text of the covered elements). Nothing is ever cleared automatically. A changed target gets a small amber **changed, check it** dot on its pin and a tag in the list; opening the note clears the dot. A target that can no longer be found moves to the list's **Detached** section with its note and attachments, and comes back if the element reappears.
   **Clear fixed items.** When copied notes in the round are flagged, one calm prompt appears above the toolbar (neutral, non-modal, never takes focus): *3 notes look fixed · 2 fixed · 1 changed*. **Fixed** = a text edit whose *after* text the page now shows (high confidence); **changed** = any other copied note whose target changed. **Review** steps through them by number: each opens at its pin with **Resolve** / **Not fixed** (Not fixed clears the flag and keeps the note). **Resolve all** resolves only the fixed ones, with Undo. Once every flagged note is handled, the prompt offers **Complete round** (the usual flow, carry-over included); it also appears whenever every note in the round is resolved. **×** dismisses it until something else changes (the dismissal survives reloads). Archiving never undoes a real fix: only text hitmark wrote itself is put back.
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
| Grip + arrow keys | Move the toolbar between corners. You can also drag it (grip or the hitmark glyph); it snaps to the nearest corner. |

Single-letter shortcuts only work while the toolbar is expanded and focus isn't in a text field.

## Copy targets

| Target | Needs | What lands where |
| --- | --- | --- |
| **Copy for chat** (default) | nothing (companion optional) | One clipboard item with `text/plain` (Markdown) and `text/html` (the same content with every image inlined as a `data:` URI). Plain text cannot carry images, so when the companion is reachable the round is also saved to `~/.hitmark/inbox/<stamp>-<slug>/` and the plain text points at the files by **absolute** path. Offline, the plain text keeps `attachments/NN-x.png` names, says in one line that the attachments were not included, and the toast hints *Image not included in plain-text paste - start companion or use Copy image/Export*. |
| **Copy with file paths** | companion | Saves the batch to `~/.hitmark/inbox/<stamp>-<slug>/` (`notes.md`, `batch.json`, `attachments/`) and copies Markdown with **absolute** paths, for local agents that read files. |
| **Copy files** | companion on macOS | Saves the batch, then puts `notes.md` and every attachment on the system pasteboard as file URLs (`NSPasteboard writeObjects` via `osascript -l JavaScript`). The companion reads the pasteboard back to confirm. ⌘V in Finder or a chat app pastes the files. |
| **Copy image** | nothing | One PNG: the annotated screenshot, or the first image. Each thumbnail also has its own copy button. Does not mark the round as copied. |
| **Export .zip** | nothing | Downloads `hitmark-<slug>-<stamp>.zip` with `notes.md`, `batch.json` and `attachments/`. It uses a store-only zip writer with no dependencies (`src/zip.js`). |

If a companion target is chosen while the companion is down, the menu shows *"Companion offline · npm run serve"* and running it shows a toast: *"Companion not running at http://127.0.0.1:4999. Start it with: npm run serve"*.

### Writing a target

Targets are small modules registered in `src/targets/`. The interface is in `src/targets/registry.js`:

```js
window.__hitmark.registerTarget({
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

The exact `text/plain` from **Copy for chat** for `node scripts/repro-mark-round.mjs`: a replay of a real round on `demo/index.html` at 1920×963 (four text edits; an area over the Amount column; an area over the feature bullets with a dropped example icon), with the companion running on 4999. Attachment paths are absolute because the companion saved the round to the inbox. Headless Chromium can't capture a tab, so the script feeds the area captures from `page.screenshot()` of the same page through `setStreamProvider`. The e2e suite writes its own copy to `$TMPDIR/hitmark-test-home/test-output/copied-for-chat.md` on every run.

````markdown
# UI feedback (hitmark)

Apply each annotation below in the source code. Locate elements by selector, classes, text and component name. Coordinates are CSS pixels; "page" coordinates include scroll, "viewport" coordinates do not. Open the attachments before editing: "capture" attachments show the annotated spot as it is now; "reference" attachments are examples of the desired result (not the current page). Text edits were typed live on the page: for each one, find the element by its selector and HTML snippet, then replace the exact "before" string with the "after" string in that element only (the same string can appear elsewhere on the page).

- Page: `http://127.0.0.1:4999/demo/`
- Route: `/demo/`
- Title: Acme · Billing
- Viewport: 1920×963 @1x, light scheme, scrolled to y=0
- Round: 1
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
+ My Billing
```

Changed segment: "Billing" → "My Billing"

In the source of the element above, replace the exact before string `Billing` with `My Billing`.

Note: "Billing" appears 2 times on this page; change only the one matching the selector/snippet above. It is also in the document <title>.

## 2. Text edit on span "Seats used"

- Type: Text edit
- Selector: `#plan > div.stats > div.stat:nth-of-type(3) > span`
- Element: `<span>`
- Computed style: color #6b7280 · background #ffffff (from `#plan`) · font -apple-system 13px/19.5px weight 400 · letter-spacing normal
- Box: x=845 y=625 w=67 h=16 (CSS px, page coordinates)
- HTML before the edit: `<span>Seats used</span>`
- Parent: `#plan > div.stats > div.stat:nth-of-type(3)` (<div>)

```diff
- Seats used
+ Seats taken
```

Changed segment: "Seats used" → "Seats taken"

In the source of the element above, replace the exact before string `Seats used` with `Seats taken`.

## 3. Text edit on b "182 GB"

- Type: Text edit
- Selector: `#plan > div.stats > div.stat:nth-of-type(2) > b`
- Element: `<b>`
- Computed style: color #111111 · background #ffffff (from `#plan`) · font -apple-system 20px/30px weight 700 · letter-spacing normal
- Box: x=679 y=591 w=125 h=30 (CSS px, page coordinates)
- HTML before the edit: `<b>182 GB</b>`
- Parent: `#plan > div.stats > div.stat:nth-of-type(2)` (<div>)

```diff
- 182 GB
+ 182 gB
```

Changed segment: "182 GB" → "182 gB"

In the source of the element above, replace the exact before string `182 GB` with `182 gB`.

## 4. Text edit on p "Manage your plan, usage and invoices."

- Type: Text edit
- Selector: `main > p.lede`
- Element: `<p class="lede">`
- Computed style: color #6b7280 · background #fafafa (from `body`) · font -apple-system 15px/22.5px weight 400 · letter-spacing normal
- Box: x=472 y=146 w=976 h=23 (CSS px, page coordinates)
- HTML before the edit: `<p class="lede">Manage your plan, usage and invoices.</p>`
- Parent: `main` (<main>)

```diff
- Manage your plan, usage and invoices.
+ Manage your plan, usage and invoices. asdasd
```

Changed segment: "Manage your plan, usage and invoices." → "Manage your plan, usage and invoices. asdasd"

In the source of the element above, replace the exact before string `Manage your plan, usage and invoices.` with `Manage your plan, usage and invoices. asdasd`.

## 5. Area over 4 elements (partial overlap) inside #usage

**Note:** Make it so it shows amounts and show all the usage with an all

- Type: Area
- Where: page x=1286 y=318 w=78 h=165 · viewport x=1286 y=318
- Inside: `#usage`
- Fully contains no meaningful element; the box only overlaps parts of the elements below.
- Overlaps (most specific elements under the box; repeated ones collapsed into one selector):
  - `#usage > table > thead > tr > th:nth-of-type(3)` "Amount" · covers 56% of the width
  - `#usage > table > tbody > tr > td:nth-child(3)` ×3 (every match on the page): "$140.00", "$140.00", "$120.00" · covers 56% of the width of each
- Nearest common container: `#usage > table` "Invoice Date Amount #1042 Nov 30 $140.00 #1031 …"
- Attachments:
  - `/Users/markmarkov/.hitmark/inbox/20261209-171739-acme-billing/attachments/05-a.png` (image/png, 110×197, area capture) — capture: shows the annotated spot

## 6. Area over 4 elements (partial overlap) inside #plan

**Note:** Add icon inside

- Type: Area
- Where: page x=489 y=368 w=31 h=127 · viewport x=489 y=368
- Inside: `#plan`
- Fully contains no meaningful element; the box only overlaps parts of the elements below.
- Overlaps (most specific elements under the box; repeated ones collapsed into one selector):
  - `#plan > ul.features > li` ×4 (every match on the page): "Unlimited projects", "10 team seats included", "Preview deployments", … · leading edge only: the first 23px of each (488px wide), where the ::before bullet / icon sits
- Nearest common container: `#plan > ul.features` "Unlimited projects 10 team seats included Previ…"
- Attachments:
  - `/Users/markmarkov/.hitmark/inbox/20261209-171739-acme-billing/attachments/06-a.png` (image/png, 64×64, dropped) — reference: example of the desired result
  - `/Users/markmarkov/.hitmark/inbox/20261209-171739-acme-billing/attachments/06-b.png` (image/png, 63×159, area capture) — capture: shows the annotated spot

Saved batch: `/Users/markmarkov/.hitmark/inbox/20261209-171739-acme-billing/notes.md`
````

## Programmatic API

`window.__hitmark` exposes `open()`, `close()`, `toggle()`, `destroy()`, `batch()`, `history()`, `getMarkdown()`, `getJSON()`, `copy(targetId, { scope: 'new' | 'all' })`, `round()`, `resolve(n)`, `completeRound()`, `checkTargets()`, `selectorFor(el)`, `targets()`, `registerTarget(t)`, `setStreamProvider(fn)` (swap the capture source; the tests use a canvas stream), `lastResult` and `ready` (a promise).

## Tests

All tests are headless Chromium via Playwright, so no windows open. The companion runs on port **4997** with a throwaway home (`$TMPDIR/hitmark-test-home`). It never touches `~/.hitmark` or a companion already running on 4999.

The tests, `scripts/repro-mark-round.mjs`, `scripts/record-motion.mjs` and `scripts/record-clear-fixed.mjs` run against a frozen copy of the demo, `tests/fixtures/demo/` (served at `/demo/` via `HITMARK_DEMO_DIR`), so `demo/index.html` can change, e.g. by applying a feedback round, without moving their coordinates. Without a URL argument the two scripts start their own companion on the fixture (`scripts/fixture-companion.mjs`).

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
  - IndexedDB contents (draft batch and 6 blobs, including the automatic area capture) and restore after a reload;
  - targets 1, 2, 3 (macOS), 4 and 5, including `unzip -l` / `unzip -t` on the zip, path resolution in the inbox, and an independent JXA read-back of the pasteboard;
  - Copy for chat with the companion (absolute paths that exist) and offline (relative paths, the not-included line and toast hint);
  - Mark's first round: area over `#usage`, area over the footer links (parallel `footer > a:nth-of-type(n)` selectors), a point on the page background (container text, nearest element, computed style), and `querySelectorAll(selector).length === 1` for every selector;
  - the round lifecycle: pins persist after copy, new-since-copy and *Copy only new*, the changed flag after a DOM mutation, Detached, resolve + undo + R on a pin, Complete round with carry-over, and rounds across reloads;
  - Complete round (archive all), History and the empty-round prompt, plus the offline-companion error;
  - bookmarklet injection into a different localhost origin (CORS);
  - 403 for non-localhost origins.
- `tests/textedit.spec.mjs`: Edit text: hover hint, click-to-edit and commit, before/after + diff in chat / paths / zip / JSON, re-edit updates one note, Esc cancel, click-outside commit, links/buttons never fire, keyboard path, shortcuts inert while typing, revert + undo, reload re-apply, source-fixed and re-render flags, input placeholder/value, mixed children, raw whitespace, long-text segments.
- `tests/copyfix.spec.mjs`: Mark's two boxes at 1920×963 (Amount column → `td:nth-child(3)` ×3 with sample texts; bullets → `ul.features > li` ×4 with a leading-edge / bullet hint; nearest common container), automatic area capture (pins + outline in frame, no chrome) and the recorded *not attached* path, text-edit HTML snippet / parent / occurrence warning, snippet truncation, attachment roles + chip toggle + persistence.
- `tests/clearfixed.spec.mjs`: the fixed-items prompt after a source change (served as an edited copy of the demo): *2 fixed · 1 changed*, non-modal and neutral, Review with Resolve / Not fixed, Resolve all + Undo, Complete round with carry-over, the collapsed count, dismissal that holds across reloads until something new changes, archive never reverting a real fix, and the entry motion sampled per frame (no sideways travel, ≤6px rise, opacity only under reduced motion).
- `scripts/record-clear-fixed.mjs`: records the end-to-end demo (real-time and frame-stepped 30 fps mp4, contact sheets) from a temporary copy of the demo whose source file is edited on disk between rounds.
- `tests/migrate.spec.mjs`: the rename: real rounds, history, an attachment blob and toolbar settings written under the old `dial-notes` IndexedDB/localStorage names come back identical under hitmark, once (a note deleted afterwards stays deleted), the old database stays; `window.__dialNotes` and `/dial-notes.js` aliases; the real CLI with `HOME` in a temp dir copies `~/.dial-notes` → `~/.hitmark` (config `inboxDir` rewritten, old folder untouched, no second copy).
- `tests/float.spec.mjs`: popover, list and menu never travel: sampled every frame, the first painted frame is already at the final position (new pin, far pin, pin A→B, scroll, after snapping, after collapse/expand).
- The **Copy files** test writes to the real macOS pasteboard; the test restores your previous text clipboard afterwards.

## Known limitations

- **Capture/Record** (and the automatic area capture) need Chromium's `getDisplayMedia` and a secure context (localhost counts). Each new capture session shows Chrome's "Share this tab?" prompt, so the first Area note you save may ask; if it is refused, later areas in that page session don't ask again and record *not attached*; the stream stays alive for 90s so captures in a row don't prompt again. The headless tests use a fake canvas stream, so the real prompt path has not been exercised. During a recording the toolbar stays visible, so it appears in full-tab clips.
- **Copy for chat** HTML flavour: whether images show up depends on the paste target's rich-text support. Videos are referenced by name only, never inlined. Images over 8 MB are not inlined.
- Change detection compares selector, visible text and size, not position (sticky and scroll-linked elements move without code changes). A style-only change that keeps the size (e.g. colour) is not flagged. HMR is detected through the DOM mutations it causes; there is no bundler hook.
- **Copy files** is macOS-only and has only been verified headless through the companion. Pasting into specific chat apps was not tested.
- React component names come from `__reactFiber$` (best effort, minified in production), `data-component` or `data-sentry-component`. Vue 3 and Svelte dev builds are detected; this was not exercised in the tests because the demo is vanilla.
- The companion accepts `Origin: null` (file:// pages) by default. Sandboxed iframes on any site also send `null`, so set `"allowFileOrigin": false` if that worries you.
- Edit text edits one text node (or one input's value/placeholder) at a time: a drag across several elements is clamped to the text node where it starts. Shift+Enter inserts a newline only in `textarea`s and elements with `white-space: pre*`. Live edits are not reconciled with frameworks: if React/Vue re-renders the node, the page shows the source text again and the note is flagged, not re-applied.
- In point/element/text mode a transparent catcher covers the page, so page hover effects don't fire. The wheel scrolls nested scroll containers manually.
