import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { Instant, Tour } from '@wander/contracts';
import type { BulletinInput, ModelInput } from '@wander/forecast';
import { localDate, localClock } from '@wander/forecast';
import { ENSEMBLE_MODELS, anchorsFor, fetchEnsembles, parseEnsemble, unavailableModel } from '../providers/open-meteo.ts';
import type { Fetch } from '../providers/open-meteo.ts';
import { fetchSlf, parseSlf, unavailableBulletin } from '../providers/slf.ts';
import type { GoogleWeather } from '../providers/google-weather.ts';

export type SourceMode = 'live' | 'recorded' | 'auto';

export interface ForecastInputs {
  source: 'live' | 'recorded';
  /** When the recorded responses were fetched. Null for live data. */
  recordedAt: Instant | null;
  /** German. Why the recording is used instead of live data. */
  fallbackReason: string | null;
  /** The moment the assessment refers to: now for live data, the recording time for a replay. */
  nowMs: number;
  models: ModelInput[];
  bulletins: BulletinInput[];
}

export interface RecordingMeta {
  recordedAt: Instant;
  tourId: string;
  files: { openMeteo: Record<string, string>; slf: string | null };
  attribution: string[];
}

export function readGzipJson(path: string): unknown {
  return JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));
}

/**
 * Replays a recorded set of provider responses through the same parsers as
 * live data. The evidence carries its own identity ("-recorded") so it is
 * never mistaken for a live forecast, and the assessment refers to the
 * recording time.
 */
export function loadRecorded(tour: Tour, directory: string, fallbackReason: string | null = null): ForecastInputs {
  const metaPath = join(directory, 'meta.json');
  if (!existsSync(metaPath)) throw new Error(`No recording at ${directory}`);
  const meta = JSON.parse(readFileSync(metaPath, 'utf8')) as RecordingMeta;
  const recordedMs = Date.parse(meta.recordedAt);
  const when = `${localDate(recordedMs, tour.timeZone)} ${localClock(recordedMs, tour.timeZone)}`;
  const detail = `Aufgezeichnete Antwort vom ${when} Uhr. Ausgewertet zum Zeitpunkt der Aufzeichnung, nicht aktuell.`;
  const anchors = anchorsFor(tour);

  const models = ENSEMBLE_MODELS.map((model) => {
    const file = meta.files.openMeteo[model.key];
    if (file === undefined) return unavailableModel(model, recordedMs, 'In der Aufzeichnung nicht enthalten.');
    return parseEnsemble(readGzipJson(join(directory, file)), model, tour, anchors, recordedMs, {
      idSuffix: 'recorded',
      providerName: 'Open-Meteo (Aufzeichnung)',
      detail,
    });
  });
  const bulletins =
    meta.files.slf === null
      ? [unavailableBulletin(recordedMs, 'In der Aufzeichnung nicht enthalten.')]
      : [
          parseSlf(readGzipJson(join(directory, meta.files.slf)), tour, recordedMs, {
            idSuffix: 'recorded',
            providerName: 'SLF (Aufzeichnung)',
            detail: `${detail} Hangrichtung wird nicht ausgewertet.`,
          }),
        ];
  return { source: 'recorded', recordedAt: meta.recordedAt, fallbackReason, nowMs: recordedMs, models, bulletins };
}

export async function loadInputs(
  tour: Tour,
  options: { mode: SourceMode; fetch: Fetch; nowMs: number; recordedDir: string; departureMs?: number; arrivalMs?: number; google?: GoogleWeather },
): Promise<ForecastInputs> {
  if (options.mode === 'recorded') return loadRecorded(tour, options.recordedDir);

  const timing = {
    nowMs: options.nowMs,
    ...(options.departureMs === undefined ? {} : { departureMs: options.departureMs }),
    ...(options.arrivalMs === undefined ? {} : { arrivalMs: options.arrivalMs }),
  };
  const [ensembles, slf, google] = await Promise.all([
    fetchEnsembles(tour, options),
    options.departureMs !== undefined && options.departureMs > options.nowMs + 3 * 86_400_000
      ? Promise.resolve({ input: unavailableBulletin(options.nowMs, 'Abfahrt liegt außerhalb der Gültigkeit aktueller Lawinenbulletins.') })
      : fetchSlf(tour, { fetch: options.fetch, nowMs: options.nowMs }),
    options.google && !tour.synthetic ? options.google(tour, timing) : null,
  ]);
  if (options.mode === 'auto' && ensembles.every((entry) => entry.failed)) {
    return loadRecorded(tour, options.recordedDir, 'Open-Meteo war nicht erreichbar. Gezeigt wird die Aufzeichnung.');
  }
  return {
    source: 'live',
    recordedAt: null,
    fallbackReason: null,
    nowMs: options.nowMs,
    // A separate deterministic model: its own row, never part of an ensemble share.
    models: [...ensembles.map((entry) => entry.input), ...(google ? [google.input] : [])],
    bulletins: [slf.input],
  };
}

