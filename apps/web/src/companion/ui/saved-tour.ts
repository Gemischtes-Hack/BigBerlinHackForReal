import { exampleTour } from '@wander/contracts/fixtures';
import { tourSource, type StoredDocument, type TourSource } from '@wander/offline/companion';
import { loadLibrary, PACK_PATHS, readPackJson } from '../../offline/index.ts';

export interface SavedTourOrigin {
  /** "device": saved for the trail through offline-tours; "example": the shared example, not saved. */
  kind: 'device' | 'example';
  title: string;
}

/**
 * The tour the companion answers from: the first complete pack saved on this
 * device, read from device storage without network; otherwise the shared example.
 */
export function savedTourSource(onOrigin: (origin: SavedTourOrigin) => void, tourId?: string): TourSource {
  return tourSource(async (): Promise<StoredDocument | null> => {
    const rows = await loadLibrary().catch(() => []);
    for (const row of rows.filter((entry) => !tourId || entry.entry.tourId === tourId)) {
      const active = row.entry.active;
      if (row.health.state !== 'complete' || !active) continue;
      const document = await readPackJson(row.entry.tourId, PACK_PATHS.tour);
      if (document === undefined) continue;
      onOrigin({ kind: 'device', title: row.entry.title });
      return { document, savedAt: active.installedAt };
    }
    onOrigin({ kind: 'example', title: exampleTour.title });
    return { document: exampleTour, savedAt: exampleTour.generatedAt };
  });
}
