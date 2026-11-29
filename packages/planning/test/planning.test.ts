import assert from 'node:assert/strict';
import { test } from 'node:test';
import { History, distinct, explain, measure, normalizeIntent, ruleIntent, visits, type Coord, type Plan } from '../src/index.ts';

test('a sentence without a date marks the date and other missing fields as angenommen', () => {
  const intent = normalizeIntent(ruleIntent('Rundweg am Tegernsee mit Hund, 10 km, zur Neureuthütte', '2026-11-28'), '2026-11-28');
  assert.equal(intent.date.source, 'angenommen');
  assert.equal(intent.date.value, '2026-12-05');
  assert.equal(intent.ascentM.source, 'angenommen');
  assert.equal(intent.transport.source, 'angenommen');
  assert.deepEqual([intent.region.value, intent.region.source], ['Tegernsee', 'explicit']);
  assert.deepEqual([intent.lengthKm.value, intent.dog.value, intent.loop.value], [10, true, true]);
  assert.deepEqual(intent.destinations.value, ['Neureuthütte']);
});

const line: Coord[] = [
  [11.0, 47.0, 500],
  [11.01, 47.0, 520],
  [11.02, 47.0, 560],
  [11.02, 47.01, 540],
];

test('measure, visits and explain report matches and misses', () => {
  const m = measure(line);
  assert.ok(m.distanceKm > 2.5 && m.distanceKm < 2.7);
  assert.equal(m.ascentM, 60);
  assert.equal(m.descentM, 20);
  const v = visits(line, [
    { name: 'See', lon: 11.015, lat: 47.0005 },
    { name: 'Hütte', lon: 11.1, lat: 47.1 },
  ]);
  assert.equal(v[0]!.matched, true);
  assert.equal(v[1]!.matched, false);
  const { matches, misses } = explain(m, v, { lengthKm: 2.6, ascentM: 500, loop: false }, line);
  assert.ok(matches.some((s) => s.startsWith('See')));
  assert.ok(misses.some((s) => s.startsWith('Hütte')));
});

test('distinct drops near-duplicate alternatives', () => {
  const shifted = line.map(([x, y, z]) => [x, y + 0.0001, z] as Coord);
  const other: Coord[] = [[11.0, 47.0, 500], [11.0, 47.02, 600]];
  assert.equal(distinct([{ coordinates: line }, { coordinates: shifted }, { coordinates: other }]).length, 2);
});

test('undo returns the previous plan', () => {
  const h = new History();
  const p1 = { revision: 1 } as Plan;
  const p2 = { revision: 2 } as Plan;
  h.reset(p1);
  h.push(p2);
  assert.equal(h.undo(), p1);
  assert.equal(h.canUndo, false);
});

test('a destination equal to the region is dropped', () => {
  const intent = normalizeIntent({ region: 'Schliersee', destinations: ['Schliersee'] }, '2026-11-28');
  assert.deepEqual(intent.destinations.value, []);
});

test('the rule fallback also reads English requests', () => {
  assert.deepEqual(ruleIntent('Day hike from Zermatt to Schwarzsee', '2026-11-28'), { loop: false, days: 1, region: 'Zermatt', destinations: ['Schwarzsee'] });
  const weekend = ruleIntent('Weekend near Bergün with 2 kids and a dog', '2026-11-28');
  assert.deepEqual([weekend.days, weekend.children, weekend.groupSize, weekend.dog, weekend.region], [2, true, 3, true, 'Bergün']);
});
