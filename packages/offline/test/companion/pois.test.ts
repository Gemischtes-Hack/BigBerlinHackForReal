import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import type { Poi, Tour } from '@wander/contracts';
import { answer, type Situation } from '../../src/companion/index.ts';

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
