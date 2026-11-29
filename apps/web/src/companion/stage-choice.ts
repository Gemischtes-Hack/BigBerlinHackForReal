import { localTime, type Tour } from '@wander/contracts';

/**
 * Which stage of a trek walked by day the field view opens, 0-based.
 * The stage in the address wins (`?stage=2`). The bundled Kesch demo then
 * takes its build default (VITE_COMPANION_DEFAULT_STAGE); any other tour the
 * stage saved with it in the account. Without either: null, and
 * `defaultStage` picks today's stage once the tour is read.
 */
export function chosenStage({ asked, demoDefault, saved, demo }: {
  asked: string | null;
  demoDefault: string | undefined;
  saved: number | null | undefined;
  demo: boolean;
}): number | null {
  const pick = (value: unknown) => {
    const number = Number(value);
    return Number.isInteger(number) && number >= 1 ? number - 1 : null;
  };
  if (asked !== null && pick(asked) !== null) return pick(asked);
  if (demo) return pick(demoDefault ?? 1) ?? 0;
  return saved == null ? null : pick(saved);
}

/** The stage whose planned departure falls on today's date in the tour's time zone, else the first. */
export function defaultStage(tour: Pick<Tour, 'stages' | 'timeZone'>, now: string = new Date().toISOString()): number {
  const today = localTime(now, tour.timeZone).date;
  const index = tour.stages.findIndex((stage) => localTime(stage.departureAt, tour.timeZone).date === today);
  return index >= 0 ? index : 0;
}
