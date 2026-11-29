import { maskPhone } from '@wander/share';

export type SmsMode = 'dry-run' | 'live';

export interface SmsResult {
  status: 'dry-run' | 'sent' | 'failed';
  messageId?: string;
  error?: string;
}

/** Sends one text to an international number (digits only). */
export interface SmsSender {
  mode: SmsMode;
  send(to: string, text: string): Promise<SmsResult>;
}

export type SmsFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ status: number; json: () => Promise<unknown> }>;

/** Test mode: the text is only logged with a masked number. Vonage is never called. */
export function dryRunSms(log: (line: string) => void = (line) => console.log(line)): SmsSender {
  return {
    mode: 'dry-run',
    async send(to, text) {
      log(`[sms testmodus] an ${maskPhone(to)}: ${text}`);
      return { status: 'dry-run' };
    },
  };
}

export const VONAGE_MESSAGES_URL = 'https://api.nexmo.com/v1/messages';

/** Vonage Messages API, SMS channel, Basic auth with the key and secret private-access already uses. */
export function vonageSms(apiKey: string, apiSecret: string, fetchImpl: SmsFetch, from = 'Wander'): SmsSender {
  const authorization = `Basic ${Buffer.from(`${apiKey}:${apiSecret}`).toString('base64')}`;
  return {
    mode: 'live',
    async send(to, text) {
      try {
        const response = await fetchImpl(VONAGE_MESSAGES_URL, {
          method: 'POST',
          headers: { authorization, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ message_type: 'text', channel: 'sms', to, from, text }),
        });
        const body = (await response.json().catch(() => ({}))) as { message_uuid?: unknown; title?: unknown };
        if (response.status === 202 && typeof body.message_uuid === 'string') return { status: 'sent', messageId: body.message_uuid };
        return { status: 'failed', error: `Vonage ${response.status}${typeof body.title === 'string' ? ` ${body.title}` : ''}` };
      } catch {
        return { status: 'failed', error: 'Vonage nicht erreichbar' };
      }
    },
  };
}

/**
 * Live only with SHARE_SMS_MODE=live and both Vonage credentials; everything
 * else, including local test mode, stays in test mode.
 */
export function smsFromEnv(env: NodeJS.ProcessEnv = process.env, fetchImpl: SmsFetch = (url, init) => fetch(url, init)): SmsSender {
  const key = env['VONAGE_API_KEY'];
  const secret = env['VONAGE_API_SECRET'];
  if (env['SHARE_SMS_MODE'] === 'live' && key && secret) return vonageSms(key, secret, fetchImpl, env['VONAGE_SMS_FROM'] || 'Wander');
  return dryRunSms();
}
