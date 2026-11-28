/**
 * TEMPORARY (design.md P2): the tour fields this package reads, copied as
 * plain types from `@wander/contracts` on feat/tour-contract (PR #4).
 * Replace this file with `export type { … } from '@wander/contracts'` once #4
 * merges. Do not add fields here that the contract does not have.
 */

/** UTC instant in ISO 8601 with a trailing Z. */
export type Instant = string;

/** GeoJSON position: [longitude, latitude] in WGS 84 degrees. */
export type Position = [number, number];

export interface StageInterval {
  stageId: string;
  fromM: number;
  toM: number;
}

export type EvidenceKind = 'route' | 'terrain' | 'weather' | 'daylight' | 'avalanche_bulletin' | 'place';
export type EvidenceProduct = 'deterministic' | 'ensemble' | 'observation' | 'bulletin' | 'computed' | 'map_data';
export type EvidenceStatus = 'ok' | 'stale' | 'unavailable' | 'unsupported_region' | 'not_checked';

export interface Coverage {
  extent: 'full' | 'partial' | 'none';
  intervals: StageInterval[];
}

interface EvidenceBase {
  id: string;
  kind: EvidenceKind;
  provider: { id: string; name: string };
  model: { id: string; name: string } | null;
  product: EvidenceProduct;
  synthetic: boolean;
  checkedAt: Instant;
  coverage: Coverage;
}

export interface AvailableEvidence extends EvidenceBase {
  status: 'ok' | 'stale';
  issuedAt: Instant;
  valid: { from: Instant; until: Instant | null };
  detail: string | null;
}

export interface MissingEvidence extends EvidenceBase {
  status: 'unavailable' | 'unsupported_region' | 'not_checked';
  issuedAt: null;
  valid: null;
  detail: string;
}

export type Evidence = AvailableEvidence | MissingEvidence;

export interface ProfileSample {
  distanceM: number;
  elevationM: number;
  position: Position;
  at: Instant;
}

export interface Waypoint {
  name: string;
  position: Position;
  elevationM: number;
}

export interface Stage {
  id: string;
  name: string;
  from: Waypoint;
  to: Waypoint;
  distanceM: number;
  departureAt: Instant;
  arrivalAt: Instant;
  profile: ProfileSample[];
}

export type HazardCategory =
  | 'steep_trail'
  | 'exposure'
  | 'via_ferrata'
  | 'glacier'
  | 'scree'
  | 'storm'
  | 'lightning'
  | 'heat'
  | 'cold'
  | 'fog'
  | 'darkness'
  | 'recent_snow'
  | 'rain_on_snow'
  | 'icing';

export type HazardSeverity = 'caution' | 'hazard';

export interface Hazard extends StageInterval {
  id: string;
  category: HazardCategory;
  severity: HazardSeverity;
  title: string;
  detail: string | null;
  window: { from: Instant | null; until: Instant | null } | null;
  evidenceIds: string[];
}

export interface Unassessed extends StageInterval {
  categories: HazardCategory[];
  evidenceId: string;
  reason: string;
}

/** The subset of the contract `Tour` this package reads. A full contract tour is assignable to it. */
export interface Tour {
  id: string;
  title: string;
  synthetic: boolean;
  generatedAt: Instant;
  timeZone: string;
  stages: Stage[];
  hazards: Hazard[];
  unassessed: Unassessed[];
  evidence: Evidence[];
}
