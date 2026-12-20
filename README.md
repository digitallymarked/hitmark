<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/hitmark/assets/brand/lockup-dark.svg">
    <img src="packages/hitmark/assets/brand/lockup-light.svg" alt="hitmark" height="40">
  </picture>
</h1>

Point at your running UI, annotate it, and hand the round to your coding agent.

Run the selected Copy action with **⌘↩ / Ctrl+Enter** (alias **⇧C**). Export a .zip with **E (⌘E on Mac)**.

This repository is an npm workspace with two parts:

| Path | What | Docs |
| --- | --- | --- |
| [`packages/hitmark`](packages/hitmark) | The SDK: drop-in overlay, ESM package, classic `dist/hitmark.js`, the `hitmark serve` companion and guest review (`hitmark/review`). Zero runtime dependencies. | [SDK README](packages/hitmark/README.md) · [Guest review](packages/hitmark/docs/guest-review.md) |
| [`apps/web`](apps/web) | hitmark.dev: a static Astro site that runs the workspace SDK live on every page. | [Site README](apps/web/README.md) |

Pre-release: the npm name `hitmark` is reserved with an empty `0.0.1` placeholder. Install from a checkout (see the SDK README).

## Common commands (from the repository root)

```bash
npm ci
npm run build         # SDK: packages/hitmark/dist/hitmark.js + hitmark.min.js
npm test              # SDK: protocol tests + build + every headless browser spec
npm run serve         # SDK: companion on http://127.0.0.1:4999
npm run review        # SDK: two-person guest review demo
npm run pack:sdk      # SDK: build + pack artifacts/hitmark-0.5.0-rc.1.tgz

npm run web:dev       # site: build the SDK, then the Astro dev server
npm run web:build     # site: build the SDK, then apps/web/dist
npm run web:test      # site: build, then the headless smoke test
```

The site depends on the SDK through the workspace (`"hitmark": "*"`, linked to `packages/hitmark`). Its own dependencies (Astro) live in `apps/web` and never enter the SDK's dependency tree or its npm tarball.

MIT licence.
