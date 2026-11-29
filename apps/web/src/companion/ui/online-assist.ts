import type { Tour } from '@wander/contracts';
import { isEmergency, type Command } from '@wander/offline/companion';

export interface OnlineAnswer {
  answer: string;
  model: string;
  checkedAt: string;
}

export type OnlineResult = OnlineAnswer | { emergency: true };

/** Only questions the device could not place get the online offer; never judgement ("is it safe?") or emergencies. */
export function offersOnline(command: Command, emergencyFound: boolean, question: string): boolean {
  if (emergencyFound || isEmergency(question)) return false;
  return command.befehl === 'unklar' && command.grund !== 'beurteilung';
}

export async function askOnline(input: { question: string; lang: 'de' | 'en'; tourId?: string | undefined; tour?: Tour | null | undefined }, signal?: AbortSignal): Promise<OnlineResult> {
  // the emergency rules always come first, also here
  if (isEmergency(input.question)) return { emergency: true };
  let response: Response;
  try {
    response = await fetch('/api/companion/ask-online', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: input.question, lang: input.lang, ...(input.tourId ? { tourId: input.tourId } : {}), ...(input.tour ? { tour: input.tour } : {}) }),
      ...(signal ? { signal } : {}),
    });
  } catch {
    throw new Error('No connection. The online answer needs the network.');
  }
  const body = (await response.json().catch(() => ({}))) as Partial<OnlineAnswer> & { emergency?: boolean; error?: string; message?: string };
  if (!response.ok) throw new Error(response.status === 429 ? 'Too many online questions. Try again later.' : (body.message ?? body.error ?? `Online answer unavailable (${response.status})`));
  if (body.emergency) return { emergency: true };
  if (typeof body.answer !== 'string' || !body.answer.trim()) throw new Error('Gemini gave no answer.');
  return { answer: body.answer, model: body.model ?? 'Gemini', checkedAt: body.checkedAt ?? new Date().toISOString() };
}
