import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import type { Tour } from '@wander/contracts';
import {
  CLOSING,
  assembleBriefing,
  isTourBriefing,
  numbersIn,
  prepareBriefing,
  reassures,
  speechChunks,
  templateSentences,
  validateSentences,
  type BriefingFact,
} from '../src/index.ts';

const NOW = '2026-10-10T05:00:00Z';
const de = prepareBriefing(exampleTour, { lang: 'de', now: NOW });
const en = prepareBriefing(exampleTour, { lang: 'en', now: NOW });
const fact = (topic: BriefingFact['topic']) => de.facts.filter((entry) => entry.topic === topic);
const required = (facts: readonly BriefingFact[]) => facts.filter((entry) => entry.required).map((entry) => entry.id);

test('facts come from the saved tour in its time zone', () => {
  const [overview] = fact('overview');
  assert.match(overview!.text, /3 Etappen, 6,8 km, 983 m Aufstieg/);
  assert.match(overview!.text, /Start Samstag, 10\.10\. um 08:00, Ankunft um 12:40/);
  assert.equal(fact('stage').length, 3);
  assert.match(fact('overview')[1]!.text, /erfundenes Beispiel/);
});

test('timed hazards are set against the planned passage', () => {
  const icing = fact('hazard').find((entry) => entry.text.includes('Vereisung'))!;
  assert.match(icing.text, /Zeitfenster bis 10:00\. Nach Plan bist du um 09:53 dort, das Zeitfenster gilt dann/);
  assert.deepEqual(icing.sourceIds, ['ev-weather-a', 'ev-terrain']);
  assert.ok(icing.required);
  const shifted: Tour = { ...exampleTour, hazards: exampleTour.hazards.map((hazard) => hazard.window ? { ...hazard, window: { from: null, until: '2026-10-10T07:00:00Z' } } : hazard) };
  const later = prepareBriefing(shifted, { lang: 'de', now: NOW }).facts.find((entry) => entry.text.includes('Vereisung'))!;
  assert.match(later.text, /außerhalb des Zeitfensters/);
  assert.equal(later.required, false);
});

test('forecast models keep their source and time, gaps stay visible', () => {
  const [weather] = fact('weather');
  assert.match(weather!.text, /Beispielmodell A \(Wander Beispieldaten\), ausgegeben Freitag, 09\.10\. um 17:00, gültig bis Sonntag, 11\.10\. um 02:00/);
  assert.match(weather!.text, /nur einen Teil der Route/);
  const gaps = fact('gap').map((entry) => entry.text);
  assert.ok(gaps.some((text) => text.startsWith('Nicht geprüft: Wetter, Beispielmodell B')));
  assert.ok(gaps.some((text) => text.startsWith('Nicht beurteilt auf Etappe 3')));
  const b = de.sources.find((source) => source.id === 'ev-weather-b')!;
  assert.equal(b.status, 'unavailable');
  assert.equal(de.sources.find((source) => source.id === 'ev-weather-a')!.issuedAt, '2026-10-09T15:00:00Z');
});

test('saved evidence past its validity reads stale', () => {
  const late = prepareBriefing(exampleTour, { lang: 'de', now: '2026-10-12T08:00:00Z' });
  assert.ok(late.facts.some((entry) => entry.text.startsWith('Veraltet: Wetter, Beispielmodell A')));
  assert.equal(late.sources.find((source) => source.id === 'ev-weather-a')!.status, 'stale');
});

test('daylight margin, huts, stops, stations and the missing timetable', () => {
  assert.match(fact('daylight')[0]!.text, /Sonnenuntergang am Samstag, 10\.10\. um 18:53\. Die letzte Ankunft an diesem Tag ist um 12:40, 6 Stunden 13 Minuten vor Sonnenuntergang/);
  const withPlaces: Tour = {
    ...exampleTour,
    pois: [
      { id: 'poi-hut', kind: 'hut', name: 'Hörnlihütte', position: [7.7, 45.98], elevationM: 3260, stageId: 'stage-3', distanceM: 2000, offRouteM: 240, evidenceId: 'ev-places', details: { openingHours: 'Jul-Sep' } },
      { id: 'poi-shelter', kind: 'shelter', name: null, position: [7.71, 45.99], elevationM: null, stageId: 'stage-2', distanceM: 800, offRouteM: 10, evidenceId: 'ev-places' },
      { id: 'poi-bus', kind: 'transport', name: 'Furi Bergstation', position: [7.73, 46], elevationM: 1864, stageId: 'stage-1', distanceM: 3003, offRouteM: 20, evidenceId: 'ev-places' },
    ],
  };
  const facts = prepareBriefing(withPlaces, { lang: 'de', now: NOW }).facts;
  const huts = facts.filter((entry) => entry.topic === 'hut').map((entry) => entry.text);
  assert.deepEqual(huts, [
    'Unterstand: ohne Namen an Etappe 2 bei km 0,8, Öffnungszeiten unbekannt.',
    'Hütte: Hörnlihütte an Etappe 3 bei km 2, 240 m neben der Route, Öffnungszeiten laut Quelle: Jul-Sep.',
  ]);
  assert.ok(facts.some((entry) => entry.text === 'Haltestelle: Furi Bergstation an Etappe 1 bei km 3.'));
  assert.ok(facts.some((entry) => entry.required && entry.text.startsWith('Fahrpläne und letzte Verbindungen')));
  assert.match(fact('stop')[1]!.text, /Verfügbarkeit unbekannt/);
});

test('a regional bulletin adds level and validity as a source', () => {
  const bulletin = { providerName: 'Euregio', sourceUrl: 'https://avalanche.report', status: 'ok' as const, checkedAt: '2026-10-10T04:00:00Z', stages: [{ id: 'stage-3', maxLevel: 2, validFrom: '2026-10-09T15:00:00Z', validUntil: '2026-10-10T15:00:00Z' }] };
  const prepared = prepareBriefing(exampleTour, { lang: 'de', now: NOW, bulletin });
  const line = prepared.facts.find((entry) => entry.topic === 'bulletin')!;
  assert.equal(line.text, 'Regionale Lawinengefahr laut Euregio: Stufe 2 von 5 auf Etappe 3, gültig bis Samstag, 10.10. um 17:00. Die lokale Hanglage kann abweichen.');
  assert.ok(line.required);
  const source = prepared.sources.find((entry) => entry.id === 'regional-bulletin')!;
  assert.deepEqual([source.provider, source.validUntil, source.url], ['Euregio', '2026-10-10T15:00:00Z', 'https://avalanche.report']);
});

test('English follows the same facts with English number formats', () => {
  assert.equal(en.facts.length, de.facts.length);
  assert.match(en.facts[0]!.text, /3 stages, 6\.8 km, 983 m of ascent/);
  assert.match(en.facts[0]!.text, /Saturday 10\/10 at 08:00/);
});

test('the template and its closing never reassure', () => {
  for (const prepared of [de, en]) {
    const briefing = assembleBriefing(exampleTour, prepared, { generatedAt: NOW, sentences: templateSentences(prepared.facts), method: 'template', model: null, fallbackReason: null });
    assert.ok(!reassures(briefing.text), briefing.text);
    assert.ok(briefing.text.endsWith(CLOSING[prepared.lang]));
    assert.ok(isTourBriefing(briefing));
    assert.equal(briefing.dataAsOf, exampleTour.generatedAt);
  }
});

const ok = (sentences: { text: string; factIds: string[] }[]) => validateSentences({ sentences }, de.facts, 'de');
const allRequired = required(de.facts);
const byId = (id: string) => de.facts.find((entry) => entry.id === id)!;
const covering = allRequired.map((id) => ({ text: byId(id).text, factIds: [id] }));

test('a faithful rephrasing passes', () => {
  const [overview, ...rest] = covering;
  const result = ok([{ text: 'Drei Etappen? Nein: 3 Etappen mit 6,8 km und 983 m Aufstieg, los um 8:00.', factIds: [overview!.factIds[0]!] }, ...rest]);
  assert.equal(result.ok, false, 'spelled numbers are rejected');
  const good = ok([{ text: 'Die Tour hat 3 Etappen mit 6,8 km und 983 m Aufstieg, los geht es um 8:00 am 10.10.', factIds: overview!.factIds }, ...rest]);
  assert.deepEqual(good.ok, true, JSON.stringify(good));
});

test('an invented number falls back', () => {
  const [overview, ...rest] = covering;
  const result = ok([{ text: 'Die Tour hat 3 Etappen mit 7,2 km.', factIds: overview!.factIds }, ...rest]);
  assert.deepEqual(result, { ok: false, reason: 'sentence 1 has unsupported numbers: 7.2' });
});

test('a number from a fact the sentence does not cite is rejected', () => {
  const [overview, ...rest] = covering;
  const result = ok([{ text: 'Sonnenuntergang um 18:53.', factIds: overview!.factIds }, ...rest]);
  assert.equal(result.ok, false);
});

test('reassuring words are rejected in both languages', () => {
  const [overview, ...rest] = covering;
  assert.match((ok([{ text: 'Die Tour ist sicher machbar.', factIds: overview!.factIds }, ...rest]) as { reason: string }).reason, /reassures/);
  assert.match((ok([{ text: 'Völlig ungefährlich.', factIds: overview!.factIds }, ...rest]) as { reason: string }).reason, /reassures/);
  const english = validateSentences({ sentences: [{ text: 'The route is safe.', factIds: [en.facts[0]!.id] }] }, en.facts, 'en');
  assert.equal(english.ok, false);
  assert.ok(!reassures('Versicherter Steig'));
});

test('dropping a required fact or citing an unknown one fails', () => {
  assert.match((ok(covering.slice(1)) as { reason: string }).reason, /required facts missing: f1/);
  assert.match((ok([...covering, { text: 'Extra.', factIds: ['f99'] }]) as { reason: string }).reason, /cites no known facts/);
  assert.equal(validateSentences({ nope: true }, de.facts, 'de').ok, false);
  assert.equal(validateSentences(null, de.facts, 'de').ok, false);
});

test('numbers compare across leading zeros, comma and minus sign', () => {
  assert.deepEqual(numbersIn('um 08:05, 1,5 km, −3 °C, 10.10., 07:00-22:00'), ['8:5', '1.5', '-3', '10.10', '7:0', '22:0']);
});

test('speech chunks stay within the limit and keep dates and decimals whole', () => {
  const text = assembleBriefing(exampleTour, de, { generatedAt: NOW, sentences: templateSentences(de.facts), method: 'template', model: null, fallbackReason: null }).text;
  const chunks = speechChunks(text, 600);
  assert.ok(chunks.length >= 3);
  assert.ok(chunks.every((chunk) => chunk.length <= 600));
  assert.equal(chunks.join(' '), text);
  assert.ok(chunks.some((chunk) => chunk.includes('Samstag, 10.10. um 08:00')));
  assert.deepEqual(speechChunks('Etwa 1.5 km. Then on.', 10), ['Etwa 1.5', 'km.', 'Then on.']);
});

test('sources missing for the same reason share one gap', () => {
  const horizon = (id: string, model: string) => ({
    id, kind: 'weather' as const, provider: { id: 'open-meteo', name: 'Open-Meteo' }, model: { id, name: model }, product: 'ensemble' as const,
    synthetic: false, checkedAt: '2026-10-09T18:05:00Z', coverage: { extent: 'none' as const, intervals: [] },
    status: 'not_checked' as const, issuedAt: null, valid: null, detail: 'Abfahrt außerhalb des Prognosehorizonts.',
  });
  const tour: Tour = { ...exampleTour, evidence: [...exampleTour.evidence, horizon('ev-ch1', 'ICON-CH1-EPS'), horizon('ev-d2', 'ICON-D2-EPS')] };
  const gaps = prepareBriefing(tour, { lang: 'de', now: NOW }).facts.filter((entry) => entry.topic === 'gap' && entry.text.includes('Prognosehorizont'));
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0]!.text, 'Nicht geprüft: Wetter, ICON-CH1-EPS, ICON-D2-EPS (Open-Meteo). Abfahrt außerhalb des Prognosehorizonts.');
  assert.deepEqual(gaps[0]!.sourceIds, ['ev-ch1', 'ev-d2']);
});
