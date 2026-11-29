import { localTime, type Position, type Tour } from '@wander/contracts';

export const SHARED_PLAN_SCHEMA = 'wander.shared-plan/1';

/** Minutes after the latest expected arrival until the contact should act. */
export const ALARM_CHOICES = [60, 120, 180] as const;
export type AlarmAfterMin = (typeof ALARM_CHOICES)[number];
export const DEFAULT_ALARM_AFTER_MIN: AlarmAfterMin = 120;

export interface EmergencyNumber {
  number: string;
  label: string;
}

export interface SharedStage {
  name: string;
  from: string;
  to: string;
  distanceM: number;
  ascentM: number;
  descentM: number;
  departureAt: string;
  arrivalAt: string;
}

/**
 * What a contact sees: the route and its times, nothing about the account.
 * Frozen when shared, because account tours are rebuilt on every open.
 */
export interface SharedPlan {
  schema: typeof SHARED_PLAN_SCHEMA;
  title: string;
  synthetic: boolean;
  timeZone: string;
  start: { name: string; position: Position; elevationM: number };
  end: { name: string; position: Position; elevationM: number };
  stages: SharedStage[];
  distanceM: number;
  ascentM: number;
  plannedStartAt: string;
  latestArrivalAt: string;
  alarmAfterMin: AlarmAfterMin;
  /** Check in before this instant, otherwise the contact calls the numbers below. */
  alarmAt: string;
  emergency: EmergencyNumber[];
  /** At most 200 points, for a sketch of the route. */
  line: Position[];
}

/** 112 everywhere in Europe, plus the mountain rescue numbers of the countries the companion knows. */
export function emergencyNumbers(timeZone: string): EmergencyNumber[] {
  const numbers: EmergencyNumber[] = [{ number: '112', label: 'Emergency' }];
  if (timeZone === 'Europe/Zurich') numbers.push({ number: '1414', label: 'Rega' });
  if (timeZone === 'Europe/Vienna') numbers.push({ number: '140', label: 'Mountain rescue' });
  return numbers;
}

function thin(points: Position[], max: number): Position[] {
  if (points.length <= max) return points;
  const step = (points.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, index) => points[Math.round(index * step)]!);
}

const round = (position: Position): Position => [Math.round(position[0] * 1e5) / 1e5, Math.round(position[1] * 1e5) / 1e5];

export function sharedPlan(tour: Tour, options: { alarmAfterMin?: number } = {}): SharedPlan {
  const alarmAfterMin = (ALARM_CHOICES as readonly number[]).includes(options.alarmAfterMin ?? NaN)
    ? (options.alarmAfterMin as AlarmAfterMin)
    : DEFAULT_ALARM_AFTER_MIN;
  const first = tour.stages[0]!;
  const last = tour.stages[tour.stages.length - 1]!;
  const latestArrivalAt = tour.stages.map((stage) => stage.arrivalAt).sort().at(-1)!;
  return {
    schema: SHARED_PLAN_SCHEMA,
    title: tour.title,
    synthetic: tour.synthetic,
    timeZone: tour.timeZone,
    start: { name: first.from.name, position: round(first.from.position), elevationM: Math.round(first.from.elevationM) },
    end: { name: last.to.name, position: round(last.to.position), elevationM: Math.round(last.to.elevationM) },
    stages: tour.stages.map((stage) => ({
      name: stage.name,
      from: stage.from.name,
      to: stage.to.name,
      distanceM: Math.round(stage.distanceM),
      ascentM: Math.round(stage.ascentM),
      descentM: Math.round(stage.descentM),
      departureAt: stage.departureAt,
      arrivalAt: stage.arrivalAt,
    })),
    distanceM: Math.round(tour.stages.reduce((sum, stage) => sum + stage.distanceM, 0)),
    ascentM: Math.round(tour.stages.reduce((sum, stage) => sum + stage.ascentM, 0)),
    plannedStartAt: first.departureAt,
    latestArrivalAt,
    alarmAfterMin,
    alarmAt: new Date(Date.parse(latestArrivalAt) + alarmAfterMin * 60_000).toISOString().replace('.000Z', 'Z'),
    emergency: emergencyNumbers(tour.timeZone),
    line: thin(tour.stages.flatMap((stage) => stage.geometry.coordinates.map((point) => round([point[0]!, point[1]!]))), 200),
  };
}

/** Link lifetime: a day past the deadline, at least an hour and at most two weeks from now. */
export function shareExpiry(plan: SharedPlan, nowMs: number): string {
  const wanted = Date.parse(plan.alarmAt) + 24 * 60 * 60_000;
  const bounded = Math.min(Math.max(wanted, nowMs + 60 * 60_000), nowMs + 14 * 24 * 60 * 60_000);
  return new Date(bounded).toISOString();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Sat 5 Dec 08:00" in the tour's zone. */
export function dayAndTime(instant: string, timeZone: string): string {
  const weekday = new Intl.DateTimeFormat('en-GB', { timeZone, weekday: 'short' }).format(new Date(instant));
  const { date, time } = localTime(instant, timeZone);
  const [, month, day] = date.split('-');
  return `${weekday} ${Number(day)} ${MONTHS[Number(month) - 1]} ${time}`;
}

export const clockAt = (instant: string, timeZone: string): string => localTime(instant, timeZone).time;

export const sameLocalDay = (a: string, b: string, timeZone: string): boolean => localTime(a, timeZone).date === localTime(b, timeZone).date;

/** Time, with the day when it differs from `reference`. */
export function timeNear(instant: string, reference: string, timeZone: string): string {
  return sameLocalDay(instant, reference, timeZone) ? clockAt(instant, timeZone) : dayAndTime(instant, timeZone);
}

export function formatKm(metres: number): string {
  const value = Math.round(metres / 100) / 10;
  return `${Number.isInteger(value) ? value : value.toFixed(1)} km`;
}
