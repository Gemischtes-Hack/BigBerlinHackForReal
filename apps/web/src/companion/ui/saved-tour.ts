import type { Tour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import { tourSource, type StoredDocument, type TourSource } from '@wander/offline/companion';
import { openTour, PACK_PATHS, readPackJson } from '../../offline/index.ts';
import { keschForCompanion, type KeschDocument } from '../kesch.ts';

export interface SavedTourOrigin {
  /**
   * "device": saved for the trail through offline-tours; "online": the account tour, read live;
   * "bundled": a real route shipped with the app (Kesch-Trek); "example": the shared example, not saved.
   */
  kind: 'device' | 'online' | 'bundled' | 'example';
  title: string;
}

/** The Kesch-Trek ships with the app shell, so `#/unterwegs/kesch` opens without network once installed. */
export const KESCH_TOUR_ID = 'kesch';
export { KESCH_DOCUMENT_ID } from '../kesch.ts';
export const KESCH_LABEL = 'Kesch-Trek, Flüelapass → Preda (echte Daten)';
const KESCH_URL = '/examples/kesch-trek.tour.json';

/** Without a tour in the address: `?tour=kesch`, then VITE_COMPANION_DEFAULT_TOUR (a local demo). */
export function defaultFieldTour(): string | undefined {
  const asked = new URLSearchParams(location.search).get('tour') ?? import.meta.env.VITE_COMPANION_DEFAULT_TOUR;
  return asked === KESCH_TOUR_ID ? KESCH_TOUR_ID : undefined;
}

/** The field view supplies live evidence for routes without a downloaded map. */
export function savedTourSource(onOrigin: (origin: SavedTourOrigin | null) => void, tourId?: string, live?: Tour): TourSource {
  return tourSource(async (): Promise<StoredDocument | null> => {
    if (tourId === KESCH_TOUR_ID) {
      const document = (await (await fetch(KESCH_URL)).json()) as KeschDocument;
      onOrigin({ kind: 'bundled', title: document.title ?? 'Kesch-Trek' });
      return { document: keschForCompanion(document), savedAt: document.generatedAt };
    }
    if (live?.id === tourId && live) {
      onOrigin({ kind: 'online', title: live.title });
      return { document: live, savedAt: live.generatedAt };
    }
    const row = tourId ? await openTour(tourId).catch(() => undefined) : undefined;
    if (row?.health.state === 'complete' && row.entry.active && tourId) {
      const document = await readPackJson(tourId, PACK_PATHS.tour);
      if (document) {
        onOrigin({ kind: 'device', title: row.entry.title });
        return { document, savedAt: row.entry.active.installedAt };
      }
    }
    if (tourId) {
      onOrigin(null);
      return null;
    }
    onOrigin({ kind: 'example', title: exampleTour.title });
    return { document: exampleTour, savedAt: exampleTour.generatedAt };
  });
}
