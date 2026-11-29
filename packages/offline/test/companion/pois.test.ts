import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import type { Poi, Tour } from '@wander/contracts';
import { answer, ruleParser, type Situation } from '../../src/companion/index.ts';

const poi = (id: string, kind: Poi['kind'], name: string | null, stageId: string, distanceM: number, lon: number): Poi => ({
  id,
  kind,
  name,
  position: [lon, 46.0],
  elevationM: kind === 'saddle' ? 2120 : null,
  stageId,
  distanceM,
  offRouteM: 40,
  evidenceId: 'ev-route',
});

// a planned 1.1 tour: places along the route from the planner, no companion extras
const planned: Tour = {
  ...exampleTour,
  schemaVersion: '1.1.0',
  pois: [
    poi('poi-spring', 'spring', 'Quelle Furi', 'stage-2', 400, 7.72),
    poi('poi-saddle', 'saddle', 'Furggsattel', 'stage-2', 900, 7.715),
    poi('poi-peak', 'peak', 'Gipfel', 'stage-2', 1000, 7.71),
    poi('poi-water', 'water', null, 'stage-2', 1100, 7.705),
  ],
};
const situation: Situation = { now: '2026-10-10T07:00:00Z', location: null, lang: 'en' };

test("a planned tour's places (contract 1.1) answer where water is and name the next saddle", () => {
  const water = answer({ befehl: 'finde', was: 'wasser', richtung: 'egal' }, planned, situation);
  assert.ok(water.lines.some((line) => line.startsWith('Quelle Furi')), water.lines.join('\n'));
  // unnamed places and peaks are not offered
  assert.ok(!water.lines.join(' ').includes('Gipfel'));
  const top = answer({ befehl: 'ankunft', ziel: 'hoechster_punkt' }, planned, situation);
  assert.match(top.lines[0] ?? '', /^Furggsattel \(2120 m, km/);
});

// QA-61: a planned tour carries no timetable and no coverage map; the answers say so and point to what is stored
const withStop: Tour = {
  ...planned,
  pois: [...planned.pois!, poi('poi-stop', 'transport', 'Schwarzsee Station', 'stage-2', 1500, 7.7)],
};

test('a planned tour without a timetable names its stops and says no timetable is stored', () => {
  for (const [sentence, lang] of [['Wann fährt der letzte Zug ab Preda?', 'de'], ['When is the last train from Preda?', 'en']] as const) {
    const command = ruleParser(sentence);
    const reply = answer(command, withStop, { ...situation, lang });
    const text = reply.lines.join('\n');
    assert.ok(reply.lines.length > 0);
    assert.match(text, lang === 'de' ? /kein Fahrplan gespeichert/ : /No timetable is stored for this tour/, text);
  }
  const none = answer({ befehl: 'finde', was: 'haltestelle', richtung: 'egal' }, planned, situation);
  assert.match(none.lines.join('\n'), /No timetable is stored/);
});

test('a planned tour without a coverage map answers the signal question from its stored places', () => {
  const reply = answer(ruleParser('Do we have signal here?'), withStop, situation);
  const text = reply.lines.join('\n');
  assert.match(text, /No coverage map is stored for this tour/);
  assert.match(text, /Nearest stored place with people on the route: Schwarzsee Station \(Stop\)/);
  assert.match(text, /not stored/);
  assert.match(text, /112/);
  const bare = answer({ befehl: 'position', was: 'empfang' }, planned, { ...situation, lang: 'de' });
  assert.ok(bare.lines.length >= 3, bare.lines.join('\n'));
});
