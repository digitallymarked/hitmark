<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/hitmark/assets/brand/lockup-dark.svg">
    <img src="packages/hitmark/assets/brand/lockup-light.svg" alt="hitmark" height="40">
  </picture>
</h1>

Pin feedback on your running app. Copy the notes, selectors and text edits as Markdown for your coding agent.

```sh
npm install -D hitmark
```

In your Vite browser entry:

```js
if (import.meta.env.DEV) {
  const { mountHitmark } = await import('hitmark');
  mountHitmark();
}
```

Start your dev server. Press **C**, click a spot and type a note. Save with **⌘/Ctrl+Enter**, then press **Shift+C** to copy.

[hitmark.dev](https://hitmark.dev) · [SDK guide](packages/hitmark/docs/sdk.md) · [MIT](LICENSE)

## Contributing

Follow the [setup instructions](CONTRIBUTING.md), then run `npm test` from the repository root.
