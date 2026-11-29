import { describe, expect, it } from 'vitest';
import { clock, duration, evidenceLabel, evidenceLine, hazardPassageText, hazardWhere, km, kmRange, metres, precipitation, shortDate, speed, stamp, temperature, unassessedCategories, zoneName } from './format.ts';
import { AFTER_EXPIRY, example } from './testing.ts';

describe('en-GB number formats', () => {
  it('writes distances with a decimal point', () => {
    expect(km(6100)).toBe('6.1');
    expect(kmRange(0, 3500)).toBe('km 0–3.5');
    expect(kmRange(4300, 6100)).toBe('km 4.3–6.1');
  });

  it('groups elevations with commas', () => {
    expect(metres(969)).toBe('969 m');
    expect(metres(1610)).toBe('1,610 m');
  });

  it('writes walking time as hours and minutes', () => {
    expect(duration(4 * 3600 + 54 * 60)).toBe('4:54 h');
    expect(duration(59 * 60 + 40)).toBe('1:00 h');
  });

  it('uses a real minus sign and never shows minus zero', () => {
    expect(temperature(-6.2)).toBe('−6 °C');
    expect(temperature(-0.3)).toBe('0 °C');
    expect(temperature(3.6)).toBe('4 °C');
  });

  it('writes wind and precipitation in the displayed units', () => {
    expect(speed(34.2)).toBe('34 km/h');
    expect(precipitation(0.44)).toBe('0.4 mm/h');
  });
});

describe('route-local time', () => {
  const instant = '2026-11-29T08:59:00.000Z';

  it('uses the tour zone, not the zone of the process', () => {
    expect(clock(instant, 'Europe/Zurich')).toBe('09:59');
    expect(clock(instant, 'America/New_York')).toBe('03:59');
    expect(clock('2026-11-28T23:30:00.000Z', 'Europe/Zurich')).toBe('00:30');
  });

  it('writes dates and zone names for the tour zone', () => {
    expect(shortDate(instant, 'Europe/Zurich')).toBe('Sun 29 Nov');
    expect(shortDate('2026-11-29T23:30:00.000Z', 'Europe/Zurich')).toBe('Mon 30 Nov');
    expect(stamp('2026-11-28T17:00:00.000Z', 'Europe/Zurich')).toBe('28 Nov 18:00');
    expect(zoneName(instant, 'Europe/Zurich')).toBe('CET');
    expect(zoneName('2026-07-01T08:00:00.000Z', 'Europe/Zurich')).toBe('CEST');
  });
});

describe('hazards and evidence of the shared example', () => {
  const tour = example();
  const icing = tour.stages[1]!.hazards[0]!;
  const exposure = tour.stages[2]!.hazards[0]!;

  it('writes the stretch and the time window in route time', () => {
    expect(hazardWhere(icing, tour.timeZone)).toBe('km 0.5–1 · until 10:00');
    expect(hazardWhere(exposure, tour.timeZone)).toBe('km 1.5–1.9');
  });

  it('says when the planned walk crosses a timed hazard', () => {
    expect(icing.passage.active).toBe(true);
    expect(hazardPassageText(icing, tour.timeZone)).toBe('Planned crossing 09:53–10:06');
    expect(hazardPassageText({ ...icing, passage: { ...icing.passage, active: false } }, tour.timeZone)).toContain('outside the time window');
    expect(hazardPassageText(exposure, tour.timeZone)).toBeNull();
  });

  it('names the categories that could not be judged', () => {
    expect(unassessedCategories(tour.stages[2]!.unassessed[0]!)).toBe('Storm, Thunderstorm, Heat, Cold, Fog, Fresh snow, Rain on snow, Icing');
  });

  it('keeps each source and model apart with its own status', () => {
    expect(evidenceLine(tour.evidence['ev-weather-a']!, tour.timeZone)).toBe(
      'Wander Beispieldaten · Beispielmodell A · Single run · as of 9 Oct 17:00 · partly checked',
    );
    expect(evidenceLine(tour.evidence['ev-weather-b']!, tour.timeZone)).toBe('Wander Beispieldaten · Beispielmodell B · Ensemble · not checked');
    expect(evidenceLabel(tour.evidence['ev-terrain']!)).toBe('checked');
  });

  it('reads expired forecasts as stale, and sources without expiry as checked', () => {
    const later = example(AFTER_EXPIRY);
    expect(evidenceLabel(later.evidence['ev-weather-a']!)).toBe('out of date');
    expect(evidenceLabel(later.evidence['ev-weather-b']!)).toBe('not checked');
    expect(evidenceLabel(later.evidence['ev-terrain']!)).toBe('checked');
  });
});
