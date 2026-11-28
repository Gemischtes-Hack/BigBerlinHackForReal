import type { Tour as ContractTour } from '@wander/contracts';
import type { Intent, Plan, RevisionAction } from '@wander/planning';

/** Server-side API base. Contains no secrets; provider keys live only in apps/api. */
export const PLANNING_API = '/api';

export interface SourcePage {
  place: string;
  title: string;
  url: string;
  retrievedAt: string;
  note: string;
}

export interface PlaceRef {
  name: string;
  lon: number;
  lat: number;
}

export interface PlanResult extends Plan {
  intentSource: 'gemini' | 'regeln';
  notes: string[];
  places: PlaceRef[];
  start: PlaceRef;
  evidence: { status: 'ok' | 'unavailable'; reason?: string; sources: SourcePage[] };
}

export type StreamEvent =
  | { type: 'progress'; step: string; detail?: string }
  | { type: 'result'; plan: PlanResult }
  | { type: 'error'; message: string };

async function post(path: string, body: unknown, signal: AbortSignal, onProgress: (step: string) => void): Promise<PlanResult> {
  const res = await fetch(`${PLANNING_API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(`API ${res.status}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const event = JSON.parse(buffer.slice(0, nl)) as StreamEvent;
      buffer = buffer.slice(nl + 1);
      if (event.type === 'progress') onProgress(event.step);
      else if (event.type === 'result') return event.plan;
      else throw new Error(event.message);
    }
  }
  throw new Error('Antwort unvollständig');
}

export const requestPlan = (sentence: string, signal: AbortSignal, p: (s: string) => void) => post('/planning/plan', { sentence }, signal, p);
export const requestReplan = (intent: Intent, revision: number, signal: AbortSignal, p: (s: string) => void) =>
  post('/planning/replan', { intent, revision }, signal, p);
export const requestRevision = (plan: PlanResult, action: RevisionAction, signal: AbortSignal, p: (s: string) => void) =>
  post('/planning/revise', { plan, action }, signal, p);

/** One measured alternative as a contract tour, ready for map, forecast and offline pack. */
export async function requestTour(plan: PlanResult, alternativeId: string, signal?: AbortSignal): Promise<ContractTour> {
  const res = await fetch(`${PLANNING_API}/planning/tour`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan, alternativeId }),
    signal,
  });
  const body = (await res.json().catch(() => ({}))) as { tour?: ContractTour; error?: string };
  if (!res.ok || !body.tour) throw new Error(body.error ?? `API ${res.status}`);
  return body.tour;
}
