# hitmark.dev (apps/web)

The show-and-tell site for hitmark. Static [Astro](https://astro.build) output, no framework runtime on the page.

- `/`: hero, a live playground, the feature tour, and "Plug hitmark into your dev flow".
- `/agent` and `/llms.txt`: the agent guide, one Markdown source (`src/content/agent.md`).
- `/review`: a live guest review demo (reviewer and owner roles on one path).

Every page except `/review` mounts the real SDK from the workspace (`import('hitmark')`, `companion: false`), so visitors can drop pins on the site itself. `/review` mounts `hitmark/review` instead, as the SDK README prescribes.

## Commands (from the repository root)

```bash
npm run web:dev       # build the SDK, then astro dev
npm run web:build     # build the SDK, then apps/web/dist
npm run web:test      # build, then scripts/smoke.mjs (headless Chromium)
SHOTS_DIR=/abs/dir npm test -w @hitmark/web   # smoke test + full-page screenshots
```

`scripts/smoke.mjs` checks every route (200 + title), console errors, horizontal overflow at 1440/375/320 in light and dark, that the overlay mounts, that a pin can be placed and appears in `getMarkdown()`, that "Ship a change" flags it, that hostile page CSS leaves the toolbar untouched, that the toolbar chrome flips with the site theme, and a guest → owner `.hitmark` round trip.

## Media

`public/media/*` are WebP conversions of the SDK's own headless screenshots (`packages/hitmark/screenshots/`) plus `loop.mp4` (`screenshots/motion/clear-fixed-realtime.mp4`). `review-*.webp` comes from `node scripts/shot-review.mjs <dir>` after a build; convert with `cwebp -q 82`.

Brand: the header lockup is inlined from `packages/hitmark/assets/brand/lockup-light.svg` and recoloured with CSS (text `currentColor`, pin `--annotation`). Favicon, OG image, manifest and Geist fonts were taken from the hitmark.dev holding page.

## Deploying (Vercel)

Needs Mark's approval before any of it is set on the `hitmark-site` project:

- Root Directory: `apps/web` (with "Include files outside the root directory" on, so the workspace SDK resolves).
- Install Command: `npm ci` (runs at the repository root because of workspaces).
- Build Command: `cd ../.. && npm run web:build`. Output Directory: `dist`.
- Ignored Build Step: `git diff --quiet HEAD^ HEAD -- . ../../packages/hitmark/src ../../packages/hitmark/package.json ../../package-lock.json` (skip deploys for changes that can't affect the site).
