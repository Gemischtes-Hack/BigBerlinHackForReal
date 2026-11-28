import { assessStart } from './assess.ts';
import type { AssessInput, Reason, StartVerdict } from './assess.ts';
import { MS_PER_MINUTE, addDays, localDate, toInstant, toMs, zonedToUtc } from './time.ts';
import type { Pace } from './timeline.ts';
import type { Instant } from '@wander/contracts';

export const WINDOW_DEFAULTS = {
  days: 15,
  firstStart: { hour: 4, minute: 0 },
  lastStart: { hour: 16, minute: 0 },
  stepMin: 15,
} as const;

export interface WindowOptions {
  now: Instant | number;
  pace?: Pace;
  days?: number;
  stepMin?: number;
}

export interface Candidate {
  date: string;
  /** Local wall-clock start, HH:MM. */
  local: string;
  startAt: Instant;
  verdict: StartVerdict;
}

export interface StartWindow {
  rank: number;
  date: string;
  /** Local wall-clock range of suggested starts, HH:MM, both inclusive. */
  fromLocal: string;
  untilLocal: string;
  firstStartAt: Instant;
  lastStartAt: Instant;
  starts: number;
  /** Lowest weakest-ensemble share over the window's starts. */
  weakest: { evidenceId: string; modelName: string; okRuns: number; runs: number; sharePercent: number };
  /** Smallest daylight reserve over the window's starts, minutes. */
  daylightReserveMin: number;
}

export interface DaySummary {
  date: string;
  windows: number;
  /** Set when the day has no window: the start that came closest and why it was withheld. */
  closest: { local: string; startAt: Instant; weakestSharePercent: number | null; reasons: Reason[] } | null;
  /** German. */
  reason: string | null;
}

export interface WindowsResult {
  windows: StartWindow[];
  days: DaySummary[];
  candidates: Candidate[];
}

const share = (verdict: StartVerdict): number =>
  verdict.weakest === null ? -1 : verdict.weakest.okRuns / verdict.weakest.runs;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Candidate starts over the next days in the tour's zone, grouped into ranked windows. */
export function findWindows(input: AssessInput, options: WindowOptions): WindowsResult {
  const tz = input.tour.timeZone;
  const nowMs = toMs(options.now);
  const days = options.days ?? WINDOW_DEFAULTS.days;
  const step = options.stepMin ?? WINDOW_DEFAULTS.stepMin;
  const today = localDate(nowMs, tz);
  const first = WINDOW_DEFAULTS.firstStart.hour * 60 + WINDOW_DEFAULTS.firstStart.minute;
  const last = WINDOW_DEFAULTS.lastStart.hour * 60 + WINDOW_DEFAULTS.lastStart.minute;

  const candidates: Candidate[] = [];
  const windows: Omit<StartWindow, 'rank'>[] = [];
  const summaries: DaySummary[] = [];

  for (let d = 0; d < days; d += 1) {
    const date = addDays(today, d);
    const dayCandidates: Candidate[] = [];
    for (let minutes = first; minutes <= last; minutes += step) {
      const hour = Math.floor(minutes / 60);
      const minute = minutes % 60;
      const startMs = zonedToUtc(date, hour, minute, tz);
      if (startMs < nowMs) continue;
      const verdict = assessStart(input, { departureAt: startMs, pace: options.pace ?? 'normal', now: nowMs });
      dayCandidates.push({ date, local: `${pad(hour)}:${pad(minute)}`, startAt: toInstant(startMs), verdict });
    }
    candidates.push(...dayCandidates);

    let run: Candidate[] = [];
    let dayWindows = 0;
    const flush = (): void => {
      const firstOk = run[0];
      const lastOk = run[run.length - 1];
      if (firstOk === undefined || lastOk === undefined) return;
      let weakest = firstOk.verdict.weakest;
      let reserve = Number.POSITIVE_INFINITY;
      for (const candidate of run) {
        const w = candidate.verdict.weakest;
        if (w !== null && (weakest === null || w.okRuns * weakest.runs < weakest.okRuns * w.runs)) weakest = w;
        reserve = Math.min(reserve, candidate.verdict.daylight.reserveMin);
      }
      if (weakest !== null) {
        windows.push({
          date,
          fromLocal: firstOk.local,
          untilLocal: lastOk.local,
          firstStartAt: firstOk.startAt,
          lastStartAt: lastOk.startAt,
          starts: run.length,
          weakest,
          daylightReserveMin: reserve,
        });
        dayWindows += 1;
      }
      run = [];
    };
    let previousMs: number | null = null;
    for (const candidate of dayCandidates) {
      const startMs = Date.parse(candidate.startAt);
      const consecutive = previousMs !== null && startMs - previousMs === step * MS_PER_MINUTE;
      if (!candidate.verdict.suggested || !consecutive) flush();
      if (candidate.verdict.suggested) run.push(candidate);
      previousMs = startMs;
    }
    flush();

    if (dayWindows > 0) {
      summaries.push({ date, windows: dayWindows, closest: null, reason: null });
      continue;
    }
    if (dayCandidates.length === 0) {
      summaries.push({ date, windows: 0, closest: null, reason: 'Alle Startzeiten dieses Tages liegen in der Vergangenheit.' });
      continue;
    }
    // Closest start: fewest reasons, then highest weakest-ensemble share, earliest on a tie.
    let closest = dayCandidates[0] as Candidate;
    for (const candidate of dayCandidates) {
      const fewer = candidate.verdict.reasons.length - closest.verdict.reasons.length;
      if (fewer < 0 || (fewer === 0 && share(candidate.verdict) > share(closest.verdict))) closest = candidate;
    }
    summaries.push({
      date,
      windows: 0,
      closest: {
        local: closest.local,
        startAt: closest.startAt,
        weakestSharePercent: closest.verdict.weakest?.sharePercent ?? null,
        reasons: closest.verdict.reasons,
      },
      reason: closest.verdict.reasons.map((reason) => reason.text).join(' '),
    });
  }

  const ranked = windows
    .sort(
      (a, b) =>
        b.weakest.okRuns * a.weakest.runs - a.weakest.okRuns * b.weakest.runs ||
        b.daylightReserveMin - a.daylightReserveMin ||
        a.date.localeCompare(b.date) ||
        a.firstStartAt.localeCompare(b.firstStartAt),
    )
    .map((window, index) => ({ rank: index + 1, ...window }));

  return { windows: ranked, days: summaries, candidates };
}
