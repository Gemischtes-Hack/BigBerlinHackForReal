import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findWindows } from '../src/index.ts';
import { model, tour } from './helpers.ts';

const FROM = Date.UTC(2026, 9, 9, 0);
const UNTIL = Date.UTC(2026, 9, 12, 23);
const onUtcDay = (hourMs: number, day: number) => new Date(hourMs).getUTCDate() === day;

const input = {
  tour,
  models: [
    // Rain in half the runs on 11 October.
    model({
      id: 'a',
      name: 'Modell A',
      runs: 20,
      fromMs: FROM,
      untilMs: UNTIL,
      values: (run, hourMs) => (run < 10 && onUtcDay(hourMs, 11) ? { precipitationMm: 1.2 } : {}),
    }),
    // Gusts in 8 of 51 runs on 12 October.
    model({
      id: 'b',
      name: 'Modell B',
      runs: 51,
      fromMs: FROM,
      untilMs: UNTIL,
      values: (run, hourMs) => (run < 8 && onUtcDay(hourMs, 12) ? { gustKmh: 55 } : {}),
    }),
  ],
};

// 22:30 UTC on 9 October is already 10 October in Zurich.
const now = '2026-10-09T22:30:00Z';

test('candidate dates are local days in the tour zone, today first', () => {
  const result = findWindows(input, { now, days: 4 });
  assert.deepEqual(
    result.days.map((day) => day.date),
    ['2026-10-10', '2026-10-11', '2026-10-12', '2026-10-13'],
  );
  assert.equal(result.candidates[0]?.local, '04:00');
  assert.equal(result.candidates[0]?.startAt, '2026-10-10T02:00:00Z');
});

test('the default horizon is the next 15 local days with starts every 15 minutes from 04:00 to 16:00', () => {
  const result = findWindows(input, { now });
  assert.equal(result.days.length, 15);
  assert.equal(result.candidates.length, 15 * 49);
});

test('consecutive suggested starts form windows ranked by weakest share, then daylight, then date', () => {
  const result = findWindows(input, { now, days: 4 });
  const dates = result.windows.map((window) => window.date);
  assert.deepEqual(dates, ['2026-10-10', '2026-10-12']);

  const [best, second] = result.windows;
  assert.equal(best?.rank, 1);
  assert.equal(best?.weakest.okRuns, best?.weakest.runs);
  assert.deepEqual(
    [second?.weakest.evidenceId, second?.weakest.okRuns, second?.weakest.runs],
    ['b', 43, 51],
  );
  // Starts are bounded by sunrise and by the 60-minute reserve before sunset.
  assert.ok(best !== undefined);
  assert.ok(best.fromLocal > '07:00' && best.fromLocal < '08:30', best.fromLocal);
  assert.ok(best.untilLocal > '12:00' && best.untilLocal < '14:00', best.untilLocal);
  assert.ok(best.daylightReserveMin >= 60);
  assert.equal(best.starts, (toMinutes(best.untilLocal) - toMinutes(best.fromLocal)) / 15 + 1);
});

test('a day without a window states the reason of its closest start', () => {
  const result = findWindows(input, { now, days: 4 });
  const rainy = result.days.find((day) => day.date === '2026-10-11')!;
  assert.equal(rainy.windows, 0);
  assert.equal(rainy.closest?.weakestSharePercent, 50);
  assert.ok(rainy.closest?.reasons.some((reason) => reason.code === 'share_below'));
  assert.match(rainy.reason ?? '', /Modell A: 10 von 20 Läufen/);

  const beyond = result.days.find((day) => day.date === '2026-10-13')!;
  assert.equal(beyond.windows, 0);
  assert.match(beyond.reason ?? '', /Kein Ensemble deckt die ganze Tour/);
});

function toMinutes(local: string): number {
  const [h, m] = local.split(':').map(Number) as [number, number];
  return h * 60 + m;
}
