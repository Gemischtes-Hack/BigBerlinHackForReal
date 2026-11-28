import type { GearResult, MealsResult, MyGearItem, Profile, ProfileDocument, SuppliesEvent, TourSupplyResults, TripSummary } from '@wander/supplies';

/** Same-origin API (dev proxy and hosted); provider keys stay in apps/api. */
const API = '/api';

/** Fired on `window` after the profile or gear was saved, so open supply views can refresh. */
export const PROFILE_SAVED = 'wander:profile-saved';

export class SuppliesError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

async function failure(res: Response): Promise<SuppliesError> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  if (res.status === 401) return new SuppliesError('unauthenticated', 'Bitte melde dich an, um Profil und Ausrüstung zu nutzen.');
  return new SuppliesError(body.error ?? `http-${res.status}`, body.message ?? `Der Server antwortet mit Fehler ${res.status}.`);
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { credentials: 'same-origin', cache: 'no-store', ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
  } catch {
    throw new SuppliesError('offline', 'Keine Verbindung zum Server. Bitte prüfe deine Internetverbindung.');
  }
  if (!res.ok) throw await failure(res);
  return (await res.json()) as T;
}

export const loadProfile = () => call<ProfileDocument>('/profile');

export async function saveProfile(profile: Profile): Promise<ProfileDocument> {
  const doc = await call<ProfileDocument>('/profile', { method: 'PUT', body: JSON.stringify({ profile }) });
  window.dispatchEvent(new Event(PROFILE_SAVED));
  return doc;
}

export async function saveGear(gear: MyGearItem[]): Promise<MyGearItem[]> {
  const { gear: saved } = await call<{ gear: MyGearItem[] }>('/gear', { method: 'PUT', body: JSON.stringify({ gear }) });
  window.dispatchEvent(new Event(PROFILE_SAVED));
  return saved;
}

/** Reads the NDJSON stream of a supplies route; progress lines go to `onProgress`. */
async function streamed<T>(path: string, trip: TripSummary, signal: AbortSignal, onProgress: (step: string, detail?: string) => void, routeId?: string, comment?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trip, routeId, comment: comment?.trim() || undefined }), signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new SuppliesError('offline', 'Keine Verbindung zum Server. Bitte prüfe deine Internetverbindung.');
  }
  if (!res.ok || !res.body) throw await failure(res);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const event = JSON.parse(buffer.slice(0, nl)) as SuppliesEvent<T>;
      buffer = buffer.slice(nl + 1);
      if (event.type === 'progress') onProgress(event.step, event.detail);
      else if (event.type === 'result') return event.result;
      else throw new SuppliesError('failed', `Das hat nicht geklappt: ${event.message}`);
    }
  }
  throw new SuppliesError('incomplete', 'Die Antwort kam unvollständig an. Bitte erneut versuchen.');
}

export const requestGear = (trip: TripSummary, signal: AbortSignal, onProgress: (step: string, detail?: string) => void, routeId?: string, comment?: string) =>
  streamed<GearResult>('/supplies/gear', trip, signal, onProgress, routeId, comment);

export const requestMeals = (trip: TripSummary, signal: AbortSignal, onProgress: (step: string, detail?: string) => void, routeId?: string, comment?: string) =>
  streamed<MealsResult>('/supplies/meals', trip, signal, onProgress, routeId, comment);

export const loadTourSupplies = (id: string) => call<TourSupplyResults>(`/tours/${encodeURIComponent(id)}/supplies`, { signal: AbortSignal.timeout(10000) });
