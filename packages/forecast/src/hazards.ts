import type { DaylightCheck } from './daylight.ts';
import { daylightFor } from './daylight.ts';
import { FINDING_THRESHOLDS, LIMITS, isFreezingRain, isIcing, isThunderstorm, meetsShare } from './limits.ts';
import type { RunPoint } from './limits.ts';
import { MS_PER_HOUR, MS_PER_MINUTE, toInstant } from './time.ts';
import { pointStretch } from './timeline.ts';
import type { TimedPoint, Timeline } from './timeline.ts';
import type { Hazard, HazardCategory, HazardSeverity } from '@wander/contracts';

/** Categories a weather model judges. Fog and rain on snow need inputs no provider here gives. */
export const WEATHER_CATEGORIES: readonly HazardCategory[] = ['storm', 'lightning', 'heat', 'cold', 'icing'];
export const NEVER_ASSESSED: readonly HazardCategory[] = ['fog', 'rain_on_snow'];

interface PointFinding {
  category: HazardCategory;
  severity: HazardSeverity;
  fromMs: number | null;
  untilMs: number | null;
  /** Worst value on the point, for the German detail. */
  value: number;
}

/** Nearest-rank quantile. A typed array sorts numerically without a comparator, which matters for 735 starts. */
function quantile(values: readonly number[], q: number): number {
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] as number;
}

const round = (value: number): string => String(Math.round(value));

function idFor(prefix: string, category: string, stageId: string, fromM: number): string {
  return `${prefix}-${category}-${stageId}-${Math.round(fromM)}`.replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 64);
}

/** Merges neighbouring points on the same stage with the same category and severity. */
function merge(
  timeline: Timeline,
  perPoint: PointFinding[][],
  build: (category: HazardCategory, severity: HazardSeverity, worst: number, ids: { fromM: number }) => {
    title: string;
    detail: string;
    evidenceIds: string[];
    idPrefix: string;
  },
): Hazard[] {
  const hazards: Hazard[] = [];
  const open = new Map<string, { hazard: Hazard; lastIndex: number; worst: number; fromMs: number | null; untilMs: number | null }>();

  const close = (k: string): void => {
    const entry = open.get(k);
    if (entry === undefined) return;
    const text = build(entry.hazard.category, entry.hazard.severity, entry.worst, entry.hazard);
    entry.hazard.id = idFor(text.idPrefix, entry.hazard.category, entry.hazard.stageId, entry.hazard.fromM);
    entry.hazard.title = text.title;
    entry.hazard.detail = text.detail;
    entry.hazard.evidenceIds = text.evidenceIds;
    entry.hazard.window = {
      from: entry.fromMs === null ? null : toInstant(entry.fromMs),
      until: entry.untilMs === null ? null : toInstant(entry.untilMs),
    };
    hazards.push(entry.hazard);
    open.delete(k);
  };

  timeline.points.forEach((point: TimedPoint, index) => {
    const findings = perPoint[index] ?? [];
    const seen = new Set<string>();
    for (const finding of findings) {
      const k = `${finding.category}|${finding.severity}`;
      seen.add(k);
      const stretch = pointStretch(timeline, point);
      const current = open.get(k);
      if (current !== undefined && current.lastIndex === index - 1 && current.hazard.stageId === point.stageId) {
        current.hazard.toM = stretch.toM;
        current.lastIndex = index;
        current.worst = finding.category === 'cold' ? Math.min(current.worst, finding.value) : Math.max(current.worst, finding.value);
        current.fromMs = current.fromMs === null || finding.fromMs === null ? null : Math.min(current.fromMs, finding.fromMs);
        current.untilMs =
          current.untilMs === null || finding.untilMs === null ? null : Math.max(current.untilMs, finding.untilMs);
        continue;
      }
      close(k);
      open.set(k, {
        hazard: {
          id: '',
          category: finding.category,
          severity: finding.severity,
          title: '',
          detail: null,
          stageId: point.stageId,
          fromM: stretch.fromM,
          toM: stretch.toM,
          window: null,
          evidenceIds: [],
        },
        lastIndex: index,
        worst: finding.value,
        fromMs: finding.fromMs,
        untilMs: finding.untilMs,
      });
    }
    for (const k of [...open.keys()]) if (!seen.has(k)) close(k);
  });
  for (const k of [...open.keys()]) close(k);
  return hazards;
}

/** Point findings for one model at one point, from all runs read there. */
function pointFindings(runs: RunPoint[]): PointFinding[] {
  const n = runs.length;
  const hourEnd = Math.max(...runs.map((run) => run.hourEndMs));
  const window = { fromMs: hourEnd - MS_PER_HOUR, untilMs: hourEnd };
  const findings: PointFinding[] = [];

  const gustP90 = quantile(
    runs.map((run) => run.gustKmh),
    0.9,
  );
  if (gustP90 >= FINDING_THRESHOLDS.stormHazardGustKmh) {
    findings.push({ category: 'storm', severity: 'hazard', value: gustP90, ...window });
  } else if (gustP90 >= FINDING_THRESHOLDS.stormCautionGustKmh) {
    findings.push({ category: 'storm', severity: 'caution', value: gustP90, ...window });
  }

  const thunder = runs.filter(isThunderstorm).length;
  if (meetsShare(thunder, n, FINDING_THRESHOLDS.eventSharePercent)) {
    findings.push({ category: 'lightning', severity: 'hazard', value: thunder, ...window });
  }

  const freezingRain = runs.filter(isFreezingRain).length;
  const icing = runs.filter((run) => isIcing(run) === true).length;
  if (meetsShare(freezingRain, n, FINDING_THRESHOLDS.eventSharePercent)) {
    findings.push({ category: 'icing', severity: 'hazard', value: freezingRain, ...window });
  } else if (meetsShare(icing, n, FINDING_THRESHOLDS.eventSharePercent)) {
    findings.push({ category: 'icing', severity: 'caution', value: icing, ...window });
  }

  const medianTemperature = quantile(
    runs.map((run) => run.temperatureC),
    0.5,
  );
  if (medianTemperature >= FINDING_THRESHOLDS.heatC) {
    findings.push({ category: 'heat', severity: 'caution', value: medianTemperature, ...window });
  }
  if (medianTemperature <= FINDING_THRESHOLDS.coldC) {
    findings.push({ category: 'cold', severity: 'caution', value: medianTemperature, ...window });
  }

  const snow = runs.map((run) => run.snowfall24hCm);
  if (snow.every((value) => value !== null)) {
    const medianSnow = quantile(snow as number[], 0.5);
    if (medianSnow >= FINDING_THRESHOLDS.recentSnowCm) {
      findings.push({
        category: 'recent_snow',
        severity: 'caution',
        value: medianSnow,
        fromMs: hourEnd - FINDING_THRESHOLDS.recentSnowHours * MS_PER_HOUR,
        untilMs: null,
      });
    }
  }
  return findings;
}

export interface ModelReads {
  evidenceId: string;
  modelName: string;
  /** Runs per point; null where any run is missing, i.e. the model does not reach. */
  perPoint: (RunPoint[] | null)[];
}

/** Weather findings of one model, each carrying that model's evidence id. */
export function weatherFindings(timeline: Timeline, reads: ModelReads): Hazard[] {
  const perPoint = reads.perPoint.map((runs) => (runs === null || runs.length === 0 ? [] : pointFindings(runs)));
  const runCount = reads.perPoint.find((runs) => runs !== null)?.length ?? 0;
  const name = reads.modelName;
  return merge(timeline, perPoint, (category, severity, worst) => {
    const base = { evidenceIds: [reads.evidenceId], idPrefix: `fc-${reads.evidenceId}` };
    switch (category) {
      case 'storm':
        return {
          ...base,
          title: severity === 'hazard' ? 'Sturmböen' : 'Starke Böen',
          detail: `${name}: Böen bis ${round(worst)} km/h (90. Perzentil der Läufe).`,
        };
      case 'lightning':
        return { ...base, title: 'Gewittergefahr', detail: `${name}: Gewitter in ${worst} von ${runCount} Läufen.` };
      case 'icing':
        return severity === 'hazard'
          ? { ...base, title: 'Gefrierender Regen', detail: `${name}: gefrierender Regen in ${worst} von ${runCount} Läufen.` }
          : { ...base, title: 'Vereisung möglich', detail: `${name}: Vereisung in ${worst} von ${runCount} Läufen.` };
      case 'heat':
        return { ...base, title: 'Hitze', detail: `${name}: bis ${round(worst)} °C (Median der Läufe).` };
      case 'cold':
        return { ...base, title: 'Kälte', detail: `${name}: bis ${round(worst)} °C (Median der Läufe).` };
      case 'recent_snow':
        return {
          ...base,
          title: 'Neuschnee',
          detail: `${name}: ${round(worst)} cm Neuschnee in den 24 Stunden vor dem Durchgang (Median der Läufe).`,
        };
      default:
        return { ...base, title: category, detail: name };
    }
  });
}

/** Darkness findings from the computed daylight. */
export function darknessFindings(timeline: Timeline, daylight: DaylightCheck): Hazard[] {
  const perPoint = timeline.points.map((point): PointFinding[] => {
    // Each hiking day has its own sunrise and sunset.
    const { sunriseMs, sunsetMs } = daylightFor(daylight, point.stageId);
    const reserveStart = sunsetMs - LIMITS.daylightReserveMin * MS_PER_MINUTE;
    if (point.atMs < sunriseMs) {
      return [{ category: 'darkness', severity: 'hazard', fromMs: null, untilMs: sunriseMs, value: 0 }];
    }
    if (point.atMs > sunsetMs) {
      return [{ category: 'darkness', severity: 'hazard', fromMs: sunsetMs, untilMs: null, value: 0 }];
    }
    if (point.atMs > reserveStart) {
      return [{ category: 'darkness', severity: 'caution', fromMs: reserveStart, untilMs: sunsetMs, value: 0 }];
    }
    return [];
  });
  return merge(timeline, perPoint, (_category, severity) => ({
    evidenceIds: [daylight.evidenceId],
    idPrefix: 'fc-daylight',
    title: severity === 'hazard' ? 'Dunkelheit' : 'Knappe Tageslichtreserve',
    detail:
      severity === 'hazard'
        ? 'Dieser Abschnitt wird vor Sonnenaufgang oder nach Sonnenuntergang erreicht.'
        : `Weniger als ${LIMITS.daylightReserveMin} Minuten bis Sonnenuntergang.`,
  }));
}
