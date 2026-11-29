import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import { buildApp } from '../src/app.ts';
import { backMessage, lateMessage, parseAlertInput, runDueAlerts, KEEP_NUMBER_MS } from '../src/alerts/routes.ts';
import { MemoryAlertStore, PostgresAlertStore, type ReturnAlert } from '../src/alerts/store.ts';
import { devVerifier } from '../src/auth/dev.ts';
import { SESSION_COOKIE, signSession } from '../src/auth/session.ts';
import { MemoryUserStore } from '../src/auth/users.ts';
import { connectEmbeddedPostgres } from '../src/persistence/postgres.ts';
import { LocalTourStore } from '../src/persistence/tours.ts';
import { dryRunSms, type SmsSender } from '../src/share/sms.ts';
import { MemoryProfileStore } from '../src/supplies/store.ts';

const secret = 'alert-test-secret';
const START = Date.parse('2026-10-10T05:00:00Z');

async function setup() {
  const users = new MemoryUserStore();
  for (const id of ['alice', 'bob']) users.add({ id, email: `${id}@wander.test`, passwordHash: 'x', phone: '41790000000', createdAt: '2026-10-01' });
  const tours = new LocalTourStore();
  const id = await tours.importRoute('alice', { tour: exampleTour, trip: { days: 3, groupSize: 1, children: false } });
  const sent: { to: string; text: string }[] = [];
  const quiet = dryRunSms(() => {});
  const sms: SmsSender = { mode: 'dry-run', send: async (to, text) => { sent.push({ to, text }); return quiet.send(to, text); } };
  let clock = START;
  const now = () => clock;
  const store = new MemoryAlertStore();
  const app = buildApp({ now }, { tours, sms, alerts: store, alertIntervalMs: 0, auth: { users, sessionSecret: secret, verifier: devVerifier(() => {}), now } }, {}, { store: new MemoryProfileStore() });
  const cookie = (user = 'alice') => ({ cookie: `${SESSION_COOKIE}=${signSession(secret, user, now() + 24 * 60 * 60_000).token}` });
  const tick = () => runDueAlerts({ store, sms, now, log: () => {} });
  return { app, id, store, sent, cookie, tick, advance: (ms: number) => { clock += ms; } };
}

const at = (ms: number) => new Date(START + ms).toISOString();

test('the input needs an international number and a time 1 min to 48 h ahead', () => {
  assert.equal(parseAlertInput({ phone: '079 123 45 67', dueAt: at(3600_000) }, START).ok, false);
  assert.equal(parseAlertInput({ phone: '+41 79 123 45 67', dueAt: at(30_000) }, START).ok, false);
  assert.equal(parseAlertInput({ phone: '+41 79 123 45 67', dueAt: at(49 * 3600_000) }, START).ok, false);
  const ok = parseAlertInput({ phone: '0041 79 123 45 67', dueAt: at(3600_000), timeZone: 'Not/AZone' }, START);
  assert.ok(ok.ok);
  assert.equal(ok.phone, '41791234567');
  assert.equal(ok.timeZone, 'Europe/Zurich');
  assert.equal(ok.senderName, 'A Wander hiker');
});

test('the text names the tour and the local time and never says safe', () => {
  const text = lateMessage({ senderName: 'Lukas', tourTitle: 'Kesch-Trek', dueAt: '2026-10-10T16:00:00Z', timeZone: 'Europe/Zurich', name: 'Anna' });
  assert.match(text, /Hi Anna, Lukas planned to be back from "Kesch-Trek" by 18:00/);
  assert.match(text, /112/);
  assert.doesNotMatch(text + backMessage({ senderName: 'Lukas', tourTitle: 'Kesch-Trek' }), /safe/i);
});

test('an alert fires once when due, in test mode, and the number is deleted later', async () => {
  const { app, id, store, sent, cookie, tick, advance } = await setup();
  const created = await app.inject({ method: 'POST', url: `/api/tours/${id}/alert`, headers: cookie(), payload: { phone: '+41 79 123 45 67', dueAt: at(2 * 3600_000), name: 'Anna', senderName: 'Lukas' } });
  assert.equal(created.statusCode, 200);
  const body = created.json();
  assert.equal(body.alert.status, 'scheduled');
  assert.equal(body.smsMode, 'dry-run');
  assert.equal(body.alert.contact, '+41 ••• 567');
  assert.ok(!created.body.includes('791234567'), 'the number never goes back to the browser');
  assert.equal((await tick()).length, 0, 'not due yet');
  advance(2 * 3600_000);
  assert.equal((await tick()).length, 1);
  assert.equal((await tick()).length, 0, 'fires only once');
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.to, '41791234567');
  const read = (await app.inject({ url: `/api/tours/${id}/alert`, headers: cookie() })).json();
  assert.equal(read.alert.status, 'dry-run');
  assert.ok(read.alert.firedAt);
  advance(KEEP_NUMBER_MS + 60_000);
  await tick();
  assert.equal((await store.latest('alice', id))!.phone, null);
});

test("I'm back cancels a waiting alert, deletes the number and nothing is sent", async () => {
  const { app, id, store, sent, cookie, tick, advance } = await setup();
  await app.inject({ method: 'POST', url: `/api/tours/${id}/alert`, headers: cookie(), payload: { phone: '+41 79 123 45 67', dueAt: at(3600_000) } });
  const back = await app.inject({ method: 'POST', url: `/api/tours/${id}/alert/cancel`, headers: cookie() });
  assert.equal(back.json().alert.status, 'cancelled');
  assert.equal((await store.latest('alice', id))!.phone, null);
  advance(2 * 3600_000);
  await tick();
  assert.equal(sent.length, 0);
  assert.equal((await app.inject({ url: `/api/tours/${id}/alert`, headers: cookie() })).statusCode, 204);
});

test("I'm back after the alert fired sends the all-clear once", async () => {
  const { app, id, sent, cookie, tick, advance } = await setup();
  await app.inject({ method: 'POST', url: `/api/tours/${id}/alert`, headers: cookie(), payload: { phone: '+41 79 123 45 67', dueAt: at(3600_000), senderName: 'Lukas' } });
  advance(3600_000);
  await tick();
  await app.inject({ method: 'POST', url: `/api/tours/${id}/alert/cancel`, headers: cookie() });
  await app.inject({ method: 'POST', url: `/api/tours/${id}/alert/cancel`, headers: cookie() });
  assert.equal(sent.length, 2);
  assert.match(sent[1]!.text, /checked in as back/);
});

test('alerts are per account, owned tours only, and rate limited', async () => {
  const { app, id, cookie } = await setup();
  assert.equal((await app.inject({ method: 'POST', url: `/api/tours/${id}/alert`, payload: {} })).statusCode, 401);
  assert.equal((await app.inject({ method: 'POST', url: `/api/tours/${id}/alert`, headers: cookie('bob'), payload: { phone: '+41 79 123 45 67', dueAt: at(3600_000) } })).statusCode, 404);
  assert.equal((await app.inject({ url: `/api/tours/${id}/alert`, headers: cookie('bob') })).statusCode, 204);
  assert.equal((await app.inject({ method: 'POST', url: `/api/tours/${id}/alert`, headers: cookie(), payload: { phone: 'x', dueAt: at(3600_000) } })).statusCode, 400);
  const codes: number[] = [];
  for (let i = 0; i < 7; i++) codes.push((await app.inject({ method: 'POST', url: `/api/tours/${id}/alert`, headers: cookie(), payload: { phone: '+41 79 123 45 67', dueAt: at(3600_000) } })).statusCode);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 200, 429]);
});

test('the Postgres store claims a due alert for one caller only', async () => {
  const database = await connectEmbeddedPostgres('memory://');
  try {
    const store = new PostgresAlertStore(database);
    const alert: ReturnAlert = {
      id: 'a1', accountId: 'alice', tourId: 't1', tourTitle: 'T', dueAt: at(0), timeZone: 'Europe/Zurich', phone: '41791234567',
      contact: '+41 ••• 567', name: null, senderName: 'L', status: 'scheduled', createdAt: at(-60_000), firedAt: null, cancelledAt: null,
    };
    await store.create(alert);
    const [first, second] = await Promise.all([store.claimDue(at(1000)), store.claimDue(at(1000))]);
    assert.equal(first.length + second.length, 1);
    await store.update('a1', { status: 'dry-run', firedAt: at(1000) });
    assert.equal(await store.purgeNumbers(at(2000)), 1);
    const read = await store.latest('alice', 't1');
    assert.equal(read!.status, 'dry-run');
    assert.equal(read!.phone, null);
    await store.create({ ...alert, id: 'a0', status: 'scheduled' });
    assert.equal((await store.latest('alice', 't1'))!.id, 'a0', 'the newest row wins on equal times');
  } finally {
    await database.end();
  }
});
