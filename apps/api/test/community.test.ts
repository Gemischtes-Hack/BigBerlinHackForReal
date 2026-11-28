import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildApp } from '../src/app.ts';
import { JsonFileStore } from '../src/community/store.ts';

const anna = { 'x-wander-user': 'anna', 'x-wander-teams': 'alpine-club' };
const ben = { 'x-wander-user': 'ben', 'x-wander-teams': 'alpine-club' };
const cleo = { 'x-wander-user': 'cleo' };

function setup() {
  const path = join(mkdtempSync(join(tmpdir(), 'community-')), 'routes.json');
  const app = buildApp({}, {}, { store: new JsonFileStore(path), now: () => Date.parse('2026-11-28T10:00:00Z') });
  return { app, path };
}

async function share(app: ReturnType<typeof buildApp>, headers: Record<string, string>, body: object) {
  const res = await app.inject({ method: 'POST', url: '/community/routes', headers, payload: body });
  assert.equal(res.statusCode, 201, res.body);
  return res.json() as { id: string };
}

const ids = async (app: ReturnType<typeof buildApp>, headers: Record<string, string> = {}) =>
  ((await app.inject({ url: '/community/routes', headers })).json().routes as { id: string }[]).map((r) => r.id);

test('sharing needs a user', async () => {
  const { app } = setup();
  const res = await app.inject({ method: 'POST', url: '/community/routes', payload: { visibility: 'public' } });
  assert.equal(res.statusCode, 401);
});

test('discovery and direct reads follow private, team and public visibility', async () => {
  const { app } = setup();
  const priv = await share(app, anna, { visibility: 'private' });
  const team = await share(app, anna, { visibility: 'team', teamId: 'alpine-club' });
  const pub = await share(app, anna, { visibility: 'public', title: 'Zum Schwarzsee' });

  assert.deepEqual(new Set(await ids(app, anna)), new Set([priv.id, team.id, pub.id]));
  assert.deepEqual(new Set(await ids(app, ben)), new Set([team.id, pub.id]));
  assert.deepEqual(await ids(app, cleo), [pub.id]);
  assert.deepEqual(await ids(app), [pub.id]);

  assert.equal((await app.inject({ url: `/community/routes/${priv.id}`, headers: ben })).statusCode, 404);
  assert.equal((await app.inject({ url: `/community/routes/${team.id}`, headers: cleo })).statusCode, 404);
  const read = await app.inject({ url: `/community/routes/${pub.id}` });
  assert.equal(read.statusCode, 200);
  assert.equal(read.json().figures.difficulty, null);
  assert.equal(read.json().timeZone, 'Europe/Zurich');
});

test('a team share requires membership of that team', async () => {
  const { app } = setup();
  const res = await app.inject({ method: 'POST', url: '/community/routes', headers: cleo, payload: { visibility: 'team', teamId: 'alpine-club' } });
  assert.equal(res.statusCode, 400);
});

test('only the author withdraws; withdrawn routes leave discovery and the file', async () => {
  const { app, path } = setup();
  const pub = await share(app, anna, { visibility: 'public' });
  assert.equal((await app.inject({ method: 'DELETE', url: `/community/routes/${pub.id}` })).statusCode, 401);
  assert.equal((await app.inject({ method: 'DELETE', url: `/community/routes/${pub.id}`, headers: ben })).statusCode, 403);
  assert.equal((await app.inject({ method: 'DELETE', url: `/community/routes/${pub.id}`, headers: anna })).statusCode, 204);
  assert.deepEqual(await ids(app, ben), []);
  assert.equal((await app.inject({ url: `/community/routes/${pub.id}`, headers: anna })).statusCode, 404);
  assert.deepEqual(new JsonFileStore(path).all(), []);
});

test('shared routes survive a restart', async () => {
  const { app, path } = setup();
  const pub = await share(app, anna, { visibility: 'public' });
  const restarted = buildApp({}, {}, { store: new JsonFileStore(path) });
  assert.deepEqual(await ids(restarted), [pub.id]);
});

test('three distinct reports hide a route from others but not from its author', async () => {
  const { app } = setup();
  const pub = await share(app, anna, { visibility: 'public' });
  const report = (headers: Record<string, string>) =>
    app.inject({ method: 'POST', url: `/community/routes/${pub.id}/reports`, headers, payload: { reason: 'Falsche Angaben' } });
  assert.equal((await report(anna)).statusCode, 409);
  assert.equal((await report(ben)).json().outcome, 'recorded');
  assert.equal((await report(ben)).json().outcome, 'duplicate');
  await report(cleo);
  await report({ 'x-wander-user': 'dana' });
  assert.deepEqual(await ids(app, ben), []);
  const own = await app.inject({ url: `/community/routes/${pub.id}`, headers: anna });
  assert.equal(own.json().moderation, 'hidden');
  assert.equal(own.json().reportCount, 3);
  assert.equal(own.json().reports, undefined);
});

test('the minimal list shows public routes as HTML with escaped titles', async () => {
  const { app } = setup();
  await share(app, anna, { visibility: 'public', title: '<b>Gipfel</b>' });
  await share(app, anna, { visibility: 'private', title: 'Geheim' });
  const res = await app.inject({ url: '/community' });
  assert.equal(res.statusCode, 200);
  assert.match(res.body, /&#60;b&#62;Gipfel/);
  assert.doesNotMatch(res.body, /Geheim/);
});
