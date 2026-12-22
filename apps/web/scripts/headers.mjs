// Security headers for the static site, derived from the built HTML.
// The Astro build writes dist/vercel.json from this, so the uploaded folder carries its own headers,
// and serve-dist.mjs applies the same file to the local tests.
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Inline <script> bodies (no src) in every built page. Astro inlines small scripts, so the set
// changes with the source: hash what was actually emitted.
export async function inlineScriptHashes(dist) {
  const hashes = new Set();
  const walk = async dir => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.name.endsWith('.html')) {
        const html = await readFile(path, 'utf8');
        if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(html)) throw new Error(`${path}: inline event handler (not allowed by the CSP)`);
        for (const [, attrs, body] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
          if (/\ssrc\s*=/i.test(attrs)) continue;
          hashes.add(`'sha256-${createHash('sha256').update(body, 'utf8').digest('base64')}'`);
        }
      }
    }
  };
  await walk(dist);
  return [...hashes].sort();
}

export function contentSecurityPolicy(scriptHashes) {
  return [
    "default-src 'self'",
    `script-src 'self' ${scriptHashes.join(' ')}`.trim(),
    // The SDK styles its shadow roots with <style> elements and the page sets style attributes.
    "style-src 'self' 'unsafe-inline'",
    // Captures, attachment previews and ZIP export use data: and blob: URLs.
    "img-src 'self' data: blob:",
    "media-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export async function vercelConfig(dist) {
  return {
    $schema: 'https://openapi.vercel.sh/vercel.json',
    headers: [{
      source: '/(.*)',
      headers: [
        { key: 'Content-Security-Policy', value: contentSecurityPolicy(await inlineScriptHashes(dist)) },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Strict-Transport-Security', value: 'max-age=63072000' },
      ],
    }],
  };
}

export async function writeVercelConfig(dist) {
  const config = await vercelConfig(dist);
  await writeFile(join(dist, 'vercel.json'), JSON.stringify(config, null, 2) + '\n');
  return config;
}

// Astro integration: runs after the static build.
export function securityHeaders() {
  return {
    name: 'hitmark-security-headers',
    hooks: {
      'astro:build:done': async ({ dir, logger }) => {
        const config = await writeVercelConfig(fileURLToPath(dir));
        const csp = config.headers[0].headers[0].value;
        logger.info(`vercel.json: ${(csp.match(/'sha256-/g) || []).length} inline script hash(es)`);
      },
    },
  };
}
