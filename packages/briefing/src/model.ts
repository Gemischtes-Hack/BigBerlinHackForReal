import type { EvidenceKind, EvidenceStatus } from '@wander/contracts';

export const BRIEFING_SCHEMA = 'wander.briefing/1';

export type BriefingLang = 'de' | 'en';

export type FactTopic = 'overview' | 'stage' | 'hazard' | 'weather' | 'daylight' | 'hut' | 'stop' | 'transport' | 'bulletin' | 'gap';

/** One statement taken from the saved tour. `text` is already a complete sentence in the briefing language. */
export interface BriefingFact {
  id: string;
  topic: FactTopic;
  text: string;
  /** Required facts must appear in any rephrased briefing. */
  required: boolean;
  /** Evidence ids of the tour, or `regional-bulletin`. */
  sourceIds: string[];
}

export interface BriefingSource {
  id: string;
  kind: EvidenceKind;
  provider: string;
  model: string | null;
  /** Status at the time the briefing was made; saved ok evidence past its validity reads stale. */
  status: EvidenceStatus;
  issuedAt: string | null;
  checkedAt: string;
  validUntil: string | null;
  synthetic: boolean;
  url?: string;
}

export interface BriefingSentence {
  text: string;
  factIds: string[];
}

export interface TourBriefing {
  schema: typeof BRIEFING_SCHEMA;
  tourId: string;
  tourTitle: string;
  lang: BriefingLang;
  timeZone: string;
  synthetic: boolean;
  /** When this briefing was written. */
  generatedAt: string;
  /** `generatedAt` of the tour document it was written from. */
  dataAsOf: string;
  method: 'gemini' | 'template';
  /** Language model that rephrased the facts; null for the template. */
  model: string | null;
  /** Why the template was used instead of a rephrased text. */
  fallbackReason: string | null;
  /** Spoken text: the sentences followed by the closing note. */
  text: string;
  sentences: BriefingSentence[];
  closing: string;
  facts: BriefingFact[];
  sources: BriefingSource[];
}

/** The regional bulletin summary the map loads (`RouteBulletinSummary` in @wander/regional). */
export interface BulletinSummary {
  providerName: string;
  sourceUrl?: string;
  status: 'ok' | 'unavailable' | 'unsupported_region' | 'not_checked';
  checkedAt: string;
  stages: { id: string; maxLevel: number; validFrom: string; validUntil: string }[];
}

export const REGIONAL_BULLETIN_SOURCE = 'regional-bulletin';

export const CLOSING: Record<BriefingLang, string> = {
  de: 'Die Zusammenfassung gibt nur die gespeicherten Daten wieder. Die Lage vor Ort beurteilst du selbst.',
  en: 'This summary only repeats the stored data. Judge the conditions on site yourself.',
};

export function isTourBriefing(value: unknown): value is TourBriefing {
  if (typeof value !== 'object' || value === null) return false;
  const doc = value as Partial<TourBriefing>;
  return doc.schema === BRIEFING_SCHEMA && typeof doc.text === 'string' && (doc.lang === 'de' || doc.lang === 'en')
    && Array.isArray(doc.facts) && Array.isArray(doc.sources) && typeof doc.tourId === 'string';
}
