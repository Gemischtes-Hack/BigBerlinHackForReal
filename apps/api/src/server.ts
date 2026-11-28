import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { buildApp } from './app.ts';
import { DEV_CODE, TEST_USER, devVerifier, isLoopback, seedTestUser } from './auth/dev.ts';
import { JsonUserStore } from './auth/users.ts';
import { vonageVerifier } from './auth/vonage.ts';

// Reads PORT, HOST, COMMUNITY_STORE_PATH, USER_STORE_PATH, WANDER_DEV, SESSION_SECRET and the Vonage key/secret.
const port = Number(process.env['PORT'] ?? 8787);
const host = process.env['HOST'] ?? '127.0.0.1';
const dev = process.env['WANDER_DEV'] === '1';
const dataDir = new URL('../data/', import.meta.url).pathname;

let auth;
if (dev) {
  // Local test mode: no SMS, fixed code, seeded test account. Never reachable from outside this machine.
  if (!isLoopback(host)) throw new Error('WANDER_DEV=1 only runs on localhost (HOST=127.0.0.1).');
  const users = new JsonUserStore(process.env['USER_STORE_PATH'] ?? `${dataDir}users.dev.json`);
  seedTestUser(users);
  auth = {
    users,
    sessionSecret: process.env['SESSION_SECRET'] ?? randomBytes(32).toString('hex'),
    verifier: devVerifier(),
    devHint: `Es wird keine SMS gesendet, der Code ist immer ${DEV_CODE}. Testkonto: ${TEST_USER.email} / ${TEST_USER.password}`,
  };
} else {
  // Hosted demo: refuse to start without the secrets, so a misconfigured server is never open.
  const required = ['SESSION_SECRET', 'VONAGE_API_KEY', 'VONAGE_API_SECRET'] as const;
  const missing = required.filter((name) => !process.env[name]);
  if (missing.length > 0) throw new Error(`Missing env: ${missing.join(', ')} (see apps/api/.env.example, or run "npm run dev" for the local test mode)`);
  const env = (name: (typeof required)[number]) => process.env[name] as string;
  auth = {
    users: new JsonUserStore(process.env['USER_STORE_PATH'] ?? `${dataDir}users.json`),
    sessionSecret: env('SESSION_SECRET'),
    verifier: vonageVerifier(env('VONAGE_API_KEY'), env('VONAGE_API_SECRET'), (url, init) => fetch(url, init)),
  };
}

const webDist = process.env['WEB_DIST'] ?? new URL('../../web/dist/', import.meta.url).pathname;
const app = buildApp({}, { auth, ...(existsSync(webDist) ? { webDist } : {}) });
await app.listen({ port, host });
console.log(`api listening on http://${host}:${port}`);
if (dev) console.log(`[testmodus] Konto ${TEST_USER.email} / ${TEST_USER.password}, SMS-Code immer ${DEV_CODE}`);
