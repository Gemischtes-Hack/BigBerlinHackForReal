import type { Tour } from '@wander/contracts';
import type { StartVerdict } from './assess.ts';

/**
 * The tour walked at the assessed departure: stage and sample times from the
 * verdict's timeline, hazards, gaps and sources from the verdict. Map, profile
 * and offline pack then carry the forecast with their own patterns.
 */
export function applyVerdict(tour: Tour, verdict: StartVerdict): Tour {
  const at = new Map(verdict.timeline.map((point) => [`${point.stageId}@${point.distanceM}`, point.at]));
  return {
    ...tour,
    stages: tour.stages.map((stage) => {
      const profile = stage.profile.map((sample) => ({ ...sample, at: at.get(`${stage.id}@${sample.distanceM}`) ?? sample.at }));
      return {
        ...stage,
        profile,
        departureAt: profile[0]?.at ?? stage.departureAt,
        arrivalAt: profile[profile.length - 1]?.at ?? stage.arrivalAt,
      };
    }),
    hazards: verdict.hazards,
    unassessed: verdict.unassessed,
    evidence: verdict.evidence,
    ...(verdict.weatherSnapshots ? { weatherSnapshots: verdict.weatherSnapshots } : {}),
  };
}
