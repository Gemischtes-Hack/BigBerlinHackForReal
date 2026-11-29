import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTour } from '@wander/contracts';
import {
  alternativeFromItinerary,
  buildAlternative,
  buildItinerary,
  itineraryFromAlternative,
  normalizeIntent,
  ruleIntent,
  tourFromItinerary,
  validateDraft,
  withOverrides,
  type Coord,
} from '../src/index.ts';

const TODAY = '2026-11-28';

test('days, group size and children are read from the sentence', () => {
  const a = normalizeIntent(ruleIntent('3 Tage Hüttentour im Stubaital zu viert', TODAY), TODAY);
  assert.deepEqual([a.days.value, a.days.source, a.groupSize.value, a.groupSize.source, a.children.value], [3, 'explicit', 4, 'explicit', false]);
  assert.equal(a.region.value, 'Stubaital');
  const b = normalizeIntent(ruleIntent('Wochenende im Allgäu mit 2 Kindern', TODAY), TODAY);
  assert.deepEqual([b.days.value, b.children.value, b.groupSize.value], [2, true, 3]);
  const c = normalizeIntent(ruleIntent('Tageswanderung von Zermatt zum Schwarzsee', TODAY), TODAY);
  assert.deepEqual([c.days.value, c.days.source, c.groupSize.value, c.groupSize.source], [1, 'explicit', 1, 'angenommen']);
  const d = normalizeIntent(ruleIntent('Fünftägige Tour für 6 Personen, keine Kinder', TODAY), TODAY);
  assert.deepEqual([d.days.value, d.groupSize.value, d.children.value], [5, 6, false]);
  const e = normalizeIntent({ days: 40, groupSize: 99 }, TODAY);
  assert.deepEqual([e.days.value, e.groupSize.value], [14, 20]);
});

test('form fields override the sentence and are explicit', () => {
  const base = normalizeIntent(ruleIntent('3 Tage im Stubaital zu viert', TODAY), TODAY);
  const next = withOverrides(base, { days: 2, groupSize: 0, children: true, startDate: '2026-12-12' });
  assert.deepEqual([next.days.value, next.groupSize.value, next.children.value, next.date.value, next.date.source], [2, 4, true, '2026-12-12', 'explicit']);
  assert.equal(withOverrides(base, undefined), base);
});

const day1: Coord[] = [
  [11.2, 47.1, 1000],
  [11.21, 47.1, 1300],
  [11.22, 47.11, 2200],
];
const day2: Coord[] = [
  [11.22, 47.11, 2200],
  [11.24, 47.11, 2000],
  [11.26, 47.12, 1100],
];
const wp = (name: string, c: Coord) => ({ name, lon: c[0], lat: c[1] });

const raw = {
  itineraries: [
    {
      title: 'Zwei Tage über die Hütte',
      summary: 'Aufstieg zur Hütte, Abstieg ins Tal.',
      stages: [
        { day: 1, startName: 'Tal', endName: 'Hütte', waypoints: [wp('Tal', day1[0]!), wp('Hütte', day1[2]!)], overnight: { type: 'hut', name: 'Hütte', note: 'Reservierung nötig' } },
        { day: 2, startName: 'Hütte', endName: 'Dorf', waypoints: [wp('Hütte', day2[0]!), wp('Dorf', day2[2]!)], overnight: { type: 'hotel', name: 'Dorf' } },
      ],
    },
    { title: 'kaputt', stages: [{ waypoints: [{ lat: 'x', lon: 1 }] }] },
  ],
  warnings: [{ severity: 'caution', title: 'Hütte geöffnet?', text: 'Öffnung nicht geprüft' }, { title: '' }],
  assumptions: ['Trittsicher', 7],
};

test('a draft is validated: broken itineraries are dropped and the last night is not invented', () => {
  const { draft, problems } = validateDraft(raw, 2);
  assert.equal(draft.itineraries.length, 1);
  assert.ok(problems.some((p) => p.includes('Variant 2')));
  assert.equal(draft.itineraries[0]!.stages[1]!.overnight.type, 'none');
  assert.equal(draft.warnings.length, 1);
  assert.deepEqual(draft.assumptions, ['Trittsicher']);
  assert.throws(() => validateDraft({ itineraries: [] }, 1));
  const route = raw.itineraries[0]!;
  assert.throws(() => validateDraft({ itineraries: [{ ...route, stages: [...route.stages, ...route.stages] }] }, 2), /4 valid stages instead of 2/);
});

test('every day is measured from its own geometry; a failed day is flagged, not guessed', () => {
  const intent = withOverrides(normalizeIntent({ region: 'Stubaital', date: '2026-12-05' }, TODAY), { days: 2 });
  const { draft } = validateDraft(raw, 2);
  const it = buildItinerary('it-1', 'Variante A', draft.itineraries[0]!, [day1, day2], intent);
  assert.deepEqual(it.days.map((d) => d.date), ['2026-12-05', '2026-12-06']);
  assert.equal(it.days[0]!.stats!.ascentM, 1200);
  assert.equal(it.days[0]!.stats!.maxElevationM, 2200);
  assert.equal(it.totals.ascentM, it.days[0]!.stats!.ascentM + it.days[1]!.stats!.ascentM);
  assert.deepEqual(it.failedDays, []);
  assert.ok(it.matches.includes('2 days, as requested'));

  const failed = buildItinerary('it-2', 'Variante B', draft.itineraries[0]!, [day1, new Error('BRouter HTTP 500')], intent);
  assert.deepEqual(failed.failedDays, [2]);
  assert.equal(failed.days[1]!.stats, null);
  assert.ok(failed.misses.some((m) => m.startsWith('Day 2 not measurable in the trail network')));
  assert.throws(() => tourFromItinerary(failed, { id: 'x', title: 'x', timeZone: 'Europe/Vienna', departuresMs: [0, 1], generatedAtMs: 0, router: { id: 'r', name: 'r' } }));
});

test('a multi-day itinerary becomes one contract stage per day on consecutive mornings', () => {
  const intent = withOverrides(normalizeIntent({ region: 'Stubaital', date: '2026-12-05' }, TODAY), { days: 2 });
  const it = buildItinerary('it-1', 'Variante A', validateDraft(raw, 2).draft.itineraries[0]!, [day1, day2], intent);
  const departuresMs = [Date.parse('2026-12-05T07:00:00Z'), Date.parse('2026-12-06T07:00:00Z')];
  const tour = tourFromItinerary(it, { id: 'plan-multi', title: 'Zwei Tage (Variante A)', timeZone: 'Europe/Vienna', departuresMs, generatedAtMs: Date.parse('2026-11-28T10:00:00Z'), router: { id: 'brouter', name: 'BRouter' } });
  const parsed = parseTour(JSON.parse(JSON.stringify(tour)));
  assert.ok(parsed.outcome === 'complete' || parsed.outcome === 'partial', JSON.stringify(parsed).slice(0, 600));
  assert.deepEqual(tour.stages.map((s) => s.name), ['Day 1: Tal → Hütte', 'Day 2: Hütte → Dorf']);
  assert.deepEqual(tour.stages.map((s) => s.departureAt), ['2026-12-05T07:00:00Z', '2026-12-06T07:00:00Z']);
  assert.equal(tour.stages[0]!.ascentM, it.days[0]!.stats!.ascentM);
  const route = tour.evidence.find((e) => e.kind === 'route')!;
  assert.equal(route.coverage.intervals.length, 2);
});

test('single-day alternatives and itineraries convert both ways with the same id', () => {
  const intent = normalizeIntent({ region: 'Zermatt' }, TODAY);
  const alt = buildAlternative('alt-1', 'Variante A', day1, [], { lengthKm: 3, ascentM: 1200, loop: false });
  const it = itineraryFromAlternative(alt, intent, { name: 'Tal', lon: 11.2, lat: 47.1 }, [{ name: 'Hütte', lon: 11.22, lat: 47.11 }]);
  assert.equal(it.id, 'alt-1');
  assert.equal(it.days.length, 1);
  assert.equal(it.days[0]!.overnight.type, 'none');
  const back = alternativeFromItinerary(it)!;
  assert.deepEqual(back.measures, alt.measures);
  const tour = tourFromItinerary(it, { id: 'plan-one', title: 'Tal → Hütte', timeZone: 'Europe/Vienna', departuresMs: [Date.parse('2026-12-05T07:00:00Z')], generatedAtMs: 0, router: { id: 'r', name: 'r' } });
  assert.equal(tour.stages[0]!.name, 'Tal → Hütte');
});
