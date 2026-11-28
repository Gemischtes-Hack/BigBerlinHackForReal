/** Vonage Verify v2 with Basic auth (API key + secret). Server-side only. */
export type AuthFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<{ status: number; json: () => Promise<unknown> }>;

export type StartResult = { ok: true; requestId: string } | { ok: false; reason: 'rate-limited' | 'busy' | 'invalid-number' | 'unavailable' };
export type CheckResult = { ok: true } | { ok: false; reason: 'invalid' | 'expired' | 'rate-limited' | 'unavailable' };

export interface Verifier {
  start(phone: string): Promise<StartResult>;
  check(requestId: string, code: string): Promise<CheckResult>;
}

const BASE = 'https://api.nexmo.com/v2/verify';

export function vonageVerifier(apiKey: string, apiSecret: string, fetchImpl: AuthFetch, brand = 'Wander'): Verifier {
  const headers = {
    authorization: `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')}`,
    'content-type': 'application/json',
    accept: 'application/json',
  };
  return {
    async start(phone) {
      try {
        const response = await fetchImpl(BASE, {
          method: 'POST',
          headers,
          body: JSON.stringify({
            brand,
            code_length: 6,
            channel_timeout: 120,
            workflow: [
              { channel: 'sms', to: phone },
              { channel: 'voice', to: phone },
            ],
          }),
        });
        if (response.status === 202 || response.status === 200) {
          const body = (await response.json()) as { request_id?: unknown };
          if (typeof body.request_id === 'string') return { ok: true, requestId: body.request_id };
          return { ok: false, reason: 'unavailable' };
        }
        if (response.status === 429) return { ok: false, reason: 'rate-limited' };
        if (response.status === 409) return { ok: false, reason: 'busy' };
        if (response.status === 422 || response.status === 400) return { ok: false, reason: 'invalid-number' };
        return { ok: false, reason: 'unavailable' };
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    },
    async check(requestId, code) {
      try {
        const response = await fetchImpl(`${BASE}/${encodeURIComponent(requestId)}`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ code }),
        });
        if (response.status === 200) {
          const body = (await response.json()) as { status?: unknown };
          return body.status === 'completed' ? { ok: true } : { ok: false, reason: 'invalid' };
        }
        if (response.status === 400) return { ok: false, reason: 'invalid' };
        // 404: unknown or already completed request; 410: expired or too many wrong codes.
        if (response.status === 404 || response.status === 410 || response.status === 409) return { ok: false, reason: 'expired' };
        if (response.status === 429) return { ok: false, reason: 'rate-limited' };
        return { ok: false, reason: 'unavailable' };
      } catch {
        return { ok: false, reason: 'unavailable' };
      }
    },
  };
}
