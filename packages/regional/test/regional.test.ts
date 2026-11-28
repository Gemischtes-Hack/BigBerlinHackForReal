import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Position } from '@wander/contracts';
import { glacierIntervals, hutCards, lineStage, localDateTime, regionCoverage } from '../src/index.ts';
import type { ProviderCheck, RouteLine } from '../src/index.ts';

// A straight line east along latitude 47 from 11.00 to 11.10 (≈7.6 km), one point per 0.001°.
const positions: Position[] = Array.from({ length: 101 }, (_, i) => [11 + i * 0.001, 47]);
const line: RouteLine = { timeZone: 'Europe/Vienna', stages: [lineStage('s1', positions)] };
const box = (w: number, e: number): Position[][][] => [[[[w, 46.9], [e, 46.9], [e, 47.1], [w, 47.1], [w, 46.9]]]];

const checks = (regions: ProviderCheck['regions']): ProviderCheck[] => [
  { providerId: 'albina', providerName: 'ALBINA', status: 'ok', checkedAtMs: Date.UTC(2026, 10, 28, 16), sourceUrl: 'https://x', detail: null, regions },
];

test('covered stretch carries region local time, uncovered stretch is nicht geprüft', () => {
  const coverage = regionCoverage(
    line,
    checks([
      {
        providerId: 'albina',
        providerName: 'ALBINA',
        regionId: 'AT-07-01',
        regionName: 'West',
        timeZone: 'Europe/Vienna',
        polygons: box(10.9, 11.05),
        validFromMs: Date.UTC(2026, 10, 28, 16),
        validUntilMs: Date.UTC(2026, 10, 29, 16),
        maxLevel: 3,
        sourceUrl: 'https://x',
      },
    ]),
  );
  assert.equal(coverage.length, 2);
  assert.equal(coverage[0]?.status, 'geprüft');
  assert.equal(coverage[0]?.validLocal, '2026-11-28 17:00 – 2026-11-29 17:00 (Europe/Vienna)');
  assert.equal(coverage[1]?.status, 'nicht geprüft');
  assert.match(coverage[1]?.text ?? '', /nicht geprüft.*ALBINA/);
  assert.ok(Math.abs((coverage[0]?.toM ?? 0) - (coverage[1]?.fromM ?? 0)) < 1e-6);
});

test('local time follows the region zone, not the route zone', () => {
  const at = Date.UTC(2026, 6, 1, 12);
  assert.equal(localDateTime(at, 'Europe/Zurich'), '2026-07-01 14:00');
  assert.equal(localDateTime(at, 'Europe/London'), '2026-07-01 13:00');
});

test('glacier intersection measures the stretch on the polygon', () => {
  const [interval] = glacierIntervals(line, [{ osmId: 'way/1', name: 'Testferner', polygons: box(11.02, 11.04) }]);
  assert.ok(interval !== undefined);
  // 0.02° of longitude at 47° N ≈ 1516 m; vertex midpoints give ±1 step (76 m).
  assert.ok(Math.abs(interval.lengthM - 1516) < 80, String(interval.lengthM));
  assert.equal(interval.sourceUrl, 'https://www.openstreetmap.org/way/1');
});

test('hut opening is unbekannt without a source, detour is measured', () => {
  const cards = hutCards(line, [
    { osmId: 'node/1', position: [11.05, 47.005], tags: { name: 'A-Hütte', tourism: 'alpine_hut' } },
    { osmId: 'node/2', position: [11.02, 47.002], tags: { name: 'B-Hütte', tourism: 'alpine_hut', opening_hours: 'Jun-Sep' } },
    { osmId: 'node/3', position: [11.05, 47.2], tags: { name: 'Weit weg', tourism: 'alpine_hut' } },
  ]);
  assert.deepEqual(cards.map((card) => card.name), ['B-Hütte', 'A-Hütte']);
  assert.deepEqual(cards[1]?.opening, { status: 'unbekannt' });
  assert.equal(cards[0]?.opening.status, 'laut Quelle');
  assert.ok(Math.abs((cards[1]?.distanceM ?? 0) - 556) < 5);
  assert.ok(Math.abs((cards[1]?.detourM ?? 0) - 2 * (cards[1]?.distanceM ?? 0)) <= 1);
});
