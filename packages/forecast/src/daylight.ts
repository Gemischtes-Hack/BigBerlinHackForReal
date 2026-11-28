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
  /** One entry per hiking day (local departure date). A one-day tour has one. */
  days: DaylightDay[];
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

/** Daylight of one hiking day: the stages that depart on the same local date. */
export interface DaylightDay {
  date: string;
  stageIds: string[];
  departureMs: number;
  arrivalMs: number;
  sunriseMs: number;
  sunsetMs: number;
  reserveMin: number;
}

/**
 * Sunrise at the start point on the departure date, sunset at the end point on
 * the arrival date, for every hiking day. Stages departing on the same local
 * date form one day; a multi-day tour is checked day by day. The top-level
 * fields describe the first sunrise and the day with the least reserve.
 */
export function checkDaylight(tour: Tour, timeline: Timeline): DaylightCheck {
  if (timeline.points.length === 0) throw new Error(`Tour "${tour.id}" has no profile`);

  const days: DaylightDay[] = [];
  for (const stage of timeline.stages) {
    if (stage.to <= stage.from) continue;
    const date = localDate(stage.departureMs, tour.timeZone);
    const current = days[days.length - 1];
    if (current !== undefined && current.date === date) {
      current.stageIds.push(stage.stageId);
      current.arrivalMs = stage.arrivalMs;
      continue;
    }
    days.push({ date, stageIds: [stage.stageId], departureMs: stage.departureMs, arrivalMs: stage.arrivalMs, sunriseMs: 0, sunsetMs: 0, reserveMin: 0 });
  }
  for (const day of days) {
    const stages = timeline.stages.filter((stage) => day.stageIds.includes(stage.stageId));
    const first = timeline.points[stages[0]!.from]!;
    const last = timeline.points[stages[stages.length - 1]!.to - 1]!;
    day.sunriseMs = solarDay(utcMidnight(day.date), first.position[0], first.position[1]).sunrise;
    day.sunsetMs = solarDay(utcMidnight(localDate(day.arrivalMs, tour.timeZone)), last.position[0], last.position[1]).sunset;
    day.reserveMin = Math.floor((day.sunsetMs - day.arrivalMs) / MS_PER_MINUTE);
  }
  const firstDay = days[0]!;
  const tightest = days.reduce((worst, day) => (day.sunsetMs - day.arrivalMs < worst.sunsetMs - worst.arrivalMs ? day : worst), firstDay);
  const startsBeforeSunrise = days.some((day) => day.departureMs < day.sunriseMs);

  return {
    evidenceId: DAYLIGHT_EVIDENCE_ID,
    date: firstDay.date,
    sunriseAt: toInstant(firstDay.sunriseMs),
    sunsetAt: toInstant(tightest.sunsetMs),
    sunriseMs: firstDay.sunriseMs,
    sunsetMs: tightest.sunsetMs,
    startsBeforeSunrise,
    reserveMin: tightest.reserveMin,
    ok: !startsBeforeSunrise && tightest.sunsetMs - tightest.arrivalMs >= LIMITS.daylightReserveMin * MS_PER_MINUTE,
    days,
  };
}

/** The daylight window that applies to a stage. */
export function daylightFor(daylight: DaylightCheck, stageId: string): { sunriseMs: number; sunsetMs: number } {
  return daylight.days.find((day) => day.stageIds.includes(stageId)) ?? daylight;
}
