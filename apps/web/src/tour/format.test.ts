import { describe, expect, it } from 'vitest';
import { clock, duration, hazardWhere, km, kmRange, metres, precipitation, shortDate, speed, stamp, temperature, zoneName } from './format.ts';
import type { Hazard } from './model.ts';

describe('German number formats', () => {
  it('writes distances with a decimal comma', () => {
    expect(km(6100)).toBe('6,1');
    expect(kmRange(0, 3500)).toBe('km 0–3,5');
    expect(kmRange(4300, 6100)).toBe('km 4,3–6,1');
  });

  it('groups elevations the Swiss way', () => {
    expect(metres(969)).toBe('969 m');
    expect(metres(1610)).toBe('1’610 m');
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
    expect(precipitation(0.44)).toBe('0,4 mm/h');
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
    expect(shortDate(instant, 'Europe/Zurich')).toBe('So 29.11.');
    expect(shortDate('2026-11-29T23:30:00.000Z', 'Europe/Zurich')).toBe('Mo 30.11.');
    expect(stamp('2026-11-28T17:00:00.000Z', 'Europe/Zurich')).toBe('28.11. 18:00');
    expect(zoneName(instant, 'Europe/Zurich')).toBe('MEZ');
    expect(zoneName('2026-07-01T08:00:00.000Z', 'Europe/Zurich')).toBe('MESZ');
  });
});

describe('hazardWhere', () => {
  const base: Hazard = {
    id: 'h',
    kind: 'icing',
    severity: 'hazard',
    fromM: 0,
    toM: 3500,
    window: { from: '2026-11-29T07:00:00.000Z', to: '2026-11-29T09:17:00.000Z' },
    label: 'Glatteis möglich',
    note: null,
    evidenceId: 'e',
  };

  it('joins interval, time window and note', () => {
    expect(hazardWhere(base, 'Europe/Zurich')).toBe('km 0–3,5 · 08:00–10:17 Uhr');
    expect(hazardWhere({ ...base, window: { from: '2026-11-29T10:22:00.000Z', to: null } }, 'Europe/Zurich')).toBe('km 0–3,5 · ab 11:22 Uhr');
    expect(hazardWhere({ ...base, window: null, note: 'Lawinenstufe 3' }, 'Europe/Zurich')).toBe('km 0–3,5 · Lawinenstufe 3');
  });
});
