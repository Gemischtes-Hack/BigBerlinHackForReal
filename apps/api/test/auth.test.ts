import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { hashPassword } from '../src/auth/password.ts';
import { vonageVerifier, type AuthFetch } from '../src/auth/vonage.ts';

const PASSWORD = 'test-password';
const HASH = hashPassword(PASSWORD);
const form = (fields: Record<string, string>) => new URLSearchParams(fields).toString();
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

/** Mocks Vonage Verify v2: start answers 202, check answers from the queue (status codes as documented). */
function setup(checkStatuses: number[], startStatus = 202) {
  let clock = Date.parse('2026-11-28T10:00:00Z');
  const calls: string[] = [];
  const fetch: AuthFetch = async (url, init) => {
    calls.push(`${init.method} ${url}`);
    if (url.endsWith('/v2/verify')) return { status: startStatus, json: async () => ({ request_id: 'req-1' }) };
    const status = checkStatuses.shift() ?? 404;
    return { status, json: async () => (status === 200 ? { request_id: 'req-1', status: 'completed' } : { title: 'error' }) };
  };
  const app = buildApp({}, {
    auth: { passwordHash: HASH, sessionSecret: 'secret', verifier: vonageVerifier('key', 'secret', fetch), now: () => clock },
  });
  const advance = (ms: number) => (clock += ms);
  return { app, calls, advance };
}

async function login(app: ReturnType<typeof buildApp>) {
  const response = await app.inject({ method: 'POST', url: '/api/auth/login', headers: FORM, payload: form({ password: PASSWORD, phone: '+49 170 0000000' }) });
  assert.equal(response.statusCode, 200);
  const challenge = response.cookies.find((c) => c.name === 'wander_challenge');
  assert.ok(challenge);
  return `wander_challenge=${challenge.value}`;
}
const submit = (app: ReturnType<typeof buildApp>, cookie: string, code = '123456') =>
  app.inject({ method: 'POST', url: '/api/auth/code', headers: { ...FORM, cookie }, payload: form({ code }) });

test('API and hosted pages require a session', async () => {
  const { app } = setup([]);
  const api = await app.inject({ url: '/forecast/example/start' });
  assert.equal(api.statusCode, 401);
  const page = await app.inject({ url: '/', headers: { accept: 'text/html' } });
  assert.equal(page.statusCode, 302);
  assert.equal(page.headers.location, '/api/auth/login');
  assert.equal((await app.inject({ url: '/health' })).statusCode, 200);
});

test('wrong password is rejected and never calls Vonage; repeated failures are rate-limited', async () => {
  const { app, calls } = setup([]);
  for (let i = 0; i < 5; i += 1) {
    const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: FORM, payload: form({ password: 'nope', phone: '491700000000' }) });
    assert.equal(r.statusCode, 401);
  }
  const blocked = await app.inject({ method: 'POST', url: '/api/auth/login', headers: FORM, payload: form({ password: PASSWORD, phone: '491700000000' }) });
  assert.equal(blocked.statusCode, 429);
  assert.equal(calls.length, 0);
});

test('valid code issues an HttpOnly session that opens the API; logout revokes it', async () => {
  const { app, calls } = setup([200]);
  const challenge = await login(app);
  const ok = await submit(app, challenge);
  assert.equal(ok.statusCode, 303);
  const session = ok.cookies.find((c) => c.name === 'wander_session' && c.value);
  assert.ok(session);
  assert.equal(session.httpOnly, true);
  assert.equal(session.sameSite, 'Strict');
  assert.equal(session.maxAge, 1800);
  const cookie = `wander_session=${session.value}`;
  assert.equal((await app.inject({ url: '/api/auth/session', headers: { cookie } })).statusCode, 200);
  assert.notEqual((await app.inject({ url: '/forecast/example/start?source=recorded&date=2026-11-28', headers: { cookie } })).statusCode, 401);
  assert.deepEqual(calls, ['POST https://api.nexmo.com/v2/verify', 'POST https://api.nexmo.com/v2/verify/req-1']);
  const out = await app.inject({ method: 'POST', url: '/api/auth/logout', headers: { cookie } });
  assert.equal(out.statusCode, 303);
  assert.equal((await app.inject({ url: '/api/auth/session', headers: { cookie } })).statusCode, 401);
});

test('session expires after 30 minutes', async () => {
  const { app, advance } = setup([200]);
  const ok = await submit(app, await login(app));
  const cookie = `wander_session=${ok.cookies.find((c) => c.name === 'wander_session')!.value}`;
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
  assert.match(r.body, /Neu anmelden/);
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
  const r = await started.app.inject({ method: 'POST', url: '/api/auth/login', headers: FORM, payload: form({ password: PASSWORD, phone: '491700000000' }) });
  assert.equal(r.statusCode, 429);
  assert.equal(r.cookies.length, 0);
});

test('verification outage keeps access closed', async () => {
  const { app } = setup([], 500);
  const r = await app.inject({ method: 'POST', url: '/api/auth/login', headers: FORM, payload: form({ password: PASSWORD, phone: '491700000000' }) });
  assert.equal(r.statusCode, 503);
  assert.equal((await app.inject({ url: '/forecast/example/start' })).statusCode, 401);
});
