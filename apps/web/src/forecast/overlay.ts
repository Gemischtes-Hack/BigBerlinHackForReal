import { parseTour, type Tour as ContractTour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import { applyVerdict, type StartVerdict } from '@wander/forecast';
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

export { applyVerdict } from '@wander/forecast';

/** A tour (the shared example by default) as the forecast sees it, or null if it cannot be read. */
export function forecastTourView(verdict: StartVerdict, tour: unknown = exampleTour, now: Date = new Date()): Tour | null {
  const parsed = parseTour(tour);
  if (parsed.outcome !== 'complete' && parsed.outcome !== 'partial') return null;
  return toTourView(applyVerdict(parsed.tour, verdict), 'partial', now);
}

/** Hazards with a time window: the ones a departure shift can move into or out of. */
export const timedHazards = (verdict: StartVerdict) => verdict.hazards.filter((hazard) => hazard.window != null);

/** Start check at the shifted departure: the example from its endpoint, any other tour by POST with live sources. */
export async function fetchStart(shiftMin: number, signal?: AbortSignal, tour?: ContractTour): Promise<StartResponse> {
  const response = tour
    ? await fetch('/api/forecast/start', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ tour, departureShiftMin: shiftMin }),
        signal,
      })
    : await fetch(`/api/forecast/example/start?source=auto&departureShiftMin=${shiftMin}`, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return (await response.json()) as StartResponse;
}
