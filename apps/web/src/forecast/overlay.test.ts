import { describe, expect, it } from 'vitest';
import planned from '../../e2e/forecast/start0.json';
import early from '../../e2e/forecast/start-15.json';
import { forecastTourView, timedHazards, type StartResponse } from './overlay.ts';

const at = (response: unknown) => (response as StartResponse).verdict;

describe('forecast overlay', () => {
  it('walks the example at the assessed departure', () => {
    const tour = forecastTourView(at(planned), undefined, new Date('2026-11-28T15:00:00Z'));
    expect(tour?.stages[0]?.departureAt).toBe('2026-11-29T07:00:00Z');
    expect(tour?.stages[2]?.arrivalAt).toBe(at(planned).timeline.at(-1)?.at);
  });

  it('shows the timed hazard a 15 minute earlier start walks into, on its stage', () => {
    const verdict = at(early);
    expect(verdict.suggested).toBe(false);
    const [darkness] = timedHazards(verdict);
    expect(darkness?.category).toBe('darkness');
    const tour = forecastTourView(verdict, undefined, new Date('2026-11-28T15:00:00Z'));
    const onStage = tour?.stages.find((stage) => stage.id === darkness?.stageId)?.hazards.find((h) => h.id === darkness?.id);
    expect(onStage?.passage.active).toBe(true);
    expect(timedHazards(at(planned))).toHaveLength(0);
  });
});
