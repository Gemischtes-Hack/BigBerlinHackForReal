import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import { createCompanion, namedPlace, staticTourSource, withNamedPlace, type Engine, type TourExtras } from '../../src/companion/index.ts';

const place = (id: string, kind: string, label: string, distanceM: number) => ({
  id,
  kind,
  label,
  stageId: 'stage-2',
  distanceM,
  offRouteM: 10,
  // apart, so they are not taken for one place stored twice
  position: [7.72 + distanceM / 100_000, 46.0] as [number, number],
  availability: 'unknown' as const,
  detail: null,
  evidenceId: 'ev-route',
});
const places = [
  place('pass-a', 'pass', 'Fuorcla Pischa', 600),
  place('pass-b', 'pass', 'Albulapass', 900),
  place('hut-a', 'hut', "Chamanna d'Es-cha", 1000),
];
const extras = { places, exits: [] } as unknown as TourExtras;

test('a pass or hut is recognised by its distinctive name, not by generic words', () => {
  assert.equal(namedPlace('When do we reach Fuorcla Pischa?', extras)?.label, 'Fuorcla Pischa');
  assert.equal(namedPlace('when are we at the albula pass', extras)?.label, 'Albulapass');
  assert.equal(namedPlace('How far to the Es-cha hut?', extras)?.label, "Chamanna d'Es-cha");
  assert.equal(namedPlace('When are we at the fuorcla?', extras), null);
});

test('arrivals go to the named place; a winter room question to the next hut; other commands stay', () => {
  assert.deepEqual(withNamedPlace({ befehl: 'ankunft', ziel: 'huette' }, 'When do we reach Fuorcla Pischa?', extras), {
    command: { befehl: 'ankunft', ziel: 'hoechster_punkt' },
    target: 'Fuorcla Pischa',
  });
  assert.deepEqual(withNamedPlace({ befehl: 'unklar', grund: 'ausserhalb' }, 'Is the winter room open?', extras), {
    command: { befehl: 'ankunft', ziel: 'huette' },
    target: null,
  });
  const steep = { befehl: 'stellen' } as const;
  assert.equal(withNamedPlace(steep, 'Anything steep before Fuorcla Pischa?', extras).command, steep);
});

test('the companion answers the arrival at the named pass, and an emergency stays an emergency', async () => {
  const source = staticTourSource({ document: { ...exampleTour, places }, savedAt: '2026-10-09T20:00:00Z' });
  const saysHut: Engine = { ready: () => true, generate: async () => ({ text: '{"befehl":"ankunft","ziel":"huette"}' }) };
  const companion = createCompanion({ source, engine: () => saysHut });
  const situation = { now: '2026-10-10T07:00:00Z', location: null };
  const exchange = await companion.ask('When are we at the Albula pass?', situation);
  assert.match(exchange.answer.lines[0] ?? '', /^Albulapass/);
  assert.match(exchange.understood.note ?? '', /Albulapass/);
  const fall = await companion.ask('My friend fell at Fuorcla Pischa', situation);
  assert.equal(fall.answer.command, 'notfall');
});
