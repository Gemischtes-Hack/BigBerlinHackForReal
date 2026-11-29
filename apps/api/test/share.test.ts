import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import { buildApp } from '../src/app.ts';
import { devVerifier } from '../src/auth/dev.ts';
import { hashPassword } from '../src/auth/password.ts';
import { SESSION_COOKIE, signSession } from '../src/auth/session.ts';
import { MemoryUserStore } from '../src/auth/users.ts';
import { connectEmbeddedPostgres, PostgresUserStore } from '../src/persistence/postgres.ts';
import { MemoryShareStore, PostgresShareStore, type ShareRecord } from '../src/persistence/shares.ts';
import { LocalTourStore, PostgresTourStore } from '../src/persistence/tours.ts';
import { dryRunSms, smsFromEnv, vonageSms, VONAGE_MESSAGES_URL, type SmsSender } from '../src/share/sms.ts';
import { MemoryProfileStore } from '../src/supplies/store.ts';
import { sharedPlan } from '@wander/share';

const secret = 'share-test-secret';
const START = Date.parse('2026-10-10T05:00:00Z');

async function setup(options: { now?: () => number; maxSms?: number } = {}) {
  const users = new MemoryUserStore();
  for (const id of ['alice', 'bob']) users.add({ id, email: `${id}@wander.test`, passwordHash: 'x', phone: '41790000000', createdAt: '2026-10-01' });
  const tours = new LocalTourStore();
  const id = await tours.importRoute('alice', { tour: exampleTour, trip: { days: 3, groupSize: 1, children: false } });
  const sent: { to: string; text: string }[] = [];
  const logged: string[] = [];
  const quiet = dryRunSms((line) => logged.push(line));
  const sms: SmsSender = { mode: 'dry-run', send: async (to, text) => { sent.push({ to, text }); return quiet.send(to, text); } };
  let clock = START;
  const now = options.now ?? (() => clock);
  const app = buildApp({ now }, { tours, sms, shares: new MemoryShareStore(), auth: { users, sessionSecret: secret, verifier: devVerifier(() => {}), now } }, {}, { store: new MemoryProfileStore() });
  const cookie = (user = 'alice') => ({ cookie: `${SESSION_COOKIE}=${signSession(secret, user, now() + 60 * 60_000).token}`, host: 'wander.test' });
  const tour = { ...exampleTour, id };
  return { app, id, tour, sent, logged, cookie, advance: (ms: number) => { clock += ms; } };
}

const contact = { name: 'Anna Muster', phone: '+41 79 123 45 67', senderName: 'Lukas', consent: true };

test('the emergency contact is kept only with consent and shown masked', async () => {
  const { app, cookie } = await setup();
  const refused = await app.inject({ method: 'PUT', url: '/api/profile/contact', headers: cookie(), payload: { ...contact, consent: false } });
  assert.equal(refused.statusCode, 400);
  assert.match(refused.json().message, /Zustimmung/);
  const saved = await app.inject({ method: 'PUT', url: '/api/profile/contact', headers: cookie(), payload: contact });
  assert.equal(saved.statusCode, 200);
  const read = (await app.inject({ url: '/api/profile/contact', headers: cookie() })).json();
  assert.deepEqual(read.contact, { name: 'Anna Muster', senderName: 'Lukas', phone: '+41 ••• 567', consentAt: '2026-10-10T05:00:00Z' });
  assert.equal(read.smsMode, 'dry-run');
  assert.ok(!JSON.stringify(read).includes('791234567'));
  // the questionnaire keeps working beside the contact
  await app.inject({ method: 'PUT', url: '/api/profile', headers: cookie(), payload: { profile: { fitness: 'medium' } } });
  assert.equal((await app.inject({ url: '/api/profile/contact', headers: cookie() })).json().contact.name, 'Anna Muster');
  assert.equal((await app.inject({ method: 'DELETE', url: '/api/profile/contact', headers: cookie() })).statusCode, 204);
  assert.equal((await app.inject({ url: '/api/profile/contact', headers: cookie() })).json().contact, null);
});

test('a shared link opens without an account and shows no account data', async () => {
  const { app, id, tour, cookie, sent } = await setup();
  const created = await app.inject({ method: 'POST', url: `/api/tours/${id}/share`, headers: cookie(), payload: { tour, alarmAfterMin: 60 } });
  assert.equal(created.statusCode, 200);
  const body = created.json();
  assert.match(body.link, /^http:\/\/wander\.test\/api\/share\/[A-Za-z0-9_-]{32}$/);
  assert.equal(body.plan.alarmAt, '2026-10-10T11:40:16Z');
  assert.deepEqual(body.messages, []);
  assert.equal(sent.length, 0);
  const path = new URL(body.link).pathname;
  const page = await app.inject({ url: path, headers: { accept: 'text/html' } });
  assert.equal(page.statusCode, 200);
  assert.match(page.headers['content-type'] as string, /text\/html/);
  for (const text of ['Zermatt → Schwarzsee', 'Unterwegs. Meldung erwartet bis 13:40', 'tel:112', 'tel:1414', 'Geplanter Start', 'Sa 10.10. 08:00']) assert.ok(page.body.includes(text), text);
  for (const secret of ['alice', 'wander.test', '41790000000']) assert.ok(!page.body.includes(secret), secret);
  const json = (await app.inject({ url: `${path}?format=json` })).json();
  assert.deepEqual(Object.keys(json).sort(), ['checkedInAt', 'expiresAt', 'plan']);
  assert.equal((await app.inject({ url: '/api/share/short' })).statusCode, 401, 'only the token pattern is public');
  assert.equal((await app.inject({ url: '/api/share/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' })).statusCode, 410);
  const behindProxy = (await app.inject({ method: 'POST', url: `/api/tours/${id}/share`, headers: { ...cookie(), origin: 'http://localhost:5173' }, payload: { tour } })).json();
  assert.match(behindProxy.link, /^http:\/\/localhost:5173\/api\/share\//, 'the link uses the address the browser used');
});

test('sharing with the contact sends the start text in test mode, check-in sends the follow-up', async () => {
  const { app, id, tour, cookie, sent, logged, advance } = await setup();
  assert.equal((await app.inject({ method: 'POST', url: `/api/tours/${id}/share`, headers: cookie(), payload: { tour, notify: true } })).statusCode, 409);
  await app.inject({ method: 'PUT', url: '/api/profile/contact', headers: cookie(), payload: contact });
  const shared = (await app.inject({ method: 'POST', url: `/api/tours/${id}/share`, headers: cookie(), payload: { tour, notify: true } })).json();
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.to, '41791234567');
  assert.ok(sent[0]!.text.startsWith('Wander-Tourplan von Lukas: Zermatt - Schwarzsee'));
  assert.ok(sent[0]!.text.includes('Ohne Meldung bis 14:40: Notruf 112 oder Rega 1414 anrufen.'));
  assert.ok(sent[0]!.text.endsWith(shared.link));
  assert.deepEqual(shared.messages.map((m: { kind: string; status: string; to: string; segments: number }) => [m.kind, m.status, m.to, m.segments]), [['start', 'dry-run', '+41 ••• 567', 2]]);
  assert.match(logged[0]!, /^\[sms testmodus\] an \+41 ••• 567: Wander-Tourplan/);
  assert.ok(!logged[0]!.includes('791234567'));

  advance(4 * 60 * 60_000);
  const checked = (await app.inject({ method: 'POST', url: `/api/tours/${id}/share/checkin`, headers: cookie() })).json();
  assert.equal(checked.checkedInAt, '2026-10-10T09:00:00Z');
  assert.equal(sent[1]!.text, 'Wander: Lukas ist angekommen (Zermatt - Schwarzsee, 11:00). Die Meldefrist entfällt.');
  const again = (await app.inject({ method: 'POST', url: `/api/tours/${id}/share/checkin`, headers: cookie() })).json();
  assert.equal(again.messages.length, 2, 'a second tap sends nothing');
  const page = await app.inject({ url: new URL(shared.link).pathname });
  assert.ok(page.body.includes('Angekommen um 11:00.'));
  const status = (await app.inject({ url: `/api/tours/${id}/share`, headers: cookie() })).json();
  assert.equal(status.checkedInAt, '2026-10-10T09:00:00Z');
  assert.equal(status.link, undefined, 'the token is not stored, so it is not returned later');
});

test('without check-in the page turns into the alarm after the deadline', async () => {
  const { app, id, tour, cookie, advance } = await setup();
  const { link } = (await app.inject({ method: 'POST', url: `/api/tours/${id}/share`, headers: cookie(), payload: { tour } })).json();
  advance(8 * 60 * 60_000);
  const page = await app.inject({ url: new URL(link).pathname });
  assert.ok(page.body.includes('Keine Meldung bis 14:40.'));
  assert.ok(page.body.includes('role="alert"'));
});

test('ending, replacing and other accounts', async () => {
  const { app, id, tour, cookie } = await setup();
  const first = (await app.inject({ method: 'POST', url: `/api/tours/${id}/share`, headers: cookie(), payload: { tour } })).json();
  const second = (await app.inject({ method: 'POST', url: `/api/tours/${id}/share`, headers: cookie(), payload: { tour } })).json();
  assert.equal((await app.inject({ url: new URL(first.link).pathname })).statusCode, 410, 'a new share ends the old link');
  assert.equal((await app.inject({ url: new URL(second.link).pathname })).statusCode, 200);
  assert.equal((await app.inject({ method: 'POST', url: `/api/tours/${id}/share`, headers: cookie('bob'), payload: { tour } })).statusCode, 404);
  assert.equal((await app.inject({ url: `/api/tours/${id}/share`, headers: cookie('bob') })).statusCode, 204, 'nothing to see for another account');
  assert.equal((await app.inject({ method: 'POST', url: `/api/tours/${id}/share`, headers: cookie(), payload: { tour: { ...tour, id: randomUUID() } } })).statusCode, 422);
  assert.equal((await app.inject({ method: 'DELETE', url: `/api/tours/${id}/share`, headers: cookie() })).statusCode, 204);
  assert.equal((await app.inject({ url: new URL(second.link).pathname })).statusCode, 410);
  assert.equal((await app.inject({ url: `/api/tours/${id}/share`, headers: cookie() })).statusCode, 204);
});

test('messages are limited per hour, test mode included', async () => {
  const { app, id, tour, cookie, sent } = await setup();
  await app.inject({ method: 'PUT', url: '/api/profile/contact', headers: cookie(), payload: contact });
  const statuses: string[] = [];
  for (let index = 0; index < 7; index += 1) {
    statuses.push((await app.inject({ method: 'POST', url: `/api/tours/${id}/share`, headers: cookie(), payload: { tour, notify: true } })).json().messages[0].status);
  }
  assert.deepEqual(statuses, ['dry-run', 'dry-run', 'dry-run', 'dry-run', 'dry-run', 'dry-run', 'failed']);
  assert.equal(sent.length, 6);
});

test('Vonage is called only in live mode, with the Messages API shape', async () => {
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const fetch = async (url: string, init: { headers: Record<string, string>; body: string }) => {
    calls.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return { status: 202, json: async () => ({ message_uuid: 'uuid-1' }) };
  };
  assert.equal(smsFromEnv({ VONAGE_API_KEY: 'k', VONAGE_API_SECRET: 's' }, fetch).mode, 'dry-run');
  assert.equal(smsFromEnv({ SHARE_SMS_MODE: 'live' }, fetch).mode, 'dry-run', 'live needs the credentials');
  const live = smsFromEnv({ SHARE_SMS_MODE: 'live', VONAGE_API_KEY: 'key', VONAGE_API_SECRET: 'secret', VONAGE_SMS_FROM: 'WanderApp' }, fetch);
  assert.equal(live.mode, 'live');
  assert.deepEqual(await live.send('41791234567', 'Hallo'), { status: 'sent', messageId: 'uuid-1' });
  assert.equal(calls[0]!.url, VONAGE_MESSAGES_URL);
  assert.equal(calls[0]!.headers['authorization'], `Basic ${Buffer.from('key:secret').toString('base64')}`);
  assert.deepEqual(calls[0]!.body, { message_type: 'text', channel: 'sms', to: '41791234567', from: 'WanderApp', text: 'Hallo' });
  const refused = vonageSms('k', 's', async () => ({ status: 422, json: async () => ({ title: 'Invalid params' }) }));
  assert.deepEqual(await refused.send('1', 'x'), { status: 'failed', error: 'Vonage 422 Invalid params' });
  const offline = vonageSms('k', 's', async () => { throw new Error('down'); });
  assert.equal((await offline.send('1', 'x')).status, 'failed');
  const quiet = dryRunSms(() => {});
  assert.deepEqual(await quiet.send('41791234567', 'x'), { status: 'dry-run' });
});

test('the tester password gate lets shared links through', async () => {
  const app = buildApp({}, { beta: { passwordHash: hashPassword('tester-password-1'), sessionSecret: secret }, shares: new MemoryShareStore() });
  assert.equal((await app.inject({ url: '/api/share/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' })).statusCode, 410);
  assert.equal((await app.inject({ url: '/api/profile/contact' })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: '/api/share/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' })).statusCode, 401);
});

test('PostgreSQL keeps shares and drops them with the tour', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'wander-share-db-'));
  const db = await connectEmbeddedPostgres(directory);
  try {
    const owner = randomUUID();
    await new PostgresUserStore(db).add({ id: owner, email: `${owner}@wander.test`, passwordHash: 'x', phone: '41790000001', createdAt: '2026-10-01' });
    const tours = new PostgresTourStore(db);
    const tourId = await tours.importRoute(owner, { tour: exampleTour, trip: { days: 3, groupSize: 1, children: false } });
    const store = new PostgresShareStore(db);
    const record = (hash: string, createdAt: string): ShareRecord => ({
      tokenHash: hash, accountId: owner, tourId, plan: sharedPlan(exampleTour), createdAt, expiresAt: '2026-10-12T00:00:00.000Z',
      checkedInAt: null, revokedAt: null, messages: [],
    });
    await store.create(record('a', '2026-10-10T05:00:00.000Z'));
    await store.create(record('b', '2026-10-10T05:01:00.000Z'));
    assert.equal((await store.byToken('a'))!.revokedAt, '2026-10-10T05:01:00.000Z');
    assert.equal((await store.active(owner, tourId, '2026-10-10T06:00:00.000Z'))!.tokenHash, 'b');
    await store.update('b', { checkedInAt: '2026-10-10T09:00:00.000Z' });
    assert.equal((await store.byToken('b'))!.checkedInAt, '2026-10-10T09:00:00.000Z');
    assert.equal(await store.active(owner, tourId, '2026-10-13T00:00:00.000Z'), undefined, 'expired');
    await tours.remove(owner, tourId);
    assert.equal(await store.byToken('b'), undefined);
  } finally {
    await db.end();
    await rm(directory, { recursive: true, force: true });
  }
});
