// Tiny static server for apps/web/dist, used by the headless scripts. Loopback only.
// Sends the headers from dist/vercel.json (written by the build) as the deployment does.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIST = fileURLToPath(new URL('../dist/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webp': 'image/webp', '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json' };

export async function serveDist() {
  const config = JSON.parse(await readFile(join(DIST, 'vercel.json'), 'utf8'));
  const rules = config.headers.map(({ source, headers }) => ({ test: new RegExp(`^${source}$`), headers }));
  const headersFor = path => Object.fromEntries(rules.filter(r => r.test.test(path)).flatMap(r => r.headers.map(h => [h.key, h.value])));
  const server = createServer(async (req, res) => {
    const pathname = new URL(req.url, 'http://x').pathname;
    const path = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
    for (const file of [join(DIST, path), join(DIST, path, 'index.html')]) {
      try {
        if (!(await stat(file)).isFile()) continue;
        const body = await readFile(file);
        res.writeHead(200, { ...headersFor(pathname), 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' });
        res.end(body);
        return;
      } catch {}
    }
    res.writeHead(404, headersFor(pathname));
    res.end('not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${server.address().port}`, close: () => server.close() };
}
