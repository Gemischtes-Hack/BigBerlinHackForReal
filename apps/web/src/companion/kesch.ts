// The Kesch-Trek example as the companion reads it. Pure, so tests use it too.
import type { Evidence, Poi, Tour } from '@wander/contracts';
import { KESCH_PEAKS } from './kesch-peaks.ts';

interface KeschPlace {
  id?: string;
  kind?: string;
  label?: string;
  stageId?: string;
  distanceM?: number;
  position?: [number, number];
  elevationM?: number | null;
  evidenceId?: string;
  contact?: { phone?: string | null } | null;
  bookingUrl?: string | null;
  winterRoom?: { exists?: unknown; places?: number | null; status?: string; confirmed?: boolean } | null;
  [key: string]: unknown;
}

interface Bulletin {
  validFrom: string;
  validUntil: string;
  dangerRatings?: { mainValue?: string; customData?: { CH?: { subdivision?: string } } }[];
  problems?: { type?: string; elevation?: { lowerBound?: string | number | null } | null; aspects?: string[]; comment?: string | null }[];
}

/** The id inside the Kesch file: its saved copy (with map tiles) in Meine Touren goes by it. */
export const KESCH_DOCUMENT_ID = 'kesch-trek-2026-11-29';

export interface KeschDocument {
  title?: string;
  generatedAt: string;
  places?: KeschPlace[];
  prep?: {
    otherPlaces?: KeschPlace[];
    mobileCoverage?: {
      gaps4g?: { stageId: string; fromM: number; toM: number }[];
      runs?: { stageId: string; layer: string; fromM: number; toM: number; value: string }[];
    };
    avalancheRegions?: {
      alongRoute?: { stageId: string; fromM: number; toM: number; regionName: string }[];
      snapshot?: Bulletin;
    };
  };
}

type Text = { de: string; en: string };

/** One entry per name (two OSM nodes can share one, e.g. a fore-summit): the higher wins, the list is sorted by height. */
function viewPeaks(): { id: string; kind: 'peak'; label: string; position: [number, number]; elevationM: number | null; evidenceId: string }[] {
  const seen = new Set<string>();
  return KESCH_PEAKS.filter((peak) => !seen.has(peak.label) && Boolean(seen.add(peak.label))).map(({ osm: _, ...peak }) => peak);
}

/**
 * Hut facts for the staffed season, summarised from each hut's own pages
 * (retrieved 29.11.2026; see council intents_v2, section 2.2). Facts not on
 * the hut's pages are left out and read "not known".
 */
const HUT_FACTS: Record<string, { facts: Record<string, Text | string | null>; winterRoom?: { places: number; confirmed: boolean } }> = {
  Grialetschhütte: {
    facts: {
      season: { de: 'wieder bewartet 27.12.–02.01. und 13.02.–18.04.2027', en: 'staffed again 27/12–02/01 and 13/02–18/04/2027' },
      dinner: '18:30',
      breakfast: '07:00–08:00',
      payment: { de: 'nur bar', en: 'cash only' },
      reception: { de: 'kein Empfang bei der Hütte', en: 'no reception at the hut' },
      dogs: { de: 'CHF 5, im Eselstall', en: 'CHF 5, in the donkey stable' },
      source: 'grialetsch.ch',
    },
    winterRoom: { places: 13, confirmed: true },
  },
  'Chamanna digl Kesch': {
    facts: {
      season: { de: 'ab 27.12.2026 wieder täglich offen', en: 'open daily again from 27/12/2026' },
      dinner: '18:30',
      breakfast: '06:30–08:00',
      payment: { de: 'bar, Maestro, EC, PostCard', en: 'cash, Maestro, EC, PostCard' },
      reception: null,
      dogs: { de: 'CHF 10, nie in den Schlafräumen', en: 'CHF 10, never in the dorms' },
      source: 'kesch.ch',
    },
  },
  "Chamanna d'Es-cha CAS": {
    facts: {
      season: { de: 'Sommersaison 11.06.–18.10.2026', en: 'summer season 11/06–18/10/2026' },
      dinner: null,
      breakfast: null,
      payment: { de: 'Karte mit 1 % Gebühr, bar in CHF oder EUR; TWINT geht nicht', en: 'card with a 1 % fee, cash in CHF or EUR; TWINT does not work' },
      reception: { de: 'Empfang etwa 5 min von der Hütte', en: 'signal about 5 min from the hut' },
      dogs: { de: 'über Nacht nicht erlaubt', en: 'not allowed overnight' },
      source: 'es-cha.ch',
    },
    winterRoom: { places: 20, confirmed: true },
  },
};

const LEVELS = ['low', 'moderate', 'considerable', 'high', 'very_high'];

/**
 * The Kesch file keeps more than the 1.1 proposal reads: springs, inns and
 * passes under prep.otherPlaces, winter rooms as their own entries, coverage
 * under prep.mobileCoverage, the SLF snapshot under prep.avalancheRegions.
 * Handed over in the companion's proposed shape.
 */
export function keschForCompanion(document: KeschDocument): KeschDocument & Record<string, unknown> {
  const huts = (document.places ?? []).map((place): KeschPlace => {
    if (place.kind !== 'hut') return place;
    const known = HUT_FACTS[place.label ?? ''];
    const room = place.winterRoom;
    const status = room?.status === 'available' || room?.status === 'unavailable' ? room.status : 'unknown';
    const winterRoom = known?.winterRoom
      ? { status, places: known.winterRoom.places, confirmed: known.winterRoom.confirmed }
      : room
        ? { status, places: room.places ?? null, confirmed: room.exists === true }
        : undefined;
    const facts = known
      ? { ...known.facts, phone: place.contact?.phone ?? null, bookingUrl: place.bookingUrl ?? null }
      : undefined;
    return { ...place, ...(winterRoom ? { winterRoom } : {}), ...(facts ? { facts } : {}) };
  });
  // the hut carries its winter room; the separate entry would be a second hut
  const places = huts.filter((place) => !(place.kind === 'hut' && /^Winterraum /.test(place.label ?? '')));
  const other = document.prep?.otherPlaces ?? [];
  const extra = other.filter((place) => place.kind === 'water' || place.kind === 'restaurant' || place.kind === 'pass');
  const coverage = document.prep?.mobileCoverage;
  const coverageGaps = (coverage?.gaps4g ?? []).map((gap) => ({ stageId: gap.stageId, fromM: gap.fromM, toM: gap.toM, evidenceId: 'ev-coverage' }));
  const coverageRuns = (coverage?.runs ?? [])
    .filter((run) => run.layer === '4g')
    .map((run) => ({ stageId: run.stageId, fromM: run.fromM, toM: run.toM, value: run.value, evidenceId: 'ev-coverage' }));
  const nearby = other
    .filter((place) => place.kind === 'peak' || place.kind === 'lake')
    .map((place) => ({
      id: place.id,
      kind: place.kind,
      label: place.label,
      position: place.position,
      elevationM: place.elevationM ?? null,
      evidenceId: place.evidenceId,
    }));
  // the file keeps peaks up to about 1.5 km off the route; the summits in view up to 6 km come baked in
  const known = new Set(nearby.map((place) => place.label));
  const landmarks = [...nearby, ...viewPeaks().filter((peak) => !known.has(peak.label))];
  const guideposts = other
    .filter((place) => place.kind === 'guidepost')
    .map((place) => ({
      id: place.id,
      label: place.label,
      stageId: place.stageId,
      distanceM: place.distanceM,
      position: place.position,
      evidenceId: place.evidenceId,
    }));
  const bulletin = document.prep?.avalancheRegions?.snapshot;
  const rating = bulletin?.dangerRatings?.[0];
  const avalanche =
    bulletin && rating?.mainValue && LEVELS.includes(rating.mainValue.replace(' ', '_'))
      ? {
          evidenceId: 'ev-slf',
          validFrom: bulletin.validFrom,
          validUntil: bulletin.validUntil,
          level: rating.mainValue.replace(' ', '_'),
          subdivision: rating.customData?.CH?.subdivision ?? null,
          regions: (document.prep?.avalancheRegions?.alongRoute ?? []).map((region) => ({
            stageId: region.stageId,
            fromM: region.fromM,
            toM: region.toM,
            name: region.regionName,
          })),
          problems: (bulletin.problems ?? []).map((problem) => ({
            type: problem.type ?? 'unknown',
            lowerBoundM: problem.elevation?.lowerBound == null ? null : Number(problem.elevation.lowerBound),
            aspects: problem.aspects ?? [],
            comment: problem.comment ?? null,
          })),
        }
      : undefined;
  return {
    ...document,
    places: [...places, ...extra],
    coverageGaps,
    coverageRuns,
    landmarks,
    guideposts,
    ...(avalanche ? { avalanche } : {}),
  };
}

/** Huts and passes on the route as contract places, so the forecast stores a point at each of them. */
export function keschKeyPois(document: KeschDocument): Poi[] {
  const kinds: Record<string, Poi['kind']> = { hut: 'hut', shelter: 'shelter', pass: 'saddle' };
  const seen = new Set<string>();
  return [...(document.places ?? []), ...(document.prep?.otherPlaces ?? [])].flatMap((place): Poi[] => {
    if (!place.id || seen.has(place.id)) return [];
    seen.add(place.id);
    const kind = kinds[place.kind ?? ''];
    const offRouteM = typeof place.offRouteM === 'number' ? place.offRouteM : Number.POSITIVE_INFINITY;
    if (!kind || !place.id || !place.stageId || place.distanceM == null || !place.position || !place.evidenceId || offRouteM > 200) return [];
    return [{
      id: place.id, kind, name: place.label ?? null, position: place.position, elevationM: place.elevationM ?? null,
      stageId: place.stageId, distanceM: place.distanceM, offRouteM, evidenceId: place.evidenceId,
    }];
  });
}

/**
 * The bundled file stores no forecast. Once the trek was saved offline while online,
 * its saved copy holds the forecast points; the companion reads them with their own sources.
 */
export function withSavedForecast<T extends object>(document: T, saved: Tour | null | undefined): T {
  if (!saved?.weatherSnapshots?.length) return document;
  const cited = new Set(saved.weatherSnapshots.map(({ evidenceId }) => evidenceId));
  const evidence = (document as { evidence?: unknown }).evidence;
  const own = Array.isArray(evidence) ? (evidence as Evidence[]) : [];
  const added = saved.evidence.filter(({ id }) => cited.has(id) && !own.some((entry) => entry.id === id));
  return { ...document, evidence: [...own, ...added], weatherSnapshots: saved.weatherSnapshots };
}
