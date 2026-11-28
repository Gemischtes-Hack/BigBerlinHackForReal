import type { Position } from '@wander/contracts';
import { inPolygons, localDateTime, runs } from './line.ts';
import type { LineInterval, RouteLine } from './line.ts';

/** An avalanche warning region with a bulletin valid for it. */
export interface WarningRegion {
  providerId: 'slf' | 'albina';
  providerName: string;
  regionId: string;
  regionName: string;
  /** Official local zone of the warning service. */
  timeZone: string;
  polygons: Position[][][];
  validFromMs: number;
  validUntilMs: number;
  /** Highest danger level in the bulletin for this region, 1–5. */
  maxLevel: number;
  sourceUrl: string;
}

/** Result of one provider query. Unreachable providers keep their identity. */
export interface ProviderCheck {
  providerId: 'slf' | 'albina';
  providerName: string;
  status: 'ok' | 'unavailable';
  checkedAtMs: number;
  sourceUrl: string;
  detail: string | null;
  regions: WarningRegion[];
}

export interface CoverageInterval extends LineInterval {
  status: 'geprüft' | 'nicht geprüft';
  providerId: string | null;
  providerName: string | null;
  regionId: string | null;
  regionName: string | null;
  timeZone: string;
  maxLevel: number | null;
  /** Validity in the region's local time, e.g. "2026-11-28 17:00 – 2026-11-29 17:00 (Europe/Vienna)". */
  validLocal: string | null;
  sourceUrl: string | null;
  /** German, shown to the hiker. */
  text: string;
}

/**
 * Places every route vertex in the first warning region that contains it.
 * Stretches outside every region are "nicht geprüft" and name the providers
 * that were asked, so a missing bulletin is never read as "no danger".
 */
export function regionCoverage(line: RouteLine, checks: readonly ProviderCheck[]): CoverageInterval[] {
  const regions = checks.flatMap((check) => check.regions);
  const asked = checks.map((check) => `${check.providerName}${check.status === 'ok' ? '' : ' (nicht erreichbar)'}`).join(', ');
  const sources = checks.map((check) => check.sourceUrl).join(' ');
  const checkedAt = checks[0] === undefined ? null : localDateTime(checks[0].checkedAtMs, line.timeZone);
  return runs(
    line,
    (position) => regions.find((region) => inPolygons(position, region.polygons)) ?? null,
    (a, b) => a === b,
  ).map(({ key: region, ...interval }) => {
    if (region === null) {
      return {
        ...interval,
        status: 'nicht geprüft' as const,
        providerId: null,
        providerName: null,
        regionId: null,
        regionName: null,
        timeZone: line.timeZone,
        maxLevel: null,
        validLocal: checkedAt === null ? null : `Stand ${checkedAt} (${line.timeZone})`,
        sourceUrl: sources,
        text: `Lawinenlage nicht geprüft: kein Bulletin für diesen Abschnitt (abgefragt: ${asked}; Stand ${checkedAt ?? 'unbekannt'}).`,
      };
    }
    const validLocal = `${localDateTime(region.validFromMs, region.timeZone)} – ${localDateTime(region.validUntilMs, region.timeZone)} (${region.timeZone})`;
    return {
      ...interval,
      status: 'geprüft' as const,
      providerId: region.providerId,
      providerName: region.providerName,
      regionId: region.regionId,
      regionName: region.regionName,
      timeZone: region.timeZone,
      maxLevel: region.maxLevel,
      validLocal,
      sourceUrl: region.sourceUrl,
      text: `${region.providerName}: höchste Stufe ${region.maxLevel} in ${region.regionName}, gültig ${validLocal}.`,
    };
  });
}
