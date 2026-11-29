import { assessBulletins } from './bulletin.ts';
import type { AvalancheFinding, BulletinAssessment } from './bulletin.ts';
import { checkDaylight, daylightEvidence } from './daylight.ts';
import type { DaylightCheck } from './daylight.ts';
import { NEVER_ASSESSED, WEATHER_CATEGORIES, darknessFindings, weatherFindings } from './hazards.ts';
import type { ModelReads } from './hazards.ts';
import { LIMITS, firstBreach, meetsShare } from './limits.ts';
import type { Limit, RunPoint } from './limits.ts';
import type { BulletinInput, ModelInput } from './model.ts';
import { hourEndingAtOrAfter, nearestAnchor, readRunAt } from './sample.ts';
import { localClock, localDate, toInstant, toMs } from './time.ts';
import { buildTimeline, pointStretch, timeAt } from './timeline.ts';
import type { Pace, TimedPoint, Timeline, TimelineOptions } from './timeline.ts';
import { localWeatherEvidence, winterTerrain, type LocalWeather } from './winter.ts';
import type { Evidence, Hazard, HazardCategory, Instant, MissingEvidence, Tour, Unassessed, WeatherSnapshot } from '@wander/contracts';

export interface AssessInput {
  tour: Tour;
  models: readonly ModelInput[];
  bulletins?: readonly BulletinInput[];
  localWeather?: readonly LocalWeather[];
}

export interface AssessOptions extends TimelineOptions {
  /** When the assessment is made. Defaults to the tour's generatedAt. Used for evidence records only. */
  now?: Instant | number;
}

/**
 * - counted: ensemble that reaches every point; its share is part of the start rule
 * - deterministic: one forecast; may raise findings, never part of a share
 * - experimental: longer-range research output, shown apart, never part of the start rule
 * - not_reaching: horizon, region or a required variable does not cover the whole tour
 * - not_checked: evidence is missing or stale
 */
export type ModelOutcome = 'counted' | 'deterministic' | 'experimental' | 'not_reaching' | 'not_checked';

export interface ModelResult {
  evidenceId: string;
  modelId: string;
  modelName: string;
  product: Evidence['product'];
  outcome: ModelOutcome;
  runs: number;
  /** Runs within all limits at every point. Null unless counted. */
  okRuns: number | null;
  /** Display only, rounded down to whole percent. The rule compares whole counts. */
  sharePercent: number | null;
  meetsShare: boolean | null;
  /** Runs failing, by the first limit they reach. */
  failures: Record<Limit, number>;
  /** First point the model does not reach. */
  firstGap: { stageId: string; distanceM: number; at: Instant } | null;
  /** German. Why the model is not counted, or why its share withholds. */
  reason: string | null;
}

export type ReasonCode =
  | 'no_reaching_ensemble'
  | 'share_below'
  | 'before_sunrise'
  | 'daylight_reserve'
  | 'timed_hazard'
  | 'avalanche';

export interface Reason {
  code: ReasonCode;
  /** German, shown to the hiker. */
  text: string;
  evidenceIds: string[];
}

export interface HazardPassage {
  hazardId: string;
  enterAt: Instant;
  exitAt: Instant;
  /** True when the walker is on the stretch while the hazard's window is open. */
  active: boolean;
}

export interface NotChecked {
  evidenceId: string | null;
  /** German label of the source or category. */
  label: string;
  reason: string;
}

export interface StartVerdict {
  /** A suggestion, never a statement that the start is safe. */
  suggested: boolean;
  /** German one-line summary. */
  summary: string;
  departureAt: Instant;
  arrivalAt: Instant;
  pace: Pace;
  reasons: Reason[];
  models: ModelResult[];
  weakest: { evidenceId: string; modelName: string; okRuns: number; runs: number; sharePercent: number } | null;
  daylight: DaylightCheck;
  /** Tour hazards plus forecast findings, as contract hazards. */
  hazards: Hazard[];
  passages: HazardPassage[];
  unassessed: Unassessed[];
  avalanche: BulletinAssessment;
  notChecked: NotChecked[];
  evidence: Evidence[];
  /** Representative forecast points kept with the saved tour. */
  weatherSnapshots?: WeatherSnapshot[];
  /** Arrival at every profile sample, for map and profile. */
  timeline: { stageId: string; distanceM: number; at: Instant }[];
}

const NO_FAILURES = (): Record<Limit, number> => ({ precipitation: 0, gusts: 0, thunderstorm: 0, icing: 0 });

function modelName(evidence: Evidence): string {
  return evidence.model?.name ?? evidence.provider.name;
}

interface Evaluated {
  result: ModelResult;
  reads: ModelReads | null;
}

function readAll(model: ModelInput, timeline: Timeline): (RunPoint[] | null)[] {
  return timeline.points.map((point) => {
    const anchor = nearestAnchor(model, point.position);
    if (anchor === undefined || anchor.runs.length === 0) return null;
    const end = hourEndingAtOrAfter(model.hoursMs, point.atMs);
    if (end < 0) return null;
    const runs: RunPoint[] = [];
    for (let r = 0; r < anchor.runs.length; r += 1) {
      const read = readRunAt(model, anchor, r, point.atMs, point.elevationM, end);
      if (read === null) return null;
      runs.push(read);
    }
    return runs;
  });
}

function evaluateModel(model: ModelInput, timeline: Timeline, timeZone: string): Evaluated {
  const { evidence } = model;
  const runs = model.anchors[0]?.runs.length ?? 0;
  const base: ModelResult = {
    evidenceId: evidence.id,
    modelId: evidence.model?.id ?? evidence.provider.id,
    modelName: modelName(evidence),
    product: evidence.product,
    outcome: 'not_checked',
    runs,
    okRuns: null,
    sharePercent: null,
    meetsShare: null,
    failures: NO_FAILURES(),
    firstGap: null,
    reason: null,
  };

  if (evidence.status !== 'ok') {
    base.reason = evidence.detail ?? (evidence.status === 'stale' ? 'Vorhersage veraltet.' : 'Nicht abgefragt.');
    return { result: base, reads: null };
  }

  const perPoint = readAll(model, timeline);
  const reads: ModelReads = { evidenceId: evidence.id, modelName: base.modelName, perPoint };
  if (model.experimental === true) {
    return {
      result: { ...base, outcome: 'experimental', reason: 'Experimentelle Langfristprognose, nicht Teil der Startregel.' },
      reads: null,
    };
  }

  const gapIndex = perPoint.findIndex((entry) => entry === null);
  if (gapIndex >= 0) {
    const gap = timeline.points[gapIndex] as TimedPoint;
    const reached = gapIndex > 0;
    return {
      result: {
        ...base,
        outcome: 'not_reaching',
        firstGap: { stageId: gap.stageId, distanceM: gap.distanceM, at: toInstant(gap.atMs) },
        reason: reached
          ? `Reicht nicht bis zum Ende der Tour (keine vollständigen Werte ab ${localClock(gap.atMs, timeZone)} Uhr am ${localDate(gap.atMs, timeZone)}).`
          : 'Keine vollständigen Werte für diese Tour (Vorhersagehorizont, Region oder fehlende Grösse).',
      },
      reads,
    };
  }

  if (evidence.product !== 'ensemble') {
    return { result: { ...base, outcome: 'deterministic', runs: 1 }, reads };
  }

  // Each run must stay within all limits at every point.
  const failures = NO_FAILURES();
  let okRuns = 0;
  let indeterminate = false;
  for (let r = 0; r < runs; r += 1) {
    let failed: Limit | null = null;
    for (const runsAtPoint of perPoint) {
      const breach = firstBreach((runsAtPoint as RunPoint[])[r] as RunPoint);
      if (breach === undefined) {
        indeterminate = true;
        break;
      }
      if (breach !== null) {
        failed = breach;
        break;
      }
    }
    if (indeterminate) break;
    if (failed === null) okRuns += 1;
    else failures[failed] += 1;
  }

  if (indeterminate) {
    return {
      result: {
        ...base,
        outcome: 'not_reaching',
        reason: 'Vereisung nicht beurteilbar: Werte der 12 Stunden vor dem Durchgang fehlen.',
      },
      reads,
    };
  }

  const passes = meetsShare(okRuns, runs, LIMITS.sharePercent);
  return {
    result: {
      ...base,
      outcome: 'counted',
      okRuns,
      sharePercent: Math.floor((okRuns * 100) / runs),
      meetsShare: passes,
      failures,
      reason: passes ? null : `${okRuns} von ${runs} Läufen innerhalb der Grenzen, nötig sind ${LIMITS.sharePercent} %.`,
    },
    reads,
  };
}

function passageOf(timeline: Timeline, hazard: { stageId: string; fromM: number; toM: number; window: Hazard['window'] }) {
  const enter = timeAt(timeline, hazard.stageId, hazard.fromM);
  const exit = timeAt(timeline, hazard.stageId, hazard.toM);
  const opens = hazard.window?.from == null ? Number.NEGATIVE_INFINITY : Date.parse(hazard.window.from);
  const closes = hazard.window?.until == null ? Number.POSITIVE_INFINITY : Date.parse(hazard.window.until);
  return { enterAt: toInstant(enter), exitAt: toInstant(exit), active: enter < closes && exit > opens };
}

function noWeatherEvidence(tour: Tour, checkedAtMs: number): MissingEvidence {
  return {
    id: 'ev-forecast-weather-none',
    kind: 'weather',
    provider: { id: 'wander', name: 'Wander' },
    model: null,
    product: 'ensemble',
    synthetic: tour.synthetic,
    checkedAt: toInstant(checkedAtMs),
    coverage: { extent: 'none', intervals: [] },
    status: 'not_checked',
    issuedAt: null,
    valid: null,
    detail: 'Es wurde kein Wettermodell abgefragt.',
  };
}

/** Groups neighbouring points with the same set of unjudged categories into contract `Unassessed` entries. */
function unassessedStretches(
  timeline: Timeline,
  perPoint: HazardCategory[][],
  evidenceId: string,
  reason: string,
): Unassessed[] {
  const out: Unassessed[] = [];
  let i = 0;
  while (i < timeline.points.length) {
    const categories = perPoint[i] ?? [];
    const start = timeline.points[i] as TimedPoint;
    let j = i;
    const k = categories.join(',');
    while (
      j + 1 < timeline.points.length &&
      timeline.points[j + 1]?.stageId === start.stageId &&
      (perPoint[j + 1] ?? []).join(',') === k
    ) {
      j += 1;
    }
    if (categories.length > 0) {
      out.push({
        categories,
        stageId: start.stageId,
        fromM: pointStretch(timeline, start).fromM,
        toM: pointStretch(timeline, timeline.points[j] as TimedPoint).toM,
        evidenceId,
        reason,
      });
    }
    i = j + 1;
  }
  return out;
}

/** Several stretches or models can give the same reason; say it once and keep all evidence. */
function dedupeReasons(reasons: Reason[]): Reason[] {
  const byText = new Map<string, Reason>();
  for (const reason of reasons) {
    const known = byText.get(reason.text);
    if (known === undefined) byText.set(reason.text, { ...reason, evidenceIds: [...reason.evidenceIds] });
    else for (const id of reason.evidenceIds) if (!known.evidenceIds.includes(id)) known.evidenceIds.push(id);
  }
  return [...byText.values()];
}

function compareShare(a: { okRuns: number; runs: number }, b: { okRuns: number; runs: number }): number {
  return a.okRuns * b.runs - b.okRuns * a.runs;
}

/** " an Tag N" when a multi-day tour's tightest day is not obvious. */
function dayLabel(daylight: DaylightCheck): string {
  if (daylight.days.length < 2) return '';
  const index = daylight.days.findIndex((day) => day.sunsetMs === daylight.sunsetMs && day.reserveMin === daylight.reserveMin);
  return index >= 0 ? ` an Tag ${index + 1}` : '';
}

/** Judges one start of the tour against every model, the bulletin, daylight and timed hazards. */
export function assessStart(input: AssessInput, options: AssessOptions = {}): StartVerdict {
  const { tour } = input;
  const timeline = buildTimeline(tour, options);
  const nowMs = toMs(options.now ?? tour.generatedAt);
  const tz = tour.timeZone;

  const evaluated = input.models.map((model) => evaluateModel(model, timeline, tz));
  const results = evaluated.map((entry) => entry.result);
  const counted = results.filter((result) => result.outcome === 'counted');

  const daylight = checkDaylight(tour, timeline);
  const dayEvidence = daylightEvidence(tour, nowMs);
  const avalanche = assessBulletins(timeline, input.bulletins ?? []);

  const findings: Hazard[] = [];
  for (const entry of evaluated) if (entry.reads !== null) findings.push(...weatherFindings(timeline, entry.reads));
  findings.push(...darknessFindings(timeline, daylight));
  // Tour hazards stay if permanent or if their window overlaps the walk; a window
  // from another day (e.g. the planner's snapshot) would only mislead.
  const tourHazards = tour.hazards.filter(
    (hazard) =>
      hazard.window === null ||
      ((hazard.window.from === null || Date.parse(hazard.window.from) < timeline.arrivalMs) &&
        (hazard.window.until === null || Date.parse(hazard.window.until) > timeline.departureMs)),
  );
  const readings = input.localWeather ?? [];
  const localEvidence = localWeatherEvidence(readings, tour, toInstant(nowMs));
  const hazards = [...winterTerrain(tourHazards, findings, readings, localEvidence, tour, timeline), ...findings];
  const passages: HazardPassage[] = hazards.map((hazard) => ({ hazardId: hazard.id, ...passageOf(timeline, hazard) }));

  const reasons: Reason[] = [];
  if (counted.length === 0) {
    reasons.push({
      code: 'no_reaching_ensemble',
      text: 'Kein Ensemble deckt die ganze Tour zu dieser Zeit ab.',
      evidenceIds: results.map((result) => result.evidenceId),
    });
  }
  for (const result of counted) {
    if (result.meetsShare === false) {
      reasons.push({
        code: 'share_below',
        text: `${result.modelName}: ${result.reason ?? ''}`.trim(),
        evidenceIds: [result.evidenceId],
      });
    }
  }
  if (daylight.startsBeforeSunrise) {
    reasons.push({
      code: 'before_sunrise',
      text: `Start vor Sonnenaufgang (${localClock(daylight.sunriseMs, tz)} Uhr).`,
      evidenceIds: [daylight.evidenceId],
    });
  }
  if (daylight.reserveMin < LIMITS.daylightReserveMin) {
    reasons.push({
      code: 'daylight_reserve',
      text:
        daylight.reserveMin < 0
          ? `Ankunft nach Sonnenuntergang (${localClock(daylight.sunsetMs, tz)} Uhr)${dayLabel(daylight)}.`
          : `Nur ${daylight.reserveMin} Minuten Tageslicht nach der Ankunft${dayLabel(daylight)}, nötig sind ${LIMITS.daylightReserveMin}.`,
      evidenceIds: [daylight.evidenceId],
    });
  }
  hazards.forEach((hazard, index) => {
    // P6: only timed findings can withhold; darkness is covered by the daylight reasons.
    if (hazard.severity !== 'hazard' || hazard.window === null || hazard.category === 'darkness') return;
    if (!passages[index]?.active) return;
    reasons.push({
      code: 'timed_hazard',
      text: `${hazard.title} auf ${tour.stages.find((stage) => stage.id === hazard.stageId)?.name ?? hazard.stageId}.`,
      evidenceIds: hazard.evidenceIds,
    });
  });
  avalanche.findings.forEach((finding: AvalancheFinding) => {
    if (!passageOf(timeline, finding).active) return;
    reasons.push({ code: 'avalanche', text: `${finding.title}, ${finding.regionName}.`, evidenceIds: finding.evidenceIds });
  });
  const uniqueReasons = dedupeReasons(reasons);

  const weakestResult = [...counted].sort((a, b) =>
    compareShare({ okRuns: a.okRuns ?? 0, runs: a.runs }, { okRuns: b.okRuns ?? 0, runs: b.runs }),
  )[0];
  const weakest =
    weakestResult === undefined || weakestResult.okRuns === null
      ? null
      : {
          evidenceId: weakestResult.evidenceId,
          modelName: weakestResult.modelName,
          okRuns: weakestResult.okRuns,
          runs: weakestResult.runs,
          sharePercent: weakestResult.sharePercent ?? 0,
        };

  // Unassessed: categories no model judged at a point, plus categories nothing here can judge.
  const judging = evaluated.filter((entry) => entry.reads !== null && entry.result.outcome !== 'experimental');
  const weatherEvidenceId = input.models[0]?.evidence.id ?? noWeatherEvidence(tour, nowMs).id;
  const horizonGaps = timeline.points.map((_point, index): HazardCategory[] => {
    const judged = judging.some((entry) => entry.reads?.perPoint[index] != null);
    if (!judged) return [...WEATHER_CATEGORIES, 'recent_snow'];
    const snowJudged = judging.some((entry) =>
      entry.reads?.perPoint[index]?.every((run) => run.snowfall24hCm !== null),
    );
    return snowJudged ? [] : ['recent_snow'];
  });
  const missingModel = results.find((result) => result.outcome !== 'counted' && result.outcome !== 'deterministic');
  const unassessed: Unassessed[] = [
    ...tour.unassessed.filter((entry) => tour.evidence.find((e) => e.id === entry.evidenceId)?.kind !== 'weather'),
    ...unassessedStretches(
      timeline,
      horizonGaps,
      missingModel?.evidenceId ?? weatherEvidenceId,
      'Kein Wettermodell liefert vollständige Werte für diese Zeit und Stelle.',
    ),
    ...tour.stages.map((stage) => ({
      categories: [...NEVER_ASSESSED],
      stageId: stage.id,
      fromM: 0,
      toM: stage.distanceM,
      evidenceId: weatherEvidenceId,
      reason: 'Kein Modell liefert Sichtweite oder Schneedecke. Nebel und Regen auf Schnee sind nicht geprüft.',
    })),
  ];

  const notChecked: NotChecked[] = results
    .filter((result) => result.outcome === 'not_checked' || result.outcome === 'not_reaching')
    .map((result) => ({ evidenceId: result.evidenceId, label: result.modelName, reason: result.reason ?? '' }));
  if (avalanche.notChecked.length > 0) {
    notChecked.push({
      evidenceId: input.bulletins?.[0]?.evidence.id ?? null,
      label: 'Lawinenbulletin',
      reason:
        (input.bulletins?.length ?? 0) === 0
          ? 'Kein Lawinenbulletin abgefragt.'
          : 'Für Teile der Tour gilt zur Durchgangszeit kein Lawinenbulletin.',
    });
  }
  notChecked.push({ evidenceId: null, label: 'Nebel, Regen auf Schnee', reason: 'Keine Quelle verfügbar.' });

  const evidence: Evidence[] = [
    ...tour.evidence,
    ...input.models.map((model) => model.evidence),
    ...(input.models.length === 0 ? [noWeatherEvidence(tour, nowMs)] : []),
    dayEvidence,
    ...localEvidence,
    ...(input.bulletins ?? []).map((bulletin) => bulletin.evidence),
  ];

  const weatherSnapshots: WeatherSnapshot[] = readings.map((reading, index) => ({
    stageId: reading.stageId, distanceM: reading.distanceM, at: reading.from,
    evidenceId: localEvidence[index]!.id, temperatureC: reading.temperatureC,
    windKmh: reading.windKmh, windType: 'mean', precipitationMmPerH: null,
  }));
  const primary = evaluated.find(({ result }) => result.outcome === 'counted')?.reads;
  const median = (runs: RunPoint[], get: (run: RunPoint) => number) => {
    const sorted = runs.map(get).sort((a, b) => a - b);
    return (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.floor(sorted.length / 2)]!) / 2;
  };
  if (primary) for (const stage of timeline.stages) {
    const index = Math.floor((stage.from + stage.to - 1) / 2);
    const point = timeline.points[index];
    const runs = primary.perPoint[index];
    if (!point || !runs?.length) continue;
    weatherSnapshots.push({
      stageId: stage.stageId, distanceM: point.distanceM, at: toInstant(point.atMs), evidenceId: primary.evidenceId,
      temperatureC: median(runs, (run) => run.temperatureC), windKmh: median(runs, (run) => run.gustKmh),
      windType: 'gust', precipitationMmPerH: median(runs, (run) => run.precipitationMm),
    });
  }
  // A deterministic model keeps its own sample, labelled with its evidence, next to the ensemble one.
  for (const { result, reads } of evaluated) {
    if (result.outcome !== 'deterministic' || !reads) continue;
    for (const stage of timeline.stages) {
      const index = Math.floor((stage.from + stage.to - 1) / 2);
      const point = timeline.points[index];
      const run = reads.perPoint[index]?.[0];
      if (!point || !run) continue;
      weatherSnapshots.push({
        stageId: stage.stageId, distanceM: point.distanceM, at: toInstant(point.atMs), evidenceId: reads.evidenceId,
        temperatureC: run.temperatureC, windKmh: Math.max(0, run.gustKmh), windType: 'gust', precipitationMmPerH: Math.max(0, run.precipitationMm),
      });
    }
  }

  const suggested = uniqueReasons.length === 0;
  const startLocal = `${localDate(timeline.departureMs, tz)} ${localClock(timeline.departureMs, tz)}`;
  const notCheckedText = notChecked.map((entry) => entry.label).join(', ');
  const summary = suggested
    ? `Startvorschlag ${startLocal} Uhr. Schwächstes Ensemble: ${weakest?.modelName ?? '–'} mit ${weakest?.okRuns ?? 0} von ${weakest?.runs ?? 0} Läufen innerhalb der Grenzen. Das ist ein Anteil von Modellläufen, keine Wahrscheinlichkeit. Nicht geprüft: ${notCheckedText}.`
    : `Kein Startvorschlag für ${startLocal} Uhr: ${uniqueReasons.map((reason) => reason.text).join(' ')}`;

  return {
    suggested,
    summary,
    departureAt: toInstant(timeline.departureMs),
    arrivalAt: toInstant(timeline.arrivalMs),
    pace: timeline.pace,
    reasons: uniqueReasons,
    models: results,
    weakest,
    daylight,
    hazards,
    passages,
    unassessed,
    avalanche,
    notChecked,
    evidence,
    weatherSnapshots,
    timeline: timeline.points.map((point) => ({
      stageId: point.stageId,
      distanceM: point.distanceM,
      at: toInstant(point.atMs),
    })),
  };
}

