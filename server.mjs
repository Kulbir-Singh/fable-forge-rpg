// Fable Forge on any Node host (Render, Railway, a VPS…): serves public/ and runs the same /api handlers
// that Netlify runs, with no time limit on a request. Start with: node server.mjs  (PORT defaults to 3000)
import http from 'node:http';
import { readdir, stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGzip } from 'node:zlib';

// No 30-second limit here, so the generous budgets apply unless set otherwise in the host's settings.
process.env.TURN_BUDGET_MS ||= '240000';
process.env.NARRATION_BUDGET_MS ||= '180000';
process.env.BRAINSTORM_BUDGET_MS ||= '120000';
const root = fileURLToPath(new URL('.', import.meta.url));
const PUBLIC = resolve(root, 'public'), FUNCS = resolve(root, 'netlify/functions');

// /api routes from each function's `config.path`
const routes = new Map();
for (const f of (await readdir(FUNCS)).filter((n) => n.endsWith('.mjs'))) {
  const mod = await import(pathToFileURL(join(FUNCS, f)).href);
  if (mod.config?.path && typeof mod.default === 'function') routes.set(mod.config.path, mod.default);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8' };
const SECURITY = { 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const LONG_CACHE = /^\/vendor\/(kokoro\.web\.js|ort\/)/;
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.webmanifest', '.txt', '.wasm']);

async function serveStatic(req, res, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { res.writeHead(400, SECURITY).end('Bad request'); return; }
  let p = normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  let file = resolve(PUBLIC, '.' + sep + p.replace(/^[/\\]+/, ''));
  if (file !== PUBLIC && !file.startsWith(PUBLIC + sep)) { res.writeHead(403, SECURITY).end(); return; }
  let s = await stat(file).catch(() => null);
  if (s?.isDirectory()) { file = join(file, 'index.html'); s = await stat(file).catch(() => null); }
  if (!s) {
    if (extname(p)) { res.writeHead(404, SECURITY).end('Not found'); return; }
    file = join(PUBLIC, 'index.html'); s = await stat(file).catch(() => null); p = '/index.html';
  }
  if (!s) { res.writeHead(404, SECURITY).end('Not found'); return; }
  const ext = extname(file), etag = `"${s.size.toString(36)}-${Math.floor(s.mtimeMs).toString(36)}"`;
  const headers = { ...SECURITY, 'Content-Type': TYPES[ext] || 'application/octet-stream', ETag: etag,
    'Cache-Control': LONG_CACHE.test(p) ? 'public, max-age=604800' : 'no-cache', Vary: 'Accept-Encoding' };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers).end(); return; }
  const gzip = COMPRESSIBLE.has(ext) && s.size > 1024 && /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
  if (gzip) headers['Content-Encoding'] = 'gzip'; else headers['Content-Length'] = s.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') { res.end(); return; }
  const src = createReadStream(file);
  if (gzip) src.pipe(createGzip({ level: 6 })).pipe(res); else src.pipe(res);
}

async function runFunction(handler, req, res, url) {
  const ctrl = new AbortController();
  res.on('close', () => { if (!res.writableFinished) ctrl.abort(); });
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  const hasBody = !['GET', 'HEAD'].includes(req.method);
  const request = new Request(url, { method: req.method, headers, signal: ctrl.signal,
    ...(hasBody ? { body: Readable.toWeb(req), duplex: 'half' } : {}) });
  let response;
  try { response = await handler(request, {}); }
  catch (e) { console.error(`[${url.pathname}]`, e); response = new Response(JSON.stringify({ error: e.message || 'Server error' }), { status: 500, headers: { 'content-type': 'application/json' } }); }
  const out = { ...SECURITY };
  response.headers.forEach((v, k) => { out[k] = v; });
  if (/event-stream/.test(out['content-type'] || '')) { out['cache-control'] = 'no-cache'; out['x-accel-buffering'] = 'no'; }
  res.writeHead(response.status, out);
  if (!response.body || req.method === 'HEAD') { res.end(); return; }
  const reader = response.body.getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (!res.write(value)) await new Promise((r) => res.once('drain', r));
    }
  } catch (e) { if (!ctrl.signal.aborted) console.error(`[${url.pathname}] stream`, e.message); }
  res.end();
}

// The Netlify copy of the app sends its /api calls here (no 30-second limit), so allow it across origins.
const ALLOWED = new Set(String(process.env.CORS_ORIGINS || 'https://fable-forge-rpg.netlify.app').split(',').map((x) => x.trim()).filter(Boolean));
function cors(req, res) {
  const o = req.headers.origin;
  if (!o || !ALLOWED.has(o)) return false;
  res.setHeader('Access-Control-Allow-Origin', o);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'authorization, content-type, x-client-info, apikey');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Max-Age', '86400');
  return true;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const allowed = cors(req, res);
  if (req.method === 'OPTIONS') { res.writeHead(allowed ? 204 : 403).end(); return; }
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const full = new URL(url.pathname + url.search, `${proto}://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }).end('ok'); return; }
    const handler = routes.get(url.pathname.replace(/\/+$/, ''));
    if (handler) return await runFunction(handler, req, res, full);
    if (url.pathname.startsWith('/api/')) { res.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"Not found"}'); return; }
    await serveStatic(req, res, url.pathname);
  } catch (e) { console.error(e); if (!res.headersSent) res.writeHead(500).end('Server error'); else res.end(); }
});
server.requestTimeout = 0; server.headersTimeout = 65000; server.keepAliveTimeout = 65000;
const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, () => console.log(`Fable Forge on :${PORT} — ${[...routes.keys()].join(', ')}`));
