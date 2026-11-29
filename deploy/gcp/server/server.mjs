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
//   SESSION_SECRET (accounts), VONAGE_API_KEY, VONAGE_API_SECRET (WANDER_ACCOUNTS=sms)
//   WANDER_ACCOUNTS   off | test | sms | demo (see "API + accounts" below)
//   DEMO_PASSWORD, DEMO_EMAIL   demo account for WANDER_ACCOUNTS=demo (password from Secret Manager only)
//   WANDER_GUEST_MODE 1 – no sign-in wall: a guest account per visitor, /try deep link (apps/api auth/guest.ts)
//   SMS_PER_DAY       Vonage verification codes per day and instance (default 20)
//   DATABASE_URL      PostgreSQL for accounts, profiles, gear and tours; without it PGlite in /tmp (ephemeral)
//   GEMINI_API_KEY, GRADIUM_API_KEY, TAVILY_API_KEY                         read by apps/api, never sent to clients
import http from 'node:http';
import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';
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
// `api` answers anonymous requests. With accounts on, `accountApi` is a second
// instance of the same app with #45's accounts on PostgreSQL: it serves the
// sign-in flow and every request that carries (or needs) an account session;
// its own hook rejects requests without one. Both share database and secret.
//
//   WANDER_ACCOUNTS  off  – no accounts (only with WANDER_ACCESS=open)
//                    test – hosted test mode as on Render: seeded test@wander.local / wander-test
//                           signs in directly, new accounts use code 000000, no SMS (only with WANDER_ACCESS=open,
//                           because anyone can register)
//                    sms  – real accounts with Vonage SMS codes (needs VONAGE_API_KEY/SECRET)
//                    demo – hosted demo: one demo account (DEMO_EMAIL, DEMO_PASSWORD from Secret Manager) signs in
//                           without a code; nothing on the pages names it. Others register with a real Vonage
//                           code when keys are set, else registration answers "Code check is unavailable".
//   DATABASE_URL     PostgreSQL connection string (Secret Manager). Without it: embedded PGlite in
//                    WANDER_DB_DIR (default /tmp/wander-pg) – per instance and lost on every restart.
const ACCOUNTS = process.env.WANDER_ACCOUNTS ?? (ACCESS === 'open' ? 'off' : 'sms');
/** Public demo without a sign-in wall: a guest account per visitor (needs accounts and PostgreSQL). */
const GUEST = process.env.WANDER_GUEST_MODE === '1';
if (!['off', 'test', 'sms', 'demo'].includes(ACCOUNTS)) throw new Error(`WANDER_ACCOUNTS must be off, test, sms or demo (got ${ACCOUNTS})`);
if (ACCESS !== 'open' && !['sms', 'demo'].includes(ACCOUNTS)) throw new Error(`WANDER_ACCESS=${ACCESS} needs WANDER_ACCOUNTS=sms (test accounts would let anyone in)`);

const api = buildApp();
await api.ready();

let accountApi = null;
let database = null;
let dbKind = 'none';
let sessionOf = () => null;
let hasAccount = async () => false;
if (ACCOUNTS !== 'off') {
  const required = { sms: ['SESSION_SECRET', 'VONAGE_API_KEY', 'VONAGE_API_SECRET'], demo: ['SESSION_SECRET', 'DEMO_PASSWORD'] }[ACCOUNTS] ?? ['SESSION_SECRET'];
  const missing = required.filter((name) => !process.env[name]);
  // Refuse to start rather than run a gate that is silently open.
  if (missing.length) throw new Error(`WANDER_ACCOUNTS=${ACCOUNTS} needs env: ${missing.join(', ')}`);
  const pg = await load('apps/api/src/persistence/postgres.ts');
  const { PostgresTourStore } = await load('apps/api/src/persistence/tours.ts');
  const { vonageVerifier } = await load('apps/api/src/auth/vonage.ts');
  const { readSession, parseCookies, SESSION_COOKIE } = await load('apps/api/src/auth/session.ts');
  if (process.env.DATABASE_URL) {
    database = await pg.connectPostgres(process.env.DATABASE_URL);
    dbKind = 'postgres';
  } else {
    database = await pg.connectEmbeddedPostgres(process.env.WANDER_DB_DIR ?? process.env.PGLITE_DIR ?? '/tmp/wander-pg');
    dbKind = 'embedded-ephemeral';
  }
  const users = new pg.PostgresUserStore(database);
  const profiles = new pg.PostgresProfileStore(database);
  const tours = new PostgresTourStore(database);
  const auth = {
    users,
    sessionSecret: process.env.SESSION_SECRET,
    sessionTtlMs: Number(process.env.SESSION_TTL_MIN ?? 240) * 60_000,
    verifier: vonageVerifier(process.env.VONAGE_API_KEY, process.env.VONAGE_API_SECRET, (url, init) => fetch(url, init)),
  };
  if (ACCOUNTS === 'test') {
    const { DEV_CODE, TEST_USER, devVerifier, seedTestUser } = await load('apps/api/src/auth/dev.ts');
    await seedTestUser(users);
    auth.verifier = devVerifier(() => {});
    auth.skipCodeForUserId = (await users.byEmail(TEST_USER.email)).id;
    auth.devHint = `Test account: ${TEST_USER.email} / ${TEST_USER.password}. The test account signs in directly. The verification code is ${DEV_CODE}. No SMS is sent.`;
  }
  if (ACCOUNTS === 'demo') {
    // No hint, no fixed code: the demo password lives only in Secret Manager.
    const { hashPassword, verifyPassword } = await load('apps/api/src/auth/password.ts');
    const { newUserId } = await load('apps/api/src/auth/users.ts');
    const email = process.env.DEMO_EMAIL ?? 'jury@wander.local';
    const password = process.env.DEMO_PASSWORD;
    let demo = await users.byEmail(email);
    if (!demo) {
      await users.add({ id: newUserId(), email, passwordHash: hashPassword(password), phone: '491700000001', createdAt: new Date().toISOString() });
      demo = await users.byEmail(email);
    } else if (!verifyPassword(password, demo.passwordHash)) {
      // Rotated in Secret Manager: the stored account follows.
      demo = { ...demo, passwordHash: hashPassword(password) };
      await database.query('UPDATE wander_accounts SET document = $1 WHERE id = $2', [demo, demo.id]);
    }
    auth.skipCodeForUserId = demo.id;
    // Typos of a whole jury behind one IP must not lock the demo account out (apps/api counts per IP).
    auth.maxPasswordAttempts = 30;
    if (!process.env.VONAGE_API_KEY || !process.env.VONAGE_API_SECRET) {
      auth.verifier = { start: async () => ({ ok: false, reason: 'unavailable' }), check: async () => ({ ok: false, reason: 'unavailable' }) };
    }
  }
  // Every Vonage code costs money: 3 code requests per IP and 15 minutes (apps/api) and SMS_PER_DAY in total.
  if (ACCOUNTS === 'sms' || (ACCOUNTS === 'demo' && process.env.VONAGE_API_KEY && process.env.VONAGE_API_SECRET)) {
    auth.maxCodeRequests = 3;
    auth.verifier = dailyCap(auth.verifier, Number(process.env.SMS_PER_DAY ?? 20));
  }
  // Guest mode (apps/api auth/guest.ts): every visitor gets a guest account; paid calls are capped per guest.
  if (GUEST) {
    const { PostgresHandoffStore } = pg;
    auth.guest = { handoffs: new PostgresHandoffStore(database), removeGuestsBefore: (cutoff) => users.removeGuestsBefore(cutoff) };
  }
  const { PostgresShareStore } = await load('apps/api/src/persistence/shares.ts');
  // partner-integration: late-return alerts live in the database, so they survive restarts and every instance sees them
  const { PostgresAlertStore } = await load('apps/api/src/alerts/store.ts');
  accountApi = buildApp({}, {
    auth, tours, shares: new PostgresShareStore(database), alerts: new PostgresAlertStore(database),
    probeDatabase: async () => (await database.query('SELECT 1')).rows.length === 1,
  }, {}, { store: profiles });
  await accountApi.ready();
  // Signature and expiry only: picks the instance; the account instance checks the account itself.
  sessionOf = (req) => readSession(process.env.SESSION_SECRET, parseCookies(req.headers.cookie)[SESSION_COOKIE], Date.now());
  // Pages behind the gate: also make sure the account still exists.
  hasAccount = async (req) => {
    const session = sessionOf(req);
    return Boolean(session && (await users.byId(session.userId)));
  };
}

/** A verifier that refuses new codes once `perDay` were sent in the last 24 hours (per instance). */
function dailyCap(verifier, perDay) {
  const sent = [];
  return {
    async start(phone) {
      const now = Date.now();
      while (sent.length && sent[0] <= now - 24 * 60 * 60_000) sent.shift();
      if (sent.length >= perDay) {
        console.warn('sms daily cap reached');
        return { ok: false, reason: 'rate-limited' };
      }
      const started = await verifier.start(phone);
      if (started.ok) sent.push(now);
      return started;
    },
    check: (requestId, code) => verifier.check(requestId, code),
  };
}

/** Routes that always need an account. */
const ACCOUNT_ONLY = /^\/api\/(auth|profile|gear|supplies|tours)(\/|$)/;
/** Routes that spend partner credits: behind an account in WANDER_ACCESS=costly. */
const COSTLY = /^\/api\/(planning|voice)(\/|$)/;

// ---------------------------------------------------------------- rate limits
// Fixed windows per client IP plus a per-instance ceiling, so a leaked URL
// cannot burn partner credits. Counts are per instance (max-instances caps the total).
// The per-IP windows are wide because a venue (jury and builders) shares one Wi-Fi IP; the per-instance
// ceilings and the daily totals in apps/api (guest mode) are what protect the partner credits.
const LIMITS = [
  { name: 'planning', match: (p, m) => m === 'POST' && p.startsWith('/api/planning/'), perIp: 120, ipWindowMs: 10 * 60_000, global: 200, globalWindowMs: 60 * 60_000 },
  { name: 'supplies', match: (p, m) => m === 'POST' && p.startsWith('/api/supplies/'), perIp: 60, ipWindowMs: 10 * 60_000, global: 200, globalWindowMs: 60 * 60_000 },
  { name: 'voice', match: (p, m) => m === 'POST' && p.startsWith('/api/voice/'), perIp: 600, ipWindowMs: 10 * 60_000, global: 800, globalWindowMs: 60 * 60_000 },
  // Sign-in: a whole jury may share one Wi-Fi. Password logins are generous unless each one can send an SMS
  // (sms mode); code checks and registrations (which send SMS) stay strict.
  { name: 'signin', match: (p, m) => m === 'POST' && p === '/api/auth/login', perIp: ACCOUNTS === 'sms' ? 6 : 150, ipWindowMs: 15 * 60_000, global: ACCOUNTS === 'sms' ? 40 : 600, globalWindowMs: 60 * 60_000 },
  { name: 'signin-code', match: (p, m) => m === 'POST' && p === '/api/auth/code', perIp: 6, ipWindowMs: 15 * 60_000, global: 100, globalWindowMs: 60 * 60_000 },
  { name: 'register', match: (p, m) => m === 'POST' && p === '/api/auth/register', perIp: 3, ipWindowMs: 15 * 60_000, global: 20, globalWindowMs: 60 * 60_000 },
  { name: 'auth', match: (p, m) => m === 'POST' && p.startsWith('/api/auth/'), perIp: 150, ipWindowMs: 15 * 60_000, global: 600, globalWindowMs: 60 * 60_000 },
  { name: 'community-write', match: (p, m) => m === 'POST' && p.startsWith('/api/community/'), perIp: 100, ipWindowMs: 10 * 60_000, global: 300, globalWindowMs: 60 * 60_000 },
  // Map tiles also come through /api/maps/base, so a whole venue behind one IP needs a wide window.
  { name: 'api', match: (p) => p.startsWith('/api/'), perIp: 6000, ipWindowMs: 60_000, global: 500_000, globalWindowMs: 60 * 60_000 },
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

// Same limits as apps/api: imported and offline-planned tours can be up to 2 MB.
const MAX_BODY = { '/api/voice/transcribe': 6 * 1024 * 1024, '/api/tours/import': 2 * 1024 * 1024, '/api/forecast/region': 2 * 1024 * 1024, '/api/forecast/seasonal': 2 * 1024 * 1024, '/api/maps/offline-plan': 2 * 1024 * 1024 };
// apps/api sets each route's own limit (tours up to 8 MB for briefing, forecast, ask-online); this is the outer cap.
const DEFAULT_MAX_BODY = 8 * 1024 * 1024;

// ---------------------------------------------------------------- headers
/**
 * Hashes of the inline scripts in the built pages (index.html sets the dark/light theme before the first
 * paint), so script-src can stay 'self' without 'unsafe-inline'.
 */
function inlineScriptHashes() {
  const hashes = new Set();
  for (const page of ['index.html', 'model.html']) {
    let html = '';
    try {
      html = readFileSync(join(DIST, page), 'utf8');
    } catch {
      continue;
    }
    for (const [, body] of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
      if (body.trim()) hashes.add(`'sha256-${createHash('sha256').update(body).digest('base64')}'`);
    }
  }
  return [...hashes].join(' ');
}
const INLINE_SCRIPTS = inlineScriptHashes();

const SECURITY_HEADERS = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
  // Same policy as apps/api/src/security-headers.ts: scripts only from us (+ WASM for wllama, whisper, Phonon),
  // MapLibre/wllama workers from blob:, map tiles, the model bucket behind /models and Hugging Face for /model.
  // 'unsafe-eval': WebKit blocks the companion model (wllama in a blob worker) with 'wasm-unsafe-eval' alone.
  'content-security-policy': [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval' 'unsafe-eval'${INLINE_SCRIPTS ? ` ${INLINE_SCRIPTS}` : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://*.tile.opentopomap.org https://tiles.openfreemap.org https://s3.amazonaws.com https://api.maptiler.com https://server.arcgisonline.com",
    "font-src 'self' data:",
    "connect-src 'self' blob: https://*.tile.opentopomap.org https://tiles.openfreemap.org https://s3.amazonaws.com https://api.maptiler.com https://server.arcgisonline.com https://storage.googleapis.com https://huggingface.co https://*.huggingface.co https://*.hf.co",
    "media-src 'self' blob: data:",
    "worker-src 'self' blob:",
    "child-src 'self' blob:",
    "manifest-src 'self'",
    "frame-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ].join('; '),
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

// ---------------------------------------------------------------- friendly auth pages
/** Form posts and page loads get HTML; fetch() calls keep JSON. */
const wantsHtml = (req) =>
  String(req.headers.accept ?? '').includes('text/html') || String(req.headers['content-type'] ?? '').startsWith('application/x-www-form-urlencoded');

function tooManyPage(retryAfter) {
  const minutes = Math.max(1, Math.ceil(retryAfter / 60));
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="dark">
<title>Too many attempts · Wander</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:0;background:#202B27;color:#EEF4EC}
main{max-width:26rem;margin:15vh auto;padding:1.5rem;background:#17221E;border-radius:1rem;box-shadow:0 1px 4px #0006}
a{display:inline-block;margin-top:1rem;padding:.7rem 1.1rem;border-radius:.7rem;background:#77D7AE;color:#17221E;text-decoration:none}</style></head>
<body><main><h1>Too many attempts</h1><p>There were a lot of sign-in attempts from this network just now. Please try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.</p>
<a href="/api/auth/login">Back to sign-in</a></main></body></html>`;
}

/**
 * Demo accounts sign in without a code, so the sign-in page must not promise an SMS. apps/api has no switch
 * for that text yet (only together with the visible test hint), so the wrapper swaps the sentence in its HTML.
 */
function withoutSmsPromise(res) {
  const SWAPS = [
    ['After signing in, you will get a confirmation code by SMS.', 'Sign in with your Wander account.'],
    ['Nach der Anmeldung erhältst du einen Bestätigungscode per SMS.', 'Melde dich mit deinem Wander-Konto an.'],
  ];
  let html = false;
  const writeHead = res.writeHead.bind(res);
  res.writeHead = (status, ...rest) => {
    const headers = rest.find((r) => r && typeof r === 'object') ?? {};
    const type = String(headers['content-type'] ?? headers['Content-Type'] ?? res.getHeader('content-type') ?? '');
    html = type.includes('text/html');
    if (html) {
      for (const key of Object.keys(headers)) if (key.toLowerCase() === 'content-length') delete headers[key];
      res.removeHeader('content-length');
    }
    return writeHead(status, ...rest);
  };
  const end = res.end.bind(res);
  res.end = (chunk, ...rest) => {
    if (html && chunk != null && typeof chunk !== 'function') chunk = SWAPS.reduce((text, [from, to]) => text.replace(from, to), String(chunk));
    return end(chunk, ...rest);
  };
}

// ---------------------------------------------------------------- request routing
/**
 * Open without a session in every mode: the jury-facing benchmark page (/benchmark, alias /model; its own entry model.html),
 * the partner page (/partners, entry partners.html, thumbnails under /partners/), the hashed build files they load
 * and their icon.
 */
const PUBLIC_PAGES = new Map([
  ...['/benchmark', '/benchmark/', '/model', '/model/'].map((page) => [page, '/model.html']),
  ...['/partners', '/partners/'].map((page) => [page, '/partners.html']),
]);
const PUBLIC_FILES = /^\/(model\.html$|partners\.html$|partners\/[a-z-]+\.webp$|assets\/|icons\/)/;

/** Pages and static files behind the sign-in (gate only); API routes are checked by the account instance. */
function pageNeedsSession(path) {
  return ACCESS === 'gate' && !path.startsWith('/api/') && !path.startsWith('/models/') && !PUBLIC_PAGES.has(path) && !PUBLIC_FILES.test(path);
}

/** Which app instance answers an API path. */
function apiFor(path, req) {
  if (!accountApi) return api;
  if (ACCESS === 'gate' || ACCOUNT_ONLY.test(path)) return accountApi;
  if (ACCESS === 'costly' && COSTLY.test(path)) return accountApi;
  // Guest mode: paid routes only with a (guest) session, so the per-guest caps always apply.
  if (GUEST && COSTLY.test(path)) return accountApi;
  // Signed-in visitors get their account everywhere (planning saves to "Meine Touren").
  return sessionOf(req) ? accountApi : api;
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

    // Guest mode: the poster's QR link lands a fresh guest in the companion on the Kesch-Trek.
    if (GUEST && path === '/try') return send(res, 302, '', { location: '/?try=1&tour=kesch&stage=2#/unterwegs/kesch' });
    // Real accounts: /app opens the sign-in page (create an account there); it never makes a guest.
    if (accountApi && (path === '/app' || path === '/app/')) return send(res, 302, '', { location: '/api/auth/login' });

    if (path.startsWith('/models/')) {
      if (!MODELS_BASE_URL) return json(res, 404, { error: 'models-not-configured' });
      // Same-origin path for the app and its service worker; bytes come from the bucket (CORS + Range there).
      return send(res, 302, '', { location: `${MODELS_BASE_URL}${url.pathname.slice('/models'.length)}`, 'cache-control': 'public, max-age=300' });
    }

    if (pageNeedsSession(path) && !(await hasAccount(req))) {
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

      if (ACCOUNT_ONLY.test(path) && !accountApi)
        return json(res, 404, { error: 'accounts-off', message: 'Accounts are switched off (WANDER_ACCOUNTS=off).' });
      // apps/api strips the /api prefix itself (#45), except for the sign-in flow under /api/auth/.
      if (ACCOUNTS === 'demo' && path.startsWith('/api/auth/')) withoutSmsPromise(res);
      return apiFor(path, req).routing(req, res);
    }

    return await serveStatic(req, res, PUBLIC_PAGES.get(path) ?? path);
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
server.listen(PORT, '0.0.0.0', () =>
  console.log(`wander listening on :${PORT} access=${ACCESS} accounts=${ACCOUNTS} db=${dbKind} models=${MODELS_BASE_URL ? 'bucket' : 'off'}`),
);

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => Promise.resolve(database?.end()).catch(() => {}).finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 8_000).unref();
  });
}
