# Contributing to hitmark

Use Node.js 22.23.4+ for the workspace. The SDK's companion CLI supports Node.js 18+.

From the repository root:

```sh
npm ci
npx playwright install chromium
npm run build       # rebuild both tracked bundles in packages/hitmark/dist
npm test            # SDK unit tests, then rebuild and run all SDK specs in headless Chromium
npm run serve       # optional companion and demo at http://127.0.0.1:4999/demo/
npm run pack:sdk    # build artifacts/hitmark-<version>.tgz
```

To test the package in another app, run `npm install -D /path/to/artifacts/hitmark-<version>.tgz` there. See the [package quick start](packages/hitmark/README.md#quick-start) for setup.

## Release checks

Run `npm test`, `npm run web:test` and `npm run verify:sdk` in sequence. The last command builds and packs the SDK, installs the tarball offline in a temporary project and checks package boundaries, version, exports, declarations and CLI help. It does not publish. Inspect the pack listing and test the quick start in a clean browser app too.

Keep the root and website packages private. Release candidates must use `next`, never `latest`. The unversioned commands in both READMEs and on the site require a stable SDK on `latest`. A successful local pack does not verify the registry or publisher.

1. Confirm the approved version, publisher identity (`npm whoami`) and channel. For stable releases, set `publishConfig.tag` to `latest` and synchronize the SDK manifest, root lockfile and `packages/hitmark/src/index.js` version. Rebuild the tracked bundles and repeat the checks above.
2. Before launch, use `npm view hitmark dist-tags` to confirm `latest` points to the approved stable version. In a clean project, run `npm install -D hitmark`, check `npm ls hitmark`, try the quick start and run `npx hitmark serve`. Verify the demo before promoting the site.

## SDK tests

Playwright runs the companion on port 4997 with a temporary home. The migration test also uses 4994. `HITMARK_DEMO_DIR=tests/fixtures/demo` serves a frozen demo so edits to `packages/hitmark/demo/` don't move test coordinates. Change the fixture only alongside the tests that depend on it.

Set `HITMARK_SCREENSHOTS_DIR` to an absolute directory to avoid rewriting tracked screenshots. On macOS the Copy files test uses the system pasteboard and restores the previous text, not other clipboard formats.

For one spec, build first, then run `npx playwright test tests/sdk.spec.mjs` from `packages/hitmark`.

## Website

`apps/web` uses the SDK through npm workspaces. Run `npm run web:dev` for development or `npm run web:test` to build and test the site.

## Pull requests

Branch from `main` and open a pull request against it. Include the rebuilt bundles for SDK changes. Run `npm test` and, for site changes, `npm run web:test`. Describe what changed and how you verified it.
