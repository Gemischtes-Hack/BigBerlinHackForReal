import { readFileSync } from 'node:fs';
import { answer, detectLang, headsUp, plannedAt, readStored, stageView } from '@wander/offline/companion';
import { describe, expect, it } from 'vitest';
import { keschForCompanion, type KeschDocument } from './kesch.ts';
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
  it('has at least 40 scenarios over all four stages', () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(40);
    expect(new Set(SCENARIOS.map((scenario) => scenario.stage))).toEqual(new Set([1, 2, 3, 4]));
  });

  for (const scenario of SCENARIOS) {
    it(`stage ${scenario.stage}, km ${scenario.km}: ${scenario.question}`, () => {
      const { view, situation } = at(scenario.stage, scenario.km, detectLang(scenario.question));
      const result = answer(scenario.command, view.tour, situation, view.extras);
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
