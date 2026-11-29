import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { DEV_CODE, TEST_USER, devVerifier, seedTestUser } from '../src/auth/dev.ts';
import { hashPassword } from '../src/auth/password.ts';
import { MemoryUserStore } from '../src/auth/users.ts';

const path = '/api/beta/access';
const password = 'synthetic-beta-passphrase';
const secret = 'synthetic-session-secret';
const form = { 'content-type': 'application/x-www-form-urlencoded' };

function cookieValue(headers: string | string[] | undefined, name: string) {
  const all = typeof headers === 'string' ? [headers] : headers ?? [];
  return all.find((value) => value.startsWith(`${name}=`))?.split(';')[0];
}

test('beta admission protects signup, assets and API and expires or rotates independently of the account', async (t) => {
  const users = new MemoryUserStore();
  await seedTestUser(users);
  const verifier = devVerifier(() => {});
  let now = Date.parse('2026-11-29T00:00:00Z');
  const auth = { users, sessionSecret: secret, verifier, skipCodeForUserId: users.byEmail(TEST_USER.email)!.id, now: () => now };
  const beta = { passwordHash: hashPassword(password), sessionSecret: secret, now: () => now };
  const app = buildApp({}, { beta, auth });
  t.after(() => app.close());

  assert.equal((await app.inject('/health')).statusCode, 200);
  const landing = await app.inject({ url: '/', headers: { accept: 'text/html' } });
  assert.equal(landing.statusCode, 302);
  assert.equal(landing.headers.location, `${path}?next=%2F`);
  const loginPage = await app.inject({ url: '/api/auth/login', headers: { accept: 'text/html' } });
  assert.equal(loginPage.statusCode, 302);
  assert.match(loginPage.headers.location ?? '', /^\/api\/beta\/access\?/);
  for (const url of ['/api/auth/session', '/api/tours', '/assets/index.js', '/sw.js']) {
    assert.equal((await app.inject(url)).statusCode, 401, url);
  }
  const register = {
    url: '/api/auth/register', method: 'POST' as const,
    payload: { email: 'synthetic@example.test', password: 'synthetic-password', phone: '+49 170 1234567' },
  };
  const denied = await app.inject(register);
  assert.equal(denied.statusCode, 401);
  assert.equal(denied.headers['set-cookie'], undefined);
  const accessPage = await app.inject(path);
  assert.equal(accessPage.statusCode, 200);
  assert.equal(accessPage.headers['cache-control'], 'no-store');

  const wrong = await app.inject({ url: path, method: 'POST', headers: form, payload: 'password=wrong' });
  assert.equal(wrong.statusCode, 401);
  assert.equal(wrong.headers['set-cookie'], undefined);
  const admission = await app.inject({ url: path, method: 'POST', headers: form, payload: new URLSearchParams({ password, next: '/.//example.invalid/' }).toString() });
  assert.equal(admission.headers.location, '/');
  assert.match(String(admission.headers['set-cookie']), /HttpOnly; SameSite=Strict; Max-Age=43200; Secure/);
  const gateCookie = cookieValue(admission.headers['set-cookie'], '__Host-wander_beta')!;
  const userLogin = await app.inject({
    url: '/api/auth/login', method: 'POST', headers: { cookie: gateCookie },
    payload: { email: TEST_USER.email, password: TEST_USER.password },
  });
  assert.equal(userLogin.statusCode, 303);
  const accountCookie = cookieValue(userLogin.headers['set-cookie'], 'wander_session')!;
  assert.ok(accountCookie);
  assert.equal((await app.inject({ url: '/api/auth/session', headers: { cookie: accountCookie } })).statusCode, 401);
  const session = await app.inject({ url: '/api/auth/session', headers: { cookie: `malformed=%xx; ${gateCookie}; ${accountCookie}` } });
  assert.equal(session.json().user.email, TEST_USER.email);

  const signup = await app.inject({ ...register, headers: { cookie: gateCookie } });
  assert.equal(signup.statusCode, 200);
  const challengeCookie = cookieValue(signup.headers['set-cookie'], 'wander_challenge')!;
  assert.ok(challengeCookie);
  const completed = await app.inject({
    method: 'POST', url: '/api/auth/code', payload: { code: DEV_CODE }, headers: { cookie: `${gateCookie}; ${challengeCookie}` },
  });
  assert.equal(completed.statusCode, 303);
  assert.ok(users.byEmail(register.payload.email));

  const rotated = buildApp({}, { beta: { ...beta, passwordHash: hashPassword('rotated-synthetic-password') }, auth });
  t.after(() => rotated.close());
  assert.equal((await rotated.inject({ url: '/api/auth/session', headers: { cookie: `${gateCookie}; ${accountCookie}` } })).statusCode, 401);
  now += 12 * 60 * 60_000;
  assert.equal((await app.inject({ url: '/api/auth/login', headers: { cookie: gateCookie } })).statusCode, 401);
});

test('beta rejects malformed configuration and limits password attempts', async (t) => {
  assert.throws(() => buildApp({}, { beta: { passwordHash: 'invalid', sessionSecret: secret } }), /BETA_PASSWORD_HASH/);
  const app = buildApp({}, { beta: { passwordHash: hashPassword(password), sessionSecret: secret } });
  t.after(() => app.close());
  for (let i = 0; i < 10; i++) {
    assert.equal((await app.inject({ url: path, method: 'POST', payload: { password: 'wrong' } })).statusCode, 401);
  }
  const blocked = await app.inject({ url: path, method: 'POST', payload: { password } });
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers['retry-after']) > 0);
});
