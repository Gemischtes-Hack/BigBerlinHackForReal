import type { Band, BulletinEntry, BulletinInput, BulletinRegion } from './model.ts';
import { toInstant } from './time.ts';
import { pointStretch } from './timeline.ts';
import type { TimedPoint, Timeline } from './timeline.ts';
import type { Evidence, Instant, Position, StageInterval } from '@wander/contracts';

/** Level from which the bulletin raises a finding (design.md, Avalanche bulletin). */
export const AVALANCHE_FINDING_LEVEL = 3;

export const DANGER_LEVEL_DE: Record<number, string> = {
  1: 'gering',
  2: 'mässig',
  3: 'erheblich',
  4: 'gross',
  5: 'sehr gross',
};

/**
 * Forecast-owned until the contract has an `avalanche` hazard category
 * (design.md P5). Shaped like a contract `Hazard` so it can become one.
 */
export interface AvalancheFinding extends StageInterval {
  id: string;
  category: 'avalanche';
  severity: 'hazard';
  title: string;
  detail: string;
  window: { from: Instant; until: Instant };
  evidenceIds: string[];
  level: number;
  regionId: string;
  regionName: string;
}

/** Bulletin information that does not raise a finding: level 1–2, or outside the rated band. */
export interface BulletinContext extends StageInterval {
  evidenceId: string;
  regionId: string;
  regionName: string;
  level: number;
  band: Band | null;
  insideBand: boolean;
  problems: string[];
  validFrom: Instant;
  validUntil: Instant;
  /** German, shown to the hiker. */
  text: string;
}

export interface BulletinAssessment {
  findings: AvalancheFinding[];
  context: BulletinContext[];
  /** Stretches passed while no checked bulletin was valid. Never withholds a start. */
  notChecked: StageInterval[];
}

function inRing(position: Position, ring: readonly Position[]): boolean {
  const [x, y] = position;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i] as Position;
    const b = ring[j] as Position;
    if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

export function inRegion(position: Position, region: BulletinRegion): boolean {
  return region.polygons.some((polygon) => {
    const [outer, ...holes] = polygon;
    return outer !== undefined && inRing(position, outer) && !holes.some((hole) => inRing(position, hole));
  });
}

function inBand(elevationM: number, band: Band | null): boolean {
  if (band === null) return true;
  return (band.lowerM === null || elevationM >= band.lowerM) && (band.upperM === null || elevationM <= band.upperM);
}

/** The band a rating applies to: its own, else the span of the bulletin's problems, else everywhere. */
function ratingBand(entry: BulletinEntry, band: Band | null): Band | null {
  if (band !== null) return band;
  if (entry.problems.length === 0 || entry.problems.some((problem) => problem.band === null)) return null;
  const lowers = entry.problems.map((problem) => problem.band?.lowerM ?? null);
  const uppers = entry.problems.map((problem) => problem.band?.upperM ?? null);
  return {
    lowerM: lowers.includes(null) ? null : Math.min(...(lowers as number[])),
    upperM: uppers.includes(null) ? null : Math.max(...(uppers as number[])),
  };
}

type Classified =
  | { kind: 'none' }
  | {
      kind: 'finding' | 'context';
      evidence: Evidence;
      entry: BulletinEntry;
      region: BulletinRegion;
      level: number;
      band: Band | null;
      insideBand: boolean;
    };

function classify(point: TimedPoint, bulletins: readonly BulletinInput[]): Classified {
  for (const bulletin of bulletins) {
    if (bulletin.evidence.status !== 'ok') continue;
    for (const entry of bulletin.entries) {
      if (point.atMs < entry.validFromMs || point.atMs >= entry.validUntilMs) continue;
      const region = entry.regions.find((candidate) => inRegion(point.position, candidate));
      if (region === undefined) continue;
      let insideLevel = 0;
      let insideBandOf: Band | null = null;
      let topLevel = 0;
      let topBand: Band | null = null;
      for (const rating of entry.ratings) {
        const band = ratingBand(entry, rating.band);
        if (rating.level > topLevel) {
          topLevel = rating.level;
          topBand = band;
        }
        if (inBand(point.elevationM, band) && rating.level > insideLevel) {
          insideLevel = rating.level;
          insideBandOf = band;
        }
      }
      if (topLevel === 0) continue;
      const inside = insideLevel > 0;
      const level = inside ? insideLevel : topLevel;
      return {
        kind: inside && insideLevel >= AVALANCHE_FINDING_LEVEL ? 'finding' : 'context',
        evidence: bulletin.evidence,
        entry,
        region,
        level,
        band: inside ? insideBandOf : topBand,
        insideBand: inside,
      };
    }
  }
  return { kind: 'none' };
}

function bandText(band: Band | null): string {
  if (band === null) return 'in allen Höhenlagen';
  if (band.lowerM !== null && band.upperM !== null) return `zwischen ${band.lowerM} und ${band.upperM} m`;
  if (band.lowerM !== null) return `oberhalb von ${band.lowerM} m`;
  return `unterhalb von ${band.upperM ?? 0} m`;
}

function key(item: Classified): string {
  if (item.kind === 'none') return 'none';
  return [item.kind, item.evidence.id, item.entry.id, item.region.id, item.level, item.insideBand].join('|');
}

/** Places every timed point in a bulletin region and splits the tour into findings, context and gaps. */
export function assessBulletins(timeline: Timeline, bulletins: readonly BulletinInput[]): BulletinAssessment {
  const result: BulletinAssessment = { findings: [], context: [], notChecked: [] };
  const classified = timeline.points.map((point) => classify(point, bulletins));

  let i = 0;
  while (i < timeline.points.length) {
    const start = timeline.points[i] as TimedPoint;
    const item = classified[i] as Classified;
    let j = i;
    while (
      j + 1 < timeline.points.length &&
      timeline.points[j + 1]?.stageId === start.stageId &&
      key(classified[j + 1] as Classified) === key(item)
    ) {
      j += 1;
    }
    const fromM = pointStretch(timeline, start).fromM;
    const toM = pointStretch(timeline, timeline.points[j] as TimedPoint).toM;
    const interval = { stageId: start.stageId, fromM, toM };

    if (item.kind === 'none') {
      result.notChecked.push(interval);
    } else {
      const label = DANGER_LEVEL_DE[item.level] ?? String(item.level);
      const problems = item.entry.problems.map((problem) => problem.type);
      const validFrom = toInstant(item.entry.validFromMs);
      const validUntil = toInstant(item.entry.validUntilMs);
      const where = `${item.region.name}, ${bandText(item.band)}`;
      if (item.kind === 'finding') {
        result.findings.push({
          id: `fc-avalanche-${start.stageId}-${Math.round(fromM)}`,
          category: 'avalanche',
          severity: 'hazard',
          title: `Lawinengefahr Stufe ${item.level} (${label})`,
          detail: `Lawinenbulletin: Stufe ${item.level} ${where}. Exposition wird nicht berücksichtigt.`,
          window: { from: validFrom, until: validUntil },
          evidenceIds: [item.evidence.id],
          level: item.level,
          regionId: item.region.id,
          regionName: item.region.name,
          ...interval,
        });
      } else {
        const text = item.insideBand
          ? `Lawinenbulletin: Stufe ${item.level} (${label}), ${where}.`
          : `Lawinenbulletin: Stufe ${item.level} (${label}) ${bandText(item.band)} in ${item.region.name}; dieser Abschnitt liegt ausserhalb.`;
        result.context.push({
          evidenceId: item.evidence.id,
          regionId: item.region.id,
          regionName: item.region.name,
          level: item.level,
          band: item.band,
          insideBand: item.insideBand,
          problems,
          validFrom,
          validUntil,
          text,
          ...interval,
        });
      }
    }
    i = j + 1;
  }
  return result;
}
