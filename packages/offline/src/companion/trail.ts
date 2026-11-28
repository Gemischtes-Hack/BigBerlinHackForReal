import { localTime } from '@wander/contracts';
import type { FoodEntry, Hazard, Instant, Position, Tour, WeatherValues } from '@wander/contracts';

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
  kind: 'wasser' | 'einkehr';
  id: string;
  label: string;
  km: number;
  position: Position;
  availability: 'available' | 'unavailable' | 'unknown';
  evidenceId: string;
}

export interface Trail {
  tour: Tour;
  points: TrailPoint[];
  hazards: TrailHazard[];
  places: TrailPlace[];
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

export function trailOf(tour: Tour): Trail {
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
      evidenceId: entry.evidenceId,
    });
  }

  return {
    tour,
    points,
    hazards,
    places,
    carried,
    startName: first.from.name,
    endName: last.to.name,
    totalKm: offsetKm,
    date: start.date,
    stageStartKm,
  };
}
