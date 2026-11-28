import { TOUR_SCHEMA, TOUR_SCHEMA_VERSION, toInstant, type Evidence, type Tour } from '@wander/contracts';
import { haversineM, type Alternative, type Coord, type PlaceRef } from './measure.ts';
import type { Itinerary } from './itinerary.ts';

export interface TourOptions {
  /** Contract id: letters, digits, dot, underscore, hyphen. */
  id: string;
  title: string;
  /** IANA zone of the route; every time shown to the hiker uses it. */
  timeZone: string;
  departureAtMs: number;
  generatedAtMs: number;
  /** Start and end labels; the nearest named place wins, else "Start"/"Ziel". */
  start: PlaceRef;
  places: readonly PlaceRef[];
  router: { id: string; name: string };
  /** Spacing of profile samples in metres. */
  sampleSpacingM?: number;
}

const ROUTE_EVIDENCE = 'route-planned';
const WEATHER_EVIDENCE = 'weather-pending';

/** Walking hours for one stretch, DIN 33466 style as in `measure`. */
function stretchHours(distanceM: number, upM: number, downM: number): number {
  const horizontal = distanceM / 1000 / 4;
  const vertical = upM / 300 + downM / 500;
  return Math.max(horizontal, vertical) + Math.min(horizontal, vertical) / 2;
}

/** Resamples the routed line: one point every `spacing` metres plus the exact end. */
function resample(coords: readonly Coord[], spacing: number): { distanceM: number; coord: Coord }[] {
  const out: { distanceM: number; coord: Coord }[] = [{ distanceM: 0, coord: coords[0]! }];
  let travelled = 0;
  let next = spacing;
  for (let i = 1; i < coords.length; i += 1) {
    const a = coords[i - 1]!;
    const b = coords[i]!;
    const length = haversineM([a[0], a[1]], [b[0], b[1]]);
    while (length > 0 && travelled + length >= next) {
      const t = (next - travelled) / length;
      out.push({ distanceM: next, coord: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t] });
      next += spacing;
    }
    travelled += length;
  }
  const total = Math.round(travelled);
  const last = out[out.length - 1]!;
  if (total - last.distanceM < spacing / 4 && out.length > 1) out.pop();
  out.push({ distanceM: total, coord: coords[coords.length - 1]! });
  return out.map((point) => ({ ...point, distanceM: Math.round(point.distanceM) }));
}

const round = (value: number, digits: number) => Math.round(value * 10 ** digits) / 10 ** digits;
const position = (coord: Coord): [number, number] => [round(coord[0], 6), round(coord[1], 6)];

function nearestName(coord: Coord, places: readonly PlaceRef[], fallback: string): string {
  let best: PlaceRef | undefined;
  let bestM = 400;
  for (const place of places) {
    const d = haversineM([coord[0], coord[1]], [place.lon, place.lat]);
    if (d < bestM) [best, bestM] = [place, d];
  }
  return best?.name ?? fallback;
}

interface StageInput {
  id: string;
  name: string;
  fromName: string;
  toName: string;
  coordinates: readonly Coord[];
  durationMin: number;
  ascentM: number;
  descentM: number;
  departureAtMs: number;
}

/** One measured stretch as a contract stage with timed profile samples. */
function buildStage(input: StageInput, spacingM: number): Tour['stages'][number] {
  const coords = input.coordinates;
  if (coords.length < 2) throw new Error('Route hat zu wenige Punkte');
  const points = resample(coords, spacingM);
  const distanceM = points[points.length - 1]!.distanceM;
  if (distanceM <= 0) throw new Error('Route hat keine Länge');

  // Hours per stretch, scaled so the stage takes the planner's measured walking time.
  const hours = points.slice(1).map((point, i) => {
    const previous = points[i]!;
    const climb = point.coord[2] - previous.coord[2];
    return stretchHours(point.distanceM - previous.distanceM, Math.max(climb, 0), Math.max(-climb, 0));
  });
  const sum = hours.reduce((a, b) => a + b, 0) || 1;
  const totalMs = Math.max(input.durationMin, 1) * 60_000;
  let elapsed = 0;
  const times = [input.departureAtMs, ...hours.map((h) => input.departureAtMs + Math.round(((elapsed += h) / sum) * totalMs))];
  const first = coords[0]!;
  const last = coords[coords.length - 1]!;
  return {
    id: input.id,
    name: input.name,
    from: { name: input.fromName, position: position(first), elevationM: Math.round(first[2]) },
    to: { name: input.toName, position: position(last), elevationM: Math.round(last[2]) },
    geometry: { type: 'LineString', coordinates: coords.map(position) },
    distanceM,
    ascentM: input.ascentM,
    descentM: input.descentM,
    departureAt: toInstant(times[0]!),
    arrivalAt: toInstant(times[times.length - 1]!),
    profile: points.map((point, i) => ({
      distanceM: point.distanceM,
      elevationM: Math.round(point.coord[2]),
      position: position(point.coord),
      at: toInstant(times[i]!),
      weather: { evidenceId: WEATHER_EVIDENCE, values: null },
    })),
  };
}

function plannedEvidence(stages: Tour['stages'], generatedAtMs: number, router: { id: string; name: string }): Evidence[] {
  const generatedAt = toInstant(generatedAtMs);
  return [
    {
      id: ROUTE_EVIDENCE,
      kind: 'route',
      provider: router,
      model: null,
      product: 'computed',
      synthetic: false,
      checkedAt: generatedAt,
      coverage: { extent: 'full', intervals: stages.map((stage) => ({ stageId: stage.id, fromM: 0, toM: stage.distanceM })) },
      status: 'ok',
      issuedAt: generatedAt,
      valid: { from: generatedAt, until: null },
      detail: 'Im Wegenetz berechnet. Gehzeit nach Faustregel (4 km/h, 300 hm/h auf, 500 hm/h ab), nicht vor Ort geprüft.',
    },
    {
      id: WEATHER_EVIDENCE,
      kind: 'weather',
      provider: { id: 'wander-planner', name: 'Wetter je Wegpunkt' },
      model: null,
      product: 'ensemble',
      synthetic: false,
      checkedAt: generatedAt,
      coverage: { extent: 'none', intervals: [] },
      status: 'not_checked',
      issuedAt: null,
      valid: null,
      detail: 'Für geplante Touren werden keine Einzelwerte je Wegpunkt gespeichert. Die Startprüfung nutzt die Wettermodelle.',
    },
  ];
}

function plannedTourDocument(
  meta: { id: string; title: string; timeZone: string; generatedAtMs: number; router: { id: string; name: string } },
  stages: Tour['stages'],
): Tour {
  return {
    schema: TOUR_SCHEMA,
    schemaVersion: TOUR_SCHEMA_VERSION,
    id: meta.id,
    title: meta.title,
    synthetic: false,
    generatedAt: toInstant(meta.generatedAtMs),
    timeZone: meta.timeZone,
    stages,
    daylight: [],
    hazards: [],
    unassessed: [],
    kit: [],
    food: [],
    evidence: plannedEvidence(stages, meta.generatedAtMs, meta.router),
  };
}

/**
 * A planned alternative as a contract tour with one stage. Times follow the
 * walking-time rule from the planner; weather is marked as not yet checked so
 * the forecast lane fills it in, and nothing is claimed that was not measured.
 */
export function tourFromAlternative(alternative: Alternative, options: TourOptions): Tour {
  const coords = alternative.coordinates;
  if (coords.length < 2) throw new Error('Route hat zu wenige Punkte');
  const first = coords[0]!;
  const last = coords[coords.length - 1]!;
  const loop = haversineM([first[0], first[1]], [last[0], last[1]]) < 300;
  const fromName = options.start.name;
  const toName = loop ? fromName : nearestName(last, options.places, 'Ziel');
  const stage = buildStage(
    {
      id: 'stage-1',
      name: loop ? `Rundweg ab ${fromName}` : `${fromName} → ${toName}`,
      fromName,
      toName,
      coordinates: coords,
      durationMin: alternative.measures.durationMin,
      ascentM: alternative.measures.ascentM,
      descentM: alternative.measures.descentM,
      departureAtMs: options.departureAtMs,
    },
    options.sampleSpacingM ?? 200,
  );
  return plannedTourDocument(options, [stage]);
}

export interface ItineraryTourOptions {
  id: string;
  title: string;
  timeZone: string;
  /** Departure of each day, epoch ms (08:00 local on consecutive dates). */
  departuresMs: readonly number[];
  generatedAtMs: number;
  router: { id: string; name: string };
  sampleSpacingM?: number;
}

/**
 * A measured itinerary as a contract tour with one stage per day. A single
 * day keeps the plain stage name; several days are named "Tag N: A → B".
 * An itinerary with a day that could not be measured cannot become a tour.
 */
export function tourFromItinerary(itinerary: Itinerary, options: ItineraryTourOptions): Tour {
  if (itinerary.failedDays.length > 0) throw new Error(`Tag ${itinerary.failedDays.join(', ')} nicht im Wegenetz gemessen`);
  if (options.departuresMs.length < itinerary.days.length) throw new Error('Abfahrt je Tag fehlt');
  const multi = itinerary.days.length > 1;
  const stages = itinerary.days.map((day, i) => {
    const stats = day.stats!;
    const first = day.coordinates[0];
    const last = day.coordinates[day.coordinates.length - 1];
    const loop = first && last ? haversineM([first[0], first[1]], [last[0], last[1]]) < 300 : false;
    const route = loop ? `Rundweg ab ${day.startName}` : `${day.startName} → ${day.endName}`;
    return buildStage(
      {
        id: `stage-${i + 1}`,
        name: multi ? `Tag ${i + 1}: ${route}` : route,
        fromName: day.startName,
        toName: loop ? day.startName : day.endName,
        coordinates: day.coordinates,
        durationMin: stats.durationMin,
        ascentM: stats.ascentM,
        descentM: stats.descentM,
        departureAtMs: options.departuresMs[i]!,
      },
      options.sampleSpacingM ?? 200,
    );
  });
  for (let i = 1; i < stages.length; i++) {
    if (Date.parse(stages[i]!.departureAt) < Date.parse(stages[i - 1]!.arrivalAt)) throw new Error(`Tag ${i + 1} beginnt vor der Ankunft von Tag ${i}`);
  }
  return plannedTourDocument(options, stages);
}
