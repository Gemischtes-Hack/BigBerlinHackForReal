import { parseTour, type Tour as ContractTour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import type { StartVerdict } from '@wander/forecast';
import { toTourView } from '../tour/source.ts';
import type { Tour } from '../tour/model.ts';

/** What `GET /forecast/example/start` answers. */
export interface StartResponse {
  source: 'live' | 'recorded';
  recordedAt: string | null;
  fallbackReason: string | null;
  synthetic: boolean;
  tourId: string;
  verdict: StartVerdict;
}

/**
 * The example tour walked at the assessed departure: stage and sample times
 * from the verdict's timeline, hazards, gaps and sources from the verdict.
 * Map, profile and inspector then show the forecast with their own patterns.
 */
export function applyVerdict(tour: ContractTour, verdict: StartVerdict): ContractTour {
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
    hazards: verdict.hazards as ContractTour['hazards'],
    unassessed: verdict.unassessed as ContractTour['unassessed'],
    evidence: verdict.evidence as ContractTour['evidence'],
  };
}

/** The shared example as the forecast sees it, or null if the example cannot be read. */
export function forecastTourView(verdict: StartVerdict, now: Date = new Date()): Tour | null {
  const parsed = parseTour(exampleTour);
  if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') return null;
  return toTourView(applyVerdict(parsed.tour, verdict), 'partial', now);
}

/** Hazards with a time window: the ones a departure shift can move into or out of. */
export const timedHazards = (verdict: StartVerdict) => verdict.hazards.filter((hazard) => hazard.window != null);

export async function fetchStart(shiftMin: number, signal?: AbortSignal): Promise<StartResponse> {
  const base = (import.meta.env.VITE_API_URL as string | undefined) ?? '';
  const response = await fetch(`${base}/forecast/example/start?source=auto&departureShiftMin=${shiftMin}`, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as StartResponse;
}
