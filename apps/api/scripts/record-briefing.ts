/**
 * Records one live Gemini rephrasing of the example briefing and one short
 * Gradium speech response for the replay tests. Needs GEMINI_API_KEY and
 * GRADIUM_API_KEY. Run from the repo root: npm run record:briefing -w @wander/api
 * (`-- --speech-only` keeps the Gemini recordings and refreshes the speech ones).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { prepareBriefing, rephrasePrompt, REPHRASE_SCHEMA, validateSentences } from '@wander/briefing';
import { loadExampleTour } from '../src/app.ts';
import { configFromEnv } from '../src/planning/providers.ts';
import { geminiJson, type Schema } from '../src/supplies/providers.ts';
import { GRADIUM_TTS_URL, TTS_VOICES } from '../src/voice/gradium.ts';

export const BRIEFING_RECORDED_DIR = new URL('../recorded/briefing/', import.meta.url).pathname;
/** The instant the recorded facts were built for; tests use the same one. */
export const RECORDED_NOW = '2026-10-10T05:00:00Z';

const config = configFromEnv();
const gradiumKey = process.env['GRADIUM_API_KEY'];
if (!config.geminiKey || !gradiumKey) throw new Error('GEMINI_API_KEY and GRADIUM_API_KEY are required');
mkdirSync(BRIEFING_RECORDED_DIR, { recursive: true });

const tour = loadExampleTour();
const speechOnly = process.argv.includes('--speech-only');
for (const lang of speechOnly ? [] : ['de', 'en'] as const) {
  const prepared = prepareBriefing(tour, { lang, now: RECORDED_NOW });
  let body = '';
  const capture = async (url: string, init?: RequestInit) => {
    const response = await fetch(url, init);
    body = await response.clone().text();
    return response;
  };
  const { data } = await geminiJson(config, capture, { ...rephrasePrompt(prepared), schema: REPHRASE_SCHEMA as unknown as Schema, timeoutMs: 60_000, temperature: 0.2, thinking: 'low' }, AbortSignal.timeout(60_000));
  const verdict = validateSentences(data, prepared.facts, lang);
  writeFileSync(join(BRIEFING_RECORDED_DIR, `gemini-${lang}.json`), body);
  console.log(`gemini ${lang}: ${verdict.ok ? 'accepted' : `rejected (${verdict.reason})`}`);
}

const audioMessages: Record<string, string> = {};
for (const format of ['wav', 'pcm'] as const) {
  const started = performance.now();
  const speech = await fetch(GRADIUM_TTS_URL, {
    method: 'POST',
    headers: { 'x-api-key': gradiumKey, 'content-type': 'application/json' },
    body: JSON.stringify({ text: 'Briefing bereit.', voice_id: TTS_VOICES.de, output_format: format, only_audio: false }),
  });
  const full = await speech.text();
  if (!speech.ok) throw new Error(`Gradium ${speech.status}`);
  // Keep the stream's framing with its first audio messages; the full clip is not needed to replay the protocol.
  const lines = full.split('\n').filter(Boolean);
  const audio = lines.filter((line) => line.includes('"type":"audio"'));
  const ndjson = [...lines.filter((line) => !line.includes('"type":"audio"') && !line.includes('"type":"text"')).slice(0, 1), ...audio.slice(0, 3), ...lines.filter((line) => /"type":"(end_of_stream|end)"/.test(line))].join('\n');
  writeFileSync(join(BRIEFING_RECORDED_DIR, format === 'wav' ? 'gradium-tts.ndjson.gz' : 'gradium-tts-pcm.ndjson.gz'), gzipSync(ndjson, { level: 9 }));
  audioMessages[format] = `3 of ${audio.length}`;
  console.log(`gradium ${format}: ${ndjson.length} bytes in ${Math.round(performance.now() - started)} ms`);
}
writeFileSync(join(BRIEFING_RECORDED_DIR, 'meta.json'), `${JSON.stringify({ recordedAt: new Date().toISOString(), factsAt: RECORDED_NOW, model: config.geminiModel, tourId: tour.id, speech: 'Briefing bereit.', audioMessages }, null, 2)}\n`);
