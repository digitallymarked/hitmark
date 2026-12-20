<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/hitmark/assets/brand/lockup-dark.svg">
    <img src="packages/hitmark/assets/brand/lockup-light.svg" alt="hitmark" height="40">
  </picture>
</h1>

Point at your running UI, annotate it, and hand the round to your coding agent.

**Website: [hitmark.dev](https://hitmark.dev)**

```sh
npm install -D hitmark
```

Setup, framework guides, copy targets and the API are in the **[package README](packages/hitmark/README.md)**.

## Repository

An npm workspace with two packages:

| Path | Contents |
| --- | --- |
| [`packages/hitmark`](packages/hitmark) | The `hitmark` npm package: overlay, ESM entry, classic `dist/` builds, the `hitmark` companion CLI and guest review (`hitmark/review`, [docs](packages/hitmark/docs/guest-review.md)). Zero runtime dependencies. |
| [`apps/web`](apps/web) | The [hitmark.dev](https://hitmark.dev) site: static Astro output that runs the workspace SDK on its own pages. Private, never published. |

The site depends on the SDK through the workspace. Its dependencies stay in `apps/web` and never enter the SDK's dependency tree or tarball.

## Contributing

Requires Node.js 18+. Run commands from the repository root.

```sh
npm ci
npm run build       # packages/hitmark/dist/hitmark.js and hitmark.min.js
npm test            # protocol tests, build, then every headless browser spec
npm run serve       # companion at http://127.0.0.1:4999, demo at /demo/
npm run review      # two-person guest review demo
npm run pack:sdk    # build and pack artifacts/hitmark-<version>.tgz
```

To try local changes in another app, install the packed tarball with `npm install -D path/to/artifacts/hitmark-<version>.tgz`, or link the folder with `npm install -D --no-install-links path/to/packages/hitmark`.

### Tests

Browser tests run headless in Chromium through Playwright. They start a companion on port 4997 with a throwaway home (`$TMPDIR/hitmark-test-home`) and never touch `~/.hitmark` or a companion already running on 4999.

Tests and recording scripts run against a frozen copy of the demo, `packages/hitmark/tests/fixtures/demo/`, so `demo/index.html` can change without moving their coordinates. Change the fixture only together with the tests that depend on it.

From `packages/hitmark`:

```sh
node --test tests/*.test.mjs                # guest review protocol and receiver
npx playwright test tests/review.spec.mjs   # a single browser spec
npm run test:e2e                            # end-to-end flows and copy targets
npm run test:leak                           # style isolation, including hostile CSS
npm run screenshots                         # light and dark screenshots; HITMARK_SCREENSHOTS_DIR writes elsewhere
```

The **Copy files** test writes to the real macOS pasteboard and restores your previous text clipboard afterwards.

### Website

```sh
npm run web:dev     # build the SDK, then the Astro dev server
npm run web:build   # build the SDK, then apps/web/dist
npm run web:test    # build, then a headless smoke test of every route
```

The smoke test (`apps/web/scripts/smoke.mjs`) checks status codes, console errors, horizontal overflow at 1440, 375 and 320px in both themes, that the overlay mounts and records a pin, style isolation, and a guest-to-owner review round trip.

### Pull requests

Branch from `main` and open a pull request against it. Run `npm test`, plus `npm run web:test` for site changes, before pushing. The built `dist/` files are committed: run `npm run build` after changing `src/`.

## License

[MIT](LICENSE) © 2026 Mark Markov. Demo asset credits are in [`packages/hitmark/demo/assets/CREDITS.md`](packages/hitmark/demo/assets/CREDITS.md).
