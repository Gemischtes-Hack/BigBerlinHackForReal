import { describe, expect, it } from 'vitest';
import { measureLine, momentAt } from './geometry.ts';
import { evidenceFor, hasValues } from './model.ts';
import { buildStandInTour } from './standin.ts';

const tour = buildStandInTour();

describe('stand-in example tour', () => {
  it('is deterministic', () => {
    expect(JSON.stringify(buildStandInTour())).toBe(JSON.stringify(tour));
  });

  it('is labelled synthetic on the tour and on every evidence record', () => {
    expect(tour.synthetic).toBe(true);
    expect(Object.values(tour.evidence).every((e) => e.synthetic)).toBe(true);
  });

  it.each(tour.stages.map((s) => [s.id, s] as const))('%s: geometry, profile and hazards share one distance axis', (_, stage) => {
    const measured = measureLine(stage.coordinates).totalM;
    expect(Math.abs(measured - stage.distanceM)).toBeLessThan(2);
    expect(stage.profile[0]!.distanceM).toBe(0);
    expect(stage.profile.at(-1)!.distanceM).toBe(stage.distanceM);
    expect(stage.profile[0]!.time).toBe(stage.departure);
    expect(stage.profile.at(-1)!.time).toBe(stage.arrival);

    for (let i = 1; i < stage.profile.length; i++) {
      expect(stage.profile[i]!.distanceM).toBeGreaterThan(stage.profile[i - 1]!.distanceM);
      expect(Date.parse(stage.profile[i]!.time)).toBeGreaterThanOrEqual(Date.parse(stage.profile[i - 1]!.time));
    }

    let ascent = 0;
    let descent = 0;
    for (let i = 1; i < stage.profile.length; i++) {
      const rise = stage.profile[i]!.elevationM - stage.profile[i - 1]!.elevationM;
      if (rise > 0) ascent += rise;
      else descent -= rise;
    }
    expect(stage.ascentM).toBe(ascent);
    expect(stage.descentM).toBe(descent);

    for (const hazard of stage.hazards) {
      expect(hazard.fromM).toBeGreaterThanOrEqual(0);
      expect(hazard.toM).toBeLessThanOrEqual(stage.distanceM);
      expect(hazard.toM).toBeGreaterThan(hazard.fromM);
      expect(evidenceFor(tour, hazard.evidenceId)).not.toBeNull();
    }
  });

  it.each(tour.stages.map((s) => [s.id, s] as const))('%s: weather exists exactly when its evidence carries values', (_, stage) => {
    const evidence = evidenceFor(tour, stage.weatherEvidenceId)!;
    for (const sample of stage.profile) expect(sample.weather !== null).toBe(hasValues(evidence.status));
  });

  it('covers checked, unavailable and stale weather', () => {
    expect(tour.stages.map((s) => evidenceFor(tour, s.weatherEvidenceId)!.status)).toEqual(['checked', 'unavailable', 'stale']);
  });

  it('writes a wind-chill interval that its own weather supports', () => {
    const stage = tour.stages[0]!;
    const cold = stage.hazards.find((h) => h.kind === 'wind-chill')!;
    for (let d = cold.fromM; d <= cold.toM; d += 100) {
      expect(momentAt(stage.profile, d).weather!.apparentTemperatureC).toBeLessThan(-10);
    }
    expect(momentAt(stage.profile, cold.fromM - 800).weather!.apparentTemperatureC).toBeGreaterThan(-10);
  });

  it('times the icing window to end where the hiker leaves the interval', () => {
    const stage = tour.stages[0]!;
    const icing = stage.hazards.find((h) => h.kind === 'icing')!;
    expect(icing.window!.to).toBe(momentAt(stage.profile, icing.toM).time);
  });
});
