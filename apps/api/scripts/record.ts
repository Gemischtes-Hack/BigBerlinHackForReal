/**
 * Records live Open-Meteo and SLF responses for the example tour as the
 * offline fallback. Run from the repo root: npm run record -w @wander/api
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { toInstant } from '@wander/forecast';
import { RECORDED_DIR, loadExampleTour } from '../src/app.ts';
import type { RecordingMeta } from '../src/forecast/inputs.ts';
import { fetchEnsembles } from '../src/providers/open-meteo.ts';
import { fetchSlf } from '../src/providers/slf.ts';

const tour = loadExampleTour();
const nowMs = Date.now();
const fetcher = (url: string, init?: { signal?: AbortSignal }) => fetch(url, init);
const [ensembles, slf] = await Promise.all([
  fetchEnsembles(tour, { fetch: fetcher, nowMs, timeoutMs: 60_000 }),
  fetchSlf(tour, { fetch: fetcher, nowMs, timeoutMs: 60_000 }),
]);

mkdirSync(RECORDED_DIR, { recursive: true });
const write = (name: string, body: unknown): string => {
  writeFileSync(join(RECORDED_DIR, name), gzipSync(JSON.stringify(body), { level: 9 }));
  return name;
};

const meta: RecordingMeta = {
  recordedAt: toInstant(nowMs),
  tourId: tour.id,
  files: { openMeteo: {}, slf: null },
  attribution: [
    'Weather data by Open-Meteo.com (CC BY 4.0), models by MeteoSwiss, DWD and ECMWF.',
    'Avalanche bulletin by WSL Institute for Snow and Avalanche Research SLF (features touching the tour only).',
  ],
};
for (const entry of ensembles) {
  if (entry.failed) {
    console.error(`skip ${entry.model.id}: ${entry.input.evidence.detail}`);
    continue;
  }
  meta.files.openMeteo[entry.model.key] = write(`open-meteo-${entry.model.key}.json.gz`, entry.body);
}
if (!slf.failed) meta.files.slf = write('slf-bulletin.geojson.gz', slf.body);
writeFileSync(join(RECORDED_DIR, 'meta.json'), `${JSON.stringify(meta, null, 2)}\n`);
console.log(`recorded ${Object.keys(meta.files.openMeteo).length} models and ${meta.files.slf === null ? 'no' : 'one'} bulletin at ${meta.recordedAt}`);
