import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { DEV_CODE, TEST_USER, devVerifier, isLoopback, seedTestUser } from './auth/dev.ts';
import { connectEmbeddedPostgres, connectPostgres, PostgresProfileStore, PostgresUserStore } from './persistence/postgres.ts';
import { PostgresTourStore } from './persistence/tours.ts';
import { vonageVerifier } from './auth/vonage.ts';

// Reads PORT, HOST, COMMUNITY_STORE_PATH, WANDER_DEV, SESSION_SECRET and the Vonage key/secret.
const port = Number(process.env['PORT'] ?? 8787);
const host = process.env['HOST'] ?? '127.0.0.1';
const dev = process.env['WANDER_DEV'] === '1';
const dataDir = fileURLToPath(new URL('../data/', import.meta.url));

if (dev && !isLoopback(host)) throw new Error('WANDER_DEV=1 only runs on localhost (HOST=127.0.0.1).');
const databaseUrl = dev ? process.env['WANDER_DEV_DATABASE_URL'] : process.env['DATABASE_URL'];
if (!dev && !databaseUrl) throw new Error('Missing env: DATABASE_URL (see the root .env.example)');
const hostedEnv = ['SESSION_SECRET', 'VONAGE_API_KEY', 'VONAGE_API_SECRET'] as const;
if (!dev) {
  const missing = hostedEnv.filter((name) => !process.env[name]);
  if (missing.length > 0) throw new Error(`Missing env: ${missing.join(', ')} (see the root .env.example, or run "npm run dev" for the local test mode)`);
}
const database = databaseUrl ? await connectPostgres(databaseUrl) : await connectEmbeddedPostgres(`${dataDir}wander-dev-pg`);
const users = new PostgresUserStore(database);
const profiles = new PostgresProfileStore(database);
const tours = new PostgresTourStore(database);

let auth;
if (dev) {
  // Local test mode: no SMS, fixed code, seeded test account. Never reachable from outside this machine.
  await seedTestUser(users);
  auth = {
    users,
    sessionSecret: process.env['SESSION_SECRET'] ?? randomBytes(32).toString('hex'),
    verifier: devVerifier(),
    devHint: `Es wird keine SMS gesendet, der Code ist immer ${DEV_CODE}. Testkonto: ${TEST_USER.email} / ${TEST_USER.password}`,
  };
} else {
  // Hosted demo: refuse to start without the secrets, so a misconfigured server is never open.
  const env = (name: (typeof hostedEnv)[number]) => process.env[name] as string;
  auth = {
    users,
    sessionSecret: env('SESSION_SECRET'),
    verifier: vonageVerifier(env('VONAGE_API_KEY'), env('VONAGE_API_SECRET'), (url, init) => fetch(url, init)),
  };
}

const webDist = process.env['WEB_DIST'] ?? fileURLToPath(new URL('../../web/dist/', import.meta.url));
const app = buildApp({}, { auth, tours, ...(existsSync(webDist) ? { webDist } : {}) }, {}, { store: profiles });
app.addHook('onClose', () => database.end());
await app.listen({ port, host });
console.log(`api listening on http://${host}:${port}`);
if (dev) console.log(`[testmodus] Konto ${TEST_USER.email} / ${TEST_USER.password}, SMS-Code immer ${DEV_CODE}`);
