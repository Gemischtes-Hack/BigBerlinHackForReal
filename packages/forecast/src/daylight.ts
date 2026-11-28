import { LIMITS } from './limits.ts';
import { solarDay } from './solar.ts';
import { MS_PER_MINUTE, localDate, toInstant, utcMidnight } from './time.ts';
import type { Timeline } from './timeline.ts';
import type { AvailableEvidence, Coverage, Instant, Tour } from '@wander/contracts';

export const DAYLIGHT_EVIDENCE_ID = 'ev-forecast-daylight';

export interface DaylightCheck {
  evidenceId: string;
  /** Local date of the departure. */
  date: string;
  sunriseAt: Instant;
  sunsetAt: Instant;
  sunriseMs: number;
  sunsetMs: number;
  startsBeforeSunrise: boolean;
  /** Whole minutes between arrival and sunset, rounded down. Negative after sunset. */
  reserveMin: number;
  /** Not before sunrise and at least 60 minutes reserve. */
  ok: boolean;
}

export function fullCoverage(tour: Tour): Coverage {
  return {
    extent: 'full',
    intervals: tour.stages.map((stage) => ({ stageId: stage.id, fromM: 0, toM: stage.distanceM })),
  };
}

export function daylightEvidence(tour: Tour, checkedAtMs: number): AvailableEvidence {
  const at = toInstant(checkedAtMs);
  return {
    id: DAYLIGHT_EVIDENCE_ID,
    kind: 'daylight',
    provider: { id: 'wander', name: 'Wander (berechnet)' },
    model: { id: 'noaa-solar-calculator', name: 'NOAA-Sonnenstandsformeln' },
    product: 'computed',
    synthetic: false,
    checkedAt: at,
    coverage: fullCoverage(tour),
    status: 'ok',
    issuedAt: at,
    valid: { from: at, until: null },
    detail: 'Geometrischer Horizont. Abschattung durch Berge ist nicht berücksichtigt.',
  };
}

/** Sunrise at the start point on the departure date, sunset at the end point on the arrival date. */
export function checkDaylight(tour: Tour, timeline: Timeline): DaylightCheck {
  const first = timeline.points[0];
  const last = timeline.points[timeline.points.length - 1];
  if (first === undefined || last === undefined) throw new Error(`Tour "${tour.id}" has no profile`);

  const date = localDate(timeline.departureMs, tour.timeZone);
  const arrivalDate = localDate(timeline.arrivalMs, tour.timeZone);
  const sunriseMs = solarDay(utcMidnight(date), first.position[0], first.position[1]).sunrise;
  const sunsetMs = solarDay(utcMidnight(arrivalDate), last.position[0], last.position[1]).sunset;
  const reserveMin = Math.floor((sunsetMs - timeline.arrivalMs) / MS_PER_MINUTE);
  const startsBeforeSunrise = timeline.departureMs < sunriseMs;

  return {
    evidenceId: DAYLIGHT_EVIDENCE_ID,
    date,
    sunriseAt: toInstant(sunriseMs),
    sunsetAt: toInstant(sunsetMs),
    sunriseMs,
    sunsetMs,
    startsBeforeSunrise,
    reserveMin,
    ok: !startsBeforeSunrise && sunsetMs - timeline.arrivalMs >= LIMITS.daylightReserveMin * MS_PER_MINUTE,
  };
}
