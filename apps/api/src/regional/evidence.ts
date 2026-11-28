import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { RouteLine } from '@wander/regional';
import { glacierIntervals, hutCards, localDateTime, regionCoverage } from '@wander/regional';
import type { Fetch } from '../providers/open-meteo.ts';
import { HUT_RADIUS_M, OVERPASS_URL, fetchOverpass, parseOverpass } from './overpass.ts';
import { fetchWarning, warningChecks } from './warning.ts';
import type { RawWarning } from './warning.ts';
import type { Preset } from './presets.ts';

export type SourceMode = 'live' | 'recorded' | 'auto';

export interface RawRegional {
  warning: RawWarning;
  overpass: unknown | null;
  overpassError: string | null;
}

export interface RegionalMeta {
  recordedAt: string;
  preset: string;
  attribution: string[];
}

const readGz = (path: string): unknown => JSON.parse(gunzipSync(readFileSync(path)).toString('utf8'));

export async function fetchRaw(fetch: Fetch, line: RouteLine): Promise<RawRegional> {
  const [warning, overpass] = await Promise.all([
    fetchWarning(fetch, line),
    fetchOverpass(fetch, line).then(
      (body) => ({ body, error: null }),
      (error: unknown) => ({ body: null, error: error instanceof Error ? error.message : 'nicht erreichbar' }),
    ),
  ]);
  return { warning, overpass: overpass.body, overpassError: overpass.error };
}

export function readRecorded(directory: string): { raw: RawRegional; meta: RegionalMeta } | null {
  if (!existsSync(join(directory, 'meta.json'))) return null;
  return {
    meta: JSON.parse(readFileSync(join(directory, 'meta.json'), 'utf8')) as RegionalMeta,
    raw: { warning: readGz(join(directory, 'warning.json.gz')) as RawWarning, overpass: readGz(join(directory, 'overpass.json.gz')), overpassError: null },
  };
}

/** Turns provider bodies into the regional evidence for one line. Pure apart from the clock passed in. */
export function assemble(preset: Preset, raw: RawRegional, checkedAtMs: number) {
  const { line } = preset;
  const checks = warningChecks(raw.warning, checkedAtMs);
  let mapData: { glaciers: ReturnType<typeof parseOverpass>['glaciers']; huts: ReturnType<typeof parseOverpass>['huts'] } | null = null;
  let mapError = raw.overpassError;
  if (raw.overpass !== null) {
    try {
      mapData = parseOverpass(raw.overpass);
    } catch (error) {
      mapError = error instanceof Error ? error.message : 'unlesbar';
    }
  }
  const osm = {
    provider: 'OpenStreetMap über Overpass API',
    sourceUrl: OVERPASS_URL,
    status: mapData === null ? ('nicht geprüft' as const) : ('geprüft' as const),
    detail: mapData === null ? `Kartendaten nicht verfügbar (${mapError ?? 'unbekannt'}).` : '© OpenStreetMap-Mitwirkende, ODbL.',
  };
  return {
    preset: { id: preset.id, label: preset.label, synthetic: preset.synthetic, timeZone: line.timeZone },
    line: line.stages.map((stage) => ({ stageId: stage.stageId, positions: stage.positions, lengthM: Math.round(stage.cumM.at(-1) ?? 0) })),
    checkedAtLocal: `${localDateTime(checkedAtMs, line.timeZone)} (${line.timeZone})`,
    avalanche: {
      providers: checks.map(({ regions, ...check }) => ({ ...check, regionCount: regions.length })),
      coverage: regionCoverage(line, checks),
    },
    glaciers: { ...osm, intervals: mapData === null ? [] : glacierIntervals(line, mapData.glaciers) },
    huts: { ...osm, radiusM: HUT_RADIUS_M, cards: mapData === null ? [] : hutCards(line, mapData.huts, HUT_RADIUS_M) },
  };
}
