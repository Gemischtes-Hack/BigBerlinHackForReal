import type { Tour } from '@wander/contracts';
import { exampleTour } from '@wander/contracts/fixtures';
import { tourSource, type StoredDocument, type TourSource } from '@wander/offline/companion';
import { openTour, PACK_PATHS, readPackJson } from '../../offline/index.ts';
import { KESCH_DOCUMENT_ID, keschForCompanion, keschKeyPois, withSavedForecast, type KeschDocument } from '../kesch.ts';
import { loadLiveBulletins, routeRegionIds, withLiveBulletin } from '../live-bulletin.ts';
import { applyVerdict, fetchStart } from '../../forecast/overlay.ts';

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
export const KESCH_LABEL = 'Kesch-Trek, Flüelapass → Preda (real data)';
const KESCH_URL = '/examples/kesch-trek.tour.json';

/** The bundled trek (1.7 MB) is read once per visit; the stage view, the picker and the map share it. */
let kesch: Promise<KeschDocument> | null = null;
export function keschDocument(): Promise<KeschDocument> {
  kesch ??= fetch(KESCH_URL)
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return (await response.json()) as KeschDocument;
    })
    .catch((error: unknown) => {
      kesch = null;
      throw error;
    });
  return kesch;
}

/** Without a tour in the address: `?tour=kesch`, then VITE_COMPANION_DEFAULT_TOUR (a local demo). */
export function defaultFieldTour(): string | undefined {
  const asked = new URLSearchParams(location.search).get('tour') ?? import.meta.env.VITE_COMPANION_DEFAULT_TOUR;
  return asked === KESCH_TOUR_ID ? KESCH_TOUR_ID : undefined;
}

/** The field view supplies live evidence for routes without a downloaded map. */
export function savedTourSource(onOrigin: (origin: SavedTourOrigin | null) => void, tourId?: string, live?: Tour): TourSource {
  return tourSource(async (): Promise<StoredDocument | null> => {
    if (tourId === KESCH_TOUR_ID) {
      const bundled = await keschDocument();
      onOrigin({ kind: 'bundled', title: bundled.title ?? 'Kesch-Trek' });
      // the SLF bulletin of the day, or offline the last one fetched
      const document = withLiveBulletin(bundled, await loadLiveBulletins(routeRegionIds(bundled)));
      // saved offline while online: its copy carries the forecast points along the route
      const copy = await openTour(KESCH_DOCUMENT_ID).catch(() => undefined);
      const saved = copy?.health.state === 'complete' && copy.entry.active
        ? ((await readPackJson(KESCH_DOCUMENT_ID, PACK_PATHS.tour).catch(() => null)) as Tour | null)
        : null;
      return { document: withSavedForecast(keschForCompanion(document), saved), savedAt: bundled.generatedAt };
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

/**
 * Saving the Kesch-Trek offline while online fetches the forecast for every point
 * along the route (huts and passes included); offline it is saved without one.
 */
export async function keschWithForecast(tour: Tour): Promise<Tour> {
  const document = await keschDocument().catch(() => null);
  const places = new Set(tour.evidence.filter(({ kind }) => kind === 'place').map(({ id }) => id));
  const pois = (document ? keschKeyPois(document) : []).filter((poi) =>
    places.has(poi.evidenceId) && poi.distanceM <= (tour.stages.find(({ id }) => id === poi.stageId)?.distanceM ?? -1));
  const signal = AbortSignal.timeout(50_000);
  const forecast = await fetchStart(0, signal, pois.length ? { ...tour, pois } : tour)
    .catch(() => (pois.length ? fetchStart(0, signal, tour) : Promise.reject(new Error('no forecast'))))
    .catch(() => undefined);
  return forecast ? applyVerdict(tour, forecast.verdict) : tour;
}
