# hitmark

> Point at your running UI, annotate it, and hand the notes to your coding agent. A drop-in browser overlay with zero runtime dependencies.

hitmark is made by Mark Markov (https://digitallymarked.com). It is MIT licensed.

- Website: https://hitmark.dev
- Agent guide (this file): https://hitmark.dev/llms.txt and https://hitmark.dev/agent
- Status: pre-release, version 0.5.0-rc.1. Not published to npm yet.

## Read this first: install status

The npm name `hitmark` is reserved, but the registry only holds an empty `0.0.1` placeholder. Do not run `npm install hitmark` from the registry; it installs nothing useful. Until the release, install from a local checkout of the repository the user gives you (a tarball or a linked folder). If the user has no checkout, stop and ask for one. Do not guess a URL.

## What hitmark does

A person opens their running app (localhost, a preview build or a static HTML file) and annotates it in the browser:

- Point: press C, click to drop a numbered pin, or drag to draw an area rectangle.
- Older element notes still open and can be edited.
- Edit text: press T, click text and type the new copy in place. It becomes a before/after note.
- Notes can include attachments (pasted, dropped or picked files up to 50 MB). They are references the user supplied, not screenshots.
- Copy puts every open note on the clipboard as Markdown, grouped by route, including notes copied earlier. It includes the page URL, route, viewport, a unique CSS selector for each note, the element's text, computed style, box and the exact before/after diff for text edits.
- Copy and Export leave pins in place. When the code under a pin changes (reload, HMR or re-render), the pin is flagged "changed, check it". Resolve a note to move it to History. Batch and History opens Batch when notes are open and History otherwise. Press L to open Batch. Choose Resolve all in the footer to move all open notes to History without copying. Open History to review or restore them. Numbering restarts at #1 after the last open note is resolved.

All overlay UI lives in an open Shadow DOM. The SDK never contacts a server unless the companion is enabled.

## Workflow for coding agents

1. Inspect the project: framework, bundler, package manager, where the browser entry is.
2. Install hitmark as a dev dependency from the local checkout (see Install). Never add it to production dependencies.
3. Mount it once, in development (or an explicit preview flag) only, guarded so production builds drop it.
4. Use a stable `projectKey` per project, not per route.
5. Run the app and confirm the toolbar appears in the bottom corner. Do not add it to server-rendered output.
6. When the user pastes hitmark notes, apply each numbered note in source code. Locate elements by the selector, classes, text and component name in the note. Coordinates are CSS pixels.
7. For text edits, replace the exact "before" string with the "after" string in the matching element only; the same string can appear elsewhere.
8. Open attachments the note points to before editing. They describe the desired result.
9. Reply with what you changed per note number, so the user can resolve the matching pins.
10. Run the project's own build and checks.

## Install

From the hitmark checkout (an npm workspace; the SDK is `packages/hitmark`):

```bash
cd path/to/hitmark
npm ci
npm run pack:sdk           # builds packages/hitmark and packs artifacts/hitmark-0.5.0-rc.1.tgz
```

Then, from the user's app:

```bash
npm install -D path/to/hitmark/artifacts/hitmark-0.5.0-rc.1.tgz
```

Or link the folder while developing hitmark itself:

```bash
npm install -D --no-install-links path/to/hitmark/packages/hitmark
```

A tarball is a snapshot: rebuilding the checkout does not update an app that installed it. Absolute `file:` paths are not portable to other machines or CI.

## Mount: Vite (any framework, including vanilla)

Put this in the browser entry, after `document.body` exists:

```js
if (import.meta.env.DEV || import.meta.env.VITE_HITMARK_PREVIEW === '1') {
  let disposed = false;
  let hitmark;

  void import('hitmark').then(({ mountHitmark }) => {
    if (!disposed) hitmark = mountHitmark({ projectKey: 'my-app' });
  }).catch(console.error);

  import.meta.hot?.dispose(() => {
    disposed = true;
    hitmark?.destroy();
  });
}
```

A normal production build (flag unset) eliminates the import. Verify with `rg -l 'hitmark-overlay' dist` (expect no matches).

## Mount: React and Next.js App Router

Render one client component once from the root layout:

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
        if (!disposed) hitmark = mountHitmark({ projectKey: 'my-app' });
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

In `next.config.mjs`, give the flag a build-time default so it is a literal:

```js
export default {
  env: {
    NEXT_PUBLIC_HITMARK_PREVIEW: process.env.NEXT_PUBLIC_HITMARK_PREVIEW === '1' ? '1' : '0',
  },
};
```

## Mount: plain HTML, script tag or bookmarklet

With the companion running (`npm run serve` in the checkout, or `npm exec -- hitmark serve` in an app that installed the package), it serves the classic bundle on port 4999:

```html
<script src="http://127.0.0.1:4999/hitmark.js" defer></script>
```

The bookmarklet loads the same file into any page. Open http://127.0.0.1:4999/ and drag the "hitmark" button to the bookmarks bar. Pages with a strict CSP `script-src` may block it.

On a hosted page that can never reach 127.0.0.1, self-host `dist/hitmark.js` and add `data-companion="off"`.

## The companion (optional)

`hitmark serve` is a zero-dependency Node server on 127.0.0.1:4999. It serves the classic script and the bookmarklet, and it handles the copy targets that need the filesystem. The menu sets the default action. Click the main button or press ⌘↩ / Ctrl+Enter (alias ⇧C) to run it on every open note across all routes.

- Copy (default) writes Markdown plus HTML with inline images to the clipboard. It works without the companion.
- Export downloads the notes and attachments as a ZIP file without the companion.
- Copy & Resolve moves unchanged notes to History after a successful copy. Notes edited or added during the copy stay open.

The SDK offers two additional companion targets.

- Copy with file paths (`copy('paths')`, companion): saves `notes.md`, `batch.json` and `attachments/` under `~/.hitmark/inbox/` and copies Markdown with absolute paths. Best for local agents that read files.
- Copy files (`copy('files')`, companion on macOS): puts the files on the pasteboard.

The SDK never contacts the companion unless you pass `companion: true` (or a base URL) to `mountHitmark`.

## Guest review on preview builds

Opt-in subpath `hitmark/review`, for collecting account-free feedback from people who don't run the app locally. Use the same `projectKey`, `reviewId` and `buildId` on both pages. Mount the guest UI instead of the regular overlay on the guest page.

```js
const scope = { projectKey: 'acme', reviewId: 'billing', buildId: 'preview-42' };

// Guest page: reviewers download a portable .hitmark file (or send it to a receiver you configure).
const { mountGuestReview } = await import('hitmark/review');
const guest = mountGuestReview(scope);
await guest.ready;
```

```js
// Owner page: open the .hitmark file, view each note on the page, Copy for agent, Resolve.
const { mountReviewInbox } = await import('hitmark/review');
const owner = mountReviewInbox(scope);
await owner.ready;
```

Keep any receiver bearer token out of URLs, logs and committed code. Review does not capture screenshots; only PNG/JPEG references a reviewer opts in travel.

## Programmatic API

`mountHitmark(options)` returns a handle. Options: `projectKey`, `companion`, `targets`. The handle has `ready` (a promise), `open()`, `close()`, `toggle()`, `show()`, `hide()`, `setAnnotationsHidden()`, `batch()`, `history()`, `getMarkdown()`, `getJSON()`, `copy(targetId, { scope })`, `round()`, `resolve(n)`, `resolveAll()`, `resolveCopied(signatures)`, `copySignature(note)`, `checkTargets()`, `selectorFor(el)`, `getBlob(id)`, `targets()`, `registerTarget(target)`, `lastResult` and `destroy()`. The classic script exposes the same handle as `window.__hitmark`.

`resolve(n)` uses the stable note number stored in `note.number`. `completeRound()` is a deprecated alias for `resolveAll()`.

## Keyboard

C point/area · T edit text · L open Batch · ⌘↩ / Ctrl+Enter run the default action (alias ⇧C) · E (⌘E on Mac) export .zip · R resolve a focused pin · H hide annotations · Option+D collapse the toolbar · Option+Shift+D hide everything · Esc steps back.

## Limits

- Storage is per browser origin. `localhost` and `127.0.0.1` are different origins.
- Change detection compares selector, visible text and size, not position. A colour-only change that keeps the size is not flagged.
- Copy files is macOS only.
- The automated tests run in Chromium only.
