/** Late-return alert: the API texts a contact via Vonage if the hiker has not tapped "I'm back" by the time. */
export type AlertStatus = 'scheduled' | 'sent' | 'dry-run' | 'cancelled' | 'failed';
export type SmsMode = 'dry-run' | 'live';

export interface LateAlert {
  id: string;
  tourId: string;
  dueAt: string;
  /** Masked number; the number itself is kept only until the alert ends. */
  contact: string;
  name: string | null;
  status: AlertStatus;
  createdAt: string;
  firedAt: string | null;
  cancelledAt: string | null;
  error?: string;
}

export interface AlertView {
  alert: LateAlert;
  smsMode: SmsMode;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T | undefined> {
  let response: Response;
  try {
    const headers = init.body === undefined ? init.headers : { 'content-type': 'application/json', ...init.headers };
    response = await fetch(`/api${path}`, { credentials: 'same-origin', cache: 'no-store', ...init, ...(headers ? { headers } : {}) });
  } catch {
    throw new Error('No connection. The alert needs the network.');
  }
  if (response.status === 204) return undefined;
  const body = (await response.json().catch(() => ({}))) as T & { message?: string; error?: string };
  if (!response.ok) throw Object.assign(new Error(body.message ?? body.error ?? `Error ${response.status}`), { status: response.status });
  return body;
}

const path = (tourId: string) => `/tours/${encodeURIComponent(tourId)}/alert`;

export const loadAlert = (tourId: string) => call<AlertView>(path(tourId));
export const setAlert = async (tourId: string, input: { dueAt: string; phone: string; name?: string }) =>
  (await call<AlertView>(path(tourId), { method: 'POST', body: JSON.stringify(input) }))!;
export const cancelAlert = async (tourId: string) => (await call<AlertView>(`${path(tourId)}/cancel`, { method: 'POST', body: '{}' }))!;

const pad = (value: number) => String(value).padStart(2, '0');

/** "HH:MM" in local time, `hours` from now, rounded up to the next quarter hour. */
export function defaultTime(nowMs: number, hours = 6): string {
  const at = new Date(nowMs + hours * 3_600_000);
  const quarter = Math.ceil(at.getMinutes() / 15) * 15;
  at.setMinutes(quarter, 0, 0);
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`;
}

/** A local "HH:MM" as the next such instant: today if still ahead, else tomorrow. */
export function dueInstant(time: string, nowMs: number): string | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (!match) return null;
  const due = new Date(nowMs);
  due.setHours(Number(match[1]), Number(match[2]), 0, 0);
  if (due.getTime() <= nowMs) due.setDate(due.getDate() + 1);
  return due.toISOString();
}

/** Whether a due instant falls on the day after `nowMs`, in local time. */
export function isTomorrow(dueAt: string, nowMs: number): boolean {
  return new Date(dueAt).toDateString() !== new Date(nowMs).toDateString();
}
