import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { DEV_CODE, DEV_MAX_CODE_REQUESTS, TEST_USER, devVerifier, seedTestUser } from '../src/auth/dev.ts';
import { hashPassword } from '../src/auth/password.ts';
import { JsonUserStore, MemoryUserStore } from '../src/auth/users.ts';
import { vonageVerifier, type AuthFetch, type Verifier } from '../src/auth/vonage.ts';

const EMAIL = 'anna@example.org';
const PASSWORD = 'richtig-langes-passwort';
const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

/** Mocks Vonage Verify v2: start answers `startStatus`, check answers from the queue (status codes as documented). */
function setup(checkStatuses: number[], startStatus = 202, extra: { verifier?: Verifier; devHint?: string; maxCodeRequests?: number } = {}) {
  let clock = Date.parse('2026-11-28T10:00:00Z');
  const calls: string[] = [];
  const fetch: AuthFetch = async (url, init) => {
    calls.push(`${init.method} ${url} ${init.body ?? ''}`.trim());
    if (url.endsWith('/v2/verify')) return { status: startStatus, json: async () => ({ request_id: 'req-1' }) };
    const status = checkStatuses.shift() ?? 404;
    return { status, json: async () => (status === 200 ? { request_id: 'req-1', status: 'completed' } : { title: 'error' }) };
  };
  const users = new MemoryUserStore();
  users.add({ id: 'user-anna', email: EMAIL, passwordHash: hashPassword(PASSWORD), phone: '491700000001', createdAt: '2026-11-01T00:00:00Z' });
  const app = buildApp({}, {
    auth: {
      users,
      sessionSecret: 'secret',
      verifier: extra.verifier ?? vonageVerifier('key', 'secret', fetch),
      now: () => clock,
      ...(extra.devHint ? { devHint: extra.devHint } : {}),
      ...(extra.maxCodeRequests ? { maxCodeRequests: extra.maxCodeRequests } : {}),
    },
  });
  const advance = (ms: number) => (clock += ms);
  return { app, calls, advance, users };
}

type App = ReturnType<typeof buildApp>;
const challengeOf = (response: Awaited<ReturnType<App['inject']>>) => {
  const challenge = response.cookies.find((c) => c.name === 'wander_challenge' && c.value);
  assert.ok(challenge, `no challenge cookie (status ${response.statusCode})`);
  return `wander_challenge=${challenge.value}`;
};
const postLogin = (app: App, email = EMAIL, password = PASSWORD) =>
  app.inject({ method: 'POST', url: '/api/auth/login', headers: FORM, payload: form({ email, password }) });
const postRegister = (app: App, fields: Record<string, string>) =>
  app.inject({ method: 'POST', url: '/api/auth/register', headers: FORM, payload: form(fields) });
async function login(app: App) {
  const response = await postLogin(app);
  assert.equal(response.statusCode, 200);
  return challengeOf(response);
}
const submit = (app: App, cookie: string, code = '123456') =>
  app.inject({ method: 'POST', url: '/api/auth/code', headers: { ...FORM, cookie }, payload: form({ code }) });
const sessionCookie = (response: Awaited<ReturnType<App['inject']>>) => {
  const session = response.cookies.find((c) => c.name === 'wander_session' && c.value);
  assert.ok(session);
  return `wander_session=${session.value}`;
};

test('API and hosted pages require a session', async () => {
  const { app } = setup([]);
  assert.equal((await app.inject({ url: '/forecast/example/start' })).statusCode, 401);
  assert.equal((await app.inject({ url: '/api/forecast/example/start' })).statusCode, 401);
  const page = await app.inject({ url: '/', headers: { accept: 'text/html' } });
  assert.equal(page.statusCode, 302);
  assert.equal(page.headers.location, '/api/auth/login');
  assert.equal((await app.inject({ url: '/health' })).statusCode, 200);
  assert.equal((await app.inject({ url: '/api/auth/register' })).statusCode, 200);
});

test('wrong password and unknown e-mail get the same answer, never call Vonage, and are rate-limited', async () => {
  const { app, calls } = setup([]);
  const wrong = await postLogin(app, EMAIL, 'falsch-falsch');
  const unknown = await postLogin(app, 'niemand@example.org', PASSWORD);
  assert.equal(wrong.statusCode, 401);
  assert.equal(unknown.statusCode, 401);
  assert.match(wrong.body, /E-Mail oder Passwort falsch/);
  assert.match(unknown.body, /E-Mail oder Passwort falsch/);
  for (let i = 0; i < 3; i += 1) assert.equal((await postLogin(app, EMAIL, 'nope')).statusCode, 401);
  assert.equal((await postLogin(app)).statusCode, 429);
  assert.equal(calls.length, 0);
});

test('sign-in sends the code to the account phone; the session is bound to the account; logout revokes it', async () => {
  const { app, calls } = setup([200]);
  const first = await postLogin(app);
  assert.match(first.body, /\+49 ••• •••• 01/);
  const ok = await submit(app, challengeOf(first));
  assert.equal(ok.statusCode, 303);
  const session = ok.cookies.find((c) => c.name === 'wander_session' && c.value)!;
  assert.equal(session.httpOnly, true);
  assert.equal(session.sameSite, 'Strict');
  assert.equal(session.maxAge, 1800);
  const cookie = sessionCookie(ok);
  const me = await app.inject({ url: '/api/auth/session', headers: { cookie } });
  assert.equal(me.statusCode, 200);
  assert.deepEqual(me.json().user, { id: 'user-anna', email: EMAIL });
  assert.notEqual((await app.inject({ url: '/api/forecast/example/start?source=recorded&date=2026-11-28', headers: { cookie } })).statusCode, 401);
  assert.match(calls[0]!, /"to":"491700000001"/);
  assert.equal(calls[1], 'POST https://api.nexmo.com/v2/verify/req-1 {"code":"123456"}');
  assert.equal((await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } })).statusCode, 303);
  assert.equal((await app.inject({ url: '/api/auth/session', headers: { cookie } })).statusCode, 401);
});

test('sign-up: the account exists only after the phone code is confirmed, then the visitor is signed in', async () => {
  const { app, users, calls } = setup([200]);
  const started = await postRegister(app, { email: 'Ben@Example.org', password: 'zehn-zeichen', phone: '+49 (151) 234-5678' });
  assert.equal(started.statusCode, 200);
  assert.match(calls[0]!, /"to":"491512345678"/);
  assert.equal(users.byEmail('ben@example.org'), undefined);
  const done = await submit(app, challengeOf(started));
  assert.equal(done.statusCode, 303);
  const created = users.byEmail('ben@example.org');
  assert.ok(created);
  assert.equal(created.phone, '491512345678');
  assert.notEqual(created.passwordHash, 'zehn-zeichen');
  const me = await app.inject({ url: '/api/auth/session', headers: { cookie: sessionCookie(done) } });
  assert.equal(me.json().user.email, 'ben@example.org');
});

test('sign-up rejects bad input and taken e-mails without sending a code', async () => {
  const { app, calls } = setup([]);
  assert.equal((await postRegister(app, { email: 'kein-at', password: 'zehn-zeichen', phone: '491512345678' })).statusCode, 400);
  assert.equal((await postRegister(app, { email: 'c@example.org', password: 'kurz', phone: '491512345678' })).statusCode, 400);
  assert.equal((await postRegister(app, { email: 'c@example.org', password: 'zehn-zeichen', phone: '123' })).statusCode, 400);
  const taken = await postRegister(app, { email: 'ANNA@example.org', password: 'zehn-zeichen', phone: '491512345678' });
  assert.equal(taken.statusCode, 409);
  assert.match(taken.body, /schon ein Konto/);
  assert.equal(calls.length, 0);
});

test('code requests per IP are capped, so open sign-up cannot send unlimited SMS', async () => {
  const { app, calls } = setup([]);
  for (let i = 0; i < 5; i += 1) assert.equal((await postRegister(app, { email: `x${i}@example.org`, password: 'zehn-zeichen', phone: '491512345678' })).statusCode, 200);
  const sixth = await postRegister(app, { email: 'x6@example.org', password: 'zehn-zeichen', phone: '491512345678' });
  assert.equal(sixth.statusCode, 429);
  assert.equal(calls.length, 5);
});

test('session expires after 30 minutes', async () => {
  const { app, advance } = setup([200]);
  const cookie = sessionCookie(await submit(app, await login(app)));
  advance(31 * 60_000);
  assert.equal((await app.inject({ url: '/api/auth/session', headers: { cookie } })).statusCode, 401);
});

test('replayed code: the challenge is consumed after success, a second submit is denied with a retry link', async () => {
  const { app } = setup([200]);
  const challenge = await login(app);
  assert.equal((await submit(app, challenge)).statusCode, 303);
  const replay = await submit(app, challenge);
  assert.equal(replay.statusCode, 410);
  assert.match(replay.body, /href="\/api\/auth\/login"/);
  assert.equal(replay.cookies.some((c) => c.name === 'wander_session' && c.value), false);
});

test('expired code: local expiry denies without asking Vonage', async () => {
  const { app, calls, advance } = setup([200]);
  const challenge = await login(app);
  advance(5 * 60_000 + 1);
  const r = await submit(app, challenge);
  assert.equal(r.statusCode, 410);
  assert.match(r.body, /abgelaufen/);
  assert.equal(calls.length, 1);
});

test('expired code reported by Vonage (410) is denied with a retry link', async () => {
  const { app } = setup([410]);
  const r = await submit(app, await login(app));
  assert.equal(r.statusCode, 410);
  assert.match(r.body, /Von vorn beginnen/);
});

test('attempt limit: three wrong codes end the challenge', async () => {
  const { app } = setup([400, 400, 400, 200]);
  const challenge = await login(app);
  assert.equal((await submit(app, challenge, '000000')).statusCode, 401);
  assert.equal((await submit(app, challenge, '000000')).statusCode, 401);
  assert.equal((await submit(app, challenge, '000000')).statusCode, 429);
  assert.equal((await submit(app, challenge, '123456')).statusCode, 410);
});

test('rate-limited by Vonage on check (429) and on start (429)', async () => {
  const checked = setup([429]);
  assert.equal((await submit(checked.app, await login(checked.app))).statusCode, 429);
  const started = setup([], 429);
  const r = await postLogin(started.app);
  assert.equal(r.statusCode, 429);
  assert.equal(r.cookies.length, 0);
});

test('verification outage keeps access closed', async () => {
  const { app } = setup([], 500);
  assert.equal((await postLogin(app)).statusCode, 503);
  assert.equal((await app.inject({ url: '/forecast/example/start' })).statusCode, 401);
});

test('test mode: seeded test account signs in with the fixed code, no provider involved, banner on every page', async () => {
  const lines: string[] = [];
  const { app, users, calls } = setup([], 202, { verifier: devVerifier((line) => lines.push(line)), devHint: `Code ${DEV_CODE}` });
  seedTestUser(users);
  seedTestUser(users);
  assert.match((await app.inject({ url: '/api/auth/login' })).body, /Testmodus/);
  const started = await postLogin(app, TEST_USER.email, TEST_USER.password);
  assert.equal(started.statusCode, 200);
  assert.match(lines[0]!, /Code: 000000/);
  const challenge = challengeOf(started);
  assert.equal((await submit(app, challenge, '111111')).statusCode, 401);
  assert.equal((await submit(app, challenge, DEV_CODE)).statusCode, 303);
  assert.equal(calls.length, 0);
});

test('accounts survive a restart of the file store; the file is private to the owner', () => {
  const path = join(mkdtempSync(join(tmpdir(), 'wander-users-')), 'users.json');
  const store = new JsonUserStore(path);
  store.add({ id: 'u1', email: 'Zoe@Example.org', passwordHash: hashPassword('x'), phone: '4915100000', createdAt: '2026-11-28T00:00:00Z' });
  assert.throws(() => store.add({ id: 'u2', email: 'zoe@example.org', passwordHash: 'h', phone: '1', createdAt: '' }), /email-taken/);
  assert.equal(new JsonUserStore(path).byEmail('ZOE@example.org')?.id, 'u1');
  assert.equal(statSync(path).mode & 0o077, 0);
  assert.doesNotMatch(readFileSync(path, 'utf8'), /"x"/);
});

test('code requests are limited per address, except in the local test mode that sends no SMS', async () => {
  const hosted = setup([]);
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await postLogin(hosted.app)).statusCode);
  assert.deepEqual(statuses, [200, 200, 200, 200, 200, 429]);

  const local = setup([], 202, { verifier: devVerifier(() => {}), maxCodeRequests: DEV_MAX_CODE_REQUESTS });
  for (let i = 0; i < 12; i++) assert.equal((await postLogin(local.app)).statusCode, 200);
  const response = await submit(local.app, await login(local.app), DEV_CODE);
  assert.equal(response.statusCode, 303);
});
