import { haversineM, localTime } from '@wander/contracts';
import type { FoodEntry, Hazard, Instant, PoiKind, Position, Tour, WeatherValues } from '@wander/contracts';
import {
  NO_EXTRAS,
  type Avalanche,
  type DeparturesDay,
  type HutFacts,
  type Landmark,
  type Place,
  type TourExtras,
} from './extras.ts';
import type { PlaceKind } from './messages.ts';

// The contract tour laid out as one walk: stages joined end to end, distances
// in kilometres from the start and planned times in local minutes after
// midnight of the first day. Everything the answers compute comes from here.

export interface TrailPoint {
  km: number;
  position: Position;
  elevationM: number;
  /** Planned arrival, local minutes after midnight of the tour's first day. */
  min: number;
  stageIndex: number;
  weather: { evidenceId: string; values: WeatherValues | null };
}

export interface TrailHazard {
  hazard: Hazard;
  fromKm: number;
  toKm: number;
  stageName: string;
}

export interface TrailPlace {
  /** A pass is named in arrivals, never offered as something to find. */
  kind: PlaceKind | 'pass';
  id: string;
  label: string;
  km: number;
  position: Position;
  availability: 'available' | 'unavailable' | 'unknown';
  offRouteM: number;
  evidenceId: string;
  elevationM?: number;
  winterRoom?: { status: 'available' | 'unavailable' | 'unknown'; places: number | null; confirmed: boolean };
  facts?: HutFacts;
  /** Stops only: departures per local date. */
  departures?: Record<string, DeparturesDay>;
}

export interface TrailExit {
  label: string;
  /** Junction on the route. */
  km: number;
  lengthKm: number;
  ascentM: number;
  descentM: number;
  durationMin: number;
  evidenceId: string;
  /** From the junction to the end of the way down. */
  geometry: Position[];
  /** Where the way down ends, for example a station. */
  to: string;
  toPosition: Position;
}

/** Contract 1.1 place kinds the companion answers about; peaks, viewpoints, parking and the like are left out. */
const POI_KIND: Partial<Record<PoiKind, TrailPlace['kind']>> = {
  hut: 'huette',
  shelter: 'unterstand',
  water: 'wasser',
  spring: 'wasser',
  saddle: 'pass',
  toilet: 'wc',
  transport: 'haltestelle',
  restaurant: 'einkehr',
};

/** What an unnamed place is called (OpenStreetMap water points and stops often have no name). */
const UNNAMED: Partial<Record<PoiKind, string>> = {
  hut: 'Hütte',
  shelter: 'Unterstand',
  water: 'Wasserstelle',
  spring: 'Quelle',
  saddle: 'Sattel',
  toilet: 'WC',
  transport: 'Haltestelle',
  restaurant: 'Einkehr',
};

const PLACE_KIND: Record<Place['kind'], TrailPlace['kind']> = {
  hut: 'huette',
  shelter: 'unterstand',
  transit_stop: 'haltestelle',
  toilet: 'wc',
  water: 'wasser',
  restaurant: 'einkehr',
  pass: 'pass',
};

export interface Trail {
  tour: Tour;
  points: TrailPoint[];
  hazards: TrailHazard[];
  places: TrailPlace[];
  /** Kinds the stored tour has data for; any other kind is "nicht gespeichert". */
  savedKinds: Set<PlaceKind>;
  exits: TrailExit[];
  /** No mobile coverage on the planning map, in km along the walk. */
  coverageGaps: { fromKm: number; toKm: number; evidenceId: string }[];
  /** Coverage class along the walk (4G map), in km, in order. */
  coverage: { fromKm: number; toKm: number; value: 'all3' | 'lt3' | 'none'; evidenceId: string }[];
  guideposts: { label: string; km: number; position: Position; evidenceId: string }[];
  landmarks: Landmark[];
  avalanche: (Omit<Avalanche, 'regions'> & { regions: { fromKm: number; toKm: number; name: string }[] }) | null;
  /** The next stage of a trek walked by day (undefined when the tour is not split, null on the last stage). */
  nextStage: TourExtras['nextStage'];
  /** Huts, passes and stops of the stages after the next one. */
  laterPlaces: TourExtras['laterPlaces'];
  carried: Extract<FoodEntry, { type: 'carry' }>[];
  startName: string;
  endName: string;
  totalKm: number;
  /** Local date of the first departure. */
  date: string;
  /** Kilometre at which each stage starts. */
  stageStartKm: number[];
}

export function minutesOfDay(instant: Instant | number, timeZone: string): { date: string; min: number } {
  const iso = typeof instant === 'number' ? new Date(instant).toISOString() : instant;
  const { date, time } = localTime(iso, timeZone);
  const [hours, minutes] = time.split(':').map(Number);
  return { date, min: (hours ?? 0) * 60 + (minutes ?? 0) };
}

export function trailOf(tour: Tour, extras: TourExtras = NO_EXTRAS): Trail {
  const first = tour.stages[0];
  const last = tour.stages[tour.stages.length - 1];
  if (first === undefined || last === undefined) throw new Error('Tour ohne Etappen');
  const start = minutesOfDay(first.departureAt, tour.timeZone);
  const startMs = Date.parse(first.departureAt);
  const toMin = (at: Instant): number => start.min + (Date.parse(at) - startMs) / 60_000;

  const stageStartKm: number[] = [];
  const points: TrailPoint[] = [];
  let offsetKm = 0;
  tour.stages.forEach((stage, stageIndex) => {
    stageStartKm.push(offsetKm);
    for (const sample of stage.profile) {
      points.push({
        km: offsetKm + sample.distanceM / 1000,
        position: sample.position,
        elevationM: sample.elevationM,
        min: toMin(sample.at),
        stageIndex,
        weather: sample.weather,
      });
    }
    offsetKm += stage.distanceM / 1000;
  });

  const kmAt = (stageId: string, distanceM: number): { km: number; stageName: string } => {
    const index = tour.stages.findIndex((stage) => stage.id === stageId);
    return { km: (stageStartKm[index] ?? 0) + distanceM / 1000, stageName: tour.stages[index]?.name ?? stageId };
  };

  const hazards = tour.hazards
    .map((hazard) => {
      const from = kmAt(hazard.stageId, hazard.fromM);
      return { hazard, fromKm: from.km, toKm: kmAt(hazard.stageId, hazard.toM).km, stageName: from.stageName };
    })
    .sort((a, b) => a.fromKm - b.fromKm);

  const places: TrailPlace[] = [];
  const carried: Trail['carried'] = [];
  for (const entry of tour.food) {
    if (entry.type === 'carry') {
      carried.push(entry);
      continue;
    }
    places.push({
      kind: entry.kind === 'water' ? 'wasser' : 'einkehr',
      id: entry.id,
      label: entry.label,
      km: kmAt(entry.stageId, entry.distanceM).km,
      position: entry.position,
      availability: entry.availability,
      offRouteM: 0,
      evidenceId: entry.evidenceId,
    });
  }
  for (const place of extras.places) {
    // the same spring or inn stored twice (as a food stop and as a place) is named once
    if (places.some((kept) => kept.kind === PLACE_KIND[place.kind] && haversineM(kept.position, place.position) < 30)) continue;
    places.push({
      kind: PLACE_KIND[place.kind],
      id: place.id,
      label: place.label,
      km: kmAt(place.stageId, place.distanceM).km,
      position: place.position,
      availability: place.availability,
      offRouteM: place.offRouteM,
      evidenceId: place.evidenceId,
      ...(place.timetable ? { departures: place.timetable.days } : {}),
      ...(place.elevationM != null ? { elevationM: place.elevationM } : {}),
      ...(place.winterRoom ? { winterRoom: place.winterRoom } : {}),
      ...(place.facts ? { facts: place.facts } : {}),
    });
  }
  // contract 1.1 places along the route (planned tours carry them); a place already stored with richer facts wins
  for (const poi of tour.pois ?? []) {
    const kind = POI_KIND[poi.kind];
    if (!kind) continue;
    if (places.some((kept) => kept.kind === kind && haversineM(kept.position, poi.position) < 30)) continue;
    places.push({
      kind,
      id: poi.id,
      label: poi.name ?? UNNAMED[poi.kind] ?? poi.kind,
      km: kmAt(poi.stageId, poi.distanceM).km,
      position: poi.position,
      availability: 'unknown',
      offRouteM: poi.offRouteM,
      evidenceId: poi.evidenceId,
      ...(poi.elevationM !== null ? { elevationM: poi.elevationM } : {}),
    });
  }
  const savedKinds = new Set<PlaceKind>([
    'wasser',
    'einkehr',
    ...places.flatMap((place) => (place.kind === 'pass' ? [] : [place.kind])),
  ]);
  const exits = extras.exits.map((exit) => ({
    label: exit.label,
    km: kmAt(exit.stageId, exit.distanceM).km,
    lengthKm: exit.lengthM / 1000,
    ascentM: exit.ascentM,
    descentM: exit.descentM,
    durationMin: exit.durationMin,
    evidenceId: exit.evidenceId,
    geometry: exit.geometry.coordinates,
    to: exit.to.name,
    toPosition: exit.to.position,
  }));

  const coverageGaps = (extras.coverageGaps ?? []).map((gap) => ({
    fromKm: kmAt(gap.stageId, gap.fromM).km,
    toKm: kmAt(gap.stageId, gap.toM).km,
    evidenceId: gap.evidenceId,
  }));

  const coverage = (extras.coverageRuns ?? [])
    .map((run) => ({
      fromKm: kmAt(run.stageId, run.fromM).km,
      toKm: kmAt(run.stageId, run.toM).km,
      value: run.value,
      evidenceId: run.evidenceId,
    }))
    .sort((a, b) => a.fromKm - b.fromKm);
  const guideposts = (extras.guideposts ?? [])
    .map((post) => ({ label: post.label, km: kmAt(post.stageId, post.distanceM).km, position: post.position, evidenceId: post.evidenceId }))
    .sort((a, b) => a.km - b.km);
  const avalanche = extras.avalanche
    ? {
        ...extras.avalanche,
        regions: extras.avalanche.regions
          .filter((region) => tour.stages.some((stage) => stage.id === region.stageId))
          .map((region) => ({ fromKm: kmAt(region.stageId, region.fromM).km, toKm: kmAt(region.stageId, region.toM).km, name: region.name })),
      }
    : null;

  return {
    tour,
    coverageGaps,
    coverage,
    guideposts,
    landmarks: extras.landmarks ?? [],
    avalanche,
    nextStage: extras.nextStage,
    laterPlaces: extras.laterPlaces,
    points,
    hazards,
    places,
    savedKinds,
    exits,
    carried,
    startName: first.from.name,
    endName: last.to.name,
    totalKm: offsetKm,
    date: start.date,
    stageStartKm,
  };
}

/** A planned gap between stages this long is a night: the next day starts at its planned departure. */
const NIGHT_MIN = 6 * 60;

/**
 * The trail walked at another pace: walking time is stretched, a break between
 * stages of one day stays as long as planned, and after a night the next stage
 * starts at its planned departure. Ways down are stretched too.
 */
export function atPace(t: Trail, factor: number): Trail {
  if (!(factor > 0) || factor === 1) return t;
  const points: TrailPoint[] = [];
  let previous: TrailPoint | undefined;
  let shifted = 0;
  for (const point of t.points) {
    if (!previous) shifted = point.min;
    else if (point.stageIndex === previous.stageIndex) shifted += (point.min - previous.min) * factor;
    else if (point.min - previous.min >= NIGHT_MIN) shifted = point.min;
    else shifted += point.min - previous.min;
    points.push({ ...point, min: shifted });
    previous = point;
  }
  return { ...t, points, exits: t.exits.map((exit) => ({ ...exit, durationMin: exit.durationMin * factor })) };
}
