/**
 * View model of a tour as the map workspace renders it. `source.ts` is the
 * only module that knows the upstream contract shape; everything else in the
 * web client reads these types.
 *
 * Units are fixed by the field names. Instants are UTC ISO strings and are
 * only ever shown in the tour's IANA zone.
 */
export type LngLat = readonly [lng: number, lat: number];

export type EvidenceStatus =
  /** Retrieved and inside its valid interval. */
  | 'checked'
  /** Retrieved, but older than its valid interval. Values are shown as dated. */
  | 'stale'
  /** The source could not be reached. No values exist. */
  | 'unavailable'
  /** The source does not cover this region. No values exist. */
  | 'unsupported'
  /** The payload used a schema version this client cannot read. */
  | 'incompatible';

export interface Evidence {
  id: string;
  provider: string;
  /** Forecast or terrain model identity, kept distinct per source. */
  model: string | null;
  issuedAt: string | null;
  validFrom: string | null;
  validTo: string | null;
  status: EvidenceStatus;
  /** True when the values were written for the example and never measured. */
  synthetic: boolean;
}

export interface Weather {
  temperatureC: number;
  apparentTemperatureC: number;
  windKmh: number;
  gustKmh: number;
  precipitationMmH: number;
  freezingLevelM: number;
}

export interface ProfileSample {
  distanceM: number;
  elevationM: number;
  /** Predicted arrival at this point. */
  time: string;
  /** Null when no weather evidence exists for this point and time. */
  weather: Weather | null;
}

export type HazardSeverity = 'caution' | 'hazard';

export type HazardKind = 'icing' | 'snow-slope' | 'wind-chill' | 'steep-terrain' | 'other';

export interface Hazard {
  id: string;
  kind: HazardKind;
  severity: HazardSeverity;
  /** Interval along the stage. */
  fromM: number;
  toM: number;
  /** When the condition applies. Open ends are null. Absent for static terrain. */
  window: { from: string | null; to: string | null } | null;
  label: string;
  /** Short qualifier such as "Lawinenstufe 3". */
  note: string | null;
  evidenceId: string;
}

export interface Stage {
  id: string;
  fromName: string;
  toName: string;
  /** GeoJSON order: longitude, latitude. */
  coordinates: readonly LngLat[];
  distanceM: number;
  ascentM: number;
  descentM: number;
  durationS: number;
  departure: string;
  arrival: string;
  profile: readonly ProfileSample[];
  weatherEvidenceId: string;
  /** Ordered by where the hiker meets them. */
  hazards: readonly Hazard[];
}

export interface Tour {
  schemaVersion: string;
  id: string;
  title: string;
  /** IANA zone of the route. */
  timeZone: string;
  /** Shown as an explicit label whenever the tour is example data. */
  synthetic: boolean;
  stages: readonly Stage[];
  evidence: Readonly<Record<string, Evidence>>;
}

export function evidenceFor(tour: Tour, id: string): Evidence | null {
  return tour.evidence[id] ?? null;
}

export function hasValues(status: EvidenceStatus): boolean {
  return status === 'checked' || status === 'stale';
}
