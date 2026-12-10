# Frozen demo (test fixture)

A copy of `demo/` frozen for the test suite, the repro and the motion scripts: they assert exact
coordinates, selectors and texts on this page, so `demo/index.html` can change (e.g. applying a
feedback round) without breaking them. The companion serves this directory at `/demo/` when
`HITMARK_DEMO_DIR=tests/fixtures/demo` is set (playwright.config.mjs and scripts/fixture-companion.mjs do).
Only change this copy together with the tests that depend on it.
