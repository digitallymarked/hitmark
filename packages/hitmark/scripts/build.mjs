// Bundles src/ into one self-contained IIFE: dist/hitmark.js (no runtime deps).
import { build } from 'esbuild';
import { readFileSync, statSync } from 'node:fs';

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const watch = process.argv.includes('--watch');
const opts = {
  entryPoints: ['src/legacy.js'],
  bundle: true,
  format: 'iife',
  target: ['chrome111', 'safari16.4', 'firefox115'],
  outfile: 'dist/hitmark.js',
  legalComments: 'none',
  banner: { js: `/*! hitmark v${version} | MIT */` },
  logLevel: 'info',
};
if (watch) {
  const { context } = await import('esbuild');
  const ctx = await context(opts);
  await ctx.watch();
} else {
  await build(opts);
  await build({ ...opts, minify: true, outfile: 'dist/hitmark.min.js', logLevel: 'warning' });
  for (const f of ['dist/hitmark.js', 'dist/hitmark.min.js']) console.log(f, (statSync(f).size / 1024).toFixed(1) + ' KB');
}
