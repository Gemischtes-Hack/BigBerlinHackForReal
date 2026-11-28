/**
 * The tour as the map workspace reads it: the contract's own records, grouped
 * per stage and with the state that depends on the present moment worked out
 * once. Field names, units and meanings are those of `@wander/contracts`;
 * nothing is renamed or converted here.
 */
import type {
  Evidence as ContractEvidence,
  EvidenceStatus,
  Hazard as ContractHazard,
  HazardPassage,
  Poi,
  Stage as ContractStage,
  Tour as ContractTour,
  Unassessed,
  WeatherValues,
} from '@wander/contracts';

export type { EvidenceStatus, HazardCategory, HazardSeverity, Instant, Poi, PoiKind, Position, ProfileSample, Unassessed, WeatherValues } from '@wander/contracts';

/** GeoJSON order, read-only: what the map surfaces project. A contract `Position` fits wherever this is asked for. */
export type LngLat = readonly [lng: number, lat: number];

/** A source record with its status as of now: evidence saved as ok turns stale once its validity has ended. */
export type Evidence = ContractEvidence & { statusNow: EvidenceStatus };

/** A hazard with the planned passage through its stretch and whether its time window is open then. */
export type Hazard = ContractHazard & { passage: HazardPassage };

export interface Stage extends ContractStage {
  /** Hazards on this stage, in the order the hiker meets them. */
  hazards: readonly Hazard[];
  /** Stretches where hazard categories could not be judged because evidence is missing. */
  unassessed: readonly Unassessed[];
  /** Places along this stage, ordered by distance. Empty for tours without places (schema 1.0). */
  pois: readonly Poi[];
}

export interface Tour extends Omit<ContractTour, 'stages' | 'hazards' | 'unassessed' | 'evidence' | 'pois'> {
  stages: readonly Stage[];
  evidence: Readonly<Record<string, Evidence>>;
  /** "partial" when some source is missing, stale or does not reach the whole tour. */
  outcome: 'complete' | 'partial';
  /** German notes from the parser, e.g. that a newer minor version carried fields this client drops. */
  notices: readonly string[];
}

/** Conditions shown for one place: the nearest profile sample's weather and the source it was asked from. */
export interface PlaceWeather {
  evidenceId: string;
  values: WeatherValues | null;
}

export function evidenceFor(tour: Tour, id: string): Evidence | null {
  return tour.evidence[id] ?? null;
}

export const stageDurationS = (stage: ContractStage) => (Date.parse(stage.arrivalAt) - Date.parse(stage.departureAt)) / 1000;
