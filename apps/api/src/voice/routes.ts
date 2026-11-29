import type { FastifyInstance } from 'fastify';
import { GradiumError, speakText, transcribePcm, type VoiceFetch } from './gradium.ts';
import { SPEECH_SAMPLE_RATE, streamSpeech, type SpeechCache } from './stream.ts';

export interface VoiceDeps {
  /** Read at request time; never sent to the client or logged. */
  apiKey: () => string | undefined;
  fetch: VoiceFetch;
  /** Speech prepared before the tap (tour-briefing); optional. */
  cache?: SpeechCache;
}

/** Prepares speech for `text` in the background when a key is configured. */
export function warmSpeech(deps: VoiceDeps, text: string, lang: 'de' | 'en'): void {
  const apiKey = deps.apiKey();
  if (!apiKey || !deps.cache || !text.trim()) return;
  deps.cache.warm(text.trim().slice(0, 600), lang, () => streamSpeech(text.trim().slice(0, 600), { apiKey, lang, fetch: deps.fetch }));
}

const MAX_AUDIO_BYTES = 24_000 * 2 * 120; // two minutes of 24 kHz PCM

export function registerVoiceRoutes(app: FastifyInstance, deps: VoiceDeps): void {
  app.register(async (scope) => {
    scope.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_AUDIO_BYTES }, (_req, body, done) =>
      done(null, body),
    );
    scope.post<{ Querystring: { sampleRate?: string; language?: string } }>('/voice/transcribe', async (request, reply) => {
      const apiKey = deps.apiKey();
      if (!apiKey) return reply.code(503).send({ error: 'voice_unconfigured', message: 'Spracherkennung ist nicht eingerichtet.' });
      const audio = request.body;
      if (!(audio instanceof Uint8Array) || audio.length === 0)
        return reply.code(400).send({ error: 'no_audio', message: 'Keine Aufnahme erhalten.' });
      try {
        const text = await transcribePcm(audio, {
          apiKey,
          sampleRate: Number(request.query.sampleRate ?? 24_000),
          language: request.query.language ?? 'de',
          fetch: deps.fetch,
        });
        return { text, provider: 'gradium' };
      } catch (error) {
        const status = error instanceof GradiumError ? error.status : 502;
        return reply.code(status).send({ error: 'provider_failed', message: 'Spracherkennung nicht verfügbar.' });
      }
    });
    // tour-briefing: the same speech as PCM while Gradium produces it, so playback starts with the first message.
    scope.post<{ Body: { text?: string; lang?: string } }>('/voice/speak/stream', async (request, reply) => {
      const apiKey = deps.apiKey();
      if (!apiKey) return reply.code(503).send({ error: 'voice_unconfigured' });
      const text = String(request.body?.text ?? '').trim().slice(0, 600);
      if (!text) return reply.code(400).send({ error: 'no_text' });
      const lang = request.body?.lang === 'en' ? 'en' : 'de';
      const controller = new AbortController();
      reply.raw.on('close', () => { if (!reply.raw.writableFinished) controller.abort(); });
      const prepared = await deps.cache?.get(text, lang)?.catch(() => undefined);
      const source = prepared ? 'cached' : 'live';
      const chunks = prepared
        ? (async function* () { yield* prepared; })()
        : streamSpeech(text, { apiKey, lang, fetch: deps.fetch, signal: controller.signal });
      let first: IteratorResult<Uint8Array>;
      try {
        first = await chunks.next();
      } catch (error) {
        const status = error instanceof GradiumError ? error.status : 502;
        return reply.code(status).send({ error: 'provider_failed' });
      }
      reply.hijack();
      reply.raw.writeHead(200, {
        'content-type': `audio/L16; rate=${SPEECH_SAMPLE_RATE}; channels=1`,
        'cache-control': 'no-store',
        'x-speech-sample-rate': String(SPEECH_SAMPLE_RATE),
        'x-speech-source': source,
      });
      try {
        if (!first.done) reply.raw.write(first.value);
        for await (const chunk of { [Symbol.asyncIterator]: () => chunks }) {
          if (controller.signal.aborted) break;
          reply.raw.write(chunk);
        }
      } catch {
        // the client hears what arrived; a cut stream ends early
      }
      reply.raw.end();
    });
    // Reads a companion answer aloud; the page falls back to silence when this fails.
    scope.post<{ Body: { text?: string; lang?: string } }>('/voice/speak', async (request, reply) => {
      const apiKey = deps.apiKey();
      if (!apiKey) return reply.code(503).send({ error: 'voice_unconfigured' });
      const text = String(request.body?.text ?? '').trim().slice(0, 600);
      if (!text) return reply.code(400).send({ error: 'no_text' });
      try {
        const wav = await speakText(text, { apiKey, lang: request.body?.lang === 'en' ? 'en' : 'de', fetch: deps.fetch });
        return reply.type('audio/wav').header('cache-control', 'no-store').send(Buffer.from(wav));
      } catch (error) {
        const status = error instanceof GradiumError ? error.status : 502;
        return reply.code(status).send({ error: 'provider_failed' });
      }
    });
  });
}
