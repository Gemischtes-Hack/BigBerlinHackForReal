import { describe, expect, it } from 'vitest';
import { assignLanes, distanceAtTime, hazardsAt, measureLine, momentAt, nearestOnLine, placeMarkers, severityIntervals } from './geometry.ts';
import type { Hazard, LngLat } from './model.ts';
import { example, overlapping } from './testing.ts';

const line: LngLat[] = [
  [7.7, 46.0],
  [7.7, 46.01],
  [7.72, 46.01],
];

describe('measureLine', () => {
  it('scales vertex distances to the stated stage length', () => {
    const measured = measureLine(line, 3000);
    expect(measured.at[0]).toBe(0);
    expect(measured.at.at(-1)).toBeCloseTo(3000, 6);
    expect(measured.totalM).toBe(3000);
  });

  it('measures great-circle length when no length is stated', () => {
    // 0.01° of latitude is about 1 112 m.
    expect(measureLine(line.slice(0, 2)).totalM).toBeCloseTo(1112, -1);
  });
});

describe('nearestOnLine', () => {
  it('reports the distance along the line and the pixel offset', () => {
    const projected = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ];
    const hit = nearestOnLine(projected, [0, 1000, 2000], { x: 40, y: 7 });
    expect(hit?.distanceM).toBeCloseTo(400);
    expect(hit?.offsetPx).toBeCloseTo(7);
  });
});

describe('momentAt on the shared example', () => {
  const tour = example();
  const [first, , third] = tour.stages;

  it('takes time from the timed profile and weather from the nearest sample', () => {
    const a = first!.profile[3]!;
    const b = first!.profile[4]!;
    const between = momentAt(first!, (a.distanceM + b.distanceM) / 2 - 1);
    expect(Date.parse(between.at)).toBeGreaterThan(Date.parse(a.at));
    expect(Date.parse(between.at)).toBeLessThan(Date.parse(b.at));
    expect(between.elevationM).toBeCloseTo((a.elevationM + b.elevationM) / 2, 0);
    // Nearest sample, not a blend of the two.
    expect(between.weather).toEqual(a.weather);
  });

  it('returns sample values exactly at a sample', () => {
    const sample = first!.profile[10]!;
    expect(momentAt(first!, sample.distanceM)).toMatchObject({ at: sample.at, elevationM: sample.elevationM, weather: sample.weather });
  });

  it('keeps weather unknown where the source has no coverage, and still names the source', () => {
    const moment = momentAt(third!, 1200);
    expect(moment.weather.values).toBeNull();
    expect(moment.weather.evidenceId).toBe('ev-weather-a');
    expect(moment.at).toMatch(/Z$/);
  });

  it('clamps to the stage', () => {
    expect(momentAt(first!, -10).distanceM).toBe(0);
    expect(momentAt(first!, 1e9)).toMatchObject({ distanceM: first!.distanceM, at: first!.arrivalAt });
  });

  it('inverts the timed profile for playback', () => {
    const sample = first!.profile[12]!;
    expect(distanceAtTime(first!.profile, Date.parse(sample.at))).toBeCloseTo(sample.distanceM, 6);
    expect(distanceAtTime(first!.profile, 0)).toBe(0);
    expect(distanceAtTime(first!.profile, Date.parse(first!.arrivalAt) + 1e7)).toBe(first!.distanceM);
  });
});

describe('hazard intervals', () => {
  const hazards = overlapping().stages[0]!.hazards;
  const ids = (list: readonly Hazard[]) => list.map((h) => h.id);

  it('finds every interval containing a distance', () => {
    expect(ids(hazardsAt(hazards, 1500))).toEqual(['ice', 'snow', 'steep']);
    expect(ids(hazardsAt(hazards, 2500))).toEqual(['cold']);
  });

  it('merges overlaps into the highest severity', () => {
    expect(severityIntervals(hazards)).toEqual([
      { fromM: 0, toM: 2100, severity: 'hazard' },
      { fromM: 2100, toM: 3003, severity: 'caution' },
    ]);
  });

  it('gives overlapping intervals their own lane', () => {
    const lanes = assignLanes(hazards);
    expect([lanes.get('ice'), lanes.get('snow'), lanes.get('steep'), lanes.get('cold')]).toEqual([0, 1, 2, 0]);
  });

  const alongRoute = (a: number, b: number) => Math.abs(a - b);

  it('spreads close markers apart inside their own intervals', () => {
    const placed = placeMarkers(hazards, alongRoute, 300, 10);
    expect(Math.abs(placed.get('steep')! - placed.get('snow')!)).toBeGreaterThanOrEqual(300);
    for (const h of hazards) {
      expect(placed.get(h.id)).toBeGreaterThanOrEqual(h.fromM);
      expect(placed.get(h.id)).toBeLessThanOrEqual(h.toM);
    }
  });

  it('leaves markers at the middle of their interval when nothing is close', () => {
    const placed = placeMarkers([hazards[0]!, hazards[3]!], alongRoute, 300, 10);
    expect(placed.get('ice')).toBe(850);
    expect(placed.get('cold')).toBe(2551.5);
  });

  it('separates by the given measure rather than by distance along the route', () => {
    // A winding stretch: four metres of trail advance only one unit on screen.
    const apparent = (a: number, b: number) => Math.abs(a - b) / 4;
    const placed = placeMarkers([hazards[0]!, hazards[1]!], apparent, 150, 10);
    expect(apparent(placed.get('ice')!, placed.get('snow')!)).toBeGreaterThanOrEqual(150);
  });

  it('keeps inseparable markers inside their intervals', () => {
    const placed = placeMarkers([hazards[1]!, hazards[2]!], alongRoute, 5000, 10);
    expect(placed.get('snow')).toBe(1300);
    expect(placed.get('steep')).toBe(2100);
  });
});
