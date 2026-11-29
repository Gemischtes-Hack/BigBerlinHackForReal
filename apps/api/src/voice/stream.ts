import { GRADIUM_TTS_URL, GradiumError, TTS_VOICES, type VoiceFetch } from './gradium.ts';

/** Gradium's PCM output: mono 16-bit little-endian at 48 kHz, about 80 ms per message. */
export const SPEECH_SAMPLE_RATE = 48_000;

type Streaming = Awaited<ReturnType<VoiceFetch>> & { body?: ReadableStream<Uint8Array> | null };

/**
 * Speaks `text` and yields PCM as Gradium streams it, so playback can start
 * with the first message instead of after the whole clip.
 */
export async function* streamSpeech(
  text: string,
  options: { apiKey: string; lang: 'de' | 'en'; fetch: VoiceFetch; signal?: AbortSignal },
): AsyncGenerator<Uint8Array> {
  const response = (await options.fetch(GRADIUM_TTS_URL, {
    method: 'POST',
    headers: { 'x-api-key': options.apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ text, voice_id: TTS_VOICES[options.lang], output_format: 'pcm', only_audio: false }),
    ...(options.signal ? { signal: options.signal } : {}),
  })) as Streaming;
  if (!response.ok) throw new GradiumError(`Gradium responded ${response.status}`, 502);
  const read = (line: string): Uint8Array | undefined => {
    if (!line.trim()) return undefined;
    const message = JSON.parse(line) as { type?: string; audio?: string; message?: string };
    if (message.type === 'error') throw new GradiumError(`Gradium error: ${message.message ?? 'unknown'}`, 502);
    return message.type === 'audio' && message.audio ? new Uint8Array(Buffer.from(message.audio, 'base64')) : undefined;
  };
  let sent = 0;
  if (response.body) {
    const decoder = new TextDecoder();
    let buffer = '';
    for await (const part of response.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(part, { stream: true });
      let end: number;
      while ((end = buffer.indexOf('\n')) >= 0) {
        const audio = read(buffer.slice(0, end));
        buffer = buffer.slice(end + 1);
        if (audio) { sent += 1; yield audio; }
      }
    }
    const last = read(buffer);
    if (last) { sent += 1; yield last; }
  } else {
    for (const line of (await response.text()).split('\n')) {
      const audio = read(line);
      if (audio) { sent += 1; yield audio; }
    }
  }
  if (sent === 0) throw new GradiumError('Gradium returned no audio', 502);
}

/**
 * Speech made ahead of the tap, such as the first sentence of a new briefing.
 * Kept per process for half an hour; a request for the same text replays it.
 */
export class SpeechCache {
  private readonly entries = new Map<string, { at: number; audio: Promise<Uint8Array[]> }>();
  private readonly now: () => number;
  private readonly limit: number;
  constructor(now: () => number = Date.now, limit = 64) {
    this.now = now;
    this.limit = limit;
  }

  private key(text: string, lang: string): string {
    return `${lang}\u0000${text}`;
  }

  get(text: string, lang: string): Promise<Uint8Array[]> | undefined {
    const key = this.key(text, lang);
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    if (this.now() - hit.at > 30 * 60_000) {
      this.entries.delete(key);
      return undefined;
    }
    return hit.audio;
  }

  /** Starts speaking `text` in the background; failures only drop the entry. */
  warm(text: string, lang: 'de' | 'en', speak: () => AsyncGenerator<Uint8Array>): void {
    const key = this.key(text, lang);
    if (this.get(text, lang)) return;
    const audio = (async () => {
      const chunks: Uint8Array[] = [];
      for await (const chunk of speak()) chunks.push(chunk);
      return chunks;
    })();
    audio.catch(() => this.entries.delete(key));
    this.entries.set(key, { at: this.now(), audio });
    if (this.entries.size > this.limit) this.entries.delete(this.entries.keys().next().value as string);
  }
}
