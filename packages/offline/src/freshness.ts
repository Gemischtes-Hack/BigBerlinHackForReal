/**
 * Time arithmetic for stored evidence. A saved tour keeps whatever the provider
 * said when it was snapshotted; whether that is still valid depends on the
 * device clock at the moment of reading, so it is computed and never stored.
 */

export type Freshness =
  /** Now lies inside the valid interval. */
  | 'current'
  /** The valid interval has ended. The value is shown, marked as outdated. */
  | 'stale'
  /** The valid interval has not begun. */
  | 'upcoming'
  /** No valid interval was recorded. */
  | 'unknown';

export interface ValidInterval {
  validFrom?: string | undefined;
  validTo?: string | undefined;
}

function parse(instant: string | undefined): number | undefined {
  if (instant === undefined) return undefined;
  const ms = Date.parse(instant);
  return Number.isNaN(ms) ? undefined : ms;
}

export function freshnessOf(interval: ValidInterval, now: Date): Freshness {
  const from = parse(interval.validFrom);
  const to = parse(interval.validTo);
  if (from === undefined && to === undefined) return 'unknown';
  if (to !== undefined && now.getTime() > to) return 'stale';
  if (from !== undefined && now.getTime() < from) return 'upcoming';
  return 'current';
}

/** Milliseconds since `instant`, or undefined when it is missing or unreadable. Negative when it lies ahead. */
export function ageMs(instant: string | undefined, now: Date): number | undefined {
  const ms = parse(instant);
  return ms === undefined ? undefined : now.getTime() - ms;
}
