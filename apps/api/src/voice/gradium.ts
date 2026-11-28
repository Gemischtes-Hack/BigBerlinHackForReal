/** Gradium speech-to-text over REST (https://docs.gradium.ai/guides/speech-to-text-rest.md). */
export const GRADIUM_ASR_URL = 'https://eu.api.gradium.ai/api/speech/asr';

export type VoiceFetch = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'text'>>;

export class GradiumError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const RATES = new Set([8000, 16000, 22050, 24000, 44100, 48000]);

/** Sends mono 16-bit little-endian PCM and joins the streamed `text` messages. */
export async function transcribePcm(
  pcm: Uint8Array,
  options: { apiKey: string; sampleRate: number; language: string; fetch: VoiceFetch },
): Promise<string> {
  if (!RATES.has(options.sampleRate)) throw new GradiumError(`unsupported sample rate ${options.sampleRate}`, 400);
  const query = new URLSearchParams({
    json_config: JSON.stringify({ language: options.language }),
    input_format: `pcm_${options.sampleRate}`,
  });
  const response = await options.fetch(`${GRADIUM_ASR_URL}?${query}`, {
    method: 'POST',
    headers: { 'x-api-key': options.apiKey, 'content-type': 'audio/pcm' },
    body: pcm,
  });
  const body = await response.text();
  if (!response.ok) throw new GradiumError(`Gradium responded ${response.status}`, 502);
  const parts: string[] = [];
  for (const line of body.split('\n')) {
    if (!line.trim()) continue;
    const message = JSON.parse(line) as { type?: string; text?: string; message?: string };
    if (message.type === 'error') throw new GradiumError(`Gradium error: ${message.message ?? 'unknown'}`, 502);
    if (message.type === 'text' && message.text) parts.push(message.text.trim());
  }
  return parts.filter(Boolean).join(' ');
}
