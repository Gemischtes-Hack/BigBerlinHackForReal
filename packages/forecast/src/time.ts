import type { Instant } from './tour.ts';

export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;

/** Whole-second UTC instant with a trailing Z, as the contract expects. */
export function toInstant(epochMs: number): Instant {
  const rounded = Math.round(epochMs / 1000) * 1000;
  return new Date(rounded).toISOString().replace('.000Z', 'Z');
}

export function toMs(value: Instant | number): number {
  return typeof value === 'number' ? value : Date.parse(value);
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let entry = formatters.get(timeZone);
  if (entry === undefined) {
    entry = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, entry);
  }
  return entry;
}

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

function wallClock(epochMs: number, timeZone: string): WallClock {
  const parts = formatter(timeZone).formatToParts(new Date(epochMs));
  const value = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((p) => p.type === type)?.value);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
    second: value('second'),
  };
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** Calendar date in the zone, YYYY-MM-DD. */
export function localDate(epochMs: number, timeZone: string): string {
  const c = wallClock(epochMs, timeZone);
  return `${c.year}-${pad(c.month)}-${pad(c.day)}`;
}

/** 24-hour wall-clock time in the zone, HH:MM. */
export function localClock(epochMs: number, timeZone: string): string {
  const c = wallClock(epochMs, timeZone);
  return `${pad(c.hour)}:${pad(c.minute)}`;
}

function zoneOffsetMs(epochMs: number, timeZone: string): number {
  const c = wallClock(epochMs, timeZone);
  const asUtc = Date.UTC(c.year, c.month - 1, c.day, c.hour, c.minute, c.second);
  return asUtc - Math.floor(epochMs / 1000) * 1000;
}

/**
 * UTC epoch for a local wall-clock time on a local date, using the zone's rules
 * on that date. Times inside a spring-forward gap resolve to the later offset.
 */
export function zonedToUtc(date: string, hour: number, minute: number, timeZone: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const guess = Date.UTC(y, m - 1, d, hour, minute);
  const first = guess - zoneOffsetMs(guess, timeZone);
  return guess - zoneOffsetMs(first, timeZone);
}

/** Calendar arithmetic on YYYY-MM-DD, independent of any zone. */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** UTC midnight of the calendar date, for solar formulas that take a UTC day. */
export function utcMidnight(date: string): number {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
}
