import type { Tour as ContractTour } from '@wander/contracts';
import type { Intent, Itinerary, OvernightType } from '@wander/planning';
import type { Overnight, TripConditions, TripSummary } from '@wander/supplies';
import type { PlannedTrip } from '../tour/planned.ts';

/** The planner knows campsites and wild camping; for supplies both mean carrying a tent. */
const OVERNIGHT: Record<OvernightType, Overnight> = { hut: 'hut', hotel: 'hotel', campsite: 'tent', wild: 'tent', none: 'none' };

const round1 = (n: number) => Math.round(n * 10) / 10;

function localDate(instant: string, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(instant));
}

/** Gear and meal planning input for one planned itinerary, straight from the planner. */
export function tripFromItinerary(itinerary: Itinerary, intent: Intent): TripSummary {
  const last = itinerary.days.length - 1;
  return {
    title: itinerary.title,
    region: intent.region.value,
    startDate: itinerary.days[0]?.date ?? intent.date.value,
    groupSize: intent.groupSize.value,
    days: itinerary.days.map((day, i) => ({
      day: day.day,
      date: day.date,
      fromName: day.startName,
      toName: day.endName,
      km: round1(day.stats?.distanceKm ?? 0),
      ascentM: day.stats?.ascentM ?? 0,
      descentM: day.stats?.descentM ?? 0,
      hours: round1((day.stats?.durationMin ?? 0) / 60),
      maxElevationM: Math.round(day.stats?.maxElevationM ?? Math.max(...day.coordinates.map((c) => c[2]))),
      overnight: i === last ? 'none' : OVERNIGHT[day.overnight.type],
    })),
  };
}

/**
 * Gear and meal planning input for a tour on the map: days from the stages,
 * conditions from the hazards and the forecast values the tour carries.
 * Overnights come from the planner (stored beside the tour); a tour without
 * them is treated as day hikes.
 */
export function tripFromTour(tour: ContractTour, meta?: PlannedTrip): TripSummary {
  const stages = tour.stages;
  const last = stages.length - 1;
  const temps = stages.flatMap((stage) => stage.profile.flatMap((s) => (s.weather.values ? [s.weather.values] : [])));
  const categories = new Set(tour.hazards.map((h) => h.category));
  const conditions: TripConditions = {
    ...(temps.length > 0
      ? {
          minTempC: Math.round(Math.min(...temps.map((v) => v.temperatureC))),
          maxTempC: Math.round(Math.max(...temps.map((v) => v.temperatureC))),
          wet: temps.some((v) => v.precipitationMmPerH >= 0.5),
        }
      : {}),
    ...(categories.has('recent_snow') || categories.has('icing') ? { snow: true } : {}),
    ...(categories.has('glacier') ? { glacier: true } : {}),
    ...(categories.has('via_ferrata') ? { viaFerrata: true } : {}),
  };
  const first = stages[0];
  return {
    title: tour.title,
    region: meta?.region ?? first?.from.name ?? tour.title,
    startDate: first ? localDate(first.departureAt, tour.timeZone) : tour.generatedAt.slice(0, 10),
    groupSize: meta?.groupSize ?? 1,
    days: stages.map((stage, i) => ({
      day: i + 1,
      date: localDate(stage.departureAt, tour.timeZone),
      fromName: stage.from.name,
      toName: stage.to.name,
      km: round1(stage.distanceM / 1000),
      ascentM: Math.round(stage.ascentM),
      descentM: Math.round(stage.descentM),
      hours: round1((Date.parse(stage.arrivalAt) - Date.parse(stage.departureAt)) / 3_600_000),
      maxElevationM: Math.round(Math.max(...stage.profile.map((s) => s.elevationM))),
      overnight: i === last ? 'none' : OVERNIGHT[meta?.overnights?.[i] ?? 'none'],
    })),
    ...(Object.keys(conditions).length > 0 ? { conditions } : {}),
  };
}
