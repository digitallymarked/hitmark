# Contributing to hitmark

## Setup

Requires Node.js 22.23.4 or newer, the minimum for the site's Astro version (Playwright needs 20+). The published `hitmark` package declares Node.js 18+ for its CLIs.

```sh
npm ci
```

The repository is an npm workspace:

- `packages/hitmark`: the `hitmark` npm package. Zero runtime dependencies.
- `apps/web`: the [hitmark.dev](https://hitmark.dev) site, built with Astro. It uses the SDK through the workspace, and its dependencies never enter the SDK's dependency tree or tarball.

## Commands

Run from the repository root:

```sh
npm run build       # packages/hitmark/dist/hitmark.js and hitmark.min.js
npm test            # protocol tests, build, then every headless browser spec
npm run serve       # companion at http://127.0.0.1:4999, demo at /demo/
npm run review      # two-person guest review demo
npm run pack:sdk    # build and pack artifacts/hitmark-<version>.tgz

npm run web:dev     # build the SDK, then the Astro dev server
npm run web:build   # build the SDK, then apps/web/dist
npm run web:test    # build the site, then run its headless smoke test
```

To try local changes in another app, install the packed tarball with `npm install -D path/to/artifacts/hitmark-<version>.tgz`, or link the folder with `npm install -D --no-install-links path/to/packages/hitmark`.

## Tests

Browser tests run headless in Chromium through Playwright. They start a companion on port 4997 with a throwaway home and never touch `~/.hitmark` or a companion on 4999.

Tests run against a frozen copy of the demo in `packages/hitmark/tests/fixtures/demo/`, so `demo/index.html` can change without moving test coordinates. Change the fixture only together with the tests that depend on it.

From `packages/hitmark`:

```sh
node --test tests/*.test.mjs                # guest review protocol and receiver
npx playwright test tests/review.spec.mjs   # a single browser spec
npm run test:e2e                            # end-to-end flows and copy targets
npm run test:leak                           # style isolation, including hostile CSS
npm run screenshots                         # light and dark screenshots; HITMARK_SCREENSHOTS_DIR writes elsewhere
```

- The **Copy files** test writes to the real macOS pasteboard and restores your previous text clipboard afterwards.
- The receiver tests reject a spool path that resolves through a symlink. If your temp directory is a symlink (on macOS, `/var` points to `/private/var`), set `HITMARK_REVIEW_TEST_SCRATCH` to a real directory.

## Pull requests

Branch from `main` and open a pull request against it. Before pushing, run `npm test`, plus `npm run web:test` if you changed the site. The built `dist/` files are committed, so run `npm run build` after changing `src/`.
