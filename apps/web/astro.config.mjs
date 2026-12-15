import { defineConfig } from 'astro/config';

// Static output only: dist/ is plain HTML, CSS and one small module bundle per page.
export default defineConfig({
  site: 'https://hitmark.dev',
  output: 'static',
  trailingSlash: 'ignore',
  build: { format: 'directory' },
  devToolbar: { enabled: false },
  vite: {
    server: {
      // The SDK lives in ../../packages/hitmark (npm workspace link); let the dev server read it.
      fs: { allow: ['../..'] },
    },
  },
});
