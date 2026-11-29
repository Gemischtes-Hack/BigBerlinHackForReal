import type { Tour } from '@wander/contracts';
import type { SharedPlan } from '@wander/share';

/** Same-origin API; the Vonage key stays in apps/api. */
const API = '/api';

export interface ContactView {
  name: string;
  senderName: string;
  /** Masked, e.g. "+41 ••• 567". */
  phone: string;
  consentAt: string;
}

export interface ShareMessageView {
  kind: 'start' | 'arrival';
  to: string;
  text: string;
  segments: number;
  mode: 'dry-run' | 'live';
  status: 'dry-run' | 'sent' | 'failed';
  at: string;
  error?: string;
}

export interface ShareView {
  plan: SharedPlan;
  createdAt: string;
  expiresAt: string;
  checkedInAt: string | null;
  messages: ShareMessageView[];
  smsMode: 'dry-run' | 'live';
  /** Only in the answer that created the share; the server keeps a hash. */
  link?: string;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    // a JSON content type without a body is refused by the API, so DELETE goes without one
    const headers = init.body === undefined ? init.headers : { 'content-type': 'application/json', ...init.headers };
    response = await fetch(`${API}${path}`, { credentials: 'same-origin', cache: 'no-store', ...init, ...(headers ? { headers } : {}) });
  } catch {
    throw new Error('Keine Verbindung. Teilen und Melden brauchen Netz.');
  }
  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => ({}))) as T & { message?: string; error?: string };
  if (!response.ok) throw Object.assign(new Error(body.message ?? body.error ?? `Fehler ${response.status}`), { status: response.status });
  return body;
}

export const loadContact = () => call<{ contact: ContactView | null; smsMode: 'dry-run' | 'live' }>('/profile/contact');
export const saveContact = (input: { name: string; phone: string; senderName: string; consent: boolean }) =>
  call<{ contact: ContactView }>('/profile/contact', { method: 'PUT', body: JSON.stringify(input) });
export const removeContact = () => call<void>('/profile/contact', { method: 'DELETE' });

const linkKey = (tourId: string) => `wander.share.v1.${tourId}`;

/** The link exists only on the device that created it. */
export function rememberedLink(tourId: string, expiresAt: string): string | undefined {
  try {
    const stored = JSON.parse(localStorage.getItem(linkKey(tourId)) ?? 'null') as { link: string; expiresAt: string } | null;
    return stored && stored.expiresAt === expiresAt ? stored.link : undefined;
  } catch {
    return undefined;
  }
}

function rememberLink(tourId: string, view: ShareView): void {
  try {
    if (view.link) localStorage.setItem(linkKey(tourId), JSON.stringify({ link: view.link, expiresAt: view.expiresAt }));
  } catch {
    // storage blocked: the link shows in this session
  }
}

export async function shareTour(tour: Tour, options: { alarmAfterMin: number; notify: boolean }): Promise<ShareView> {
  const view = await call<ShareView>(`/tours/${encodeURIComponent(tour.id)}/share`, { method: 'POST', body: JSON.stringify({ tour, ...options }) });
  rememberLink(tour.id, view);
  return view;
}

/** The active share of a tour, or null. */
export async function loadShare(tourId: string): Promise<ShareView | null> {
  const view = await call<ShareView | undefined>(`/tours/${encodeURIComponent(tourId)}/share`);
  if (!view) return null;
  const link = rememberedLink(tourId, view.expiresAt);
  return link ? { ...view, link } : view;
}

export async function checkIn(tourId: string): Promise<ShareView> {
  const view = await call<ShareView>(`/tours/${encodeURIComponent(tourId)}/share/checkin`, { method: 'POST', body: '{}' });
  const link = rememberedLink(tourId, view.expiresAt);
  return link ? { ...view, link } : view;
}

export const endShare = (tourId: string) => call<void>(`/tours/${encodeURIComponent(tourId)}/share`, { method: 'DELETE' });

export const SHARE_CHANGED = 'wander:share-changed';
