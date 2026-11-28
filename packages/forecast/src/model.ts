import type { Evidence, Position } from '@wander/contracts';

/**
 * One run's hourly series at one anchor. Index i belongs to `ModelInput.hoursMs[i]`.
 * Temperature is the value at that hour; precipitation, snowfall and gusts
 * cover the hour that ends there. Null means the provider gave nothing.
 */
export interface HourlyRun {
  temperatureC: (number | null)[];
  precipitationMm: (number | null)[];
  gustKmh: (number | null)[];
  weatherCode: (number | null)[];
  capeJkg: (number | null)[];
  snowfallCm: (number | null)[];
}

export interface ModelAnchor {
  position: Position;
  /** Height the provider's values refer to. */
  elevationM: number;
  /** One entry per run. A deterministic product has exactly one. */
  runs: HourlyRun[];
}

/**
 * Provider-neutral input for one model. Adapters in apps/api build it from a
 * validated provider response; tests build it directly.
 */
export interface ModelInput {
  /** Weather evidence for this model. `product` says ensemble or deterministic. */
  evidence: Evidence;
  /** Ascending hourly UTC epochs shared by every anchor and run. */
  hoursMs: number[];
  anchors: ModelAnchor[];
  /**
   * Experimental longer-range evidence (e.g. DeepMind). Shown separately,
   * never part of the start rule.
   */
  experimental?: boolean;
}

export type Band = { lowerM: number | null; upperM: number | null };

export interface BulletinRegion {
  id: string;
  name: string;
  /** GeoJSON MultiPolygon coordinates. */
  polygons: Position[][][];
}

export interface BulletinEntry {
  id: string;
  regions: BulletinRegion[];
  validFromMs: number;
  validUntilMs: number;
  /** Danger levels 1–5. A null band means the rating carries no elevation of its own. */
  ratings: { level: number; band: Band | null }[];
  problems: { type: string; band: Band | null }[];
}

export interface BulletinInput {
  /** Evidence of kind `avalanche_bulletin`. */
  evidence: Evidence;
  entries: BulletinEntry[];
}
