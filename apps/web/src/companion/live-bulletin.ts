// The Kesch file carries the SLF bulletin from the day it was made. Online, the
// companion swaps in the current one; offline it keeps the last one fetched,
// with the time it was fetched.
import type { KeschDocument } from './kesch.ts';

export interface RegionBulletin {
  regionId: string;
  regionName: string;
  bulletinId: string;
  publicationTime: string;
  validFrom: string;
  validUntil: string;
  dangerRatings: { mainValue: string; validTimePeriod?: string; customData?: unknown }[];
  problems: { type: string; rating: string | null; elevation: Record<string, string>; aspects: string[]; comment: string | null }[];
}

/** What `GET /api/regional/slf` answers. */
export interface LiveBulletins {
  providerName: string;
  sourceUrl: string;
  checkedAt: string;
  bulletins: RegionBulletin[];
}

const RANK = ['low', 'moderate', 'considerable', 'high', 'very_high'];
const rank = (b: RegionBulletin) => Math.max(...b.dangerRatings.map((r) => RANK.indexOf(r.mainValue.replace(' ', '_'))));

interface EvidenceRecord {
  id?: string;
  [key: string]: unknown;
}
type Doc = KeschDocument & { evidence?: EvidenceRecord[]; prep?: KeschDocument['prep'] & { avalancheRegions?: { regions?: { regionId: string; regionName: string }[] } } };

export function routeRegionIds(document: KeschDocument): string[] {
  return ((document as Doc).prep?.avalancheRegions?.regions ?? []).map((region) => region.regionId);
}

/**
 * The stored bulletin replaced by the live one when that is newer. The file
 * keeps one bulletin for the whole route, so the highest danger among the
 * route's regions stands for all of them (the careful reading).
 */
export function withLiveBulletin<T extends KeschDocument>(document: T, live: LiveBulletins | null): T {
  const regions = routeRegionIds(document);
  const own = (live?.bulletins ?? []).filter((b) => regions.includes(b.regionId) && rank(b) >= 0);
  const stored = document.prep?.avalancheRegions?.snapshot;
  if (!live || own.length === 0 || !stored) return document;
  const worst = own.reduce((a, b) => (rank(b) > rank(a) ? b : a));
  if (Date.parse(worst.validUntil) < Date.parse(stored.validUntil)) return document;
  const snapshot = {
    ...stored,
    retrievedAt: live.checkedAt,
    source: live.sourceUrl,
    validFrom: worst.validFrom,
    validUntil: worst.validUntil,
    dangerRatings: worst.dangerRatings,
    problems: worst.problems,
  };
  const names = own.map((b) => `${b.regionName} (${b.regionId})`).join(', ');
  const evidence = ((document as Doc).evidence ?? []).map((record) =>
    record.id === 'ev-slf'
      ? {
          ...record,
          checkedAt: live.checkedAt,
          issuedAt: worst.publicationTime,
          valid: { from: worst.validFrom, until: worst.validUntil },
          detail: `Current bulletin for ${names}, loaded ${live.checkedAt}.`,
        }
      : record,
  );
  return {
    ...document,
    evidence,
    prep: { ...document.prep, avalancheRegions: { ...document.prep?.avalancheRegions, snapshot } },
  };
}

const STORE_KEY = 'wander.kesch.slf';

function stored(): LiveBulletins | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as LiveBulletins) : null;
  } catch {
    return null;
  }
}

const RECENT_MS = 10 * 60_000;
let recent: { atMs: number; key: string; value: Promise<LiveBulletins | null> } | null = null;

/** The current SLF bulletins for the route's regions; offline or on failure the last ones fetched. */
export function loadLiveBulletins(regionIds: string[], fetcher: typeof fetch = fetch): Promise<LiveBulletins | null> {
  if (regionIds.length === 0) return Promise.resolve(null);
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve(stored());
  // every question reads the tour again; the bulletin is asked for once in ten minutes
  const key = regionIds.join(',');
  if (recent && recent.key === key && Date.now() - recent.atMs < RECENT_MS) return recent.value;
  const value = fetchBulletins(regionIds, fetcher);
  recent = { atMs: Date.now(), key, value };
  return value;
}

async function fetchBulletins(regionIds: string[], fetcher: typeof fetch): Promise<LiveBulletins | null> {
  try {
    const response = await fetcher(`/api/regional/slf?regions=${encodeURIComponent(regionIds.join(','))}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) return stored();
    const body = (await response.json()) as LiveBulletins;
    if (!Array.isArray(body.bulletins)) return stored();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(body));
    } catch {
      /* the bundled snapshot remains */
    }
    return body;
  } catch {
    return stored();
  }
}
