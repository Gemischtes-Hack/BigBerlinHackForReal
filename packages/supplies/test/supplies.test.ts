import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  balance,
  baseGearNeeds,
  estimateEnergy,
  matchOwned,
  missingForEnergy,
  parseTrip,
  priceAppears,
  productAppears,
  sanitizeGear,
  sanitizeProfile,
  shoppingTotals,
  toResearch,
  validateMealPlan,
  validatePicks,
  type GearLine,
  type TripSummary,
} from '../src/index.ts';

const trip: TripSummary = {
  title: 'Zwei Tage am Watzmann',
  region: 'Berchtesgaden',
  startDate: '2027-07-10',
  groupSize: 2,
  days: [
    { day: 1, date: '2027-07-10', fromName: 'Wimbachbrücke', toName: 'Watzmannhaus', km: 8, ascentM: 1300, descentM: 0, hours: 4, maxElevationM: 1930, overnight: 'hut' },
    { day: 2, date: '2027-07-11', fromName: 'Watzmannhaus', toName: 'Wimbachbrücke', km: 8, ascentM: 0, descentM: 1300, hours: 3, maxElevationM: 1930, overnight: 'none' },
  ],
  conditions: { minTempC: 4, wet: true },
};

test('parseTrip accepts the integrator shape and rejects implausible days', () => {
  const ok = parseTrip(trip);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.deepEqual(ok.trip.days.map((d) => d.overnight), ['hut', 'none']);
  const bad = parseTrip({ ...trip, days: [{ ...trip.days[0], km: -3 }] });
  assert.equal(bad.ok, false);
  assert.equal(parseTrip({ ...trip, startDate: '10.7.2027' }).ok, false);
  assert.equal(parseTrip({ ...trip, days: [] }).ok, false);
});

test('sanitizeProfile keeps known answers in range only', () => {
  const p = sanitizeProfile({ weightKg: 72, heightCm: 500, diet: 'vegan', fitness: 'superhuman', allergies: '  Nüsse ', hack: 'x' });
  assert.deepEqual(p, { weightKg: 72, diet: 'vegan', allergies: 'Nüsse' });
  assert.match(missingForEnergy(p) ?? '', /Körpergröße/);
  assert.equal(missingForEnergy({ weightKg: 72, heightCm: 180 }), null);
});

test('energy: Mifflin-St Jeor × 1.3 plus walking with a 7 kg pack without tent', () => {
  const e = estimateEnergy({ weightKg: 70, heightCm: 175, age: 30, sex: 'm' }, trip);
  assert.equal(e.packKg, 7);
  const bmr = 10 * 70 + 6.25 * 175 - 5 * 30 + 5;
  assert.equal(e.days[0]!.restKcal, Math.round(bmr * 1.3));
  assert.equal(e.days[0]!.hikeKcal, Math.round(77 * (0.75 * 8 + 9.4 * 1.3)));
  assert.equal(e.days[1]!.hikeKcal, Math.round(77 * (0.75 * 8 + 3.1 * 1.3)));
  assert.equal(e.days[0]!.totalKcal % 50, 0);
  assert.deepEqual(e.days[0]!.carbsOnTrailG, { min: 120, max: 240 });
  const tent = estimateEnergy({ weightKg: 70, heightCm: 175 }, { ...trip, days: trip.days.map((d) => ({ ...d, overnight: 'tent' as const })) });
  assert.equal(tent.packKg, 12);
  assert.ok(tent.assumptions.some((a) => a.includes('35 Jahren')));
});

test('base gear rules follow hut, rain and height; owned items are matched by category and name', () => {
  const needs = baseGearNeeds(trip);
  const ids = needs.map((n) => n.id);
  for (const id of ['rucksack', 'schuhe', 'regenjacke', 'isojacke', 'regenhose', 'huettenschlafsack', 'stirnlampe', 'erste-hilfe', 'stoecke']) assert.ok(ids.includes(id), id);
  assert.ok(!ids.includes('zelt'));
  assert.ok(!ids.includes('kocher'));
  const tentIds = baseGearNeeds({ ...trip, days: trip.days.map((d) => ({ ...d, overnight: 'tent' as const })) }).map((n) => n.id);
  for (const id of ['zelt', 'schlafsack', 'isomatte', 'kocher', 'wasserfilter']) assert.ok(tentIds.includes(id), id);

  const owned = sanitizeGear(
    [
      { name: 'Arc’teryx Beta Regenjacke', category: 'Kleidung', weightG: 390 },
      { name: 'Osprey Talon 33 Rucksack', category: 'Rucksack' },
      { name: '', category: 'Kleidung' },
      { name: 'Seltsames Ding', category: 'Unbekannt' },
    ],
    (() => { let n = 0; return () => `id-${++n}`; })(),
  );
  assert.equal(owned.length, 3);
  assert.equal(owned[2]!.category, 'Sonstiges');
  const match = matchOwned(needs, owned);
  assert.equal(match.get('regenjacke')?.weightG, 390);
  assert.ok(match.has('rucksack'));
  assert.ok(!match.has('schuhe'));
});

test('toResearch takes missing required items first and caps the count', () => {
  const lines: GearLine[] = baseGearNeeds(trip).map((n) => ({ ...n, owned: null }));
  const picked = toResearch(lines, 4);
  assert.equal(picked.length, 4);
  assert.ok(picked.every((l) => !l.optional));
});

test('priceAppears only confirms prices written in the source', () => {
  assert.ok(priceAppears(129.95, 'Jetzt nur 129,95 € statt 160'));
  assert.ok(priceAppears(129.95, 'Price: 129.95'));
  assert.ok(priceAppears(89, 'ab 89 € bei Bergfreunde'));
  assert.ok(priceAppears(89, 'UVP 89,- €'));
  assert.ok(priceAppears(89, 'EUR 89'));
  assert.ok(priceAppears(1299, 'für 1.299 €'));
  assert.ok(!priceAppears(89, 'Gewicht 89 g'));
  assert.ok(!priceAppears(129.95, '1129,95 €'));
  assert.ok(!priceAppears(99, 'kostet 199 €'));
});

test('validatePicks drops uncited or invented products and unconfirmed prices', () => {
  const results = [
    { title: 'Test: Die besten Daunenjacken 2027', url: 'https://example.org/test', content: 'Testsieger Rab Microlight Alpine für 249,95 €. Preistipp: Decathlon Forclaz MT900 ab 79,99 €.' },
  ];
  const picks = validatePicks(
    {
      tiers: [
        { tier: 'Budget', product: 'Forclaz MT900', brand: 'Decathlon', priceEur: 79.99, sourceUrl: 'https://example.org/test', why: 'günstig' },
        { tier: 'Mittelklasse', product: 'Phantasia Down 3000', brand: 'Erfunden', priceEur: 150, sourceUrl: 'https://example.org/test', why: '' },
        { tier: 'Premium', product: 'Microlight Alpine', brand: 'Rab', priceEur: 279, sourceUrl: 'https://example.org/test', why: 'leicht' },
        { tier: 'Premium', product: 'Microlight Alpine', brand: 'Rab', priceEur: 249.95, sourceUrl: 'https://other.example/x', why: '' },
      ],
    },
    results,
  );
  assert.deepEqual(picks.map((p) => [p.tier, p.priceEur]), [
    ['Budget', 79.99],
    ['Premium', null],
  ]);
  assert.ok(productAppears('Microlight Alpine Jacke Herren', 'Rab', results[0]!.content));
});

test('meal plans are sanitized, sums recomputed and compared with the need', () => {
  const energy = estimateEnergy({ weightKg: 70, heightCm: 175, age: 30, sex: 'f' }, trip).days;
  const allowed = new Set(['https://shop.example/riegel']);
  const plan = validateMealPlan(
    {
      strategy: 'Kalorienreich',
      days: [
        { day: 1, meals: [{ slot: 'Unterwegs', items: [{ name: 'Riegel', amount: '2 Stück', kcal: 400, carbsG: 60 }] }, { slot: 'Abend', items: [{ name: 'Hüttenessen', amount: '1 Portion', kcal: 1000, carbsG: 120, origin: 'unterkunft' }] }, { slot: 'Snack', items: [{ name: 'x', kcal: 1 }] }], note: '' },
        { day: 7, meals: [] },
      ],
      shopping: [
        { product: 'Müsliriegel', example: 'Erfundene Marke', quantity: '8 Stück', shop: 'dm', weightG: 320, priceEur: 3.96, sourceUrl: 'https://made.up/url' },
        { product: 'Energieriegel', example: 'Echter Riegel', quantity: '4', shop: 'Decathlon', weightG: 160, priceEur: 1.99, sourceUrl: 'https://shop.example/riegel' },
        { product: 'Brot', quantity: '1', shop: 'Unterwegs nachkaufen', weightG: 500, priceEur: 3 },
      ],
      notes: ['Preise sind Schätzungen'],
    },
    { days: [1, 2], allowedUrls: allowed, priceInSource: (url, price) => url === 'https://shop.example/riegel' && price === 1.99 },
  );
  assert.deepEqual(plan.days.map((d) => d.day), [1]);
  assert.deepEqual(plan.days[0]!.meals.map((m) => m.slot), ['Unterwegs', 'Abend']);
  assert.equal(plan.days[0]!.meals[1]!.items[0]!.origin, 'unterkunft');
  assert.equal(plan.shopping[0]!.example, undefined);
  assert.equal(plan.shopping[0]!.sourceUrl, undefined);
  assert.equal(plan.shopping[1]!.priceFrom, 'quelle');
  const b = balance(plan, energy);
  assert.equal(b[0]!.plannedKcal, 1400);
  assert.equal(b[1]!.plannedKcal, 0);
  assert.equal(b[1]!.onTarget, false);
  assert.deepEqual(shoppingTotals(plan.shopping), { carriedWeightG: 480, totalEur: 8.95, confirmedEur: 1.99 });
  assert.throws(() => validateMealPlan({ days: [] }, { days: [1], allowedUrls: allowed }));
});
