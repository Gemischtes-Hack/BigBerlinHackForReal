/** Partner health as the API reports it; the API checks each partner server-side and caches the result. */
export type PartnerId = 'distil' | 'gradium' | 'gemini' | 'google-weather' | 'google-cloud' | 'tavily' | 'vonage';
export type PartnerState = 'ok' | 'test-mode' | 'off' | 'error';

export interface PartnerHealth {
  id: PartnerId;
  name: string;
  role: string;
  state: PartnerState;
  detail: string;
  checkedAt: string;
}

export interface PartnerStatusView {
  checkedAt: string;
  partners: PartnerHealth[];
}

/** Shown when the check cannot be reached, in this order. */
export const PARTNER_NAMES: { id: PartnerId; name: string }[] = [
  { id: 'distil', name: 'Distil Labs' },
  { id: 'gradium', name: 'Gradium' },
  { id: 'gemini', name: 'Gemini' },
  { id: 'google-cloud', name: 'Google Cloud' },
  { id: 'google-weather', name: 'Google Weather' },
  { id: 'tavily', name: 'Tavily' },
  { id: 'vonage', name: 'Vonage' },
];

export const STATE_LABEL: Record<PartnerState, string> = {
  ok: 'Live',
  'test-mode': 'Test mode',
  off: 'Not configured',
  error: 'Error',
};

export async function loadPartnerStatus(signal?: AbortSignal): Promise<PartnerStatusView> {
  const response = await fetch('/api/partners/status', { credentials: 'same-origin', cache: 'no-store', ...(signal ? { signal } : {}) });
  if (!response.ok) throw new Error(`Partner check failed (${response.status})`);
  const body = (await response.json()) as PartnerStatusView;
  if (!Array.isArray(body.partners)) throw new Error('Partner check returned no list');
  return body;
}
