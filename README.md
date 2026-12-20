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

| Path | Contents |
| --- | --- |
| [`packages/hitmark`](packages/hitmark) | The `hitmark` npm package: overlay, companion CLI and [guest review](packages/hitmark/docs/guest-review.md). |
| [`apps/web`](apps/web) | The [hitmark.dev](https://hitmark.dev) site. Private, never published. |

## Contributing

Requires Node.js 22.23.4 or newer to work on the repository. The published package itself supports Node.js 18+.

```sh
npm ci
npm test
```

Setup, test commands and pull request guidelines are in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE) © 2026 Mark Markov. Demo asset credits are in [`packages/hitmark/demo/assets/CREDITS.md`](packages/hitmark/demo/assets/CREDITS.md).
