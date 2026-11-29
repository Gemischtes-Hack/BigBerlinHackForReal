import { isAccountRoute } from '../planning/client.ts';
import type { TripMeta } from '@wander/planning';
import type { Tour } from '@wander/contracts';

/**
 * Tours opened from the planner, kept in this browser so the map can reopen
 * them after a reload. Not a store of record: saving for offline use is the
 * offline library's job. Storage can be missing or full; the map then falls
 * back to the example.
 */
const KEY = 'wander.planned-tours.v1';
const LIMIT = 10;
const activeAccountTours = new Map<string, Tour>();
let fieldSnapshot: Tour | undefined;

const ACTIVE_KEY = 'wander.active-tour.v1';
/** The tour last opened on the trail or on the map: the Map tab opens it. */
export function rememberActiveTour(id: string): void {
  try { localStorage.setItem(ACTIVE_KEY, id); } catch { /* storage off: the Map tab opens the latest planned tour */ }
}
export function activeTourId(): string | undefined {
  try { return localStorage.getItem(ACTIVE_KEY) ?? undefined; } catch { return undefined; }
}

export function rememberFieldTour(tour: Tour): void { fieldSnapshot = tour; }
export function fieldTour(id: string): Tour | undefined { return fieldSnapshot?.id === id ? fieldSnapshot : undefined; }

const activeAccountTrips = new Map<string, PlannedTrip>();

function read(): Tour[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? (list as Tour[]) : [];
  } catch {
    return [];
  }
}

export const legacyBrowserTours = () => read().filter((route) => !isAccountRoute(route.id));

export function plannedTour(id: string): Tour | undefined {
  return isAccountRoute(id) ? activeAccountTours.get(id) : read().find((tour) => tour.id === id);
}

/** The most recently opened planned tour. */
export function latestPlannedTour(): Tour | undefined {
  return [...activeAccountTours.values()].at(-1) ?? read()[0];
}

export function rememberPlannedTour(tour: Tour): void {
  if (isAccountRoute(tour.id)) {
    activeAccountTours.delete(tour.id);
    activeAccountTours.set(tour.id, tour);
    return;
  }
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

export type PlannedTrip = TripMeta;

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
  return isAccountRoute(tourId) ? activeAccountTrips.get(tourId) : readTrips()[tourId];
}

export function rememberPlannedTrip(tourId: string, trip: PlannedTrip): void {
  if (isAccountRoute(tourId)) {
    activeAccountTrips.set(tourId, trip);
    return;
  }
  const kept = new Set(read().map((tour) => tour.id));
  const next = Object.fromEntries(Object.entries({ ...readTrips(), [tourId]: trip }).filter(([id]) => kept.has(id) || id === tourId));
  try {
    localStorage.setItem(TRIP_KEY, JSON.stringify(next));
  } catch {
    // Same as the tour: the trip data still applies for this page view.
  }
}

export function forgetPlannedTour(id: string): void {
  activeAccountTours.delete(id);
  activeAccountTrips.delete(id);
  if (fieldSnapshot?.id === id) fieldSnapshot = undefined;
}
