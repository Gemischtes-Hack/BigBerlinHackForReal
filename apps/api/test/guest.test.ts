import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { MemoryHandoffStore, TRY_TARGET } from '../src/auth/guest.ts';
import { hashPassword } from '../src/auth/password.ts';
import { MemoryUserStore } from '../src/auth/users.ts';
import { devVerifier } from '../src/auth/dev.ts';

type App = ReturnType<typeof buildApp>;
type Injected = Awaited<ReturnType<App['inject']>>;

function setup(limits = {}, maxPerIp = 3) {
  let clock = Date.parse('2026-11-29T10:00:00Z');
  const users = new MemoryUserStore();
  users.add({ id: 'user-anna', email: 'anna@example.org', passwordHash: hashPassword('richtig-langes-passwort'), phone: '491700000001', createdAt: '2026-11-01T00:00:00Z' });
  const app = buildApp({}, {
    auth: {
      users,
      sessionSecret: 'secret',
      verifier: devVerifier(() => {}),
      now: () => clock,
      guest: { handoffs: new MemoryHandoffStore(), maxPerIp, limits },
    },
  });
  return { app, users, advance: (ms: number) => (clock += ms) };
}

const sessionOf = (response: Injected) => {
  const found = response.cookies.find((c) => c.name === 'wander_session' && c.value);
  assert.ok(found, `no session cookie (status ${response.statusCode})`);
  return `wander_session=${found.value}`;
};
const session = (app: App, cookie?: string, ip = '203.0.113.7') =>
  app.inject({ method: 'GET', url: '/api/auth/session', remoteAddress: ip, ...(cookie ? { headers: { cookie } } : {}) });

test('a visitor without a session becomes a guest with its own account', async () => {
  const { app, users } = setup();
  const first = await session(app);
  assert.equal(first.statusCode, 200);
  const body = first.json();
  assert.equal(body.authenticated, true);
  assert.equal(body.user.guest, true);
  assert.match(body.user.email, /^guest-.+@guest\.invalid$/);
  const user = users.byId(body.user.id);
  assert.equal(user?.guest, true);
  assert.equal(user?.passwordHash, '');

  // the cookie keeps the same guest; a second visitor gets another one
  const again = await session(app, sessionOf(first));
  assert.equal(again.json().user.id, body.user.id);
  const other = await session(app);
  assert.notEqual(other.json().user.id, body.user.id);
});

test('pages open without a session in guest mode, and /try lands on the Kesch-Trek', async () => {
  const { app } = setup();
  const page = await app.inject({ method: 'GET', url: '/try', headers: { accept: 'text/html' } });
  assert.equal(page.statusCode, 302);
  assert.equal(page.headers.location, TRY_TARGET);
  const api = await app.inject({ method: 'GET', url: '/api/tours' });
  assert.equal(api.statusCode, 401, 'API routes other than the session still need one');
});

test('guests a network can create per hour are capped', async () => {
  const { app, advance } = setup();
  for (let i = 0; i < 3; i += 1) assert.equal((await session(app, undefined, '198.51.100.1')).statusCode, 200);
  const capped = await session(app, undefined, '198.51.100.1');
  assert.equal(capped.statusCode, 429);
  assert.equal(capped.json().message, "Too many new visitors from this network right now. Please try again in a few minutes.");
  assert.equal(capped.json().error, "guest-limit");
  assert.equal((await session(app, undefined, '198.51.100.2')).statusCode, 200, 'another network is not affected');
  advance(61 * 60_000);
  assert.equal((await session(app, undefined, '198.51.100.1')).statusCode, 200);
});

test('a handoff link moves the same guest to another device once, for ten minutes', async () => {
  const { app, advance } = setup();
  const desktop = sessionOf(await session(app));
  const guestId = (await session(app, desktop)).json().user.id;

  assert.equal((await app.inject({ method: 'POST', url: '/api/auth/handoff' })).statusCode, 401);
  const issued = await app.inject({ method: 'POST', url: '/api/auth/handoff', headers: { cookie: desktop } });
  assert.equal(issued.statusCode, 200);
  const { url } = issued.json() as { url: string };
  const path = new URL(url).pathname;

  const phone = await app.inject({ method: 'GET', url: path });
  assert.equal(phone.statusCode, 303);
  assert.equal(phone.headers.location, '/#/');
  assert.equal((await session(app, sessionOf(phone))).json().user.id, guestId);

  assert.equal((await app.inject({ method: 'GET', url: path })).statusCode, 410, 'single use');

  const late = (await app.inject({ method: 'POST', url: '/api/auth/handoff', headers: { cookie: desktop } })).json() as { url: string };
  advance(11 * 60_000);
  assert.equal((await app.inject({ method: 'GET', url: new URL(late.url).pathname })).statusCode, 410, 'expired');
  assert.equal((await app.inject({ method: 'GET', url: '/api/auth/handoff/not-a-real-token-at-all' })).statusCode, 410);
});

test('paid calls are capped per guest with a readable message', async () => {
  const { app } = setup({ planningPerGuestHour: 2, gearPerGuestHour: 1 });
  const guest = sessionOf(await session(app));
  const plan = () => app.inject({ method: 'POST', url: '/api/planning/plan', headers: { cookie: guest, 'content-type': 'application/json' }, payload: { sentence: '' } });
  assert.notEqual((await plan()).statusCode, 429);
  assert.notEqual((await plan()).statusCode, 429);
  const capped = await plan();
  assert.equal(capped.statusCode, 429);
  assert.match(capped.json().message, /This free demo allows 2 route plans per hour\. Please try again in \d+ (min|h)\./);
  assert.ok(Number(capped.headers['retry-after']) > 0);

  const other = sessionOf(await session(app));
  const gear = (cookie: string) => app.inject({ method: 'POST', url: '/api/supplies/gear', headers: { cookie, 'content-type': 'application/json' }, payload: {} });
  assert.notEqual((await gear(other)).statusCode, 429);
  assert.equal((await gear(other)).statusCode, 429);
});

test('route plans from one network are capped across guests', async () => {
  const { app } = setup({ planningPerGuestHour: 1, planningPerIpHour: 3 }, 10);
  const plan = (cookie: string) => app.inject({ method: 'POST', url: '/api/planning/plan', remoteAddress: '192.0.2.9', headers: { cookie, 'content-type': 'application/json' }, payload: { sentence: '' } });
  const statuses = [];
  for (let i = 0; i < 4; i += 1) statuses.push((await plan(sessionOf(await session(app, undefined, '192.0.2.9')))).statusCode);
  assert.deepEqual(statuses.map((s) => s === 429), [false, false, false, true], 'the fourth plan from the same network is capped');
});

test('PostgreSQL: handoff tokens are single-use and old guests are removed with their data', async () => {
  const { mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { connectEmbeddedPostgres, PostgresHandoffStore, PostgresUserStore } = await import('../src/persistence/postgres.ts');
  const { hashToken, newGuest } = await import('../src/auth/guest.ts');
  const directory = mkdtempSync(join(tmpdir(), 'wander-guest-'));
  const db = await connectEmbeddedPostgres(directory);
  try {
    const users = new PostgresUserStore(db);
    const handoffs = new PostgresHandoffStore(db);
    const old = newGuest(Date.parse('2026-11-26T10:00:00Z'));
    const fresh = newGuest(Date.parse('2026-11-29T09:00:00Z'));
    await users.add(old);
    await users.add(fresh);
    await users.add({ id: 'member', email: 'member@example.org', passwordHash: 'fixture', phone: '490000000003', createdAt: '2026-01-01T00:00:00Z' });

    const now = Date.parse('2026-11-29T10:00:00Z');
    await handoffs.issue(hashToken('token-for-the-fresh-guest'), fresh.id, now + 600_000);
    assert.equal(await handoffs.redeem(hashToken('token-for-the-fresh-guest'), now), fresh.id);
    assert.equal(await handoffs.redeem(hashToken('token-for-the-fresh-guest'), now), undefined);
    await handoffs.issue(hashToken('expired-token-for-the-guest'), fresh.id, now - 1);
    assert.equal(await handoffs.redeem(hashToken('expired-token-for-the-guest'), now), undefined);

    assert.equal(await users.removeGuestsBefore(new Date(now - 48 * 3_600_000).toISOString()), 1);
    assert.equal(await users.byId(old.id), undefined);
    assert.ok(await users.byId(fresh.id));
    assert.ok(await users.byId('member'), 'accounts that are not guests stay');
  } finally {
    await db.end();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('a guest can still open the sign-in page', async () => {
  const { app } = setup();
  const guest = sessionOf(await session(app));
  const page = await app.inject({ method: 'GET', url: '/api/auth/login', headers: { cookie: guest } });
  assert.equal(page.statusCode, 200);
});

test('a valid cookie never makes a second guest, and daily totals cap paid calls for everyone', async () => {
  const { app, users } = setup({ gearPerDay: 2, gearPerGuestHour: 10 }, 400);
  const first = await session(app);
  const cookie = sessionOf(first);
  for (let i = 0; i < 5; i += 1) assert.equal((await session(app, cookie)).json().user.id, first.json().user.id);
  assert.equal(first.cookies.filter((c) => c.name === 'wander_session').length, 1);
  assert.equal([...(users as unknown as { users: Map<string, unknown> }).users.values()].length, 2, 'only the seeded account and one guest');

  const gear = (c: string) => app.inject({ method: 'POST', url: '/api/supplies/gear', headers: { cookie: c, 'content-type': 'application/json' }, payload: {} });
  const second = sessionOf(await session(app));
  assert.notEqual((await gear(cookie)).statusCode, 429);
  assert.notEqual((await gear(second)).statusCode, 429);
  const capped = await gear(cookie);
  assert.equal(capped.statusCode, 429);
  assert.match(capped.json().message, /gear checks for today on this demo/);
});

test('/app opens the sign-in page and never makes a guest; registration reaches the code step', async () => {
  const { app, users } = setup();
  const before = [...(users as unknown as { users: Map<string, unknown> }).users.values()].length;
  const entry = await app.inject({ method: 'GET', url: '/app', headers: { accept: 'text/html' } });
  assert.equal(entry.statusCode, 302);
  assert.equal(entry.headers.location, '/api/auth/login');
  const page = await app.inject({ method: 'GET', url: '/api/auth/login', headers: { accept: 'text/html' } });
  assert.equal(page.statusCode, 200);
  assert.match(page.body, /action="\/api\/auth\/login"/);
  assert.equal(page.cookies.filter((c) => c.name === 'wander_session').length, 0, 'no guest session on the sign-in page');
  const register = await app.inject({
    method: 'POST', url: '/api/auth/register', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    payload: new URLSearchParams({ email: 'new@example.org', password: 'ein-langes-passwort', phone: '+49 170 1234567' }).toString(),
  });
  assert.equal(register.statusCode, 200, 'the code page (devVerifier: no SMS)');
  assert.ok(register.cookies.some((c) => c.name === 'wander_challenge' && c.value));
  assert.equal([...(users as unknown as { users: Map<string, unknown> }).users.values()].length, before, 'no account and no guest before the code');
});

test('the daily planning budget ends with a plain message, guests plan freely before it', async () => {
  const { app } = setup({ planningPerDay: 4 }, 400);
  const statuses = [];
  let last;
  for (let i = 0; i < 5; i += 1) {
    const guest = sessionOf(await session(app));
    last = await app.inject({ method: 'POST', url: '/api/planning/plan', headers: { cookie: guest, 'content-type': 'application/json' }, payload: { sentence: '' } });
    statuses.push(last.statusCode === 429);
  }
  assert.deepEqual(statuses, [false, false, false, false, true]);
  assert.equal(last?.json().message, "The demo's planning budget for today is used up. Saved tours, the map and the companion keep working.");
});
