import assert from 'node:assert/strict';
import test from 'node:test';
import { seasonalSummary, type HistoricalDay } from '../src/seasonal.ts';

test('a historical outlook uses only the matching season, wraps the calendar year and withholds sparse results', () => {
  const winter: HistoricalDay[] = [];
  for (let year = 1991; year <= 2020; year++) {
    for (const month of ['01', '12']) {
      for (let day = 1; day <= 31; day++) {
        const date = `${year}-${month}-${String(day).padStart(2, '0')}`;
        winter.push({ date, lowC: -4, highC: 5, rainMm: month === '01' ? 2 : 0, snowCm: 1 });
      }
    }
    winter.push({ date: `${year}-06-01`, lowC: 20, highC: 28, rainMm: 0, snowCm: 0 });
  }
  const january = seasonalSummary(winter, '2027-01-01');
  assert.ok(january);
  assert.equal(january.typicalLowC, -4);
  assert.equal(january.typicalHighC, 5);
  assert.equal(january.sampleDays, 930);
  assert.equal(january.snowfallDayPercent, 100);
  assert.equal(seasonalSummary(winter, '2027-06-01'), null);
});
