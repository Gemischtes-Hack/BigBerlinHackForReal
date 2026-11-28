import { TOUR_SCHEMA_VERSION, toInstant } from '@wander/contracts';
import type { Evidence, Hazard, HazardCategory, HazardSeverity, Poi, Position, StageInterval, Tour, Unassessed } from '@wander/contracts';
import { runningLengthsM, toStageM } from './corridor.ts';
import { placesAlong } from './places.ts';
import type { MappedPlace, StageLine } from './places.ts';
import { assessTerrain, coveredRuns, terrainSamples } from './terrain.ts';
import type { MappedArea, MappedWay, TerrainFinding } from './terrain.ts';

/**
 * Turns map data and slopes into contract records: terrain hazards with their
 * sources, places along the route, and "nicht geprüft" wherever a source
 * could not be reached. Nothing is invented for a missing source.
 */

export const TERRAIN_OSM_EVIDENCE = 'terrain-osm';
export const TERRAIN_DEM_EVIDENCE = 'terrain-dem';
export const PLACES_EVIDENCE = 'places-osm';
const OWN_EVIDENCE = new Set([TERRAIN_OSM_EVIDENCE, TERRAIN_DEM_EVIDENCE, PLACES_EVIDENCE]);
const HAZARD_PREFIX = 'terrain-';

export const OSM_PROVIDER = { id: 'openstreetmap-overpass', name: 'OpenStreetMap (Overpass API)' };
export const DEM_PROVIDER = { id: 'terrain-tiles-aws', name: 'Höhenmodell Terrain Tiles (Mapzen, AWS Open Data)' };

/** Categories that map data answers for; slope comes from the elevation model. */
const OSM_CATEGORIES: HazardCategory[] = ['exposure', 'via_ferrata', 'glacier', 'scree'];
const DEM_CATEGORIES: HazardCategory[] = ['steep_trail'];

export type MapData = { ways: MappedWay[]; areas: MappedArea[]; places: MappedPlace[] } | { error: string };

/** Slopes for `terrainSamples(stage geometry)`, per stage id, or why none were obtained. */
export type SlopeData = { slopes: Record<string, (number | null)[]>; resolutionM: number } | { error: string };

export interface EnrichmentData {
  checkedAtMs: number;
  map: MapData;
  dem: SlopeData;
}

const hasError = (value: object): value is { error: string } => 'error' in value;

interface StageResult {
  line: StageLine;
  lengthM: number;
  findings: TerrainFinding[];
  /** Stretches in stage metres where slope was judged; null when the model was not reached. */
  demCovered: StageInterval[] | null;
}

function analyseStages(lines: readonly StageLine[], data: EnrichmentData, winter = false): StageResult[] {
  const map = hasError(data.map) ? null : data.map;
  const dem = hasError(data.dem) ? null : data.dem;
  return lines.map((line) => {
    const samples = terrainSamples(line.coordinates);
    const lengthM = runningLengthsM(line.coordinates).at(-1) ?? 0;
    const slopes = dem?.slopes[line.stageId] ?? null;
    const findings = assessTerrain(samples, {
      ways: map?.ways ?? null,
      areas: map?.areas ?? null,
      slopes: slopes !== null && slopes.length === samples.length ? slopes : null,
      demResolutionM: dem?.resolutionM ?? null,
      winter,
    });
    const demCovered =
      slopes === null || slopes.length !== samples.length
        ? null
        : coveredRuns(samples, slopes).map((run) => ({
            stageId: line.stageId,
            fromM: Math.round(toStageM(run.fromM, lengthM, line.distanceM)),
            toM: Math.round(toStageM(run.toM, lengthM, line.distanceM)),
          }));
    return { line, lengthM, findings, demCovered };
  });
}

/** Where a stage is not covered by the given intervals. */
function gaps(stageId: string, distanceM: number, covered: readonly StageInterval[]): StageInterval[] {
  const out: StageInterval[] = [];
  let cursor = 0;
  for (const run of [...covered].sort((a, b) => a.fromM - b.fromM)) {
    if (run.fromM > cursor) out.push({ stageId, fromM: cursor, toM: run.fromM });
    cursor = Math.max(cursor, run.toM);
  }
  if (cursor < distanceM) out.push({ stageId, fromM: cursor, toM: distanceM });
  return out.filter((gap) => gap.toM - gap.fromM >= 1);
}

function available(id: string, kind: Evidence['kind'], provider: Evidence['provider'], product: Evidence['product'], at: string, intervals: StageInterval[], full: boolean, detail: string): Evidence {
  return {
    id,
    kind,
    provider,
    model: null,
    product,
    synthetic: false,
    checkedAt: at,
    coverage: { extent: full ? 'full' : 'partial', intervals },
    status: 'ok',
    issuedAt: at,
    valid: { from: at, until: null },
    detail,
  };
}

function missing(id: string, kind: Evidence['kind'], provider: Evidence['provider'], product: Evidence['product'], at: string, detail: string): Evidence {
  return { id, kind, provider, model: null, product, synthetic: false, checkedAt: at, coverage: { extent: 'none', intervals: [] }, status: 'unavailable', issuedAt: null, valid: null, detail };
}

const wholeStages = (tour: Tour): StageInterval[] => tour.stages.map((stage) => ({ stageId: stage.id, fromM: 0, toM: stage.distanceM }));

/** 1.0 documents gain `pois`, so they are raised to the version that defines them. */
function raisedVersion(version: string): string {
  const [major, minor] = version.split('.').map(Number);
  const [, supportedMinor] = TOUR_SCHEMA_VERSION.split('.').map(Number);
  return major === 1 && (minor ?? 0) < (supportedMinor ?? 1) ? TOUR_SCHEMA_VERSION : version;
}

/**
 * The tour with terrain hazards, places and their sources. Earlier results of
 * this function are replaced, so enriching twice gives the same tour; hazards,
 * gaps and sources from other lanes stay as they are.
 */
export function enrichWith(tour: Tour, data: EnrichmentData): Tour {
  const at = toInstant(data.checkedAtMs);
  const lines: StageLine[] = tour.stages.map((stage) => ({ stageId: stage.id, coordinates: stage.geometry.coordinates, distanceM: stage.distanceM }));
  const results = analyseStages(lines, data, tour.winter === true);

  const evidence: Evidence[] = [];
  const unassessed: Unassessed[] = [];
  const hazards: Hazard[] = [];
  let pois: Poi[] = [];

  if (hasError(data.map)) {
    const reason = `Kartendaten nicht erreichbar (${data.map.error}).`;
    evidence.push(missing(TERRAIN_OSM_EVIDENCE, 'terrain', OSM_PROVIDER, 'map_data', at, reason));
    evidence.push(missing(PLACES_EVIDENCE, 'place', OSM_PROVIDER, 'map_data', at, `${reason} Orte entlang der Route fehlen.`));
    for (const interval of wholeStages(tour)) {
      unassessed.push({ categories: OSM_CATEGORIES, ...interval, evidenceId: TERRAIN_OSM_EVIDENCE, reason: 'Gelände nicht geprüft: Wegschwierigkeit, Klettersteige, Gletscher und Geröll ohne Kartendaten.' });
    }
  } else {
    evidence.push(
      available(TERRAIN_OSM_EVIDENCE, 'terrain', OSM_PROVIDER, 'map_data', at, wholeStages(tour), true,
        'Wegschwierigkeit (SAC-Skala), Klettersteige, Gletscher, Geröll und Fels laut OpenStreetMap. Ein Weg ohne Angabe zur Schwierigkeit gilt nicht als leicht. © OpenStreetMap-Mitwirkende, ODbL.'),
    );
    evidence.push(
      available(PLACES_EVIDENCE, 'place', OSM_PROVIDER, 'map_data', at, wholeStages(tour), true,
        'Hütten, Wasserstellen, Gipfel, Haltestellen und weitere Orte bis etwa 500 m neben der Route laut OpenStreetMap. Öffnungszeiten und Bewirtung sind nicht geprüft. © OpenStreetMap-Mitwirkende, ODbL.'),
    );
    pois = placesAlong(lines, data.map.places, PLACES_EVIDENCE);
  }

  if (hasError(data.dem)) {
    evidence.push(missing(TERRAIN_DEM_EVIDENCE, 'terrain', DEM_PROVIDER, 'computed', at, `Höhenmodell nicht erreichbar (${data.dem.error}).`));
    for (const interval of wholeStages(tour)) {
      unassessed.push({ categories: DEM_CATEGORIES, ...interval, evidenceId: TERRAIN_DEM_EVIDENCE, reason: 'Hangneigung nicht geprüft: Höhenmodell nicht erreichbar.' });
    }
  } else {
    const resolution = Math.round(data.dem.resolutionM);
    const covered: StageInterval[] = [];
    results.forEach((result) => {
      const runs = (result.demCovered ?? []).map((run) => ({
        ...run,
        fromM: run.fromM <= 1 ? 0 : run.fromM,
        toM: run.toM >= result.line.distanceM - 1 ? result.line.distanceM : run.toM,
      }));
      covered.push(...runs.filter((run) => run.toM > run.fromM));
      for (const gap of gaps(result.line.stageId, result.line.distanceM, runs)) {
        unassessed.push({ categories: DEM_CATEGORIES, ...gap, evidenceId: TERRAIN_DEM_EVIDENCE, reason: 'Hangneigung nicht geprüft: Für diesen Abschnitt fehlen Höhendaten.' });
      }
    });
    const full = tour.stages.every((stage) => covered.some((run) => run.stageId === stage.id && run.fromM === 0 && run.toM === stage.distanceM));
    const detail = `Hangneigung aus einem Höhenmodell mit etwa ${resolution} m Rasterweite, ${tour.winter ? 'mit Messpunkten bis etwa 40 m neben dem Weg' : 'gemessen am Weg'}. Misst den Hang, nicht den Weg; Felsstufen unter der Rasterweite fehlen.`;
    evidence.push(
      covered.length === 0
        ? missing(TERRAIN_DEM_EVIDENCE, 'terrain', DEM_PROVIDER, 'computed', at, 'Höhenmodell ohne Werte für diese Route.')
        : available(TERRAIN_DEM_EVIDENCE, 'terrain', DEM_PROVIDER, 'computed', at, covered, full, detail),
    );
  }

  results.forEach((result, stageIndex) => {
    let n = 0;
    for (const finding of result.findings) {
      const fromM = Math.round(toStageM(finding.fromM, result.lengthM, result.line.distanceM));
      const toM = Math.round(toStageM(finding.toM, result.lengthM, result.line.distanceM));
      if (toM <= fromM) continue;
      n += 1;
      hazards.push({
        id: `${HAZARD_PREFIX}${stageIndex + 1}-${n}`,
        category: finding.category,
        severity: finding.severity,
        title: finding.title,
        detail: finding.detail,
        stageId: result.line.stageId,
        fromM,
        toM,
        window: null,
        evidenceIds: [finding.source === 'dem' ? TERRAIN_DEM_EVIDENCE : TERRAIN_OSM_EVIDENCE],
      });
    }
  });

  const keptUnassessed = tour.unassessed.filter((entry) => !OWN_EVIDENCE.has(entry.evidenceId));
  return {
    ...tour,
    schemaVersion: raisedVersion(tour.schemaVersion),
    hazards: [...tour.hazards.filter((hazard) => !hazard.id.startsWith(HAZARD_PREFIX)), ...hazards],
    unassessed: [...keptUnassessed, ...unassessed],
    pois,
    evidence: [...tour.evidence.filter((entry) => !OWN_EVIDENCE.has(entry.id)), ...evidence],
  };
}

/** A hazard stretch of a raw line, in metres along that line. */
export interface LineHazard {
  fromM: number;
  toM: number;
  category: HazardCategory;
  severity: HazardSeverity;
  title: string;
}

export interface LineAnnotation {
  lengthM: number;
  hazards: LineHazard[];
  pois: Poi[];
  /** German notes for sources that could not be reached; empty when both answered. */
  unchecked: string[];
}

/** The same analysis for a planner line before a tour exists. Distances are metres along the line. */
export const LINE_STAGE_ID = 'line';
export function annotateWith(coordinates: Position[], data: EnrichmentData): LineAnnotation {
  const lengthM = Math.round(runningLengthsM(coordinates).at(-1) ?? 0);
  const line: StageLine = { stageId: LINE_STAGE_ID, coordinates, distanceM: Math.max(lengthM, 1) };
  const [result] = analyseStages([line], data);
  const unchecked: string[] = [];
  if (hasError(data.map)) unchecked.push('Gelände und Orte nicht geprüft: Kartendaten nicht erreichbar.');
  if (hasError(data.dem)) unchecked.push('Hangneigung nicht geprüft: Höhenmodell nicht erreichbar.');
  return {
    lengthM,
    hazards: (result?.findings ?? []).map((finding) => ({
      fromM: Math.round(toStageM(finding.fromM, result!.lengthM, line.distanceM)),
      toM: Math.round(toStageM(finding.toM, result!.lengthM, line.distanceM)),
      category: finding.category,
      severity: finding.severity,
      title: finding.title,
    })),
    pois: hasError(data.map) ? [] : placesAlong([line], data.map.places, PLACES_EVIDENCE),
    unchecked,
  };
}
