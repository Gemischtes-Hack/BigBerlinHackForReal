// Hosting entry for Cloud Run: one Node process serves the built web app and
// the Fastify API (apps/api) on $PORT. It adds what the repo's dev servers do
// not: security and cache headers, a /models redirect to the public bucket,
// per-IP rate limits on the routes that spend partner credits, and the
// account sign-in (#45: e-mail + password + Vonage SMS code) as a switch.
//
// Env:
//   PORT              port to listen on (Cloud Run sets it)
//   WANDER_ROOT       repo root inside the image (default /app)
//   WEB_DIST          built web app (default $WANDER_ROOT/apps/web/dist)
//   MODELS_BASE_URL   public bucket prefix; /models/<path> redirects to <MODELS_BASE_URL>/<path>
//   WANDER_ACCESS     open   – no sign-in; rate limits only (account pages: profile, gear, supplies answer 401)
//                     costly – page, offline companion, forecast open; planning, voice and the account
//                              routes (profile, gear, supplies) need an account session
//                     gate   – everything behind the account sign-in
//   SESSION_TTL_MIN   session length for costly/gate (default 240)
//   SESSION_SECRET, VONAGE_API_KEY, VONAGE_API_SECRET   needed for costly/gate (DEMO_PASSWORD_HASH is no longer used since #45)
//   DATABASE_URL      PostgreSQL for accounts, profiles and saved tours (costly/gate); without it an embedded
//                     PGlite database in WANDER_DB_DIR (default /tmp/wander-pg; per instance, lost on restart)
//   GEMINI_API_KEY, GRADIUM_API_KEY, TAVILY_API_KEY                         read by apps/api, never sent to clients
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(process.env.WANDER_ROOT ?? '/app');
const DIST = resolve(process.env.WEB_DIST ?? join(ROOT, 'apps/web/dist'));
const PORT = Number(process.env.PORT ?? 8080);
const MODELS_BASE_URL = (process.env.MODELS_BASE_URL ?? '').replace(/\/+$/, '');
const ACCESS = process.env.WANDER_ACCESS ?? 'open';
if (!['open', 'costly', 'gate'].includes(ACCESS)) throw new Error(`WANDER_ACCESS must be open, costly or gate (got ${ACCESS})`);

const load = (rel) => import(pathToFileURL(join(ROOT, rel)).href);
const { buildApp } = await load('apps/api/src/app.ts');

// ---------------------------------------------------------------- API + accounts
// `api` answers the public routes. With sign-in on, `accountApi` is a second
// instance of the same app with #45's accounts: it serves the sign-in flow and
// every route that needs an account, and its own hook rejects requests without
// a session. Both share the account store and the session secret.
const api = buildApp();
await api.ready();

let accountApi = null;
let hasSession = async () => false;
if (ACCESS !== 'open') {
  const required = ['SESSION_SECRET', 'VONAGE_API_KEY', 'VONAGE_API_SECRET'];
  const missing = required.filter((name) => !process.env[name]);
  // Refuse to start rather than run a gate that is silently open.
  if (missing.length) throw new Error(`WANDER_ACCESS=${ACCESS} needs env: ${missing.join(', ')}`);
  const { connectEmbeddedPostgres, connectPostgres, PostgresProfileStore, PostgresUserStore } = await load('apps/api/src/persistence/postgres.ts');
  const { PostgresTourStore } = await load('apps/api/src/persistence/tours.ts');
  const { vonageVerifier } = await load('apps/api/src/auth/vonage.ts');
  const { readSession, parseCookies, SESSION_COOKIE } = await load('apps/api/src/auth/session.ts');
  // the same stores as apps/api's own server: hosted PostgreSQL when configured, else PGlite on local disk
  const database = process.env.DATABASE_URL
    ? await connectPostgres(process.env.DATABASE_URL)
    : await connectEmbeddedPostgres(process.env.WANDER_DB_DIR ?? '/tmp/wander-pg');
  const users = new PostgresUserStore(database);
  accountApi = buildApp({}, {
    auth: {
      users,
      sessionSecret: process.env.SESSION_SECRET,
      verifier: vonageVerifier(process.env.VONAGE_API_KEY, process.env.VONAGE_API_SECRET, (url, init) => fetch(url, init)),
      sessionTtlMs: Number(process.env.SESSION_TTL_MIN ?? 240) * 60_000,
    },
    tours: new PostgresTourStore(database),
  }, {}, { store: new PostgresProfileStore(database) });
  await accountApi.ready();
  // For pages only (gate); the API instance checks sessions itself, including logouts.
  hasSession = async (req) => {
    const session = readSession(process.env.SESSION_SECRET, parseCookies(req.headers.cookie)[SESSION_COOKIE], Date.now());
    return Boolean(session && (await users.byId(session.userId)));
  };
}

/** Routes served by the account instance: planning and voice spend partner credits, the rest belong to an account. */
const ACCOUNT_ROUTES = /^\/api\/(auth|planning|tours|voice|profile|gear|supplies)(\/|$)/;

// ---------------------------------------------------------------- rate limits
// Fixed windows per client IP plus a per-instance ceiling, so a leaked URL
// cannot burn partner credits. Counts are per instance (max-instances caps the total).
const LIMITS = [
  { name: 'planning', match: (p, m) => m === 'POST' && p.startsWith('/api/planning/'), perIp: 12, ipWindowMs: 10 * 60_000, global: 200, globalWindowMs: 60 * 60_000 },
  { name: 'supplies', match: (p, m) => m === 'POST' && p.startsWith('/api/supplies/'), perIp: 12, ipWindowMs: 10 * 60_000, global: 200, globalWindowMs: 60 * 60_000 },
  { name: 'voice', match: (p, m) => m === 'POST' && p.startsWith('/api/voice/'), perIp: 60, ipWindowMs: 10 * 60_000, global: 800, globalWindowMs: 60 * 60_000 },
  // Each password sign-in and each registration sends an SMS code, so those stay strict; entering the code
  // and the other auth posts (logout) get their own budget, so typos do not block a later sign-in.
  { name: 'signin', match: (p, m) => m === 'POST' && p === '/api/auth/login', perIp: 6, ipWindowMs: 15 * 60_000, global: 40, globalWindowMs: 60 * 60_000 },
  { name: 'register', match: (p, m) => m === 'POST' && p === '/api/auth/register', perIp: 5, ipWindowMs: 15 * 60_000, global: 40, globalWindowMs: 60 * 60_000 },
  { name: 'signin-code', match: (p, m) => m === 'POST' && p === '/api/auth/code', perIp: 10, ipWindowMs: 15 * 60_000, global: 200, globalWindowMs: 60 * 60_000 },
  { name: 'auth', match: (p, m) => m === 'POST' && p.startsWith('/api/auth/'), perIp: 30, ipWindowMs: 15 * 60_000, global: 600, globalWindowMs: 60 * 60_000 },
  { name: 'community-write', match: (p, m) => m === 'POST' && p.startsWith('/api/community/'), perIp: 20, ipWindowMs: 10 * 60_000, global: 300, globalWindowMs: 60 * 60_000 },
  { name: 'api', match: (p) => p.startsWith('/api/'), perIp: 300, ipWindowMs: 60_000, global: 20_000, globalWindowMs: 60 * 60_000 },
];
const counters = new Map();
function hit(key, limit, windowMs, now) {
  const entry = counters.get(key);
  if (!entry || entry.until <= now) {
    counters.set(key, { count: 1, until: now + windowMs });
    return { ok: true };
  }
  entry.count += 1;
  return entry.count <= limit ? { ok: true } : { ok: false, retryAfter: Math.ceil((entry.until - now) / 1000) };
}
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of counters) if (entry.until <= now) counters.delete(key);
}, 60_000).unref();

function rateLimit(path, method, ip) {
  const now = Date.now();
  for (const rule of LIMITS) {
    if (!rule.match(path, method)) continue;
    const global = hit(`g:${rule.name}`, rule.global, rule.globalWindowMs, now);
    if (!global.ok) return { rule: rule.name, ...global };
    const own = hit(`i:${rule.name}:${ip}`, rule.perIp, rule.ipWindowMs, now);
    if (!own.ok) return { rule: rule.name, ...own };
    return null; // first matching rule decides
  }
  return null;
}

// Cloud Run appends the caller's address to X-Forwarded-For; earlier entries can be forged.
const PRIVATE = /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fc|fd|fe80)/i;
function clientIp(req) {
  const chain = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  for (let i = chain.length - 1; i >= 0; i -= 1) if (!PRIVATE.test(chain[i])) return chain[i];
  return req.socket.remoteAddress ?? 'unknown';
}

const MAX_BODY = { '/api/voice/transcribe': 6 * 1024 * 1024 };
const DEFAULT_MAX_BODY = 512 * 1024;

// ---------------------------------------------------------------- headers
const SECURITY_HEADERS = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  // Only directives that cannot break MapLibre workers, WASM or inline theme styles.
  'content-security-policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  'permissions-policy': 'camera=(), microphone=(self), geolocation=(self), payment=(), usb=()',
  // No COEP: wllama, whisper and phonon all run single-threaded, so the page needs no SharedArrayBuffer,
  // and COEP would force CORP/CORS on every map tile and the bucket.
  'cross-origin-opener-policy': 'same-origin',
};

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.wasm': 'application/wasm', '.pbf': 'application/x-protobuf', '.geojson': 'application/geo+json',
  '.woff2': 'font/woff2', '.gz': 'application/gzip', '.bin': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg', '.wasm', '.geojson', '.txt']);

function cacheControl(urlPath) {
  // Vite puts content-hashed files under /assets/.
  if (urlPath.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  // index.html, sw.js, manifest, packs, voice runtime: always revalidate (ETag makes that cheap).
  return 'no-cache';
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'cache-control': 'no-store', ...headers });
  res.end(body);
}
const json = (res, status, value, headers = {}) => send(res, status, JSON.stringify(value), { 'content-type': 'application/json', ...headers });

// ---------------------------------------------------------------- static files
async function serveStatic(req, res, urlPath) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'method-not-allowed' }, { allow: 'GET, HEAD' });
  let file = normalize(join(DIST, urlPath));
  if (file !== DIST && !file.startsWith(DIST + sep)) return json(res, 404, { error: 'not-found' });
  let info = await stat(file).catch(() => null);
  let spa = false;
  if (!info || info.isDirectory()) {
    // SPA fallback only for page routes; a missing file with an extension stays 404.
    if (extname(urlPath) && urlPath !== '/') return json(res, 404, { error: 'not-found' });
    file = join(DIST, 'index.html');
    info = await stat(file).catch(() => null);
    spa = true;
    if (!info) return json(res, 503, { error: 'web-build-missing' });
  }
  const ext = extname(file);
  const headers = {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    'cache-control': spa ? 'no-cache' : cacheControl(urlPath),
    'accept-ranges': 'bytes',
  };
  if (COMPRESSIBLE.has(ext)) headers.vary = 'Accept-Encoding';

  // Precompressed siblings (built in the image) when the client accepts them and no range is asked.
  const accept = String(req.headers['accept-encoding'] ?? '');
  let body = file;
  let size = info.size;
  let encoding = '';
  if (COMPRESSIBLE.has(ext) && !req.headers.range) {
    for (const [enc, suffix] of [['br', '.br'], ['gzip', '.gz']]) {
      if (!new RegExp(`\\b${enc}\\b`).test(accept)) continue;
      const alt = await stat(file + suffix).catch(() => null);
      if (alt?.isFile()) {
        body = file + suffix;
        size = alt.size;
        encoding = enc;
        break;
      }
    }
  }
  const etag = `W/"${info.size.toString(36)}-${Math.floor(info.mtimeMs).toString(36)}${encoding ? `-${encoding}` : ''}"`;
  headers.etag = etag;
  headers['last-modified'] = info.mtime.toUTCString();
  if (encoding) headers['content-encoding'] = encoding;
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }

  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
  if (range && !encoding && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    let end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) return send(res, 416, '', { 'content-range': `bytes */${size}` });
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    return createReadStream(body, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'content-length': size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(body).on('error', () => res.destroy()).pipe(res);
}

// ---------------------------------------------------------------- friendly limit page
/** Form posts and page loads get HTML; fetch() calls keep JSON. */
const wantsHtml = (req) =>
  String(req.headers.accept ?? '').includes('text/html') || String(req.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded');

function tooManyPage(retryAfter) {
  const minutes = Math.max(1, Math.ceil(retryAfter / 60));
  return `<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Zu viele Versuche · Wander</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#f6f5f0;color:#1d2b24}
main{max-width:26rem;margin:15vh auto;padding:1.5rem;background:#fff;border-radius:1rem;box-shadow:0 1px 4px #0002}
a{display:inline-block;margin-top:1rem;padding:.7rem 1.1rem;border-radius:.7rem;background:#1f6b4f;color:#fff;text-decoration:none}</style></head>
<body><main><h1>Zu viele Versuche</h1><p>Von diesem Netz kamen gerade sehr viele Anmeldeversuche. Bitte in ${minutes} ${minutes === 1 ? 'Minute' : 'Minuten'} erneut versuchen.</p>
<a href="/api/auth/login">Zur Anmeldung</a></main></body></html>`;
}

// ---------------------------------------------------------------- request routing
/** Pages and static files behind the sign-in (gate only); API routes are checked by the account instance. */
function pageNeedsSession(path) {
  return ACCESS === 'gate' && !path.startsWith('/api/') && !path.startsWith('/models/');
}

/** Which app instance answers an API path. */
function apiFor(path) {
  if (!accountApi) return api;
  return ACCESS === 'gate' || ACCOUNT_ROUTES.test(path) ? accountApi : api;
}

const server = http.createServer(async (req, res) => {
  try {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value);
    const url = new URL(req.url ?? '/', 'http://local');
    let path;
    try {
      path = decodeURIComponent(url.pathname);
    } catch {
      return json(res, 400, { error: 'bad-path' });
    }

    if (path === '/health' || path === '/api/health') {
      req.url = '/health';
      return api.routing(req, res);
    }

    if (path.startsWith('/models/')) {
      if (!MODELS_BASE_URL) return json(res, 404, { error: 'models-not-configured' });
      // Same-origin path for the app and its service worker; bytes come from the bucket (CORS + Range there).
      return send(res, 302, '', { location: `${MODELS_BASE_URL}${url.pathname.slice('/models'.length)}`, 'cache-control': 'public, max-age=300' });
    }

    if (pageNeedsSession(path) && !(await hasSession(req))) {
      const wantsPage = req.method === 'GET' && String(req.headers.accept ?? '').includes('text/html');
      if (wantsPage) return send(res, 302, '', { location: '/api/auth/login' });
      return json(res, 401, { error: 'unauthenticated', login: '/api/auth/login' });
    }

    if (path.startsWith('/api/')) {
      const ip = clientIp(req);
      const limited = rateLimit(path, req.method ?? 'GET', ip);
      if (limited) {
        console.warn(`rate-limited rule=${limited.rule}`);
        if (wantsHtml(req)) return send(res, 429, tooManyPage(limited.retryAfter), { 'content-type': 'text/html; charset=utf-8', 'retry-after': String(limited.retryAfter) });
        return json(res, 429, { error: 'rate-limited', retryAfterSeconds: limited.retryAfter }, { 'retry-after': String(limited.retryAfter) });
      }
      const declared = Number(req.headers['content-length'] ?? 0);
      if (declared > (MAX_BODY[path] ?? DEFAULT_MAX_BODY)) return json(res, 413, { error: 'body-too-large' });

      // The app is same-origin; drop the wildcard CORS header the planning routes set for local dev.
      const setHeader = res.setHeader.bind(res);
      res.setHeader = (name, value) => (String(name).toLowerCase() === 'access-control-allow-origin' ? res : setHeader(name, value));

      if (path.startsWith('/api/auth/') && !accountApi)
        return json(res, 404, { error: 'access-open', message: 'Sign-in is switched off (WANDER_ACCESS=open).' });
      // apps/api strips the /api prefix itself (#45), except for the sign-in flow under /api/auth/.
      return apiFor(path).routing(req, res);
    }

    return await serveStatic(req, res, path);
  } catch (error) {
    console.error(`request failed: ${error instanceof Error ? error.name : 'error'}`);
    if (!res.headersSent) json(res, 500, { error: 'internal' });
    else res.destroy();
  }
});

// Short limits: planning streams finish well inside 90 s (provider timeouts are 20 s each).
server.requestTimeout = 90_000;
server.headersTimeout = 15_000;
server.keepAliveTimeout = 65_000;
server.listen(PORT, '0.0.0.0', () => console.log(`wander listening on :${PORT} access=${ACCESS} models=${MODELS_BASE_URL ? 'bucket' : 'off'}`));

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8_000).unref();
  });
}
