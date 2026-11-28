import { describe, expect, it } from 'vitest';
import { TOUR_SCHEMA_VERSION } from '@wander/contracts';
import { loadExampleTour, readTour } from './source.ts';
import { WHILE_VALID, exampleWithPois } from './testing.ts';

describe('reading tour documents', () => {
  it('opens the shared example as partial and groups hazards and gaps per stage', () => {
    const loaded = loadExampleTour('shared', WHILE_VALID);
    if (!loaded.ok) throw new Error(loaded.problem.explanation);
    const { tour } = loaded;
    expect(tour.outcome).toBe('partial');
    expect(tour.synthetic).toBe(true);
    expect(tour.stages.map((s) => s.hazards.map((h) => h.id))).toEqual([[], ['hazard-icing'], ['hazard-exposure']]);
    expect(tour.stages.map((s) => s.unassessed.length)).toEqual([0, 0, 1]);
    expect(tour.evidence['ev-weather-b']!.statusNow).toBe('unavailable');
  });

  it('opens the complete variant', () => {
    const loaded = loadExampleTour('complete', WHILE_VALID);
    expect(loaded.ok && loaded.tour.outcome).toBe('complete');
  });

  it('explains an incompatible version in German instead of showing a tour', () => {
    const loaded = loadExampleTour('incompatible');
    expect(loaded.ok).toBe(false);
    if (loaded.ok) return;
    expect(loaded.problem.kind).toBe('incompatible');
    expect(loaded.problem.explanation).toMatch(/Version/);
    expect(loaded.problem.details.join(' ')).toContain(`Unterstützt: wander.tour ${TOUR_SCHEMA_VERSION}`);
  });

  it('reports a document that breaks the contract, with paths, and never throws', () => {
    const loaded = readTour({ schema: 'wander.tour', schemaVersion: '1.0.0', stages: [] });
    expect(loaded.ok).toBe(false);
    if (loaded.ok) return;
    expect(loaded.problem.kind).toBe('invalid');
    expect(loaded.problem.details.length).toBeGreaterThan(0);
    expect(readTour(null).ok).toBe(false);
  });

  it('groups places per stage in route order and reads 1.0 tours without places', () => {
    const tour = exampleWithPois();
    expect(tour.stages[0]!.pois.map((poi) => poi.id)).toEqual(['poi-b', 'poi-a']);
    expect(tour.stages[1]!.pois).toEqual([]);
    const plain = loadExampleTour('shared', WHILE_VALID);
    if (!plain.ok) throw new Error(plain.problem.explanation);
    expect(plain.tour.stages.every((stage) => stage.pois.length === 0)).toBe(true);
  });
});
