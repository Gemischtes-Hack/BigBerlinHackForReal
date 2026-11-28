import type { AvailableEvidence, Tour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import type { HourlyRun, ModelInput } from '../src/index.ts';

/** The shared synthetic example from tour-contract. */
export const tour: Tour = exampleTour;

export const HOUR = 3_600_000;
export const MINUTE = 60_000;

export interface HourValues {
  temperatureC: number | null;
  precipitationMm: number | null;
  gustKmh: number | null;
  weatherCode: number | null;
  capeJkg: number | null;
  snowfallCm: number | null;
}

export const CALM: HourValues = {
  temperatureC: 8,
  precipitationMm: 0,
  gustKmh: 15,
  weatherCode: 1,
  capeJkg: 0,
  snowfallCm: 0,
};

export interface ModelSpec {
  id: string;
  name?: string;
  runs: number;
  fromMs: number;
  /** Inclusive last hour. */
  untilMs: number;
  product?: 'ensemble' | 'deterministic';
  status?: 'ok' | 'stale';
  experimental?: boolean;
  /** Override values for one run at one hour and anchor elevation. */
  values?: (run: number, hourMs: number, anchorElevationM: number) => Partial<HourValues>;
}

export function evidence(spec: ModelSpec): AvailableEvidence {
  return {
    id: spec.id,
    kind: 'weather',
    provider: { id: 'test', name: 'Test' },
    model: { id: spec.id, name: spec.name ?? spec.id },
    product: spec.product ?? 'ensemble',
    synthetic: true,
    checkedAt: new Date(spec.fromMs).toISOString().replace('.000Z', 'Z'),
    coverage: {
      extent: 'full',
      intervals: tour.stages.map((stage) => ({ stageId: stage.id, fromM: 0, toM: stage.distanceM })),
    },
    status: spec.status ?? 'ok',
    issuedAt: new Date(spec.fromMs).toISOString().replace('.000Z', 'Z'),
    valid: {
      from: new Date(spec.fromMs).toISOString().replace('.000Z', 'Z'),
      until: new Date(spec.untilMs).toISOString().replace('.000Z', 'Z'),
    },
    detail: null,
  };
}

/** A model whose anchors are the tour's waypoints, calm unless `values` says otherwise. */
export function model(spec: ModelSpec): ModelInput {
  const hoursMs: number[] = [];
  for (let t = spec.fromMs; t <= spec.untilMs; t += HOUR) hoursMs.push(t);
  const waypoints = [tour.stages[0]!.from, ...tour.stages.map((stage) => stage.to)];
  const runs = spec.product === 'deterministic' ? 1 : spec.runs;
  return {
    evidence: evidence(spec),
    hoursMs,
    ...(spec.experimental === undefined ? {} : { experimental: spec.experimental }),
    anchors: waypoints.map((waypoint) => ({
      position: waypoint.position,
      elevationM: waypoint.elevationM,
      runs: Array.from({ length: runs }, (_, run): HourlyRun => {
        const series = hoursMs.map((hourMs) => ({ ...CALM, ...(spec.values?.(run, hourMs, waypoint.elevationM) ?? {}) }));
        return {
          temperatureC: series.map((v) => v.temperatureC),
          precipitationMm: series.map((v) => v.precipitationMm),
          gustKmh: series.map((v) => v.gustKmh),
          weatherCode: series.map((v) => v.weatherCode),
          capeJkg: series.map((v) => v.capeJkg),
          snowfallCm: series.map((v) => v.snowfallCm),
        };
      }),
    })),
  };
}

/** Planned departure of the example and a calm window of data around it. */
export const PLANNED = Date.parse(tour.stages[0]!.departureAt);
export const DAY_START = Date.UTC(2026, 9, 9, 0);
export const DAY_END = Date.UTC(2026, 9, 11, 23);
