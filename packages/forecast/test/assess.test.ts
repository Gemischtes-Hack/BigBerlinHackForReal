import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessStart, buildTimeline, checkDaylight, meetsShare } from '../src/index.ts';
import { DAY_END, DAY_START, HOUR, MINUTE, PLANNED, model, tour } from './helpers.ts';

const gustyRuns = (failing: number) => (run: number) => (run < failing ? { gustKmh: 60 } : {});

test('whole-count share: 80 of 100 runs passes, 79 withholds', () => {
  assert.equal(meetsShare(80, 100, 80), true);
  assert.equal(meetsShare(79, 100, 80), false);
  assert.equal(meetsShare(41, 51, 80), true);
  assert.equal(meetsShare(40, 51, 80), false);
  assert.equal(meetsShare(16, 20, 80), true);
  assert.equal(meetsShare(0, 0, 80), false);
});

test('an ensemble with 80 % of runs within limits suggests the start; 79 % withholds it', () => {
  const at80 = assessStart({
    tour,
    models: [model({ id: 'ens', runs: 100, fromMs: DAY_START, untilMs: DAY_END, values: gustyRuns(20) })],
  });
  assert.equal(at80.suggested, true, at80.summary);
  assert.deepEqual(at80.weakest, { evidenceId: 'ens', modelName: 'ens', okRuns: 80, runs: 100, sharePercent: 80 });
  assert.match(at80.summary, /keine Wahrscheinlichkeit/);
  assert.doesNotMatch(at80.summary, /sicher/i);

  const at79 = assessStart({
    tour,
    models: [model({ id: 'ens', runs: 100, fromMs: DAY_START, untilMs: DAY_END, values: gustyRuns(21) })],
  });
  assert.equal(at79.suggested, false);
  assert.deepEqual(
    at79.reasons.map((reason) => reason.code),
    ['share_below'],
  );
  assert.equal(at79.models[0]!.failures.gusts, 21);
});

test('every reaching ensemble must pass; models are never pooled', () => {
  const verdict = assessStart({
    tour,
    models: [
      model({ id: 'good', runs: 51, fromMs: DAY_START, untilMs: DAY_END }),
      model({ id: 'weak', runs: 20, fromMs: DAY_START, untilMs: DAY_END, values: gustyRuns(5) }),
    ],
  });
  // Pooled, 66 of 71 runs (93 %) would pass. Separately, "weak" has 15 of 20 (75 %).
  assert.equal(verdict.suggested, false);
  assert.equal(verdict.weakest?.evidenceId, 'weak');
  assert.equal(verdict.reasons[0]?.evidenceIds[0], 'weak');
});

test('daylight: 60 minutes reserve at arrival suggests, 59 withholds', () => {
  const plannedTimeline = buildTimeline(tour);
  const duration = plannedTimeline.arrivalMs - plannedTimeline.departureMs;
  const sunset = checkDaylight(tour, plannedTimeline).sunsetMs;
  const models = [model({ id: 'ens', runs: 20, fromMs: DAY_START, untilMs: DAY_END })];

  const at60 = assessStart({ tour, models }, { departureAt: sunset - 60 * MINUTE - duration });
  assert.equal(at60.daylight.reserveMin, 60);
  assert.equal(at60.suggested, true, at60.summary);

  const at59 = assessStart({ tour, models }, { departureAt: sunset - 60 * MINUTE - duration + MINUTE });
  assert.equal(at59.daylight.reserveMin, 59);
  assert.equal(at59.suggested, false);
  assert.deepEqual(
    at59.reasons.map((reason) => reason.code),
    ['daylight_reserve'],
  );
  assert.ok(at59.hazards.some((hazard) => hazard.category === 'darkness' && hazard.severity === 'caution'));
});

test('a start before sunrise is withheld', () => {
  const sunrise = checkDaylight(tour, buildTimeline(tour)).sunriseMs;
  const verdict = assessStart(
    { tour, models: [model({ id: 'ens', runs: 20, fromMs: DAY_START, untilMs: DAY_END })] },
    { departureAt: sunrise - MINUTE },
  );
  assert.equal(verdict.suggested, false);
  assert.ok(verdict.reasons.some((reason) => reason.code === 'before_sunrise'));
});

test('a deterministic product never makes an ensemble vote', () => {
  const verdict = assessStart({
    tour,
    models: [
      model({
        id: 'det',
        runs: 1,
        product: 'deterministic',
        fromMs: DAY_START,
        untilMs: DAY_END,
        values: () => ({ gustKmh: 75 }),
      }),
    ],
  });
  assert.equal(verdict.models[0]!.outcome, 'deterministic');
  assert.equal(verdict.models[0]!.okRuns, null);
  assert.equal(verdict.weakest, null);
  assert.equal(verdict.suggested, false);
  assert.ok(verdict.reasons.some((reason) => reason.code === 'no_reaching_ensemble'));
  // It still raises a finding, carrying its own evidence.
  const storm = verdict.hazards.find((hazard) => hazard.category === 'storm');
  assert.equal(storm?.severity, 'hazard');
  assert.deepEqual(storm?.evidenceIds, ['det']);
});

test('an ensemble that does not reach the end of the tour is named as not checked', () => {
  const shortEnd = PLANNED + 2 * HOUR; // the tour ends 4 h 40 min after departure
  const verdict = assessStart({
    tour,
    models: [
      model({ id: 'short', runs: 11, fromMs: DAY_START, untilMs: shortEnd }),
      model({ id: 'long', runs: 51, fromMs: DAY_START, untilMs: DAY_END }),
    ],
  });
  const short = verdict.models.find((entry) => entry.evidenceId === 'short')!;
  assert.equal(short.outcome, 'not_reaching');
  assert.ok(short.firstGap !== null);
  assert.ok(verdict.notChecked.some((entry) => entry.evidenceId === 'short'));
  assert.equal(verdict.suggested, true, verdict.summary);
  assert.match(verdict.summary, /Nicht geprüft: short/);

  const none = assessStart({ tour, models: [model({ id: 'short', runs: 11, fromMs: DAY_START, untilMs: shortEnd })] });
  assert.equal(none.suggested, false);
  assert.equal(none.reasons[0]?.code, 'no_reaching_ensemble');
});

test('stale or missing evidence is not counted', () => {
  const verdict = assessStart({
    tour,
    models: [model({ id: 'old', runs: 20, status: 'stale', fromMs: DAY_START, untilMs: DAY_END })],
  });
  assert.equal(verdict.models[0]!.outcome, 'not_checked');
  assert.equal(verdict.suggested, false);
});

test('experimental longer-range output is shown apart and never decides', () => {
  const verdict = assessStart({
    tour,
    models: [model({ id: 'research', runs: 50, experimental: true, fromMs: DAY_START, untilMs: DAY_END })],
  });
  assert.equal(verdict.models[0]!.outcome, 'experimental');
  assert.equal(verdict.suggested, false);
});

test('a timed storm finding moves with the departure and withholds only while it applies', () => {
  // Gusts of 75 km/h in the hour ending 09:00Z, in every run.
  const gustHourEnd = Date.UTC(2026, 9, 10, 9);
  const models = [
    model({
      id: 'ens',
      runs: 20,
      fromMs: DAY_START,
      untilMs: DAY_END,
      values: (_run, hourMs) => (hourMs === gustHourEnd ? { gustKmh: 75 } : {}),
    }),
  ];
  const planned = assessStart({ tour, models });
  const shifted = assessStart({ tour, models }, { departureShiftMin: 15 });
  const stormPlanned = planned.hazards.find((hazard) => hazard.category === 'storm');
  const stormShifted = shifted.hazards.find((hazard) => hazard.category === 'storm');
  assert.ok(stormPlanned !== undefined && stormShifted !== undefined);
  assert.equal(stormPlanned.window?.until, '2026-10-10T09:00:00Z');
  assert.ok(
    stormShifted.stageId !== stormPlanned.stageId || stormShifted.fromM < stormPlanned.fromM,
    'the stretch walked during the gusty hour starts earlier on the route after a later departure',
  );
  assert.ok(planned.reasons.some((reason) => reason.code === 'timed_hazard'));
  // Every run breaches the gust limit there, so the share withholds as well.
  assert.equal(planned.models[0]!.okRuns, 0);
});

test('icing needs the 12 h history and is indeterminate without it', () => {
  // Wet and mild until 05:00Z, then freezing.
  const frost = (_run: number, hourMs: number) =>
    hourMs <= Date.UTC(2026, 9, 10, 5) ? { temperatureC: 3, precipitationMm: 0.3 } : { temperatureC: -2 };
  const icy = assessStart({ tour, models: [model({ id: 'ens', runs: 20, fromMs: DAY_START, untilMs: DAY_END, values: frost })] });
  assert.equal(icy.models[0]!.failures.icing, 20);
  assert.ok(icy.hazards.some((hazard) => hazard.category === 'icing' && hazard.evidenceIds[0] === 'ens'));

  const noHistory = assessStart({
    tour,
    models: [
      model({ id: 'ens', runs: 20, fromMs: PLANNED, untilMs: DAY_END, values: () => ({ temperatureC: -2 }) }),
    ],
  });
  assert.equal(noHistory.models[0]!.outcome, 'not_reaching');
  assert.match(noHistory.models[0]!.reason ?? '', /Vereisung nicht beurteilbar/);
});

test('fog and rain on snow are always unassessed; uncovered times list weather categories', () => {
  const verdict = assessStart({
    tour,
    models: [model({ id: 'short', runs: 11, fromMs: DAY_START, untilMs: PLANNED + 2 * HOUR })],
  });
  for (const stage of tour.stages) {
    assert.ok(
      verdict.unassessed.some(
        (entry) => entry.stageId === stage.id && entry.categories.includes('fog') && entry.categories.includes('rain_on_snow'),
      ),
    );
  }
  // The model ends at 08:00Z, during stage 2 (07:36–08:25Z): from there on nothing judges the weather.
  const gaps = verdict.unassessed.filter((entry) => entry.categories.includes('storm'));
  assert.deepEqual(
    gaps.map((entry) => entry.stageId),
    ['stage-2', 'stage-3'],
  );
  assert.ok(gaps[0]!.fromM > 0);
  assert.equal(gaps[1]!.fromM, 0);
});

test('permanent terrain hazards stay visible and do not withhold a start (P6)', () => {
  const verdict = assessStart({ tour, models: [model({ id: 'ens', runs: 20, fromMs: DAY_START, untilMs: DAY_END })] });
  const exposure = verdict.passages.find((passage) => passage.hazardId === 'hazard-exposure');
  assert.equal(exposure?.active, true);
  assert.equal(verdict.suggested, true, verdict.summary);
});

test('tour hazards from another day are left out; permanent ones stay', () => {
  const models = [model({ id: 'ens', runs: 20, fromMs: DAY_START, untilMs: DAY_END })];
  const planned = assessStart({ tour, models });
  assert.ok(planned.hazards.some((hazard) => hazard.id === 'hazard-icing'));
  const nextDay = assessStart({ tour, models }, { departureShiftMin: 24 * 60 });
  assert.ok(!nextDay.hazards.some((hazard) => hazard.id === 'hazard-icing'));
  assert.ok(nextDay.hazards.some((hazard) => hazard.id === 'hazard-exposure'));
});

test('the same reason from several stretches is given once with all evidence', () => {
  const stormy = (id: string) =>
    model({ id, runs: 20, fromMs: DAY_START, untilMs: DAY_END, values: () => ({ gustKmh: 80 }) });
  const verdict = assessStart({ tour, models: [stormy('a'), stormy('b')] });
  const texts = verdict.reasons.map((reason) => reason.text);
  assert.equal(new Set(texts).size, texts.length);
  const storm = verdict.reasons.find((reason) => reason.code === 'timed_hazard' && reason.text.startsWith('Sturmböen'));
  assert.deepEqual(storm?.evidenceIds, ['a', 'b']);
});

test('arrival after sunset is said as such', () => {
  const sunset = checkDaylight(tour, buildTimeline(tour)).sunsetMs;
  const verdict = assessStart(
    { tour, models: [model({ id: 'ens', runs: 20, fromMs: DAY_START, untilMs: DAY_END })] },
    { departureAt: sunset - HOUR },
  );
  assert.match(verdict.reasons.find((reason) => reason.code === 'daylight_reserve')?.text ?? '', /Ankunft nach Sonnenuntergang/);
  assert.ok(verdict.hazards.some((hazard) => hazard.category === 'darkness' && hazard.severity === 'hazard'));
});
