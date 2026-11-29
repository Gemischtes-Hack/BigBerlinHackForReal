import type { Instant, Position } from '@wander/contracts';
import type { Lang } from './lang.ts';
import { MESSAGES, dur } from './messages.ts';

/** A fix from the device. Only measured positions appear in an emergency, never the planned one. */
export interface MeasuredPosition {
  position: Position;
  accuracyM: number | null;
  measuredAt: Instant | null;
}

/** Why there is no measured position. */
export type LocationStatus = 'denied' | 'unavailable' | 'pending';

export interface Situation {
  now: Instant;
  location: MeasuredPosition | null;
  locationStatus?: LocationStatus;
  /**
   * The device's own fix when `location` is held back for a demo position along the route.
   * The emergency view always shows this one; absent means `location`.
   */
  deviceLocation?: MeasuredPosition | null;
  /** The real time, for how old a fix is; `now` may be a demo clock. Absent means `now`. */
  wallClock?: Instant;
  /**
   * The device is far from the route, so the answers use the demo position along the stage
   * (`location` is null) and say so. `awayM`: how far the device is from the route.
   */
  demoPosition?: { awayM: number };
  /** Kilometre along the tour set by hand; wins over GPS for the tour answers. */
  manualKm?: number | null;
  /** German by default. */
  lang?: Lang;
  /** A saved pass or hut the question names; arrivals go there instead of the next one. */
  target?: string | null;
  /** The named place lies on the next stage of a trek walked by day. */
  targetLater?: boolean;
  /** The named place lies on a later stage than the next one (1-based). */
  targetStage?: number;
  /** The question as asked, for wording cues such as fog or booking. */
  question?: string;
  /** When the tour was stored on the device; defaults to the tour's generatedAt. */
  savedAt?: Instant;
  /**
   * The hiker's pace from their profile, as one of the app's pace classes (walking times × factor);
   * absent means the planned times. Never guessed: only what the profile states.
   */
  pace?: { factor: number; kind: 'leisurely' | 'child' } | null;
}

export interface EmergencyNumber {
  number: string;
  label: string;
  href: string;
}

export interface EmergencyInfo {
  numbers: EmergencyNumber[];
  /** Null when no position was measured; `positionNote` then says why. */
  position: { coords: string; accuracyM: number | null; ageMin: number | null } | null;
  positionNote: string;
}

/** Needs neither tour nor model, so the call control never waits for either. */
export function emergencyInfo(situation: Situation): EmergencyInfo {
  const m = MESSAGES[situation.lang ?? 'de'];
  const numbers = m.numbers.map((entry) => ({ ...entry, href: `tel:${entry.number}` }));
  // the real fix, never the demo position; its age by the real clock, so a demo clock does not age it
  const fix = situation.deviceLocation !== undefined ? situation.deviceLocation : situation.location;
  if (fix === null) {
    const why =
      situation.locationStatus === 'denied'
        ? m.positionDenied
        : situation.locationStatus === 'pending'
          ? m.positionPending
          : m.positionUnavailable;
    return { numbers, position: null, positionNote: `${why} ${m.tellWhere}` };
  }
  const note: string[] = [m.latLon];
  const accuracyM = fix.accuracyM === null ? null : Math.round(fix.accuracyM);
  if (accuracyM !== null) note.push(m.accuracy(accuracyM));
  let ageMin: number | null = null;
  if (fix.measuredAt !== null) {
    ageMin = Math.max(0, Math.round((Date.parse(situation.wallClock ?? situation.now) - Date.parse(fix.measuredAt)) / 60_000));
    note.push(ageMin <= 1 ? m.justMeasured : m.measuredAgo(dur(ageMin)));
  }
  const [lon, lat] = fix.position;
  return {
    numbers,
    position: { coords: `${lat.toFixed(5)}, ${lon.toFixed(5)}`, accuracyM, ageMin },
    positionNote: note.join(', '),
  };
}
