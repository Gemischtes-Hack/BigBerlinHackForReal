import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';
import { DEV_CODE, DEV_MAX_CODE_REQUESTS, TEST_USER, devVerifier, isLoopback, seedTestUser } from './auth/dev.ts';
import { connectEmbeddedPostgres, connectPostgres, PostgresHandoffStore, PostgresProfileStore, PostgresUserStore } from './persistence/postgres.ts';
import { PostgresTourStore } from './persistence/tours.ts';
import { PostgresShareStore } from './persistence/shares.ts';
import { PostgresAlertStore } from './alerts/store.ts';
import { dryRunSms, smsFromEnv } from './share/sms.ts';
import { isPasswordHash } from './auth/password.ts';
import { vonageVerifier } from './auth/vonage.ts';

// Reads PORT, HOST, COMMUNITY_STORE_PATH, WANDER_DEV, SESSION_SECRET and the Vonage key/secret.
const port = Number(process.env['PORT'] ?? 8787);
const host = process.env['HOST'] ?? '127.0.0.1';
const dev = process.env['WANDER_DEV'] === '1';
const hostedDev = process.env['WANDER_HOSTED_DEV'] === '1';
const betaEnabled = process.env['BETA_ACCESS_REQUIRED'] === '1';
const betaHash = process.env['BETA_PASSWORD_HASH'] ?? '';
const sessionSecret = process.env['SESSION_SECRET'] ?? (dev ? randomBytes(32).toString('hex') : '');
if (hostedDev && (dev || !betaEnabled)) throw new Error('WANDER_HOSTED_DEV=1 requires BETA_ACCESS_REQUIRED=1 and hosted PostgreSQL.');
if (betaEnabled && (!isPasswordHash(betaHash) || !sessionSecret)) throw new Error('Beta access requires a valid BETA_PASSWORD_HASH and SESSION_SECRET.');
const beta = betaEnabled ? { passwordHash: betaHash, sessionSecret } : undefined;
const dataDir = fileURLToPath(new URL('../data/', import.meta.url));

if (dev && !isLoopback(host)) throw new Error('WANDER_DEV=1 only runs on localhost (HOST=127.0.0.1).');
const databaseUrl = dev ? process.env['WANDER_DEV_DATABASE_URL'] : process.env['DATABASE_URL'];
if (!dev && !databaseUrl) throw new Error('Missing env: DATABASE_URL (see the root .env.example)');
const hostedEnv = hostedDev ? ['SESSION_SECRET'] : ['SESSION_SECRET', 'VONAGE_API_KEY', 'VONAGE_API_SECRET'];
if (!dev) {
  const missing = hostedEnv.filter((name) => !process.env[name]);
  if (missing.length > 0) throw new Error(`Missing env: ${missing.join(', ')} (see the root .env.example, or run "npm run dev" for the local test mode)`);
}
const database = databaseUrl ? await connectPostgres(databaseUrl) : await connectEmbeddedPostgres(`${dataDir}wander-dev-pg`);
const users = new PostgresUserStore(database);
const profiles = new PostgresProfileStore(database);
const tours = new PostgresTourStore(database);

let auth;
if (dev || hostedDev) {
  // Hosted test behavior is admitted only through the separate beta password gate.
  await seedTestUser(users);
  auth = {
    users,
    sessionSecret,
    verifier: hostedDev ? devVerifier(() => {}) : devVerifier(),
    ...(hostedDev ? { skipCodeForUserId: (await users.byEmail(TEST_USER.email))!.id } : {}),
    ...(dev ? { maxCodeRequests: DEV_MAX_CODE_REQUESTS } : {}),
    devHint: `Test account: ${TEST_USER.email} / ${TEST_USER.password}.${hostedDev ? ' The test account signs in directly.' : ''} The verification code is ${DEV_CODE}. No SMS is sent.`,
  };
} else {
  // Hosted demo: refuse to start without the secrets, so a misconfigured server is never open.
  auth = {
    users,
    sessionSecret,
    verifier: vonageVerifier(process.env['VONAGE_API_KEY']!, process.env['VONAGE_API_SECRET']!, (url, init) => fetch(url, init)),
  };
}

// Guest mode for a public demo: no sign-in wall, a guest account per visitor, paid calls capped (auth/guest.ts).
if (process.env['WANDER_GUEST_MODE'] === '1') {
  const publicUrl = process.env['WANDER_PUBLIC_URL'];
  auth = { ...auth, guest: { handoffs: new PostgresHandoffStore(database), removeGuestsBefore: (cutoff: string) => users.removeGuestsBefore(cutoff), ...(publicUrl ? { publicUrl } : {}) } };
}

const webDist = process.env['WEB_DIST'] ?? fileURLToPath(new URL('../../web/dist/', import.meta.url));
// share-tour-plan: SMS to emergency contacts stay in test mode locally and unless SHARE_SMS_MODE=live.
const sms = dev ? dryRunSms() : smsFromEnv();
console.log(`[share] SMS to emergency contacts: ${sms.mode === 'live' ? 'live via Vonage' : 'test mode, nothing is sent'}`);
const app = buildApp({}, { auth, tours, shares: new PostgresShareStore(database), alerts: new PostgresAlertStore(database), probeDatabase: async () => (await database.query('SELECT 1')).rows.length === 1, sms, ...(beta ? { beta } : {}), ...(existsSync(webDist) ? { webDist } : {}) }, {}, { store: profiles });
app.addHook('onClose', () => database.end());
await app.listen({ port, host });
console.log(`api listening on http://${host}:${port}`);
if (dev) console.log(`[testmodus] Konto ${TEST_USER.email} / ${TEST_USER.password}, SMS-Code immer ${DEV_CODE}`);
