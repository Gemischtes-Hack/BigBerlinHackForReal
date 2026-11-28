import type { OvernightType } from '@wander/planning';
import type { Tour } from '@wander/contracts';

/**
 * Tours opened from the planner, kept in this browser so the map can reopen
 * them after a reload. Not a store of record: saving for offline use is the
 * offline library's job. Storage can be missing or full; the map then falls
 * back to the example.
 */
const KEY = 'wander.planned-tours.v1';
const LIMIT = 10;

function read(): Tour[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list as Tour[]) : [];
  } catch {
    return [];
  }
}

export function plannedTour(id: string): Tour | undefined {
  return read().find((tour) => tour.id === id);
}

/** The most recently opened planned tour. */
export function latestPlannedTour(): Tour | undefined {
  return read()[0];
}

export function rememberPlannedTour(tour: Tour): void {
  const next = [tour, ...read().filter((entry) => entry.id !== tour.id)].slice(0, LIMIT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Full or blocked storage: the tour still opens for this page view.
  }
}

/** `#karte/<id>` opens a planned tour on the map. */
export const mapHash = (tourId: string) => `#karte/${encodeURIComponent(tourId)}`;

/**
 * Trip data that belongs to a planned tour but not to the tour contract:
 * group size, children and number of days. Kept beside the tour by id so
 * the map, the start check and the offline pack can pass it on.
 */
const TRIP_KEY = 'wander.planned-trips.v1';

export interface PlannedTrip {
  days: number;
  groupSize: number;
  children: boolean;
  /** Overnight after each day, from the planner (gear and meals depend on it). */
  overnights?: OvernightType[];
  /** Region named in the request. */
  region?: string;
}

function readTrips(): Record<string, PlannedTrip> {
  try {
    const raw = localStorage.getItem(TRIP_KEY);
    const value = raw ? (JSON.parse(raw) as unknown) : {};
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, PlannedTrip>) : {};
  } catch {
    return {};
  }
}

export function plannedTrip(tourId: string): PlannedTrip | undefined {
  return readTrips()[tourId];
}

export function rememberPlannedTrip(tourId: string, trip: PlannedTrip): void {
  const kept = new Set(read().map((tour) => tour.id));
  const next = Object.fromEntries(Object.entries({ ...readTrips(), [tourId]: trip }).filter(([id]) => kept.has(id) || id === tourId));
  try {
    localStorage.setItem(TRIP_KEY, JSON.stringify(next));
  } catch {
    // Same as the tour: the trip data still applies for this page view.
  }
}
