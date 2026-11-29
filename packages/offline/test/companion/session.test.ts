import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import { createCompanion, staticTourSource, type Engine } from '../../src/companion/index.ts';

const source = staticTourSource({ document: exampleTour, savedAt: '2026-10-09T20:00:00Z' });
const situation = { now: '2026-10-10T07:00:00Z', location: null };

test('a question is understood by the rules and answered from the stored tour', async () => {
  const companion = createCompanion({ source, engine: () => null });
  const exchange = await companion.ask('Wie weit noch?', situation);
  assert.equal(exchange.understood.source, 'regeln');
  assert.equal(exchange.answer.lang, 'de');
  assert.match(exchange.answer.lines[0] ?? '', /Noch 4,3 km bis Schwarzsee/);
  assert.match(exchange.answer.gaps.join('\n'), /Stand beim Speichern|Kein GPS-Standort/);
});

test('the answer follows the language of the question unless forced', async () => {
  const companion = createCompanion({ source, engine: () => null });
  assert.equal((await companion.ask('How far is it still?', situation)).answer.lang, 'en');
  const german = createCompanion({ source, engine: () => null, lang: 'de' });
  assert.equal((await german.ask('How far is it still?', situation)).answer.lang, 'de');
});

test('a loaded model is used, and an emergency still wins', async () => {
  const engine: Engine = { ready: () => true, generate: async () => ({ text: '{"befehl":"stellen"}' }) };
  const companion = createCompanion({ source, engine: () => engine });
  assert.equal((await companion.ask('Kommt noch was Heikles?', situation)).understood.source, 'modell');
  const help = await companion.ask('Er ist abgestürzt', { ...situation, locationStatus: 'denied' });
  assert.equal(help.answer.command, 'notfall');
  assert.equal(help.answer.emergency?.position, null);
});

test('an unreadable stored tour is explained, and the emergency view needs nothing', async () => {
  const broken = staticTourSource({
    document: { schema: 'wander.tour', schemaVersion: '9.0.0' },
    savedAt: situation.now,
  });
  const companion = createCompanion({ source: broken, engine: () => null });
  const exchange = await companion.ask('Wie weit noch?', situation);
  assert.equal(exchange.answer.title, 'Keine Tour gespeichert');
  assert.match(exchange.answer.gaps[0] ?? '', /Schema-Version 9\.0\.0/);
  assert.equal(companion.emergency({ ...situation, locationStatus: 'denied' }).numbers[0]?.href, 'tel:112');
});

test('an unsure model reading gets "please rephrase" instead of an answer to another question', async () => {
  const unsure: Engine = { ready: () => true, generate: async () => ({ text: '{"befehl":"umkehr"}', worstRank: 50 }) };
  const companion = createCompanion({ source, engine: () => unsure });
  const exchange = await companion.ask('How far is it still?', situation);
  assert.equal(exchange.answer.title, 'Please rephrase');
  assert.match(exchange.answer.lines[0] ?? '', /ask again in other words/);
});
