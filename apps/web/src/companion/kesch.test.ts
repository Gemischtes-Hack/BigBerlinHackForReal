import { readFileSync } from 'node:fs';
import { answer, headsUp, plannedAt, readStored, ruleParser, stageView, withNamedPlace } from '@wander/offline/companion';
import { describe, expect, it } from 'vitest';
import type { Evidence, Tour } from '@wander/contracts';
import { KESCH_DOCUMENT_ID, keschForCompanion, keschKeyPois, withSavedForecast, type KeschDocument } from './kesch.ts';
import { SCENARIOS } from './kesch-scenarios.ts';


const raw = JSON.parse(
  readFileSync(new URL('../../public/examples/kesch-trek.tour.json', import.meta.url), 'utf8'),
) as KeschDocument;
const stored = readStored({ document: keschForCompanion(raw), savedAt: raw.generatedAt });
if (stored.state !== 'ready') throw new Error('the Kesch example does not read');
const { tour, extras } = stored;

/** Where and when a scenario is asked: its stage on the planned day, at the planned time for its kilometre. */
function at(stage: number, km: number, lang: 'de' | 'en') {
  const view = stageView(tour, extras, stage - 1);
  const situation = { now: plannedAt(tour, stage - 1, km * 1000), location: null, lang, manualKm: km, savedAt: raw.generatedAt };
  return { view, situation };
}

describe('Kesch-Trek scenarios', () => {
  it('its saved copy in Meine Touren goes by the id inside the file', () => {
    expect((raw as { id?: string }).id).toBe(KESCH_DOCUMENT_ID);
  });

  it('has at least 60 scenarios over all four stages', () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(SCENARIOS.map((scenario) => scenario.stage))).toEqual(new Set([1, 2, 3, 4]));
  });

  for (const scenario of SCENARIOS) {
    it(`stage ${scenario.stage}, km ${scenario.km}: ${scenario.question}`, () => {
      // the app answers in English whatever the question's language
      const { view, situation } = at(scenario.stage, scenario.km, 'en');
      // a place named in the question decides the arrival, as in the companion
      const named = withNamedPlace(scenario.command, scenario.question, view.extras);
      expect(named.command).toEqual(scenario.command);
      const result = answer(named.command, view.tour, { ...situation, target: named.target, ...(named.later ? { targetLater: true } : {}), ...(named.stage ? { targetStage: named.stage } : {}), question: scenario.question }, view.extras);
      const text = [result.title, ...result.lines].join('\n');
      for (const fact of scenario.facts) expect(text).toMatch(new RegExp(fact));
      // answers describe what is saved; they never call anything safe
      expect([text, ...result.gaps].join('\n')).not.toMatch(/\bsafe\b|\bsicher\b/i);
      if (scenario.command.befehl === 'notfall') expect(result.emergency).toBeDefined();
      else expect(result.focus?.here.position).toHaveLength(2);
      // a stage answer stays on its day
      expect(text).not.toMatch(/after midnight|nach Mitternacht/);
    });
  }
});

describe('Kesch-Trek peaks', () => {
  it('stores the named summits up to 6 km off the route, one per name', () => {
    const labels = (extras.landmarks ?? []).filter((mark) => mark.kind === 'peak').map((mark) => mark.label);
    expect(labels.length).toBeGreaterThan(120);
    expect(new Set(labels).size).toBe(labels.length);
    for (const name of ['Piz Kesch', 'Piz Grialetsch', 'Scalettahorn', 'Schwarzhorn', 'Piz Vadret', 'Flüela Wisshorn']) expect(labels).toContain(name);
  });

  it('names the peak on the asked side with OpenStreetMap as its source', () => {
    const question = 'Which mountain is ahead?';
    const { view, situation } = at(2, 10, 'en');
    const result = answer({ befehl: 'position', was: 'gipfel' }, view.tour, { ...situation, question }, view.extras);
    expect(result.lines[0]).toBe('Piz Kesch (3418 m), 5.3 km to the south-west.');
    expect(result.lines.at(-1)).toBe('Walking south-west (direction of the route at km 10).');
    expect(result.sources.map((source) => source.label).join(' ')).toMatch(/OpenStreetMap/);
    expect(result.gaps.join(' ')).toMatch(/OpenStreetMap/);
    expect(result.focus?.pins[0]?.label).toBe('Piz Kesch');
  });
});

describe('Kesch-Trek heads-ups', () => {
  it('names the stretch without coverage on stage 2 before it comes', () => {
    const { view, situation } = at(2, 7, 'en');
    const notes = headsUp(view.tour, situation, view.extras);
    expect(notes.some((note) => note.kind === 'coverage' && /No mobile coverage km 8\.7–10\.3/.test(note.text))).toBe(true);
  });

  it('warns about the steep stretch at the start of stage 2', () => {
    const { view, situation } = at(2, 0.5, 'en');
    expect(headsUp(view.tour, situation, view.extras).some((note) => note.kind === 'hazard')).toBe(true);
  });

  it('a late start of stage 1 gets the thin daylight reserve', () => {
    const { view, situation } = at(1, 0, 'en');
    expect(headsUp(view.tour, situation, view.extras).some((note) => note.kind === 'dusk')).toBe(true);
  });

  it('never calls anything safe', () => {
    for (const stage of [1, 2, 3, 4])
      for (const km of [0, 2, 5, 8, 12]) {
        const { view, situation } = at(stage, km, 'en');
        for (const note of headsUp(view.tour, situation, view.extras)) expect(note.text).not.toMatch(/\bsafe\b/i);
      }
  });
});

describe('Kesch-Trek chips', () => {
  it('every kept chip answers on its stage, on that day', async () => {
    const { CHIPS_BY_STAGE } = await import('./kesch-chips.ts');
    for (const [stage, chips] of Object.entries(CHIPS_BY_STAGE)) {
      expect(chips.length).toBeGreaterThanOrEqual(3);
      for (const chip of chips) {
        const { view, situation } = at(Number(stage), 2, 'en');
        const named = withNamedPlace(chip.command, chip.label, view.extras);
        const result = answer(named.command, view.tour, { ...situation, target: named.target }, view.extras);
        expect(result.lines.length, chip.label).toBeGreaterThan(0);
        expect(result.lines.join(' ')).not.toMatch(/after midnight/);
      }
    }
  });
});

/** QA findings: the fixed rules' reading of the sentence, the named place, then the answer. */
function ruled(question: string, stage: number, km: number): string {
  const { view, situation } = at(stage, km, 'en');
  const named = withNamedPlace(ruleParser(question), question, view.extras);
  const result = answer(named.command, view.tour, { ...situation, target: named.target, ...(named.later ? { targetLater: true } : {}), ...(named.stage ? { targetStage: named.stage } : {}), question }, view.extras);
  return [result.title, ...result.lines].join('\n');
}

describe('named places (QA-01, QA-05)', () => {
  it('"How far to the Kesch hut?" at the start of stage 2 goes to the Kesch hut, not the hut just left', () => {
    const text = ruled('How far to the Kesch hut?', 2, 0);
    expect(text).toMatch(/Chamanna digl Kesch: 13\.5 km/);
    expect(text).not.toMatch(/Grialetsch/);
    expect(ruled('wie weit isses noch bis zur hütte', 2, 0)).toMatch(/Chamanna digl Kesch: 13\.5 km/);
  });

  it("a hut or pass of the next stage is named as such, with today's part first", () => {
    for (const question of ["Chamanna d'Es-cha wie weit", 'Wie viele Höhenmeter noch bis Es-cha?']) {
      const text = ruled(question, 2, 0);
      expect(text).toMatch(/Chamanna d'Es-cha CAS is on the next stage: .* via Keschhütte/);
      expect(text).not.toMatch(/^13\.5 km left/m);
    }
    expect(ruled('Albula pass how far', 3, 2)).toMatch(/Albulapass is on the next stage/);
    // two stages ahead: said, not swapped for today's hut (QA-01)
    expect(ruled('Albula pass how far', 2, 0)).toMatch(/Albulapass is on stage 4/);
  });
});

describe('stops and places named on the way (QA-37, QA-09)', () => {
  it('the last train from Preda names the station on stage 4 with its last departure, not the buses nearby', () => {
    const text = ruled('Wann fährt der letzte Zug ab Preda?', 2, 3);
    expect(text).toMatch(/Preda \(Bahnhof\) is on stage 4/);
    expect(text).toMatch(/last at 22:33 towards St\. Moritz/);
    expect(text).not.toMatch(/Dischma/);
    expect(ruled('When is the last train from Preda?', 3, 2)).toMatch(/Preda \(Bahnhof\) is on the next stage/);
  });

  it('a pass or hut the rules cannot read is answered as the way there', () => {
    expect(ruled('Wo ist der Scalettapass?', 2, 3)).toMatch(/Scalettapass \(2606 m, km 5\.2\): 2\.2 km/);
    expect(ruled('when r we at the chamanna digl kesch', 2, 3)).toMatch(/Chamanna digl Kesch: 10\.5 km/);
    // no place named: still out of scope
    expect(ruled('Wo ist der Bäcker?', 2, 3)).toMatch(/That is not what I am for/);
  });
});

describe('ranges read cleanly (QA-12)', () => {
  it('no "km 7–7" and no "17:00–17:00" in any stage\'s hazard list', () => {
    for (const stage of [1, 2, 3, 4])
      for (const question of ['Gibt es gefährliche Stellen?', 'Any dangerous spots ahead?']) {
        const text = ruled(question, stage, 0);
        expect(text).not.toMatch(/km (\d+(?:[.,]\d)?)–\1(?![\d.,])/);
        expect(text).not.toMatch(/(\d\d:\d\d)–\1/);
      }
  });
});

describe('metres up and down from one source with the map (QA-29)', () => {
  it("a whole stage gives the stage's stored ascent and descent, as the map shows them", () => {
    for (const stage of [1, 2, 3, 4]) {
      const { ascentM, descentM } = tour.stages[stage - 1]!;
      expect(ruled('How far is it still?', stage, 0)).toMatch(new RegExp(`${ascentM} m up, ${descentM} m down`));
    }
  });
});

describe('Kesch-Trek forecast saved offline', () => {
  const pois = keschKeyPois(raw);
  const source = (id: string, name: string, product: 'ensemble' | 'deterministic'): Evidence => ({
    id, kind: 'weather', provider: { id: 'meteoswiss', name: 'MeteoSwiss' }, model: { id, name }, product, synthetic: false,
    checkedAt: '2026-11-29T10:05:00Z', coverage: { extent: 'full', intervals: tour.stages.map((stage) => ({ stageId: stage.id, fromM: 0, toM: stage.distanceM })) },
    status: 'ok', issuedAt: '2026-11-29T10:00:00Z', valid: { from: '2026-11-29T10:00:00Z', until: '2026-12-04T00:00:00Z' }, detail: null,
  });
  // the copy saved while online: a forecast point at Scalettapass from two models
  const scaletta = pois.find((poi) => poi.name === 'Scalettapass');
  const stage2 = tour.stages[1]!;
  const sample = stage2.profile.reduce((best, next) => Math.abs(next.distanceM - (scaletta?.distanceM ?? 0)) < Math.abs(best.distanceM - (scaletta?.distanceM ?? 0)) ? next : best);
  const saved = {
    ...tour,
    evidence: [...tour.evidence, source('ev-ch1', 'ICON-CH1', 'deterministic'), source('ev-ecmwf', 'ECMWF ENS', 'ensemble')],
    weatherSnapshots: [
      { stageId: stage2.id, distanceM: sample.distanceM, at: sample.at, evidenceId: 'ev-ch1', temperatureC: 4, windKmh: 35, windType: 'gust' as const, precipitationMmPerH: 0 },
      { stageId: stage2.id, distanceM: sample.distanceM, at: sample.at, evidenceId: 'ev-ecmwf', temperatureC: 3, windKmh: 30, windType: 'gust' as const, precipitationMmPerH: 0.1 },
    ],
  } satisfies Tour;

  it('names huts and passes on the route as forecast points', () => {
    expect(scaletta).toMatchObject({ kind: 'saddle', stageId: 'stage-2' });
    expect(pois.every((poi) => poi.offRouteM <= 200)).toBe(true);
  });

  it('answers the weather at the next pass from the saved copy, each model with its issue time', () => {
    const merged = readStored({ document: withSavedForecast(keschForCompanion(raw), saved), savedAt: '2026-11-29T10:06:00Z' });
    if (merged.state !== 'ready') throw new Error('the merged Kesch copy does not read');
    const view = stageView(merged.tour, merged.extras, 1);
    const situation = { now: plannedAt(merged.tour, 1, 3000), location: null, lang: 'en' as const, manualKm: 3 };
    const result = answer({ befehl: 'wetter', wann: 'spaeter' }, view.tour, situation, view.extras);
    expect(result.lines[0]).toMatch(/^At Scalettapass \(~\d\d\/\d\d, \d\d:\d\d|^At Scalettapass \(~\d\d:\d\d/);
    expect(result.lines[0]).toMatch(/4 °C, wind gusts 35 km\/h, 0 mm\/h · ICON-CH1 · issued/);
    expect(result.lines[1]).toMatch(/^ECMWF ENS: 3 °C, wind gusts 30 km\/h \(ensemble median\)/);
    expect(result.gaps.join('\n')).toMatch(/Forecast saved with the tour, fetched 29\/11/);
  });

  it('without a saved forecast says how to get one', () => {
    const { view, situation } = at(2, 3, 'en');
    const result = answer({ befehl: 'wetter', wann: 'spaeter' }, view.tour, situation, view.extras);
    expect(result.lines.join('\n')).toMatch(/save the tour while online/);
    expect(JSON.stringify(raw)).not.toMatch(/loads the forecast live/);
  });
});
