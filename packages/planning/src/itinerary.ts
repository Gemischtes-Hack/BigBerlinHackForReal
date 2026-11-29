import type { Intent } from './intent.ts';
import { haversineM, measure, type Alternative, type Coord, type Measures, type PlaceRef } from './measure.ts';

/**
 * Multi-day itineraries. The planner (an AI agent or the rule fallback) only
 * proposes waypoints and overnights; every number shown to the hiker comes
 * from re-measuring each day on the trail network.
 */
export type OvernightType = 'hut' | 'campsite' | 'hotel' | 'wild' | 'none';
export const OVERNIGHT_TYPES: readonly OvernightType[] = ['hut', 'campsite', 'hotel', 'wild', 'none'];

export const OVERNIGHT_LABELS: Readonly<Record<OvernightType, string>> = {
  hut: 'Hut',
  campsite: 'Campsite',
  hotel: 'Lodging in town',
  wild: 'Bivouac / tent',
  none: 'No overnight',
};

export interface Overnight {
  type: OvernightType;
  name: string;
  note?: string;
}

export type WarningSeverity = 'info' | 'caution' | 'danger';

export interface PlanWarning {
  severity: WarningSeverity;
  title: string;
  text: string;
}

export interface StageDraft {
  day: number;
  startName: string;
  endName: string;
  /** Start, via points and end in walking order, as checked by the planner. */
  waypoints: PlaceRef[];
  overnight: Overnight;
  notes?: string;
}

export interface ItineraryDraft {
  title: string;
  summary: string;
  stages: StageDraft[];
}

/** What a planner proposes. Nothing in here is a measurement. */
export interface PlanDraft {
  itineraries: ItineraryDraft[];
  warnings: PlanWarning[];
  assumptions: string[];
}

export interface DayStats extends Measures {
  minElevationM: number;
  maxElevationM: number;
}

export interface DayStage extends StageDraft {
  /** Local date, YYYY-MM-DD. */
  date: string;
  coordinates: Coord[];
  /** Null when the day could not be routed. */
  stats: DayStats | null;
  routingError?: string;
  /** Straight-line gap to the previous day's end, when larger than 500 m. */
  transferM?: number;
}

export interface ItineraryTotals extends Measures {
  days: number;
  maxElevationM: number;
}

export interface Itinerary {
  id: string;
  label: string;
  title: string;
  summary: string;
  days: DayStage[];
  totals: ItineraryTotals;
  /** Days that could not be measured; such an itinerary cannot become a tour. */
  failedDays: number[];
  /** Matches/misses against the request, computed from measurements. */
  matches: string[];
  misses: string[];
}

/** Planning metadata that travels with a planned tour but is not part of the contract. */
export interface TripMeta {
  days: number;
  groupSize: number;
  children: boolean;
  overnights?: OvernightType[];
  region?: string;
}

export const tripMeta = (intent: Intent): TripMeta => ({
  days: intent.days.value,
  groupSize: intent.groupSize.value,
  children: intent.children.value,
});

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const text = (v: unknown, max = 400): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function place(raw: unknown): PlaceRef | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const lat = r['lat'];
  const lon = r['lon'];
  if (!finite(lat) || !finite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { name: text(r['name'], 120) || 'Waypoint', lon, lat };
}

export class DraftError extends Error {}

/**
 * Checks a planner's draft against the shape and the request. Invalid parts
 * are dropped with a reason; a draft without one usable itinerary throws.
 */
export function validateDraft(raw: unknown, wantedDays: number): { draft: PlanDraft; problems: string[] } {
  const problems: string[] = [];
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(r['itineraries']) ? r['itineraries'] : [];
  const itineraries: ItineraryDraft[] = [];
  list.slice(0, 3).forEach((entry, i) => {
    const it = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
    const stagesRaw = Array.isArray(it['stages']) ? it['stages'] : [];
    const stages: StageDraft[] = [];
    for (const s of stagesRaw.slice(0, 14)) {
      const st = (typeof s === 'object' && s !== null ? s : {}) as Record<string, unknown>;
      const waypoints = (Array.isArray(st['waypoints']) ? st['waypoints'] : []).map(place).filter((p): p is PlaceRef => p !== null).slice(0, 12);
      if (waypoints.length < 2) {
        problems.push(`Variant ${i + 1}, day ${stages.length + 1}: fewer than two valid waypoints`);
        continue;
      }
      const o = (typeof st['overnight'] === 'object' && st['overnight'] !== null ? st['overnight'] : {}) as Record<string, unknown>;
      const type = OVERNIGHT_TYPES.includes(o['type'] as OvernightType) ? (o['type'] as OvernightType) : 'none';
      const note = text(o['note']);
      const notes = text(st['notes'], 600);
      stages.push({
        day: stages.length + 1,
        startName: text(st['startName'], 120) || (waypoints[0] as PlaceRef).name,
        endName: text(st['endName'], 120) || (waypoints[waypoints.length - 1] as PlaceRef).name,
        waypoints,
        overnight: { type, name: text(o['name'], 120) || (type === 'none' ? '' : (waypoints[waypoints.length - 1] as PlaceRef).name), ...(note ? { note } : {}) },
        ...(notes ? { notes } : {}),
      });
    }
    if (stagesRaw.length !== wantedDays || stages.length !== wantedDays) {
      problems.push(`Variant ${i + 1}: ${stages.length} valid stages instead of ${wantedDays} days`);
      return;
    }
    // The last day ends the trip; an overnight there would be invented.
    const last = stages[stages.length - 1] as StageDraft;
    if (stages.length === wantedDays && last.overnight.type !== 'none') last.overnight = { type: 'none', name: '' };
    itineraries.push({ title: text(it['title'], 160) || `Variant ${i + 1}`, summary: text(it['summary'], 800), stages });
  });
  if (itineraries.length === 0) throw new DraftError(problems[0] ?? 'Plan without variants');
  const warnings: PlanWarning[] = (Array.isArray(r['warnings']) ? r['warnings'] : []).slice(0, 12).flatMap((w): PlanWarning[] => {
    const ww = (typeof w === 'object' && w !== null ? w : {}) as Record<string, unknown>;
    const title = text(ww['title'], 160);
    if (!title) return [];
    const severity = ['info', 'caution', 'danger'].includes(ww['severity'] as string) ? (ww['severity'] as WarningSeverity) : 'info';
    return [{ severity, title, text: text(ww['text'], 600) }];
  });
  const assumptions = (Array.isArray(r['assumptions']) ? r['assumptions'] : []).map((a) => text(a, 500)).filter(Boolean).slice(0, 12);
  return { draft: { itineraries, warnings, assumptions }, problems };
}

export function addIsoDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Measured stats of one routed day, from the geometry alone. */
export function dayStats(coords: readonly Coord[]): DayStats {
  const m = measure(coords);
  let lo = Infinity;
  let hi = -Infinity;
  for (const c of coords) {
    lo = Math.min(lo, c[2]);
    hi = Math.max(hi, c[2]);
  }
  return { ...m, minElevationM: Math.round(lo), maxElevationM: Math.round(hi) };
}

export function totals(days: readonly DayStage[]): ItineraryTotals {
  const ok = days.filter((d) => d.stats !== null).map((d) => d.stats as DayStats);
  return {
    days: days.length,
    distanceKm: Math.round(ok.reduce((a, s) => a + s.distanceKm, 0) * 10) / 10,
    ascentM: ok.reduce((a, s) => a + s.ascentM, 0),
    descentM: ok.reduce((a, s) => a + s.descentM, 0),
    durationMin: ok.reduce((a, s) => a + s.durationMin, 0),
    maxElevationM: ok.reduce((a, s) => Math.max(a, s.maxElevationM), 0),
  };
}

/** Matches and misses of a measured itinerary against the request (per-day targets). */
export function explainItinerary(days: readonly DayStage[], intent: Intent): { matches: string[]; misses: string[] } {
  const matches: string[] = [];
  const misses: string[] = [];
  const wanted = intent.days.value;
  if (days.length === wanted) matches.push(wanted === 1 ? 'One day, as requested' : `${wanted} days, as requested`);
  else misses.push(`${days.length} statt ${wanted} Tage`);
  for (const d of days) {
    if (d.stats === null) {
      misses.push(`Day ${d.day} not measurable in the trail network${d.routingError ? ` (${d.routingError})` : ''}`);
      continue;
    }
    const prefix = days.length > 1 ? `Day ${d.day}: ` : '';
    if (intent.lengthKm.source === 'explicit') {
      const dev = (d.stats.distanceKm - intent.lengthKm.value) / intent.lengthKm.value;
      if (Math.abs(dev) <= 0.25) matches.push(`${prefix}Length ${fmt(d.stats.distanceKm)} km, close to ${intent.lengthKm.value} km`);
      else misses.push(`${prefix}Length ${fmt(d.stats.distanceKm)} km instead of ${intent.lengthKm.value} km`);
    }
    if (intent.ascentM.source === 'explicit' && d.stats.ascentM > intent.ascentM.value * 1.2) {
      misses.push(`${prefix}Ascent ${d.stats.ascentM} m, above ${intent.ascentM.value} m`);
    }
    // Long days for children or anyone: a plain, honest flag from the walking-time rule.
    const limit = intent.children.value ? 300 : 480;
    if (d.stats.durationMin > limit) misses.push(`${prefix}Walking time ${hhmm(d.stats.durationMin)} is long${intent.children.value ? ' for children' : ''}`);
    if (d.transferM !== undefined) misses.push(`${prefix}Start ${fmt(Math.round(d.transferM / 100) / 10)} km from the previous day's finish (transfer needed)`);
  }
  if (intent.loop.value && intent.loop.source === 'explicit' && days.length > 0) {
    const first = days[0]?.coordinates[0];
    const lastDay = days[days.length - 1];
    const last = lastDay?.coordinates[lastDay.coordinates.length - 1];
    if (first && last) {
      const gap = haversineM([first[0], first[1]], [last[0], last[1]]);
      if (gap <= 500) matches.push('Ends at the starting point');
      else misses.push(`Endet ${fmt(Math.round(gap / 100) / 10)} km vom Ausgangspunkt`);
    }
  }
  return { matches, misses };
}

const fmt = (n: number) => n.toLocaleString('en-GB');
export const hhmm = (minutes: number) => `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`;

/**
 * Builds a measured itinerary from a draft and one routing result per day
 * (coordinates, or the error the router gave).
 */
export function buildItinerary(
  id: string,
  label: string,
  draft: ItineraryDraft,
  routed: readonly (Coord[] | Error)[],
  intent: Intent,
): Itinerary {
  const days: DayStage[] = draft.stages.map((stage, i) => {
    const r = routed[i];
    const date = addIsoDays(intent.date.value, i);
    if (r === undefined || r instanceof Error || r.length < 2) {
      const routingError = r instanceof Error ? r.message.slice(0, 160) : 'keine Route';
      return { ...stage, day: i + 1, date, coordinates: [], stats: null, routingError };
    }
    return { ...stage, day: i + 1, date, coordinates: r, stats: dayStats(r) };
  });
  for (let i = 1; i < days.length; i++) {
    const prev = days[i - 1] as DayStage;
    const cur = days[i] as DayStage;
    const a = prev.coordinates[prev.coordinates.length - 1] ?? toCoord(prev.waypoints[prev.waypoints.length - 1]);
    const b = cur.coordinates[0] ?? toCoord(cur.waypoints[0]);
    if (a && b) {
      const gap = haversineM([a[0], a[1]], [b[0], b[1]]);
      if (gap > 500) cur.transferM = Math.round(gap);
    }
  }
  const failedDays = days.filter((d) => d.stats === null).map((d) => d.day);
  return { id, label, title: draft.title, summary: draft.summary, days, totals: totals(days), failedDays, ...explainItinerary(days, intent) };
}

const toCoord = (p: PlaceRef | undefined): Coord | undefined => (p ? [p.lon, p.lat, 0] : undefined);

/** A measured single-day alternative as a one-day itinerary (same id), for the probe planner. */
export function itineraryFromAlternative(alt: Alternative, intent: Intent, start: PlaceRef, places: readonly PlaceRef[]): Itinerary {
  const last = alt.coordinates[alt.coordinates.length - 1];
  const first = alt.coordinates[0];
  const loop = first && last ? haversineM([first[0], first[1]], [last[0], last[1]]) < 300 : false;
  const endName = loop ? start.name : (places[places.length - 1]?.name ?? 'Finish');
  const stats = alt.coordinates.length > 1 ? dayStats(alt.coordinates) : null;
  const day: DayStage = {
    day: 1,
    date: intent.date.value,
    startName: start.name,
    endName,
    waypoints: [start, ...places, ...(loop ? [start] : [])],
    overnight: { type: 'none', name: '' },
    coordinates: alt.coordinates,
    stats,
  };
  const days = [day];
  const via = places.map((p) => p.name).join(', ');
  return {
    id: alt.id,
    label: alt.label,
    title: loop ? `Loop from ${start.name}${via ? ` via ${via}` : ''}` : `${start.name} → ${endName}`,
    summary: '',
    days,
    totals: totals(days),
    failedDays: stats ? [] : [1],
    matches: alt.matches,
    misses: alt.misses,
  };
}

/** A one-day itinerary as an alternative, so revisions (kürzer, umkehren, Einkehr) keep working. */
export function alternativeFromItinerary(it: Itinerary): Alternative | null {
  const day = it.days[0];
  if (it.days.length !== 1 || !day || day.stats === null) return null;
  const { minElevationM: _lo, maxElevationM: _hi, ...measures } = day.stats;
  return { id: it.id, label: it.label, coordinates: day.coordinates, measures, visits: [], matches: it.matches, misses: it.misses };
}

/** Itinerary labels: Variante A, B, C. */
export const variantLabel = (i: number) => `Variant ${String.fromCharCode(65 + i)}`;

/** Short German line for one overnight, e.g. "Hütte: Neue Regensburger Hütte". */
export function overnightLine(o: Overnight): string {
  if (o.type === 'none') return OVERNIGHT_LABELS.none;
  return o.name ? `${OVERNIGHT_LABELS[o.type]}: ${o.name}` : OVERNIGHT_LABELS[o.type];
}
