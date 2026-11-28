import { exampleTour } from '@wander/contracts/fixtures';
import { tourSource, type StoredDocument, type TourSource } from '@wander/offline/companion';
import { loadLibrary, PACK_PATHS, readPackJson } from '../../offline/index.ts';

export interface SavedTourOrigin {
  /** "device": saved for the trail through offline-tours; "example": the shared example, not saved. */
  kind: 'device' | 'example';
  title: string;
}

/** Which tour the companion answers from: the saved one (or the shared example), or a bundled real route. */
export type TourChoice = 'saved' | 'kesch';

export const TOUR_CHOICES: readonly { id: TourChoice; label: string }[] = [
  { id: 'saved', label: 'Gespeicherte Tour (sonst Beispiel Zermatt)' },
  { id: 'kesch', label: 'Kesch-Trek, Flüelapass → Preda (echte Daten)' },
];

/** Shipped with the app shell, so it opens without network once the shell is installed. */
const KESCH_URL = '/examples/kesch-trek.tour.json';

const CHOICE_KEY = 'wander-companion-tour';

interface KeschDocument {
  title?: string;
  generatedAt: string;
  places?: unknown[];
  prep?: { otherPlaces?: { kind?: string }[] };
}

/** The Kesch file keeps springs and inns from OSM under prep.otherPlaces; they answer "where is water" too. */
function withOtherPlaces(document: KeschDocument): KeschDocument {
  const extra = (document.prep?.otherPlaces ?? []).filter((place) => place.kind === 'water' || place.kind === 'restaurant');
  return { ...document, places: [...(document.places ?? []), ...extra] };
}

/** `?tour=kesch` wins, then the last choice on this device, then VITE_COMPANION_DEFAULT_TOUR. */
export function readTourChoice(): TourChoice {
  const asked = new URLSearchParams(location.search).get('tour');
  if (asked === 'kesch' || asked === 'saved') return asked;
  // a local demo can start on the Kesch-Trek; the app's own default stays the saved tour
  const fallback: TourChoice = import.meta.env.VITE_COMPANION_DEFAULT_TOUR === 'kesch' ? 'kesch' : 'saved';
  try {
    const stored = localStorage.getItem(CHOICE_KEY);
    return stored === 'kesch' || stored === 'saved' ? stored : fallback;
  } catch {
    return fallback;
  }
}

export function writeTourChoice(choice: TourChoice): void {
  try {
    localStorage.setItem(CHOICE_KEY, choice);
  } catch {
    // private mode: the choice lasts for this visit
  }
}

/**
 * The tour the companion answers from: the first complete pack saved on this
 * device, read from device storage without network; otherwise the shared example.
 * With the Kesch-Trek chosen, that bundled route instead.
 */
export function savedTourSource(onOrigin: (origin: SavedTourOrigin) => void, choice: TourChoice = 'saved'): TourSource {
  return tourSource(async (): Promise<StoredDocument | null> => {
    if (choice === 'kesch') {
      const document = (await (await fetch(KESCH_URL)).json()) as KeschDocument;
      onOrigin({ kind: 'example', title: document.title ?? 'Kesch-Trek' });
      return { document: withOtherPlaces(document), savedAt: document.generatedAt };
    }
    const rows = await loadLibrary().catch(() => []);
    for (const row of rows) {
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
