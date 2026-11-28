import type { FastifyInstance } from 'fastify';
import { GradiumError, transcribePcm, type VoiceFetch } from './gradium.ts';

export interface VoiceDeps {
  /** Read at request time; never sent to the client or logged. */
  apiKey: () => string | undefined;
  fetch: VoiceFetch;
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
  });
}
