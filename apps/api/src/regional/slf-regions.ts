import { ProviderError } from '../providers/open-meteo.ts';

/** One SLF bulletin for one warning region, in the shape the field companion stores. */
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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** SLF warning region ids look like CH-7123. */
export const REGION_ID = /^CH-\d{4}$/;

/**
 * Picks the bulletins for the given warning regions out of the SLF CAAML
 * GeoJSON (one feature per bulletin, each naming its regions). Regions without
 * a rating (no snow) are left out.
 */
export function bulletinsForRegions(body: unknown, regionIds: readonly string[]): RegionBulletin[] {
  if (!isRecord(body) || !Array.isArray(body['features'])) throw new ProviderError('SLF: features missing');
  const wanted = new Set(regionIds);
  const found: RegionBulletin[] = [];
  for (const feature of body['features']) {
    if (!isRecord(feature) || !isRecord(feature['properties'])) continue;
    const p = feature['properties'];
    const ratings = Array.isArray(p['dangerRatings']) ? p['dangerRatings'].filter(isRecord) : [];
    const valid = isRecord(p['validTime']) ? p['validTime'] : null;
    if (ratings.length === 0 || valid === null) continue;
    const regions = (Array.isArray(p['regions']) ? p['regions'] : []).filter(isRecord);
    for (const region of regions) {
      const regionId = String(region['regionID']);
      if (!wanted.has(regionId)) continue;
      found.push({
        regionId,
        regionName: String(region['name'] ?? regionId),
        bulletinId: String(p['bulletinID']),
        publicationTime: String(p['publicationTime'] ?? valid['startTime']),
        validFrom: String(valid['startTime']),
        validUntil: String(valid['endTime']),
        dangerRatings: ratings.map((r) => ({
          mainValue: String(r['mainValue']),
          ...(typeof r['validTimePeriod'] === 'string' ? { validTimePeriod: r['validTimePeriod'] } : {}),
          ...(r['customData'] === undefined ? {} : { customData: r['customData'] }),
        })),
        problems: (Array.isArray(p['avalancheProblems']) ? p['avalancheProblems'] : []).filter(isRecord).map((a) => ({
          type: String(a['problemType']),
          rating: typeof a['dangerRatingValue'] === 'string' ? a['dangerRatingValue'] : null,
          elevation: isRecord(a['elevation'])
            ? Object.fromEntries(Object.entries(a['elevation']).map(([k, v]) => [k, String(v)]))
            : {},
          aspects: Array.isArray(a['aspects']) ? a['aspects'].map(String) : [],
          comment: typeof a['comment'] === 'string' ? a['comment'] : null,
        })),
      });
    }
  }
  return found;
}
