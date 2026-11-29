import type { Tour as ContractTour, TourSettings, TourSettingsPatch } from '@wander/contracts';
import { DEFAULT_TOUR_SETTINGS } from '@wander/contracts';
import { rememberTourSettings, storedTourSettings } from '../tour/settings.ts';
import type { HikerProfile, Intent, Itinerary, Plan, PlanWarning, RevisionAction, TripMeta, TripOverrides } from '@wander/planning';
import { apiStatusText } from '../ui/session.ts';
import { errorText } from '../ui/limit.ts';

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

export interface PlannerInfo {
  kind: 'agent' | 'regeln';
  model: string | null;
  geminiCalls: number;
  toolCalls: number;
  routerCalls: number;
  durationMs: number;
}

export interface PlanResult extends Plan {
  routeIds?: Record<string, string>;
  sentence?: string;
  profile?: HikerProfile;
  intentSource: 'gemini' | 'regeln';
  notes: string[];
  places: PlaceRef[];
  start: PlaceRef;
  evidence: { status: 'ok' | 'unavailable'; reason?: string; sources: SourcePage[] };
  itineraries: Itinerary[];
  warnings: PlanWarning[];
  assumptions: string[];
  planner?: PlannerInfo;
}

export type StreamEvent =
  | { type: 'progress'; step: string; detail?: string }
  | { type: 'result'; plan: PlanResult }
  | { type: 'error'; message: string };

export type OnProgress = (step: string, detail?: string) => void;

export const OFFLINE_MESSAGE = 'No connection. Planning needs internet; open downloaded tours under “My tours”.';
export const UNREACHABLE_MESSAGE = 'The planning service is unreachable right now. Please try again shortly.';
export const INCOMPLETE_MESSAGE = 'The planner stopped before the route was finished. Please try again.';

/** Sends a planning request; a request that cannot reach the server fails with a message for the hiker, not the browser's. */
async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new Error(globalThis.navigator?.onLine === false ? OFFLINE_MESSAGE : UNREACHABLE_MESSAGE, { cause: error });
  }
}

async function post(path: string, body: unknown, signal: AbortSignal, onProgress: OnProgress): Promise<PlanResult> {
  const res = await send(`${PLANNING_API}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-wander-request-id': crypto.randomUUID() },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) throw new Error(await errorText(res));
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    let chunk: ReadableStreamReadResult<string>;
    try {
      chunk = await reader.read();
    } catch (error) {
      if (signal.aborted) throw error;
      throw new Error(INCOMPLETE_MESSAGE, { cause: error });
    }
    const { value, done } = chunk;
    if (done) break;
    buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 1);
      let event: StreamEvent;
      try {
        event = JSON.parse(line) as StreamEvent;
      } catch (error) {
        throw new Error(INCOMPLETE_MESSAGE, { cause: error });
      }
      if (event.type === 'progress') onProgress(event.step, event.detail);
      else if (event.type === 'result') return event.plan;
      else throw new Error(event.message);
    }
  }
  // The connection ended without a result, e.g. cut by a proxy timeout.
  throw new Error(INCOMPLETE_MESSAGE);
}

export const requestPlan = (sentence: string, trip: TripOverrides, profile: HikerProfile | undefined, signal: AbortSignal, p: OnProgress) =>
  post('/planning/plan', { sentence, ...(Object.keys(trip).length ? { trip } : {}), ...(profile ? { profile } : {}) }, signal, p);
export const requestReplan = (plan: PlanResult, intent: Intent, signal: AbortSignal, p: OnProgress) =>
  post('/planning/replan', { intent, revision: plan.revision, ...(plan.sentence ? { sentence: plan.sentence } : {}), ...(plan.profile ? { profile: plan.profile } : {}) }, signal, p);
export const requestRevision = (plan: PlanResult, action: RevisionAction, signal: AbortSignal, p: OnProgress) =>
  post('/planning/revise', { plan, action }, signal, p);

/** One measured itinerary as a contract tour (one stage per day), plus the trip data that is not part of the contract. */
export async function requestTour(plan: PlanResult, itineraryId: string, signal?: AbortSignal): Promise<{ tour: ContractTour; trip: TripMeta }> {
  const res = await send(`${PLANNING_API}/planning/tour`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan, itineraryId }),
    signal,
  });
  const body = (await res.json().catch(() => ({}))) as { tour?: ContractTour; trip?: TripMeta; error?: string };
  if (!res.ok || !body.tour) throw new Error(body.error ?? apiStatusText(res.status));
  const days = body.tour.stages.length;
  return { tour: body.tour, trip: body.trip ?? { days, groupSize: plan.intent.groupSize?.value ?? 1, children: plan.intent.children?.value ?? false } };
}

export const isAccountRoute = (id: string) => /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id);

async function tourApi<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${PLANNING_API}/tours${path}`, { cache: 'no-store', signal: AbortSignal.timeout(8000), ...init });
  if (!response.ok) throw new Error(response.status === 404 ? 'Tour not found in your account.' : 'No connection to the tour library.');
  return response.status === 204 ? undefined as T : await response.json() as T;
}

export const listAccountTours = (offset = 0, savedOnly = false) => tourApi<{ tours: import('@wander/planning').AccountTourSummary[]; next: number | null }>(`?offset=${offset}&saved=${savedOnly}`);
export interface AccountTourDocument {
  /** With the account's start shift applied. */
  tour: ContractTour;
  trip: TripMeta;
  savedAt: string | null;
  settings: TourSettings;
}

export async function openAccountTour(id: string, signal?: AbortSignal): Promise<AccountTourDocument> {
  const body = await tourApi<Omit<AccountTourDocument, 'settings'> & { settings?: TourSettings }>(`/${encodeURIComponent(id)}`, signal ? { signal } : undefined);
  const settings = body.settings ?? DEFAULT_TOUR_SETTINGS;
  rememberTourSettings(id, settings);
  return { ...body, settings };
}

/**
 * Changes the start shift or stage of an account tour. The device copy changes
 * at once; when the server refuses, it is put back and the error is thrown.
 */
export async function updateTourSettings(id: string, patch: TourSettingsPatch): Promise<TourSettings> {
  const previous = storedTourSettings(id) ?? DEFAULT_TOUR_SETTINGS;
  rememberTourSettings(id, { ...previous, ...patch });
  try {
    const { settings } = await tourApi<{ settings: TourSettings }>(`/${encodeURIComponent(id)}/settings`, {
      method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch),
    });
    rememberTourSettings(id, settings);
    return settings;
  } catch (error) {
    rememberTourSettings(id, previous);
    throw error;
  }
}
export const SAVED_TOURS_CHANGED = 'wander:saved-tours-changed';

export async function saveAccountTour(id: string) {
  await tourApi<void>(`/${encodeURIComponent(id)}/saved`, { method: 'PUT' });
  window.dispatchEvent(new Event(SAVED_TOURS_CHANGED));
}

export async function deleteAccountTour(id: string) {
  await tourApi<void>(`/${encodeURIComponent(id)}`, { method: 'DELETE' });
  window.dispatchEvent(new Event(SAVED_TOURS_CHANGED));
}

export const importAccountTour = (tour: ContractTour) => tourApi<{ id: string }>('/import', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tour }),
});
