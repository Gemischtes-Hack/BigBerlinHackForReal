import type { Tour } from '@wander/contracts';

/** Who may see a shared route. `private` keeps it to the author. */
export type Visibility = 'private' | 'team' | 'public';
export const VISIBILITIES: readonly Visibility[] = ['private', 'team', 'public'];

/** A reader of the community store. `null` means anonymous. */
export interface Viewer {
  userId: string;
  teamIds: readonly string[];
}

/**
 * Route figures compared between shared routes. Same definitions and units as
 * the tour contract: sums over all stages, duration from first departure to
 * last arrival. `difficulty` stays null until route-planning grades routes.
 */
export interface RouteFigures {
  distanceM: number;
  ascentM: number;
  descentM: number;
  durationS: number;
  stageCount: number;
  difficulty: string | null;
}

export interface Report {
  reporterId: string;
  reason: string;
  at: string;
}

/**
 * An explicitly shared snapshot of a route. It is a copy: editing or deleting
 * the author's personal trip does not change it, and withdrawing it removes
 * only the snapshot.
 */
export interface SharedRoute {
  id: string;
  ownerId: string;
  title: string;
  visibility: Visibility;
  /** Set when visibility is `team`. */
  teamId: string | null;
  sharedAt: string;
  /** IANA zone of the route, so readers see times in the route's local time. */
  timeZone: string;
  sourceTourId: string;
  synthetic: boolean;
  figures: RouteFigures;
  reports: Report[];
  /** `hidden` once enough distinct people report it; only the owner still sees it. */
  moderation: 'visible' | 'hidden';
}

/** Distinct reporters needed before a route leaves discovery for review. */
export const HIDE_AFTER_REPORTS = 3;

export function figuresFromTour(tour: Tour): RouteFigures {
  const first = tour.stages[0]!;
  const last = tour.stages[tour.stages.length - 1]!;
  return {
    distanceM: tour.stages.reduce((sum, stage) => sum + stage.distanceM, 0),
    ascentM: tour.stages.reduce((sum, stage) => sum + stage.ascentM, 0),
    descentM: tour.stages.reduce((sum, stage) => sum + stage.descentM, 0),
    durationS: Math.round((Date.parse(last.arrivalAt) - Date.parse(first.departureAt)) / 1000),
    stageCount: tour.stages.length,
    difficulty: null,
  };
}

export function isVisibility(value: unknown): value is Visibility {
  return typeof value === 'string' && (VISIBILITIES as readonly string[]).includes(value);
}

export function isOwner(route: SharedRoute, viewer: Viewer | null): boolean {
  return viewer !== null && viewer.userId === route.ownerId;
}

/** Whether a viewer may see a route at all, including in direct links. */
export function canView(route: SharedRoute, viewer: Viewer | null): boolean {
  if (isOwner(route, viewer)) return true;
  if (route.moderation === 'hidden') return false;
  if (route.visibility === 'public') return true;
  if (route.visibility === 'team') return viewer !== null && route.teamId !== null && viewer.teamIds.includes(route.teamId);
  return false;
}

/** Only the author withdraws a route. Moderation hides; it does not delete. */
export function canDelete(route: SharedRoute, viewer: Viewer | null): boolean {
  return isOwner(route, viewer);
}

export type ReportOutcome = 'recorded' | 'duplicate' | 'own-route';

/** Adds a report in place. Hides the route once HIDE_AFTER_REPORTS distinct people reported it. */
export function addReport(route: SharedRoute, report: Report): ReportOutcome {
  if (report.reporterId === route.ownerId) return 'own-route';
  if (route.reports.some((existing) => existing.reporterId === report.reporterId)) return 'duplicate';
  route.reports.push(report);
  if (route.reports.length >= HIDE_AFTER_REPORTS) route.moderation = 'hidden';
  return 'recorded';
}
