import { parseTour } from '@wander/contracts';
import type { EvidenceGap, Instant, Tour } from '@wander/contracts';
import { readExtras, type TourExtras } from './extras.ts';

// How the companion gets the tour it answers from. The storage itself belongs
// to offline-tours; anything that can hand over the stored document fits here.

export interface StoredDocument {
  /** The tour document as stored, unparsed. */
  document: unknown;
  savedAt: Instant;
}

export type ActiveTour =
  | { state: 'none' }
  | { state: 'ready'; tour: Tour; savedAt: Instant; gaps: EvidenceGap[]; extras: TourExtras }
  /** Stored but not readable by this app: `explanation` is German and shown as is. */
  | { state: 'unreadable'; explanation: string };

export interface TourSource {
  /** The tour selected for the trail, read from the device without network. */
  active(): Promise<ActiveTour>;
}

/** Validates a stored document against the contract. Never throws. */
export function readStored(stored: StoredDocument | null): ActiveTour {
  if (stored === null) return { state: 'none' };
  const result = parseTour(stored.document);
  if (result.outcome === 'complete' || result.outcome === 'partial') {
    return {
      state: 'ready',
      tour: result.tour,
      savedAt: stored.savedAt,
      gaps: result.gaps,
      extras: readExtras(stored.document, result.tour),
    };
  }
  if (result.outcome === 'incompatible')
    return { state: 'unreadable', explanation: result.incompatibility.explanation };
  return {
    state: 'unreadable',
    explanation: `Die gespeicherte Tour ist beschädigt (${result.issues.length} Fehler). Bitte neu speichern.`,
  };
}

/** Adapts any loader, such as the IndexedDB store of offline-tours. */
export function tourSource(load: () => Promise<StoredDocument | null>): TourSource {
  return {
    async active() {
      try {
        return readStored(await load());
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return { state: 'unreadable', explanation: `Die gespeicherte Tour konnte nicht gelesen werden (${reason}).` };
      }
    },
  };
}

/** A fixed document, for the shared example and tests. */
export function staticTourSource(stored: StoredDocument | null): TourSource {
  return tourSource(async () => stored);
}
