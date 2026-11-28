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
