#!/usr/bin/env node
import { readFile, readdir, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createReadStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { linkRegistry, publishedState } from './review-state.mjs';
import { listen, readBody, RequestError, send, startReceiver } from './review-receiver.mjs';

const jsType = 'text/javascript; charset=utf-8';
const source = new URL('../src/', import.meta.url);
const demoDir = new URL('../demo/', import.meta.url);
const scope = { projectKey: 'acme', reviewId: 'billing', buildId: 'demo-1' };
const guardHeader = 'x-hitmark-review';
const clientPath = '/review-client.js';
const grantPath = '/api/review-capability';
const inboxPath = '/api/review-inbox';
const linksPath = '/api/review-links';
const statePath = '/api/review-state';

async function json(req) {
  const data = await readBody(req, 1024 * 1024);
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)); }
  catch { throw new RequestError(400, 'Invalid JSON'); }
}

async function sdkPaths(directory = source, prefix = '/src/') {
  const files = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(entry.name)) continue;
    if (entry.isDirectory()) files.push(...await sdkPaths(new URL(`${entry.name}/`, directory), `${prefix}${entry.name}/`));
    if (entry.isFile() && entry.name.endsWith('.js')) files.push([`${prefix}${entry.name}`, [new URL(entry.name, directory), jsType]]);
  }
  return files;
}

function sameOrigin(req, origin) {
  return req.headers['sec-fetch-site'] === 'same-origin' && req.headers[guardHeader] === 'local'
    && (req.headers.origin === undefined || req.headers.origin === origin);
}

export async function startDemo({ guestPort = 4998, ownerPort = 4996, receiverPort = 4995, spoolRoot, ttlMs, demoLinks = '' } = {}) {
  const page = await readFile(new URL('index.html', demoDir), 'utf8');
  const legacy = '<script src="/hitmark.js" defer></script>';
  if (!page.includes(legacy) || !page.includes('</body>')) throw new Error('Review demo template is missing its script slot');
  const template = page.replace(legacy, '').replace(' onerror="this.remove()"', '');
  const assets = new Map([
    [clientPath, [new URL('review-client.js', demoDir), jsType]],
    ['/assets/avatar.jpg', [new URL('assets/avatar.jpg', demoDir), 'image/jpeg']],
    ...await sdkPaths(),
  ]);
  let guest;
  let owner;
  let receiver;
  let links;
  const state = publishedState();

  async function api(req, res, role, origin) {
    const reply = value => send(res, 200, JSON.stringify(value));
    function guard(...methods) {
      if (!methods.includes(req.method)) {
        res.setHeader('Allow', methods.join(', '));
        throw new RequestError(405, 'Method not allowed');
      }
      if (!sameOrigin(req, origin)) throw new RequestError(403, 'Same-origin local review page required');
    }
    if (role === 'guest') {
      if (req.url === grantPath) {
        guard('POST');
        return reply(receiver.issueGuest());
      }
      if (req.url === '/api/review-identity') {
        guard('POST');
        return reply(links.identify((await json(req))?.token, req.headers['user-agent']));
      }
      if (req.url === statePath) {
        guard('GET');
        const rid = req.headers['x-hitmark-reviewer'];
        if (!/^[a-f0-9]{32}$/.test(rid ?? '')) throw new RequestError(400, 'Invalid reviewer ID');
        return reply(state.snapshot(rid));
      }
    } else {
      if (req.url === inboxPath) {
        guard('GET');
        return reply(receiver.index());
      }
      const item = /^\/api\/review-inbox\/([a-f0-9]{64})$/.exec(req.url);
      if (item) {
        guard('GET');
        const packet = receiver.packet(item[1]);
        if (!packet) throw new RequestError(404, 'Unknown receipt');
        res.writeHead(200, { 'Content-Type': packet.type, 'Content-Length': packet.size,
          'X-Hitmark-Alias': packet.alias,
          'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' });
        return pipeline(createReadStream(packet.path), res);
      }
      if (req.url === linksPath) {
        guard('GET', 'POST');
        return reply(req.method === 'GET' ? links.list() : links.create(await json(req)));
      }
      const revoke = /^\/api\/review-links\/([a-f0-9]{32})\/revoke$/.exec(req.url);
      if (revoke) {
        guard('POST');
        links.revoke(revoke[1]);
        return reply({ ok: true });
      }
      if (req.url === statePath) {
        guard('PUT');
        state.publish(await json(req));
        return reply({ ok: true });
      }
    }
    throw new RequestError(404, 'Not found');
  }

  function site(role) {
    return async (req, res) => {
      const origin = role === 'guest' ? guest.origin : owner.origin;
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('X-Frame-Options', 'DENY');
      if (!receiver) return send(res, 503, '{"error":"Review is starting"}');
      if (req.url.startsWith('/api/')) return api(req, res, role, origin);
      if (req.method === 'GET' && req.url === '/') {
        const receiverOrigin = role === 'guest' ? ` ${new URL(receiver.url).origin}` : '';
        res.setHeader('Content-Security-Policy', `default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; frame-src blob:; connect-src 'self'${receiverOrigin}; frame-ancestors 'none'; base-uri 'none'; form-action 'none'`);
        const script = `<script type="module" src="${clientPath}" data-role="${role}" data-expires="${receiver.expiresAt}"></script>`;
        return send(res, 200, template.replace('</body>', `${script}\n</body>`), 'text/html; charset=utf-8');
      }
      const asset = req.method === 'GET' && assets.get(req.url);
      if (asset) return send(res, 200, await readFile(asset[0]), asset[1]);
      send(res, 404, '{"error":"Not found"}');
    };
  }

  const close = () => Promise.all([guest?.close(), owner?.close(), receiver?.close()]);
  try {
    guest = await listen(guestPort, site('guest'));
    owner = await listen(ownerPort, site('owner'));
    receiver = await startReceiver({ port: receiverPort, allowedOrigin: guest.origin, scope, spoolRoot, ttlMs, demo: true,
      verifyLink: (token, rid) => links.verifyLink(token, rid), onPacket: state.accept });
    links = linkRegistry(scope, guest.origin, receiver.expiresAt);
    const personal = [];
    if (demoLinks) {
      for (const entry of demoLinks.split(',')) {
        const colon = entry.lastIndexOf(':');
        if (colon < 1) throw new Error('Expected --demo-links "Dana R.:blue,Sam K.:teal"');
        const name = entry.slice(0, colon).trim();
        personal.push({ name, ...links.create({ name, color: entry.slice(colon + 1).trim() }) });
      }
    }
    return { personal, guest: `${guest.origin}/`, owner: `${owner.origin}/`, upload: receiver.url, expiresAt: receiver.expiresAt, spool: receiver.spool, close };
  } catch (error) {
    await close();
    throw error;
  }
}

const usage = `Usage:
  hitmark-review demo [--ttl-minutes 60] [--guest-port 4998] [--owner-port 4996] [--receiver-port 4995] [--demo-links "Dana R.:blue,Sam K.:teal"]
  hitmark-review receive --origin http://127.0.0.1:8080 --project acme --review billing --build demo-1 [--port 4995] [--ttl-minutes 60]

Loopback only. No companion. Set HITMARK_REVIEW_SPOOL to a private directory outside the package.
Ctrl-C stops the listeners. Accepted packets remain in the printed session directory until you remove it.`;

function flags(args, allowed) {
  const result = {};
  for (let i = 0; i < args.length; i += 2) {
    const [option, value] = args.slice(i, i + 2);
    if (!allowed.includes(option) || Object.hasOwn(result, option) || !value || value.startsWith('--')) throw new Error('Invalid or repeated option; use --help');
    result[option] = value;
  }
  return result;
}

function integer(value, option, { min, max }) {
  if (value === undefined) return undefined;
  if (!/^\d+$/.test(value) || Number(value) < min || Number(value) > max) throw new Error(`Invalid ${option}`);
  return Number(value);
}

async function run([command, ...args]) {
  if (!command || command === '--help' || command === '-h' || args.includes('--help') || args.includes('-h')) {
    console.log(usage);
    return;
  }
  const port = (value, option) => integer(value, option, { min: 0, max: 65535 });
  const ttl = value => {
    const minutes = integer(value, '--ttl-minutes', { min: 1, max: 1440 });
    return minutes === undefined ? undefined : minutes * 60_000;
  };
  let review;
  if (command === 'demo') {
    const options = flags(args, ['--guest-port', '--owner-port', '--receiver-port', '--ttl-minutes', '--demo-links']);
    review = await startDemo({
      demoLinks: options['--demo-links'],
      guestPort: port(options['--guest-port'], '--guest-port'), ownerPort: port(options['--owner-port'], '--owner-port'),
      receiverPort: port(options['--receiver-port'], '--receiver-port'), ttlMs: ttl(options['--ttl-minutes']),
    });
    console.log(`Reviewer (shared link): ${review.guest}\nOwner:    ${review.owner}\nUpload URL: ${review.upload} (POST only)`);
    for (const { name, url } of review.personal) console.log(name + ' (private): ' + url);
  } else if (command === 'receive') {
    const options = flags(args, ['--port', '--origin', '--project', '--review', '--build', '--ttl-minutes']);
    review = await startReceiver({
      port: port(options['--port'], '--port'), ttlMs: ttl(options['--ttl-minutes']), allowedOrigin: options['--origin'],
      scope: { projectKey: options['--project'], reviewId: options['--review'], buildId: options['--build'] },
    });
    console.log(`Upload: ${review.url} (POST only)\nPrivate capability file: ${review.capabilityFile}\nDelete that file to revoke uploads.`);
  } else {
    throw new Error('Choose demo or receive; use --help');
  }
  console.log(`Uploads expire: ${review.expiresAt}\nPrivate packet directory: ${review.spool}\nCtrl-C to stop. Relaunch for a new upload window. Saved packets are not deleted automatically.`);
  const shutdown = async () => {
    await review.close();
    console.log('Review stopped. Saved feedback remains in the packet directory.');
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

if (process.argv[1] && await realpath(process.argv[1]).catch(() => undefined) === fileURLToPath(import.meta.url)) {
  try { await run(process.argv.slice(2)); } catch (error) {
    console.error(`Hitmark review: ${error.message}`);
    process.exitCode = 1;
  }
}
