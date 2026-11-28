import { describe, expect, it } from 'vitest';
import {
  assignLanes,
  distanceAtTime,
  hazardsAt,
  measureLine,
  momentAt,
  nearestOnLine,
  placeMarkers,
  positionAt,
  severityIntervals,
  sliceLine,
} from './geometry.ts';
import type { Hazard, LngLat, ProfileSample, Weather } from './model.ts';

const line: LngLat[] = [
  [7.7, 46.0],
  [7.7, 46.01],
  [7.72, 46.01],
];

const hazard = (id: string, fromM: number, toM: number, severity: Hazard['severity'] = 'hazard'): Hazard => ({
  id,
  kind: 'other',
  severity,
  fromM,
  toM,
  window: null,
  label: id,
  note: null,
  evidenceId: 'e',
});

const weather = (temperatureC: number): Weather => ({
  temperatureC,
  apparentTemperatureC: temperatureC - 4,
  windKmh: 10,
  gustKmh: 20,
  precipitationMmH: 0,
  freezingLevelM: 1500,
});

const profile: ProfileSample[] = [
  { distanceM: 0, elevationM: 1600, time: '2026-11-29T07:00:00.000Z', weather: weather(-2) },
  { distanceM: 1000, elevationM: 1800, time: '2026-11-29T07:40:00.000Z', weather: weather(-4) },
  { distanceM: 2000, elevationM: 1900, time: '2026-11-29T08:10:00.000Z', weather: null },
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

describe('positionAt and sliceLine', () => {
  const measured = measureLine(line);

  it('returns the ends for distances outside the line', () => {
    expect(positionAt(measured, -50)).toEqual(line[0]);
    expect(positionAt(measured, 1e9)).toEqual(line[2]);
  });

  it('interpolates inside a segment', () => {
    const [lng, lat] = positionAt(measured, measured.at[1]! / 2);
    expect(lng).toBeCloseTo(7.7, 9);
    expect(lat).toBeCloseTo(46.005, 9);
  });

  it('keeps interior vertices and interpolated ends', () => {
    const slice = sliceLine(measured, 500, measured.at[1]! + 300);
    expect(slice).toHaveLength(3);
    expect(slice[1]).toEqual(line[1]);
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

describe('momentAt', () => {
  it('interpolates elevation, arrival time and weather between samples', () => {
    const moment = momentAt(profile, 500);
    expect(moment.elevationM).toBe(1700);
    expect(moment.time).toBe('2026-11-29T07:20:00.000Z');
    expect(moment.weather?.temperatureC).toBe(-3);
  });

  it('keeps weather unknown next to a sample without evidence', () => {
    expect(momentAt(profile, 1500).weather).toBeNull();
    expect(momentAt(profile, 1500).elevationM).toBe(1850);
  });

  it('clamps to the stage', () => {
    expect(momentAt(profile, -10).distanceM).toBe(0);
    expect(momentAt(profile, 9999).time).toBe('2026-11-29T08:10:00.000Z');
  });
});

describe('distanceAtTime', () => {
  it('inverts the timed profile', () => {
    expect(distanceAtTime(profile, Date.parse('2026-11-29T07:20:00.000Z'))).toBe(500);
    expect(distanceAtTime(profile, Date.parse('2026-11-29T06:00:00.000Z'))).toBe(0);
    expect(distanceAtTime(profile, Date.parse('2026-11-29T12:00:00.000Z'))).toBe(2000);
  });
});

describe('hazard intervals', () => {
  const hazards = [hazard('ice', 0, 3500), hazard('snow', 2600, 4300), hazard('steep', 2700, 4300, 'caution'), hazard('cold', 4300, 6100, 'caution')];

  it('finds every interval containing a distance', () => {
    expect(hazardsAt(hazards, 3000).map((h) => h.id)).toEqual(['ice', 'snow', 'steep']);
    expect(hazardsAt(hazards, 5000).map((h) => h.id)).toEqual(['cold']);
  });

  it('merges overlaps into the highest severity', () => {
    expect(severityIntervals(hazards)).toEqual([
      { fromM: 0, toM: 4300, severity: 'hazard' },
      { fromM: 4300, toM: 6100, severity: 'caution' },
    ]);
  });

  it('gives overlapping intervals their own lane', () => {
    const lanes = assignLanes(hazards);
    expect(lanes.get('ice')).toBe(0);
    expect(lanes.get('snow')).toBe(1);
    expect(lanes.get('steep')).toBe(2);
    expect(lanes.get('cold')).toBe(0);
  });

  const alongRoute = (a: number, b: number) => Math.abs(a - b);

  it('spreads close markers apart inside their own intervals', () => {
    const placed = placeMarkers(hazards, alongRoute, 600, 25);
    const snow = placed.get('snow')!;
    const steep = placed.get('steep')!;
    expect(Math.abs(steep - snow)).toBeGreaterThanOrEqual(600);
    for (const h of hazards) {
      expect(placed.get(h.id)).toBeGreaterThanOrEqual(h.fromM);
      expect(placed.get(h.id)).toBeLessThanOrEqual(h.toM);
    }
  });

  it('leaves markers at the middle of their interval when nothing is close', () => {
    const placed = placeMarkers(hazards.slice(0, 1).concat(hazards.slice(3)), alongRoute, 600, 25);
    expect(placed.get('ice')).toBe(1750);
    expect(placed.get('cold')).toBe(5200);
  });

  it('separates by the given measure rather than by distance along the route', () => {
    // A winding stretch: four metres of trail advance only one unit on screen.
    const apparent = (a: number, b: number) => Math.abs(a - b) / 4;
    const pair = [hazard('first', 0, 3000), hazard('second', 1000, 4000)];
    const placed = placeMarkers(pair, apparent, 600, 25);
    expect(apparent(placed.get('first')!, placed.get('second')!)).toBeGreaterThanOrEqual(600);
    expect(placed.get('second')! - placed.get('first')!).toBeGreaterThanOrEqual(2400);
  });

  it('keeps inseparable markers inside their intervals', () => {
    const tight = [hazard('a', 1000, 1100), hazard('b', 1050, 1150)];
    const placed = placeMarkers(tight, alongRoute, 600, 25);
    expect(placed.get('a')).toBe(1000);
    expect(placed.get('b')).toBe(1150);
  });
});
