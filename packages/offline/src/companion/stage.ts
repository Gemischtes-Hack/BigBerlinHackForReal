import { haversineM, localTime } from '@wander/contracts';
import type { Instant, Tour } from '@wander/contracts';
import type { TourExtras } from './extras.ts';

// A trek walked over several days is answered one stage at a time: "how far"
// means to tonight's hut, and times stay on the walking day.

/** Places this close to a stage's start or end count as that stage's own (the hut at the end, the stop at the start). */
const AT_END_M = 300;

/** True when the stages start on different local days. */
export function walkedByDay(tour: Tour): boolean {
  return new Set(tour.stages.map((stage) => localTime(stage.departureAt, tour.timeZone).date)).size > 1;
}

/** The tour cut to one stage, with the hazards, food, places and ways down that belong to it. */
export function stageView(
  tour: Tour,
  extras: TourExtras,
  index: number,
  withNext = true,
): { tour: Tour; extras: TourExtras } {
  const stage = tour.stages[Math.min(Math.max(0, index), tour.stages.length - 1)]!;
  const at = tour.stages.indexOf(stage);
  const previous = tour.stages[at - 1];
  const next = tour.stages[at + 1];
  const own = <T extends { stageId: string }>(items: readonly T[]): T[] => items.filter((item) => item.stageId === stage.id);
  // a hut, shelter or stop at the end or start of the stage counts as its own; passes stay where they are
  const crosses = (place: TourExtras['places'][number]) =>
    place.kind === 'hut' || place.kind === 'shelter' || place.kind === 'transit_stop';
  const places = extras.places.flatMap((place) => {
    if (place.stageId === stage.id) return [place];
    if (!crosses(place)) return [];
    if (next && place.stageId === next.id && place.distanceM <= AT_END_M)
      return [{ ...place, stageId: stage.id, distanceM: stage.distanceM }];
    if (previous && place.stageId === previous.id && place.distanceM >= previous.distanceM - AT_END_M)
      return [{ ...place, stageId: stage.id, distanceM: 0 }];
    return [];
  });
  // stops where this stage's ways down end, even when stored with another stage
  const exits = own(extras.exits);
  for (const place of extras.places) {
    if (place.kind !== 'transit_stop' || places.some((kept) => kept.id === place.id)) continue;
    const exit = exits.find((candidate) => haversineM(candidate.to.position, place.position) < 100);
    if (exit) places.push({ ...place, stageId: stage.id, distanceM: exit.distanceM });
  }
  return {
    tour: {
      ...tour,
      stages: [stage],
      hazards: own(tour.hazards),
      unassessed: own(tour.unassessed),
      ...(tour.pois ? { pois: own(tour.pois) } : {}),
      kit: tour.kit.filter((item) => item.stageIds.includes(stage.id)).map((item) => ({ ...item, stageIds: [stage.id] })),
      food: tour.food.flatMap((entry): Tour['food'] => {
        if (entry.type === 'carry') return entry.stageIds.includes(stage.id) ? [{ ...entry, stageIds: [stage.id] }] : [];
        return entry.stageId === stage.id ? [entry] : [];
      }),
    },
    extras: {
      places,
      exits,
      ...(extras.coverageGaps ? { coverageGaps: own(extras.coverageGaps) } : {}),
      ...(extras.coverageRuns ? { coverageRuns: own(extras.coverageRuns) } : {}),
      ...(extras.guideposts ? { guideposts: own(extras.guideposts) } : {}),
      ...(extras.landmarks ? { landmarks: extras.landmarks } : {}),
      ...(extras.avalanche ? { avalanche: { ...extras.avalanche, regions: own(extras.avalanche.regions) } } : {}),
      // "tomorrow" needs the next stage; it gets its own view without a further one
      ...(withNext ? { nextStage: at + 1 < tour.stages.length ? stageView(tour, extras, at + 1, false) : null } : {}),
      ...(withNext
        ? {
            laterPlaces: tour.stages.slice(at + 2).flatMap((_, k) =>
              stageView(tour, extras, at + 2 + k, false)
                .extras.places.filter((place) => place.kind === 'hut' || place.kind === 'pass' || place.kind === 'transit_stop')
                .map((place) => ({
                  label: place.label,
                  kind: place.kind as 'hut' | 'pass' | 'transit_stop',
                  stage: at + 3 + k,
                  evidenceId: place.evidenceId,
                  ...(place.timetable ? { timetable: place.timetable } : {}),
                })),
            ),
          }
        : {}),
    },
  };
}

/** Planned time at a distance into the stage, from its profile. */
export function plannedAt(tour: Tour, index: number, distanceM: number): Instant {
  const stage = tour.stages[index] ?? tour.stages[0]!;
  let best = stage.profile[0]!;
  for (const sample of stage.profile)
    if (Math.abs(sample.distanceM - distanceM) < Math.abs(best.distanceM - distanceM)) best = sample;
  return best.at;
}
