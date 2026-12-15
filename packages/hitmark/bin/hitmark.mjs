#!/usr/bin/env node
// hitmark companion: optional local helper. Zero dependencies (Node 18+).
//
//   hitmark serve [--port 4999] [--host 127.0.0.1]
//
// - Serves dist/hitmark.js (for the bookmarklet / script tag) and demo/.
// - POST /api/save: writes a batch to <home>/inbox/<stamp>-<slug>/ (notes.md, batch.json, attachments/)
//   and, with pasteboard=1 on macOS, puts notes.md + attachments on the pasteboard as file URLs.
// Only localhost origins and file:// (Origin: null) may call /api/*. Nothing is sent anywhere else.
import http from 'node:http';
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync, mkdirSync, cpSync } from 'node:fs';
import { join, resolve, dirname, extname, normalize, sep } from 'node:path';
import { homedir, platform } from 'node:os';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { toMarkdown, toJSON, assignNames, slugFor } from '../src/format.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
// HITMARK_HOME, then the pre-rename DIAL_NOTES_HOME, then ~/.hitmark.
const HOME = process.env.HITMARK_HOME || process.env.DIAL_NOTES_HOME || join(homedir(), '.hitmark');
// Directory served at /demo/ (tests point this at the frozen fixture, tests/fixtures/demo).
const DEMO_DIR = resolve(ROOT, process.env.HITMARK_DEMO_DIR || 'demo');
const LEGACY_HOME = join(homedir(), '.dial-notes');
const CONFIG_PATH = join(HOME, 'config.json');

// One-time copy of the pre-rename home (~/.dial-notes, config + inbox) into ~/.hitmark. The old
// folder is left untouched. Only for the default home: an explicit HITMARK_HOME/DIAL_NOTES_HOME is used as is.
function migrateLegacyHome(home = HOME, legacy = LEGACY_HOME) {
  if (existsSync(home) || !existsSync(legacy)) return false;
  cpSync(legacy, home, { recursive: true, errorOnExist: false, preserveTimestamps: true });
  const cfgPath = join(home, 'config.json');
  try {
    const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
    // An inbox inside the old home moves with it; any other custom inbox stays where it is.
    if (typeof cfg.inboxDir === 'string' && (cfg.inboxDir === legacy || cfg.inboxDir.startsWith(legacy + sep))) {
      cfg.inboxDir = join(home, cfg.inboxDir.slice(legacy.length));
      writeFileSync(cfgPath, JSON.stringify(cfg, null, 2) + '\n');
    }
  } catch {}
  console.log(`[hitmark] copied ${legacy} -> ${home} (the old folder was left in place)`);
  return true;
}
const DEFAULT_CONFIG = { port: 4999, host: '127.0.0.1', inboxDir: join(HOME, 'inbox'), allowOrigins: [], allowFileOrigin: true, maxUploadMB: 500 };

function loadConfig() {
  if (!process.env.HITMARK_HOME && !process.env.DIAL_NOTES_HOME) {
    try {
      migrateLegacyHome();
    } catch (e) {
      console.warn(`[hitmark] could not copy ${LEGACY_HOME}: ${e.message}`);
    }
  }
  mkdirSync(HOME, { recursive: true });
  if (!existsSync(CONFIG_PATH)) writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2) + '\n');
  try {
    return { ...DEFAULT_CONFIG, ...JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) };
  } catch (e) {
    console.warn(`[hitmark] ${CONFIG_PATH} is not valid JSON, using defaults (${e.message})`);
    return DEFAULT_CONFIG;
  }
}

const args = process.argv.slice(2);
const cmd = args[0] || 'serve';
const flag = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

if (cmd === '--help' || cmd === '-h' || cmd === 'help') {
  console.log(`hitmark ${VERSION}\n\nUsage:\n  hitmark serve [--port 4999] [--host 127.0.0.1]\n\nHome: ${HOME} (override with HITMARK_HOME; DIAL_NOTES_HOME is still read)\nConfig: ${CONFIG_PATH}`);
  process.exit(0);
}
if (cmd !== 'serve') {
  console.error(`Unknown command "${cmd}". Try: hitmark serve`);
  process.exit(2);
}

const config = loadConfig();
const PORT = Number(flag('port') || process.env.HITMARK_PORT || process.env.DIAL_NOTES_PORT || config.port);
const HOST = flag('host') || config.host;

// ------------------------------------------------------------------ origin policy
function originAllowed(origin) {
  if (!origin) return true; // same-origin navigation, curl
  if (origin === 'null') return config.allowFileOrigin !== false; // file:// pages (also sandboxed iframes; set allowFileOrigin:false to refuse)
  if (config.allowOrigins.includes(origin)) return true;
  try {
    const u = new URL(origin);
    return /^https?:$/.test(u.protocol) && (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname) || u.hostname.endsWith('.localhost'));
  } catch {
    return false;
  }
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  const h = { Vary: 'Origin' };
  if (origin && originAllowed(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
    h['Access-Control-Allow-Headers'] = 'Content-Type';
    h['Access-Control-Max-Age'] = '600';
    if (req.headers['access-control-request-private-network']) h['Access-Control-Allow-Private-Network'] = 'true';
  }
  return h;
}

function send(res, status, body, headers = {}) {
  const isBuf = Buffer.isBuffer(body);
  const payload = isBuf || typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': isBuf || typeof body === 'string' ? headers['Content-Type'] || 'text/plain; charset=utf-8' : 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(payload);
}

// ------------------------------------------------------------------ multipart
function readBody(req, limit) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(Object.assign(new Error(`Upload larger than ${Math.round(limit / 1048576)} MB`), { status: 413 }));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

export function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!m) throw Object.assign(new Error('Expected multipart/form-data'), { status: 400 });
  const boundary = Buffer.from(`--${m[1] || m[2]}`);
  const parts = [];
  let pos = buf.indexOf(boundary);
  while (pos !== -1) {
    const start = pos + boundary.length;
    if (buf.slice(start, start + 2).toString() === '--') break;
    const headEnd = buf.indexOf('\r\n\r\n', start);
    if (headEnd === -1) break;
    const head = buf.slice(start + 2, headEnd).toString('utf8');
    const next = buf.indexOf(boundary, headEnd + 4);
    if (next === -1) break;
    const data = buf.slice(headEnd + 4, next - 2); // strip CRLF before boundary
    const disp = /content-disposition:[^\r\n]*/i.exec(head)?.[0] || '';
    const name = /\bname="([^"]*)"/i.exec(disp)?.[1];
    const filename = /\bfilename="([^"]*)"/i.exec(disp)?.[1];
    const type = /content-type:\s*([^\r\n]+)/i.exec(head)?.[1];
    parts.push({ name, filename, type, data });
    pos = next;
  }
  return parts;
}

// ------------------------------------------------------------------ saving
const stampOf = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

async function uniqueDir(base) {
  let dir = base;
  for (let i = 2; existsSync(dir); i++) dir = `${base}-${i}`;
  await mkdir(join(dir, 'attachments'), { recursive: true });
  return dir;
}

async function saveBatch(parts) {
  const batchPart = parts.find((p) => p.name === 'batch');
  if (!batchPart) throw Object.assign(new Error('Missing "batch" field'), { status: 400 });
  let batch;
  try {
    batch = JSON.parse(batchPart.data.toString('utf8'));
  } catch {
    throw Object.assign(new Error('"batch" is not valid JSON'), { status: 400 });
  }
  if (!Array.isArray(batch.annotations)) throw Object.assign(new Error('"batch.annotations" must be an array'), { status: 400 });
  const expected = new Set(assignNames(batch).values());
  const dir = await uniqueDir(join(config.inboxDir, `${stampOf()}-${slugFor(batch)}`));
  const files = [];
  for (const p of parts) {
    if (p.name !== 'file' || !p.filename) continue;
    const name = p.filename.split(/[\\/]/).pop();
    if (!expected.has(name) || !/^[\w.-]+$/.test(name)) continue; // only files the batch references
    const abs = join(dir, 'attachments', name);
    await writeFile(abs, p.data);
    files.push(abs);
  }
  const rel = (n) => `attachments/${n}`;
  const abs = (n) => join(dir, 'attachments', n);
  const notesPath = join(dir, 'notes.md');
  await writeFile(notesPath, toMarkdown(batch, { pathFor: rel }));
  await writeFile(join(dir, 'batch.json'), toJSON(batch, { pathFor: rel }) + '\n');
  const markdownAbs = toMarkdown(batch, { pathFor: abs }).replace(/\n*$/, `\n\nSaved batch: \`${notesPath}\`\n`);
  const missing = [...expected].filter((n) => !files.includes(abs(n)));
  return { dir, notesPath, files, missing, markdownAbs };
}

// macOS: put file URLs on the general pasteboard via JXA (NSPasteboard writeObjects), then read them back.
const JXA = `
ObjC.import('AppKit');
function run(argv) {
  const pb = $.NSPasteboard.generalPasteboard;
  pb.clearContents;
  const arr = $.NSMutableArray.alloc.init;
  argv.forEach((p) => arr.addObject($.NSURL.fileURLWithPath(p)));
  const ok = pb.writeObjects(arr);
  const back = pb.readObjectsForClassesOptions($.NSArray.arrayWithObject($.NSURL), $.NSDictionary.dictionary);
  const out = [];
  if (back && !back.isNil()) for (let i = 0; i < back.count; i++) out.push(ObjC.unwrap(back.objectAtIndex(i).path));
  return JSON.stringify({ ok: !!ok, readBack: out });
}`;

export function pasteboardWriteFiles(paths) {
  return new Promise((resolveP) => {
    if (platform() !== 'darwin') return resolveP({ ok: false, error: 'File pasteboard is macOS only', written: [], readBack: [] });
    execFile('osascript', ['-l', 'JavaScript', '-e', JXA, ...paths], { timeout: 10_000 }, (err, stdout, stderr) => {
      if (err) return resolveP({ ok: false, error: (stderr || err.message).trim(), written: paths, readBack: [] });
      try {
        const r = JSON.parse(stdout.trim());
        const same = r.readBack.length === paths.length && paths.every((p) => r.readBack.includes(p));
        resolveP({ ok: r.ok && same, written: paths, readBack: r.readBack, error: same ? undefined : 'Pasteboard read-back did not match' });
      } catch (e) {
        resolveP({ ok: false, error: `Unexpected osascript output: ${stdout}`, written: paths, readBack: [] });
      }
    });
  });
}

// ------------------------------------------------------------------ static
const TYPES = { '.js': 'text/javascript; charset=utf-8', '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.webm': 'video/webm' };

async function serveFile(res, base, rel, extraHeaders = {}) {
  const file = normalize(join(base, rel));
  if (!file.startsWith(base + sep) && file !== base) return send(res, 403, 'Forbidden');
  try {
    let f = file;
    if ((await stat(f)).isDirectory()) f = join(f, 'index.html');
    const body = await readFile(f);
    send(res, 200, body, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream', ...extraHeaders });
  } catch {
    send(res, 404, 'Not found');
  }
}

function bookmarklet(origin) {
  return `javascript:(()=>{if(window.__hitmark){window.__hitmark.toggle();return}const s=document.createElement('script');s.src='${origin}/hitmark.js?'+Date.now();s.onerror=()=>alert('hitmark: companion not running at ${origin} (npm run serve)');document.documentElement.appendChild(s)})()`;
}

function indexPage(origin) {
  const bm = bookmarklet(origin).replace(/"/g, '&quot;');
  return `<!doctype html><meta charset="utf-8"><title>hitmark companion</title><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<style>body{font:14px/1.5 system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 16px;color:#171717}code,pre{font:12px ui-monospace,monospace;background:#f2f2f2;border-radius:6px;padding:2px 6px}pre{padding:12px;overflow:auto;white-space:pre-wrap;word-break:break-all}a.bm{display:inline-block;padding:8px 14px;border-radius:8px;background:#171717;color:#fff;text-decoration:none;font-weight:500}@media(prefers-color-scheme:dark){body{background:#0a0a0a;color:#ededed}code,pre{background:#1f1f1f}a.bm{background:#ededed;color:#0a0a0a}}</style>
<h1>hitmark companion <small style="font-weight:400;color:#888">v${VERSION}</small></h1>
<p>Running on <code>${origin}</code>. Inbox: <code>${config.inboxDir}</code></p>
<p>Drag this to your bookmarks bar, then click it on any localhost tab:</p>
<p><a class="bm" href="${bm}">hitmark</a></p>
<pre>${bm.replace(/&quot;/g, '&amp;quot;')}</pre>
<p>Script tag: <code>&lt;script src="${origin}/hitmark.js"&gt;&lt;/script&gt;</code> · <a href="/demo/">Demo page</a></p>`;
}

// ------------------------------------------------------------------ server
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`);
  const cors = corsHeaders(req);
  const isApi = url.pathname.startsWith('/api/');
  if (isApi && !originAllowed(req.headers.origin)) return send(res, 403, { ok: false, error: `Origin ${req.headers.origin} is not allowed` }, cors);
  if (req.method === 'OPTIONS') {
    res.writeHead(204, cors);
    return res.end();
  }
  try {
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return send(res, 200, { ok: true, name: 'hitmark', version: VERSION, platform: platform(), inboxDir: config.inboxDir, pasteboardFiles: platform() === 'darwin' }, cors);
    }
    if (req.method === 'POST' && url.pathname === '/api/save') {
      const body = await readBody(req, config.maxUploadMB * 1048576);
      const parts = parseMultipart(body, req.headers['content-type']);
      const saved = await saveBatch(parts);
      const wantPb = parts.some((p) => p.name === 'pasteboard' && p.data.toString() === '1');
      let pasteboard;
      if (wantPb) pasteboard = await pasteboardWriteFiles([saved.notesPath, ...saved.files]);
      console.log(`[hitmark] saved ${saved.dir} (${saved.files.length} attachment${saved.files.length === 1 ? '' : 's'})${wantPb ? ` · pasteboard ${pasteboard.ok ? 'ok' : 'FAILED: ' + pasteboard.error}` : ''}`);
      return send(res, 200, { ok: true, ...saved, pasteboard }, cors);
    }
    if (isApi) return send(res, 404, { ok: false, error: 'Unknown endpoint' }, cors);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    const origin = `http://${req.headers.host || `${HOST}:${PORT}`}`;
    if (url.pathname === '/') return send(res, 200, indexPage(origin), { 'Content-Type': 'text/html; charset=utf-8' });
    // /dial-notes.js and /dial-notes.min.js: back-compat aliases for bookmarklets and script tags made before the rename.
    const script = { '/hitmark.js': 'hitmark.js', '/hitmark.min.js': 'hitmark.min.js', '/dial-notes.js': 'hitmark.js', '/dial-notes.min.js': 'hitmark.min.js' }[url.pathname];
    if (script) return serveFile(res, join(ROOT, 'dist'), script, { 'Access-Control-Allow-Origin': '*' });
    if (url.pathname === '/favicon.svg' || url.pathname === '/favicon.ico') return serveFile(res, join(ROOT, 'assets', 'brand'), 'favicon.svg');
    if (url.pathname === '/demo') return send(res, 301, '', { Location: '/demo/' });
    if (url.pathname.startsWith('/demo/')) return serveFile(res, DEMO_DIR, decodeURIComponent(url.pathname.slice('/demo/'.length)) || '.');
    return send(res, 404, 'Not found');
  } catch (e) {
    console.error('[hitmark]', e);
    return send(res, e.status || 500, { ok: false, error: e.message }, cors);
  }
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') console.error(`[hitmark] Port ${PORT} is in use. Is the companion already running? Try --port.`);
  else console.error('[hitmark]', e);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  const origin = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`;
  console.log(`[hitmark] companion v${VERSION} on ${origin}`);
  console.log(`[hitmark] script:  ${origin}/hitmark.js`);
  console.log(`[hitmark] demo:    ${origin}/demo/`);
  console.log(`[hitmark] inbox:   ${config.inboxDir}`);
});
