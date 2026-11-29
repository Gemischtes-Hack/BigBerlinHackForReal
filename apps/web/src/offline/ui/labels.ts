/** English wording for contract enums. Field decision language follows docs/brief.md. */
import { EVIDENCE_STATUS_LABEL_EN, evidenceStatusAt, toInstant } from '@wander/contracts';
import type { Evidence, EvidenceStatus, HazardCategory } from '@wander/contracts';

export const EVIDENCE_KIND_DE: Record<Evidence['kind'], string> = {
  route: 'Route',
  terrain: 'Terrain',
  weather: 'Weather',
  daylight: 'Daylight',
  avalanche_bulletin: 'Avalanche bulletin',
  place: 'Places',
};

export const EVIDENCE_PRODUCT_DE: Record<Evidence['product'], string> = {
  deterministic: 'deterministic run',
  ensemble: 'Ensemble',
  observation: 'Measurement',
  bulletin: 'Bulletin',
  computed: 'computed',
  map_data: 'Map data',
};

export const HAZARD_CATEGORY_DE: Record<HazardCategory, string> = {
  steep_trail: 'steep trail',
  exposure: 'exposure',
  via_ferrata: 'via ferrata',
  glacier: 'glacier',
  scree: 'scree',
  storm: 'storm',
  lightning: 'thunderstorm',
  heat: 'heat',
  cold: 'cold',
  fog: 'fog',
  darkness: 'darkness',
  recent_snow: 'fresh snow',
  rain_on_snow: 'rain on snow',
  icing: 'icing',
};

/**
 * Status and label of a source as of the device clock. A source saved as ok
 * turns stale once its valid interval has ended; one that answered for only
 * part of the tour is never shown as plainly checked.
 */
export function evidenceStanding(evidence: Evidence, now: Date): { status: EvidenceStatus; label: string } {
  const status = evidenceStatusAt(evidence, toInstant(now.getTime()));
  if (status === 'ok' && evidence.coverage.extent === 'partial') return { status, label: 'partly checked' };
  return { status, label: EVIDENCE_STATUS_LABEL_EN[status] };
}
