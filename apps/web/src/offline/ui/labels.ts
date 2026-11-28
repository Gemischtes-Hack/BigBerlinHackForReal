/** German wording for contract enums. Field decision language follows docs/brief.md. */
import { EVIDENCE_STATUS_LABEL_DE, evidenceStatusAt, toInstant } from '@wander/contracts';
import type { Evidence, EvidenceStatus, HazardCategory } from '@wander/contracts';

export const EVIDENCE_KIND_DE: Record<Evidence['kind'], string> = {
  route: 'Route',
  terrain: 'Gelände',
  weather: 'Wetter',
  daylight: 'Tageslicht',
  avalanche_bulletin: 'Lawinenbulletin',
  place: 'Orte',
};

export const EVIDENCE_PRODUCT_DE: Record<Evidence['product'], string> = {
  deterministic: 'deterministischer Lauf',
  ensemble: 'Ensemble',
  observation: 'Messung',
  bulletin: 'Bulletin',
  computed: 'berechnet',
  map_data: 'Kartendaten',
};

export const HAZARD_CATEGORY_DE: Record<HazardCategory, string> = {
  steep_trail: 'steiler Weg',
  exposure: 'Ausgesetztheit',
  via_ferrata: 'Klettersteig',
  glacier: 'Gletscher',
  scree: 'Geröll',
  storm: 'Sturm',
  lightning: 'Gewitter',
  heat: 'Hitze',
  cold: 'Kälte',
  fog: 'Nebel',
  darkness: 'Dunkelheit',
  recent_snow: 'Neuschnee',
  rain_on_snow: 'Regen auf Schnee',
  icing: 'Vereisung',
};

/**
 * Status and label of a source as of the device clock. A source saved as ok
 * turns stale once its valid interval has ended; one that answered for only
 * part of the tour is never shown as plainly checked.
 */
export function evidenceStanding(evidence: Evidence, now: Date): { status: EvidenceStatus; label: string } {
  const status = evidenceStatusAt(evidence, toInstant(now.getTime()));
  if (status === 'ok' && evidence.coverage.extent === 'partial') return { status, label: 'teilweise geprüft' };
  return { status, label: EVIDENCE_STATUS_LABEL_DE[status] };
}
