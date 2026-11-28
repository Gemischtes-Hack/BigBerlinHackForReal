import type { Tour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import { tourSource, type StoredDocument, type TourSource } from '@wander/offline/companion';
import { openTour, PACK_PATHS, readPackJson } from '../../offline/index.ts';

export interface SavedTourOrigin {
  /** "device": saved for the trail through offline-tours; "example": the shared example, not saved. */
  kind: 'device' | 'online' | 'example';
  title: string;
}

/** Explicitly selected pack, then the same tour's live route. The example is only the empty state. */
export function savedTourSource(onOrigin: (origin: SavedTourOrigin | null) => void, tourId?: string, live?: Tour): TourSource {
  return tourSource(async (): Promise<StoredDocument | null> => {
    const row = tourId ? await openTour(tourId).catch(() => undefined) : undefined;
    if (row?.health.state === 'complete' && row.entry.active && tourId) {
      const document = await readPackJson(tourId, PACK_PATHS.tour);
      if (document) {
        onOrigin({ kind: 'device', title: row.entry.title });
        return { document, savedAt: row.entry.active.installedAt };
      }
    }
    if (live?.id === tourId && live) {
      onOrigin({ kind: 'online', title: live.title });
      return { document: live, savedAt: live.generatedAt };
    }
    if (tourId) {
      onOrigin(null);
      return null;
    }
    onOrigin({ kind: 'example', title: exampleTour.title });
    return { document: exampleTour, savedAt: exampleTour.generatedAt };
  });
}
