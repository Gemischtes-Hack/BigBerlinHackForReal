import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import type { Evidence, Tour, WeatherSnapshot } from '@wander/contracts';
import { answer, type Answer, type Situation } from '../../src/companion/index.ts';

const coverage = {
  extent: 'full' as const,
  intervals: exampleTour.stages.map((stage) => ({ stageId: stage.id, fromM: 0, toM: stage.distanceM })),
};
const source = (id: string, name: string, product: 'ensemble' | 'deterministic', provider = 'meteoswiss'): Evidence => ({
  id, kind: 'weather', provider: { id: provider, name: provider }, model: { id, name }, product, synthetic: false,
  checkedAt: '2026-10-10T05:05:00Z', coverage, status: 'ok', issuedAt: '2026-10-10T03:00:00Z',
  valid: { from: '2026-10-10T03:00:00Z', until: '2026-10-11T03:00:00Z' }, detail: null,
});
const passAt = exampleTour.stages[2]!.profile[12]!;
const points = exampleTour.stages.flatMap((stage) =>
  stage.profile.filter((_, i) => i % 10 === 0 || i === stage.profile.length - 1 || (stage.id === 'stage-3' && i === 12)).map((sample) => ({ stage, sample })));
const snap = (evidenceId: string, gust: number, temperatureC: number): WeatherSnapshot[] =>
  points.map(({ stage, sample }) => ({
    stageId: stage.id, distanceM: sample.distanceM, at: sample.at, evidenceId,
    temperatureC, windKmh: sample === passAt ? gust + 20 : gust, windType: 'gust', precipitationMmPerH: 0.2,
  }));

const withForecast: Tour = {
  ...exampleTour,
  evidence: [
    ...exampleTour.evidence.filter((entry) => entry.kind !== 'weather'),
    source('ev-ch1', 'ICON-CH1', 'deterministic'),
    source('ev-ens', 'ECMWF ENS', 'ensemble', 'ecmwf'),
    { ...source('ev-google', 'Google Weather', 'deterministic', 'google-weather'), checkedAt: '2026-10-09T18:00:00Z' },
  ],
  pois: [{
    id: 'poi-pass', kind: 'saddle', name: 'Test Pass', position: passAt.position, elevationM: 2400,
    stageId: 'stage-3', distanceM: passAt.distanceM, offRouteM: 10, evidenceId: 'ev-places',
  }],
  weatherSnapshots: [...snap('ev-ch1', 35, 4), ...snap('ev-ens', 30, 3), ...snap('ev-google', 99, 20)],
};
const at = (now: string): Situation => ({ now, location: null, lang: 'en' });
const text = (result: Answer): string => [...result.lines, ...result.gaps].join('\n');

test('weather ahead answers from the stored point at the next pass, each model on its own line', () => {
  const result = answer({ befehl: 'wetter', wann: 'spaeter' }, withForecast, at('2026-10-10T06:30:00Z'));
  const [first, second] = result.lines;
  assert.match(first ?? '', /^At Test Pass \(~\d\d:\d\d\): 4 °C, wind gusts 55 km\/h, 0\.2 mm\/h · ICON-CH1 · issued 05:00$/);
  assert.match(second ?? '', /^ECMWF ENS: 3 °C, wind gusts 50 km\/h \(ensemble median\), 0\.2 mm\/h · issued 05:00$/);
  // Google Weather may only be kept for an hour: its stored values are not shown
  assert.doesNotMatch(text(result), /99 km\/h|20 °C/);
  assert.match(text(result), /Forecast saved with the tour, fetched 10\/10(\/2026)?,? 07:05\. Without network it is not updated\./);
  const cited = result.sources.map(({ evidenceId }) => evidenceId);
  assert.ok(cited.includes('ev-ch1') && cited.includes('ev-ens'));
});

test('weather here uses the stored point nearest the hiker', () => {
  const result = answer({ befehl: 'wetter', wann: 'jetzt' }, withForecast, at('2026-10-10T06:00:00Z'));
  assert.match(result.lines[0] ?? '', /^At km 0 \(here\) \(~08:00\): 4 °C/);
});

test('a tour saved without forecast says so and how to get one', () => {
  const bare: Tour = { ...exampleTour, evidence: exampleTour.evidence.filter((entry) => entry.kind !== 'weather'), weatherSnapshots: [] };
  const result = answer({ befehl: 'wetter', wann: 'spaeter' }, bare, at('2026-10-10T06:30:00Z'));
  assert.match(result.lines[0] ?? '', /^No weather forecast for the points along the route is saved with this tour — save the tour while online to fetch one\.$/);
});
