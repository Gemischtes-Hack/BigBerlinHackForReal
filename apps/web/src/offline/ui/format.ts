import { localTime } from '@wander/contracts';

/** en-GB formatting. Tour times use the route's zone; device events use the device's zone. */

const numberFormat = (digits: number) => new Intl.NumberFormat('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });

/** Decimal point, at most one fraction digit. */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 }).format(value);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${numberFormat(0).format(bytes / 1024)} kB`;
  if (bytes < 1024 ** 3) return `${numberFormat(1).format(bytes / 1024 ** 2)} MB`;
  return `${numberFormat(1).format(bytes / 1024 ** 3)} GB`;
}

export function formatKm(metres: number): string {
  return `${numberFormat(1).format(metres / 1000)} km`;
}

export function formatMetres(metres: number): string {
  return `${numberFormat(0).format(metres)} m`;
}

/** Date and time with the zone abbreviation, e.g. 17/10/2026, 07:30 CEST. */
export function formatInstant(instant: string | undefined, timeZone?: string): string {
  if (!instant || Number.isNaN(Date.parse(instant))) return 'unknown';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(instant));
}

/** 24-hour time in the tour's zone, by the contract's shared rule. */
export function formatClock(instant: string, timeZone: string): string {
  return localTime(instant, timeZone).time;
}

export function zoneAbbreviation(instant: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, timeZoneName: 'short' }).formatToParts(new Date(instant));
  return parts.find((part) => part.type === 'timeZoneName')?.value ?? timeZone;
}

/** "3 hours ago", "in 2 days". */
export function formatAge(ms: number | undefined): string {
  if (ms === undefined) return 'age unknown';
  const relative = new Intl.RelativeTimeFormat('en-GB', { numeric: 'always' });
  const minutes = Math.round(ms / 60_000);
  if (Math.abs(minutes) < 60) return relative.format(-minutes, 'minute');
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 48) return relative.format(-hours, 'hour');
  return relative.format(-Math.round(hours / 24), 'day');
}
