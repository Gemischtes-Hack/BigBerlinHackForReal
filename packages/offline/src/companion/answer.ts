import { evidenceStatusAt, haversineM } from '@wander/contracts';
import type { EvidenceKind, EvidenceStatus, Instant, Position, Tour } from '@wander/contracts';
import type { Command, CommandName, CommandOf } from './command.ts';
import { NO_EXTRAS, type TourExtras } from './extras.ts';
import { emergencyInfo, type EmergencyInfo, type Situation } from './emergency.ts';
import type { Lang } from './lang.ts';
import { MESSAGES, type Messages, type PlaceKind } from './messages.ts';
import { sunTimes } from './sun.ts';
import { minutesOfDay, trailOf, type Trail, type TrailPlace, type TrailPoint } from './trail.ts';

// Answers from the stored tour. No network, no model. Never judges a danger.

export interface AnswerSource {
  evidenceId: string;
  /** Provider and model, as stored. */
  label: string;
  /** Status at the time of the answer, so an expired forecast reads as stale. */
  status: EvidenceStatus;
  statusLabel: string;
  synthetic: boolean;
  /** When the source was queried. */
  checkedAt: Instant;
  /** When the source issued its data, such as a forecast run; null for missing sources. */
  issuedAt: Instant | null;
  validUntil: Instant | null;
}

/** What the answer is about, laid out for a map next to it. Never a judgement of danger. */
export interface AnswerFocus {
  /** Where the answer counts from; `measured` is false for the planned spot. */
  here: { km: number; position: Position; measured: boolean };
  /** Route parts the answer talks about: what is left, the way back. */
  stretches: { kind: 'ahead' | 'back'; coordinates: Position[] }[];
  /** Saved hazard stretches on that part, as stored. */
  hazards: { severity: 'caution' | 'hazard'; title: string; coordinates: Position[] }[];
  /** Ways down off the route; measured on the map, not walked. */
  exits: { label: string; coordinates: Position[] }[];
  pins: { label: string; position: Position; kind: PlaceKind | 'pass' | 'target' }[];
  /** Elevation along the route in km/m, for a small profile. */
  profile: { km: number; elevationM: number }[] | null;
  /** Minutes after midnight of the walking day. */
  daylight: { nowMin: number; sunriseMin: number | null; sunsetMin: number | null; arriveMin: number | null } | null;
}

export interface Answer {
  command: CommandName;
  lang: Lang;
  title: string;
  lines: string[];
  /** What is missing, estimated or unchecked. Always shown. */
  gaps: string[];
  /** The stored sources the answer rests on. */
  sources: AnswerSource[];
  /** When the tour was stored on the device; null without a tour. */
  savedAt: Instant | null;
  emergency?: EmergencyInfo;
  focus?: AnswerFocus;
}

const RESERVE_MIN = 60;
const OFF_ROUTE_M = 150;
const NOT_ON_TOUR_M = 1000;
const NEAR_PLACE_M = 3000;

interface Here {
  i: number;
  p: TrailPoint;
  nowMin: number;
  measured: boolean;
  /** Local date the hiker is walking on, for sun times. */
  date: string;
  /** Day of the tour the clock is projected onto. */
  dayIndex: number;
  gaps: string[];
}

interface Context {
  t: Trail;
  s: Situation;
  m: Messages;
  h: Here;
  cited: Set<string>;
}

const uniq = (items: string[]): string[] => [...new Set(items)];
const lastPoint = (t: Trail): TrailPoint => t.points[t.points.length - 1] as TrailPoint;
const firstPoint = (t: Trail): TrailPoint => t.points[0] as TrailPoint;
const pointAt = (t: Trail, index: number): TrailPoint => t.points[index] as TrailPoint;
const DAY_MS = 86_400_000;

function compass(from: Position, to: Position, m: Messages): string {
  const rad = Math.PI / 180;
  const [lon1, lat1] = from;
  const [lon2, lat2] = to;
  const y = Math.sin((lon2 - lon1) * rad) * Math.cos(lat2 * rad);
  const x =
    Math.cos(lat1 * rad) * Math.sin(lat2 * rad) -
    Math.sin(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lon2 - lon1) * rad);
  const degrees = (Math.atan2(y, x) / rad + 360) % 360;
  return m.compass[Math.round(degrees / 45) % 8] ?? '';
}

function stamp(instant: Instant, timeZone: string, m: Messages): string {
  return new Date(instant).toLocaleString(m.stampLocale, {
    timeZone,
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function nearestByKm(t: Trail, km: number): number {
  let best = 0;
  t.points.forEach((point, index) => {
    if (Math.abs(point.km - km) < Math.abs(pointAt(t, best).km - km)) best = index;
  });
  return best;
}

function locate(t: Trail, s: Situation, m: Messages): Here {
  const zone = t.tour.timeZone;
  const local = minutesOfDay(s.now, zone);
  const gaps: string[] = [];
  const dayDiff = Math.round((Date.parse(local.date) - Date.parse(t.date)) / DAY_MS);
  const lastDay = Math.floor(lastPoint(t).min / 1440);
  const onTourDay = dayDiff >= 0 && dayDiff <= lastDay;
  if (!onTourDay) gaps.push(m.otherDay(t.date, local.date));
  const dayIndex = onTourDay ? dayDiff : 0;
  const nowMin = dayIndex * 1440 + local.min;
  const base = { nowMin, date: local.date, dayIndex };

  // On another day the walk has not started by the plan: count from the start.
  let planned = 0;
  while (onTourDay && planned < t.points.length - 1 && pointAt(t, planned + 1).min <= nowMin) planned += 1;

  if (s.manualKm != null) {
    const i = nearestByKm(t, s.manualKm);
    gaps.push(m.manualKm(pointAt(t, i).km));
    return { ...base, i, p: pointAt(t, i), measured: true, gaps };
  }
  if (s.location === null) {
    gaps.push(m.plannedSpot);
    return { ...base, i: planned, p: pointAt(t, planned), measured: false, gaps };
  }
  const here = s.location.position;
  let best = 0;
  let score = Number.POSITIVE_INFINITY;
  t.points.forEach((point, index) => {
    // a loop passes a spot twice; the planned time breaks the tie
    const value = haversineM(here, point.position) + Math.abs(index - planned) * 0.5;
    if (value < score) [score, best] = [value, index];
  });
  const off = haversineM(here, pointAt(t, best).position);
  if (off > NOT_ON_TOUR_M) {
    gaps.unshift(m.notOnTour(m.dist(off / 1000)));
    return { ...base, i: 0, p: firstPoint(t), measured: true, gaps };
  }
  if (off > OFF_ROUTE_M) gaps.push(m.offRoute(m.dist(off / 1000)));
  return { ...base, i: best, p: pointAt(t, best), measured: true, gaps };
}

function cite(c: Context, ...ids: string[]): void {
  for (const id of ids) c.cited.add(id);
}

function citeKind(c: Context, ...kinds: EvidenceKind[]): void {
  for (const entry of c.t.tour.evidence) if (kinds.includes(entry.kind)) c.cited.add(entry.id);
}

function sun(c: Context): { rise: number | null; set: number | null; gaps: string[] } {
  const { t, h, m } = c;
  const zone = t.tour.timeZone;
  const offset = h.dayIndex * 1440;
  const stored = t.tour.daylight.find((day) => day.date === h.date);
  if (stored !== undefined) {
    cite(c, stored.evidenceId);
    const detail = t.tour.evidence.find((entry) => entry.id === stored.evidenceId)?.detail ?? null;
    return {
      rise: offset + minutesOfDay(stored.sunriseAt, zone).min,
      set: offset + minutesOfDay(stored.sunsetAt, zone).min,
      gaps: [m.sunStored(stored.date, detail)],
    };
  }
  const [lon, lat] = firstPoint(t).position;
  const computed = sunTimes(lat, lon, h.date, zone);
  if (computed === null) return { rise: null, set: null, gaps: [m.sunUnknown] };
  return { rise: offset + computed.sunriseMin, set: offset + computed.sunsetMin, gaps: [m.sunOnDevice(h.date)] };
}

const remainingMin = (t: Trail, h: Here): number => Math.max(0, lastPoint(t).min - h.p.min);
const elapsedMin = (t: Trail, h: Here): number => Math.max(0, h.p.min - firstPoint(t).min);

/** Arrival at the end from here and now at the planned pace; before the start, as planned. */
function arrivalAtEnd(t: Trail, h: Here): number {
  if (!h.measured && h.nowMin < firstPoint(t).min) return lastPoint(t).min;
  return h.nowMin + remainingMin(t, h);
}

function versusSunset(c: Context, arrive: number): { line: string | null; gaps: string[] } {
  const { m } = c;
  const s = sun(c);
  if (s.set === null) return { line: null, gaps: s.gaps };
  const reserve = s.set - arrive;
  const gaps = [...s.gaps, m.horizon];
  if (reserve < 0) return { line: m.afterSunset(m.dur(-reserve), m.clock(s.set)), gaps };
  const thin = reserve < RESERVE_MIN ? m.thinReserve(RESERVE_MIN) : '';
  return { line: `${m.reserve(m.clock(s.set), m.dur(reserve))}${thin}`, gaps };
}

function hazardsBetween(c: Context, fromKm: number, toKm: number): string[] {
  const { t, m } = c;
  const zone = t.tour.timeZone;
  const at = (instant: string): string => m.clock(minutesOfDay(instant, zone).min);
  return t.hazards
    .filter((entry) => entry.toKm >= fromKm && entry.fromKm <= toKm)
    .map((entry) => {
      cite(c, ...entry.hazard.evidenceIds);
      const window = entry.hazard.window;
      const text =
        window === null
          ? null
          : window.from !== null && window.until !== null
            ? m.windowBetween(at(window.from), at(window.until))
            : window.until !== null
              ? m.windowUntil(at(window.until))
              : window.from !== null
                ? m.windowFrom(at(window.from))
                : null;
      return m.hazard(
        entry.fromKm,
        entry.toKm,
        entry.stageName,
        entry.hazard.title,
        entry.hazard.severity === 'hazard',
        text,
      );
    });
}

function unassessedFrom(c: Context, km: number): string[] {
  const { t, m } = c;
  return t.tour.unassessed
    .filter((entry) => {
      const index = t.tour.stages.findIndex((stage) => stage.id === entry.stageId);
      return (t.stageStartKm[index] ?? 0) + entry.toM / 1000 >= km;
    })
    .map((entry) => {
      cite(c, entry.evidenceId);
      const stage = t.tour.stages.find((candidate) => candidate.id === entry.stageId)?.name ?? entry.stageId;
      return m.unassessed(stage, entry.categories.map((category) => m.category(category)).join(', '), entry.reason);
    });
}

function storedGaps(c: Context): string[] {
  const { t, s, m } = c;
  return [m.savedState(stamp(s.savedAt ?? t.tour.generatedAt, t.tour.timeZone, m))];
}

function climb(t: Trail, a: number, b: number): { up: number; down: number } {
  let up = 0;
  let down = 0;
  for (let k = a + 1; k <= b; k += 1) {
    const d = pointAt(t, k).elevationM - pointAt(t, k - 1).elevationM;
    if (d > 0) up += d;
    else down -= d;
  }
  return { up: Math.round(up), down: Math.round(down) };
}

/** The day's departures at a stop, from the timetable stored with the tour; the nearest checked day otherwise. */
const minutesOf = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));

/** Against the last departure: a warning when the planned arrival (minutes of the walking day) is late or tight. */
export function lastDepartureRisk(
  place: TrailPlace,
  date: string,
  arriveMin: number,
): { last: string; late: boolean; tight: boolean } | null {
  const days = place.departures;
  if (!days) return null;
  const dates = Object.keys(days).sort();
  const day = days[date] ?? days[dates.filter((d) => d <= date).pop() ?? dates[dates.length - 1] ?? ''];
  const last = day?.last;
  if (!day || !last || day.count === 0) return null;
  const lastMin = minutesOf(last);
  return { last, late: arriveMin > lastMin, tight: arriveMin <= lastMin && lastMin - arriveMin < 30 };
}

function departuresLine(c: Context, place: TrailPlace | undefined, arriveMin?: number): string | null {
  const days = place?.departures;
  if (!place || !days) return null;
  const dates = Object.keys(days).sort();
  const date = days[c.h.date] ? c.h.date : (dates.filter((d) => d <= c.h.date).pop() ?? dates[dates.length - 1]);
  const day = date === undefined ? undefined : days[date];
  if (!day || date === undefined) return null;
  cite(c, place.evidenceId);
  const asOf = date === c.h.date ? null : `${date.slice(8, 10)}.${date.slice(5, 7)}.`;
  const latest = [...day.directions].filter((d) => d.last !== null).sort((a, b) => (b.last ?? '').localeCompare(a.last ?? ''))[0];
  if (day.count === 0 || !latest?.last) return c.m.noDepartures(place.label, asOf);
  const every = latest.typicalIntervalMin === null ? null : c.m.every(latest.typicalIntervalMin);
  const risk = arriveMin === undefined ? null : lastDepartureRisk(place, c.h.date, arriveMin);
  const warning = risk?.late
    ? c.m.missedLast(c.m.clock(arriveMin!), risk.last)
    : risk?.tight
      ? c.m.tightLast(c.m.clock(arriveMin!), risk.last)
      : '';
  return c.m.departures(place.label, every, latest.last, latest.to, asOf) + warning;
}

/** A stored stop where a way down ends. */
const stopAt = (t: Trail, position: Position): TrailPlace | undefined =>
  t.places.find((place) => place.kind === 'haltestelle' && haversineM(place.position, position) < 100);

interface Way {
  /** Ways down only: where it ends. */
  to?: Position;
  /** The stop a way down ends at, when the tour has its timetable. */
  stop?: TrailPlace;
  /** Ways down only: from the junction to where it ends. */
  geometry?: Position[];
  name: string;
  km: number;
  up: number;
  down: number;
  minutes: number;
  fromKm: number;
  toKm: number;
}

function ways(c: Context): Way[] {
  const { t, h, m } = c;
  const n = t.points.length - 1;
  const forward = climb(t, h.i, n);
  const back = climb(t, 0, h.i);
  return [
    {
      name: m.wayOn(t.endName),
      km: t.totalKm - h.p.km,
      up: forward.up,
      down: forward.down,
      minutes: remainingMin(t, h),
      fromKm: h.p.km,
      toKm: t.totalKm,
    },
    {
      name: m.wayBack(t.startName),
      km: h.p.km,
      up: back.down,
      down: back.up,
      minutes: elapsedMin(t, h),
      fromKm: 0,
      toKm: h.p.km,
    },
    ...t.exits.map((exit) => {
      cite(c, exit.evidenceId);
      const j = nearestByKm(t, exit.km);
      const ahead = j >= h.i;
      const leg = ahead ? climb(t, h.i, j) : climb(t, j, h.i);
      const junction = pointAt(t, j);
      const stop = stopAt(t, exit.toPosition);
      return {
        ...(stop ? { stop } : {}),
        to: exit.toPosition,
        geometry: exit.geometry,
        name: m.wayDown(exit.label, !ahead),
        km: Math.abs(junction.km - h.p.km) + exit.lengthKm,
        up: (ahead ? leg.up : leg.down) + exit.ascentM,
        down: (ahead ? leg.down : leg.up) + exit.descentM,
        minutes: Math.abs(junction.min - h.p.min) + exit.durationMin,
        fromKm: Math.min(junction.km, h.p.km),
        toKm: Math.max(junction.km, h.p.km),
      };
    }),
  ].filter((way) => way.km >= 0.05);
}

/** The three best ways, plus the quickest one to a stop with service when none of them ends at one. */
function chosenWays(c: Context, kind: 'kurz' | 'sanft'): Way[] {
  const sorted = ways(c).sort((a, b) => (kind === 'kurz' ? a.minutes - b.minutes : a.down - b.down));
  // one line per destination: the best way to it
  const list = sorted.filter(
    (way, index) =>
      !way.to || !sorted.slice(0, index).some((other) => other.to && haversineM(other.to, way.to!) < 150),
  );
  const shown = list.slice(0, 3);
  const served = (way: Way) => way.stop?.availability === 'available' && way.stop.departures !== undefined;
  const train = shown.some(served) ? undefined : list.find(served);
  return train ? [...shown, train] : shown;
}

function wayLines(c: Context, kind: 'kurz' | 'sanft'): { lines: string[]; gaps: string[] } {
  const { m, h } = c;
  const lines = chosenWays(c, kind).map((way, k) => {
    const spots = hazardsBetween(c, way.fromKm, way.toKm).length;
    return (
      m.wayLine(
        k + 1,
        way.name,
        m.dist(way.km),
        m.dur(way.minutes),
        way.up,
        way.down,
        m.clock(h.nowMin + way.minutes),
      ) +
      (spots ? m.waySpots(spots) : '') +
      (way.stop ? ` ${departuresLine(c, way.stop, h.nowMin + way.minutes - h.dayIndex * 1440) ?? ''}`.trimEnd() : '')
    );
  });
  citeKind(c, 'route', 'terrain');
  return { lines, gaps: [c.t.exits.length ? m.waysMeasured : m.waysNotSaved, m.backTime] };
}

function delay(c: Context, command: CommandOf<'verspaetung'>): Partial<Answer> {
  const { t, h, m } = c;
  const lines: string[] = [];
  const gaps = [...h.gaps];
  const planned = lastPoint(t).min;
  let arrive: number | null = null;
  if (command.minuten !== null) {
    const late = command.richtung === 'spaeter';
    arrive = planned + (late ? command.minuten : -command.minuten);
    lines.push(m.plannedWas(t.endName, m.clock(planned), m.dur(command.minuten), late, m.clock(arrive)));
  }
  if (h.measured) {
    const real = h.nowMin + remainingMin(t, h);
    lines.push(m.byGps(m.clock(real), real - planned));
    arrive = arrive === null ? real : Math.max(arrive, real);
  }
  if (arrive === null) return { title: m.scheduleTitle, lines: [m.askMinutes], gaps };
  const vs = versusSunset(c, arrive);
  if (vs.line) lines.push(vs.line);
  gaps.push(...vs.gaps);
  const set = sun(c).set;
  if (command.richtung === 'spaeter') {
    if (set !== null && set - arrive < RESERVE_MIN) {
      const w = wayLines(c, 'kurz');
      lines.push(m.waysFromHere, ...w.lines);
      gaps.push(...w.gaps);
    }
    if (t.tour.evidence.some((entry) => entry.kind === 'weather')) gaps.push(m.weatherForPlan);
  }
  citeKind(c, 'route');
  return { title: m.scheduleTitle, lines, gaps };
}

function pause(c: Context, command: CommandOf<'pause'>): Partial<Answer> {
  const { t, h, m } = c;
  const minutes = command.minuten ?? 15;
  const arrive = arrivalAtEnd(t, h) + minutes;
  const vs = versusSunset(c, arrive);
  citeKind(c, 'route');
  return {
    title: m.pauseTitle,
    lines: [
      ...(command.minuten === null ? [m.pauseDefault] : []),
      m.pauseLine(m.dur(minutes), m.clock(arrive), t.endName),
      ...(vs.line ? [vs.line] : []),
    ],
    gaps: [...h.gaps, m.breaksUnknown, ...vs.gaps],
  };
}

function descent(c: Context, command: CommandOf<'abstieg'>): Partial<Answer> {
  const { h, m } = c;
  const w = wayLines(c, command.art);
  return {
    title: command.art === 'kurz' ? m.quickestDown : m.gentlestDown,
    lines: w.lines,
    gaps: [
      ...h.gaps,
      ...(command.grund === 'schmerz' || command.grund === 'muede' ? [m.slower] : []),
      m.cannotWalk,
      ...w.gaps,
      ...storedGaps(c),
    ],
  };
}

function turnBack(c: Context): Partial<Answer> {
  const { t, h, m } = c;
  const back = elapsedMin(t, h);
  const arrive = h.nowMin + back;
  const vs = versusSunset(c, arrive);
  const lines = [m.backLine(t.startName, m.dist(h.p.km), m.dur(back), m.clock(arrive)), ...(vs.line ? [vs.line] : [])];
  const set = sun(c).set;
  if (set !== null) {
    const latest = set - back;
    lines.push(latest > h.nowMin ? m.turnBy(m.clock(latest)) : m.noDaylightBack);
  }
  const spots = hazardsBetween(c, 0, h.p.km);
  if (spots.length) lines.push(m.onWayBack, ...spots);
  citeKind(c, 'route');
  return { title: m.turnTitle, lines, gaps: [...h.gaps, m.backTime, ...vs.gaps, ...storedGaps(c)] };
}

function daylight(c: Context, command: CommandOf<'tageslicht'>): Partial<Answer> {
  const { t, h, m } = c;
  const s = sun(c);
  const gaps = [...h.gaps, ...s.gaps];
  if (command.frage === 'hell') {
    return {
      title: m.sunriseTitle,
      lines: [s.rise === null ? m.sunriseUnknown : m.sunriseLine(m.clock(s.rise))],
      gaps,
    };
  }
  if (s.set === null) return { title: m.daylightTitle, lines: [m.sunUnknown], gaps };
  if (command.frage === 'ankunft') {
    const arrive = arrivalAtEnd(t, h);
    const vs = versusSunset(c, arrive);
    citeKind(c, 'route');
    return {
      title: m.beforeDarkTitle,
      lines: [m.atPace(m.clock(arrive), t.endName), ...(vs.line ? [vs.line] : [])],
      gaps: [...gaps, m.plannedPace, ...vs.gaps],
    };
  }
  const left = s.set - h.nowMin;
  return {
    title: m.daylightTitle,
    lines: [left > 0 ? m.sunsetIn(m.clock(s.set), m.dur(left)) : m.sunsetAgo(m.clock(s.set), m.dur(-left))],
    gaps: [...gaps, m.horizon],
  };
}

function find(c: Context, command: CommandOf<'finde'>): Partial<Answer> {
  const { t, h, m, s } = c;
  const kind: PlaceKind = command.was;
  const [one, many] = m.place[kind];
  if (!t.savedKinds.has(kind)) {
    return { title: one, lines: [m.placesNotSaved(many)], gaps: [...h.gaps, m.absenceIsNotProof] };
  }
  const from = s.location !== null && s.manualKm == null ? s.location.position : h.p.position;
  const hits = t.places
    .filter((place) => place.kind === kind)
    .filter((place) =>
      command.richtung === 'voraus' ? place.km >= h.p.km : command.richtung === 'zurueck' ? place.km <= h.p.km : true,
    )
    .sort((a, b) => Math.abs(a.km - h.p.km) - Math.abs(b.km - h.p.km))
    .slice(0, 3);
  const carried =
    kind === 'wasser'
      ? t.carried
          .filter((entry) => /wasser|water/i.test(entry.label))
          .map((entry) =>
            entry.amount ? `${entry.label} ${m.n(entry.amount.value)} ${entry.amount.unit}` : entry.label,
          )
      : [];
  const extra = carried.length ? [m.carried(carried.join(', '))] : [];
  if (!hits.length) {
    return {
      title: one,
      lines: [m.noneSaved(many, command.richtung), ...extra],
      gaps: [...h.gaps, m.absenceIsNotProof],
    };
  }
  const lines = hits.flatMap((place) => {
    cite(c, place.evidenceId);
    const departures = departuresLine(c, place);
    const ahead = place.km >= h.p.km;
    const minutes = Math.abs(pointAt(t, nearestByKm(t, place.km)).min - h.p.min);
    const crow = haversineM(from, place.position);
    const line = m.placeLine(
      place.label,
      m.dist(Math.abs(place.km - h.p.km)),
      ahead,
      m.dur(minutes),
      crow >= 30 ? m.dist(crow / 1000) : null,
      compass(from, place.position, m),
      m.availability(place.availability),
      place.offRouteM >= 30 ? m.dist(place.offRouteM / 1000) : null,
    );
    const room = place.winterRoom
      ? m.winterRoom(place.winterRoom.status, place.winterRoom.places, place.winterRoom.confirmed)
      : null;
    return [line, ...(departures ? [departures] : []), ...(room ? [room] : [])];
  });
  const placeDetails = hits
    .map((place) => t.tour.evidence.find((entry) => entry.id === place.evidenceId)?.detail ?? null)
    .filter((detail): detail is string => detail !== null);
  return {
    title: one,
    lines: [...lines, ...extra],
    gaps: [
      ...h.gaps,
      kind === 'wasser' ? m.waterUnknown : kind === 'einkehr' || kind === 'huette' ? m.openUnknown : m.mapState,
      ...placeDetails,
    ],
  };
}

function arrival(c: Context, command: CommandOf<'ankunft'>): Partial<Answer> {
  const { t, h, m } = c;
  if (command.ziel === 'ende') {
    citeKind(c, 'route');
    const arrive = arrivalAtEnd(t, h);
    const vs = versusSunset(c, arrive);
    return {
      title: m.arrivalTitle,
      lines: [m.arriveAt(t.endName, m.clock(arrive)), ...(vs.line ? [vs.line] : [])],
      gaps: [...h.gaps, m.plannedPace, ...vs.gaps],
    };
  }
  let j: number;
  let name: string;
  if (command.ziel === 'huette') {
    const [, many] = m.place.huette;
    if (!t.savedKinds.has('huette')) {
      return { title: m.arrivalTitle, lines: [m.placesNotSaved(many)], gaps: [...h.gaps, m.absenceIsNotProof] };
    }
    // the hut the day started from does not count as the next one; huts on the route come before detours
    const ahead = t.places
      .filter((place) => place.kind === 'huette' && place.km >= h.p.km && !(h.p.km < 0.3 && place.km < 0.3))
      .sort((a, b) => a.km - b.km);
    const hut = namedIn(t, c.s, 'huette') ?? ahead.find((place) => place.offRouteM <= 300) ?? ahead[0];
    if (hut === undefined) {
      return { title: m.arrivalTitle, lines: [m.noneSaved(many, 'voraus')], gaps: [...h.gaps, m.absenceIsNotProof] };
    }
    cite(c, hut.evidenceId);
    citeKind(c, 'route');
    j = nearestByKm(t, hut.km);
    name = hut.label;
  } else {
    citeKind(c, 'route', 'terrain');
    // a saved pass ahead is named: "the top" on a hut trek is the next saddle
    const pass = namedIn(t, c.s, 'pass') ?? nextPass(t, h.p.km);
    if (pass) {
      cite(c, pass.evidenceId);
      j = nearestByKm(t, pass.km);
      name = m.passAt(pass.label, pass.elevationM ?? null, pass.km);
    } else {
      j = t.points.reduce((best, point, k) => (point.elevationM > pointAt(t, best).elevationM ? k : best), 0);
      const peak = pointAt(t, j);
      name = m.highest(Math.round(peak.elevationM), peak.km);
    }
  }
  const top = pointAt(t, j);
  if (j < h.i) return { title: m.arrivalTitle, lines: [m.behind(name)], gaps: h.gaps };
  const hutNow =
    command.ziel === 'huette'
      ? t.places.find((place) => place.kind === 'huette' && place.label === name && place.winterRoom)
      : undefined;
  const room = hutNow?.winterRoom ? [m.winterRoom(hutNow.winterRoom.status, hutNow.winterRoom.places, hutNow.winterRoom.confirmed)] : [];
  const start = !h.measured && h.nowMin < firstPoint(t).min ? firstPoint(t).min : h.nowMin;
  const arrive = start + top.min - h.p.min;
  const vs = versusSunset(c, arrive);
  return {
    title: m.arrivalTitle,
    lines: [
      m.arriveIn(name, m.dist(top.km - h.p.km), m.dur(top.min - h.p.min), m.clock(arrive)),
      ...room,
      ...(vs.line ? [vs.line] : []),
    ],
    gaps: [...h.gaps, m.plannedPace, ...vs.gaps],
  };
}

/** The saved place the question named, of this kind. */
const namedIn = (t: Trail, s: Situation, kind: TrailPlace['kind']): TrailPlace | undefined =>
  s.target ? t.places.find((place) => place.kind === kind && place.label === s.target) : undefined;

/** The next saved pass on the route ahead (within 300 m of it). */
function nextPass(t: Trail, km: number): TrailPlace | undefined {
  return t.places
    .filter((place) => place.kind === 'pass' && place.offRouteM <= 300 && place.km >= km - 0.05)
    .sort((a, b) => a.km - b.km)[0];
}

function rest(c: Context, command: CommandOf<'rest'>): Partial<Answer> {
  const { t, h, m } = c;
  const left = climb(t, h.i, t.points.length - 1);
  citeKind(c, 'route', ...(command.was === 'aufstieg' || command.was === 'abstieg' ? (['terrain'] as const) : []));
  const lines = {
    strecke: [
      m.restDist(m.dist(t.totalKm - h.p.km), t.endName),
      m.restExtra(m.dur(remainingMin(t, h)), left.up, left.down),
    ],
    zeit: [m.restTime(m.dur(remainingMin(t, h)), t.endName)],
    aufstieg: [m.restUp(left.up, t.endName)],
    abstieg: [m.restDown(left.down, t.endName)],
  }[command.was];
  return {
    title: m.restTitle,
    lines,
    gaps: [...h.gaps, ...(command.was === 'aufstieg' || command.was === 'abstieg' ? [] : [m.plannedTimes])],
  };
}

function position(c: Context, command: CommandOf<'position'>): Partial<Answer> {
  const { t, h, m, s } = c;
  const lines: string[] = [];
  citeKind(c, 'route');
  if (command.was === 'hoehe') {
    citeKind(c, 'terrain');
    lines.push(m.heightHere(Math.round(h.p.elevationM)));
  }
  const stage = t.tour.stages[h.p.stageIndex]?.name ?? '';
  lines.push(m.kmOf(h.p.km, t.totalKm, stage));
  const info = emergencyInfo(s);
  if (info.position !== null) lines.push(m.measured(info.position.coords, info.positionNote));
  const from = s.location !== null && s.manualKm == null ? s.location.position : h.p.position;
  const named = [
    ...t.places.map((place) => ({ name: place.label, position: place.position })),
    ...t.tour.stages.flatMap((entry) => [entry.from, entry.to]),
  ];
  const near = named.map((place) => ({ place, d: haversineM(from, place.position) })).sort((a, b) => a.d - b.d)[0];
  if (near !== undefined && near.d < NEAR_PLACE_M) {
    lines.push(m.nearest(near.place.name, m.dist(near.d / 1000), compass(from, near.place.position, m)));
  }
  return {
    title: m.positionTitle,
    lines,
    gaps: [...h.gaps, ...(command.was === 'hoehe' ? [m.heightFromProfile] : [])],
  };
}

function weather(c: Context, command: CommandOf<'wetter'>): Partial<Answer> {
  const { t, h, m, s } = c;
  const zone = t.tour.timeZone;
  const sources = t.tour.evidence.filter((entry) => entry.kind === 'weather');
  if (!sources.length) return { title: m.weatherTitle, lines: [m.noForecast], gaps: h.gaps };
  const pts = t.points;
  const reasonAt = (k: number): string => {
    const point = pointAt(t, k);
    const stageId = t.tour.stages[point.stageIndex]?.id;
    const offset = t.stageStartKm[point.stageIndex] ?? 0;
    const entry = t.tour.unassessed.find(
      (gap) => gap.stageId === stageId && gap.fromM / 1000 + offset <= point.km && point.km <= gap.toM / 1000 + offset,
    );
    return entry?.reason ?? t.tour.evidence.find((source) => source.id === point.weather.evidenceId)?.detail ?? '';
  };
  const one = (k: number, where: string): string => {
    const point = pointAt(t, k);
    cite(c, point.weather.evidenceId);
    const values = point.weather.values;
    if (values === null) return m.notChecked(where, m.clock(point.min), reasonAt(k));
    return m.weatherAt(
      where,
      m.clock(point.min),
      `${m.n(values.temperatureC, 0)} °C`,
      `${m.n(values.windSpeedKmh, 0)} km/h`,
      values.windGustKmh === null ? null : `${m.n(values.windGustKmh, 0)} km/h`,
      `${m.n(values.precipitationMmPerH, 1)} mm/h`,
      values.freezingLevelM === null ? null : `${m.n(values.freezingLevelM, 0)} m`,
    );
  };
  const gaps = [...h.gaps];
  let lines: string[];
  if (command.wann === 'jetzt') lines = [one(h.i, m.here)];
  else if (command.wann === 'ende') lines = [one(pts.length - 1, t.endName)];
  else if (command.wann === 'hoechster_punkt') {
    lines = [
      one(
        pts.reduce((best, point, k) => (point.elevationM > pointAt(t, best).elevationM ? k : best), 0),
        m.highestPoint,
      ),
    ];
  } else {
    const ahead = pts.map((_, k) => k).filter((k) => k >= h.i);
    const known = ahead.filter((k) => pointAt(t, k).weather.values !== null);
    if (!known.length) lines = [m.noForecastAhead];
    else {
      const value = (k: number, pick: (v: NonNullable<TrailPoint['weather']['values']>) => number): number => {
        const values = pointAt(t, k).weather.values;
        return values === null ? Number.NEGATIVE_INFINITY : pick(values);
      };
      const worst = (pick: (v: NonNullable<TrailPoint['weather']['values']>) => number): number =>
        known.reduce((best, k) => (value(k, pick) > value(best, pick) ? k : best));
      const where = (k: number): string => m.kmPlanned(pointAt(t, k).km, m.clock(pointAt(t, k).min));
      const wind = worst((v) => v.windGustKmh ?? v.windSpeedKmh);
      const wet = worst((v) => v.precipitationMmPerH);
      const cold = worst((v) => -v.temperatureC);
      for (const k of [wind, wet, cold]) cite(c, pointAt(t, k).weather.evidenceId);
      lines = [
        m.strongestWind(
          `${m.n(
            value(wind, (v) => v.windGustKmh ?? v.windSpeedKmh),
            0,
          )} km/h`,
          where(wind),
        ),
        value(wet, (v) => v.precipitationMmPerH) > 0
          ? m.heaviestRain(
              `${m.n(
                value(wet, (v) => v.precipitationMmPerH),
                1,
              )} mm/h`,
              where(wet),
            )
          : m.noRain,
        m.coldest(`${m.n(-value(cold, (v) => -v.temperatureC), 0)} °C`, where(cold)),
      ];
      const missing = ahead.filter((k) => pointAt(t, k).weather.values === null);
      const firstMissing = missing[0];
      const lastMissing = missing[missing.length - 1];
      if (firstMissing !== undefined && lastMissing !== undefined) {
        cite(c, pointAt(t, firstMissing).weather.evidenceId);
        gaps.push(m.partMissing(pointAt(t, firstMissing).km, pointAt(t, lastMissing).km), reasonAt(firstMissing));
      }
    }
  }
  const sampleStage = t.tour.stages[pointAt(t, command.wann === 'ende' ? pts.length - 1 : h.i).stageIndex];
  for (const snapshot of t.tour.weatherSnapshots ?? []) {
    if (snapshot.stageId !== sampleStage?.id) continue;
    const source = sources.find(({ id }) => id === snapshot.evidenceId);
    if (!source || (source.status !== 'ok' && source.status !== 'stale')) continue;
    cite(c, snapshot.evidenceId);
    const place = `km ${m.n(snapshot.distanceM / 1000, 1)} · ${stamp(snapshot.at, zone, m)}`;
    const wind = snapshot.windType === 'gust' ? 'Böen (Ensemble-Median)' : 'mittlerer Wind';
    const enWind = snapshot.windType === 'gust' ? 'gusts (ensemble median)' : 'mean wind';
    const temperature = `${m.n(snapshot.temperatureC, 0)} °C`;
    const windSpeed = `${m.n(snapshot.windKmh, 0)} km/h`;
    const precipitation = snapshot.precipitationMmPerH === null ? '' : ` · ${m.n(snapshot.precipitationMmPerH, 1)} mm/h`;
    lines.push(m.lang === 'de' ? `Gespeicherte Wetterstichprobe · ${place} · ${temperature} · ${wind}: ${windSpeed}${precipitation}`
      : `Saved forecast sample · ${place} · ${temperature} · ${enWind}: ${windSpeed}${precipitation}`);
  }
  for (const source of sources) {
    cite(c, source.id);
    const model = source.model?.name ?? source.provider.name;
    const status = m.status(evidenceStatusAt(source, s.now));
    if (source.status === 'ok' || source.status === 'stale') {
      const until = source.valid.until === null ? null : stamp(source.valid.until, zone, m);
      gaps.push(m.forecastSource(model, stamp(source.issuedAt, zone, m), until, status));
    } else gaps.push(m.sourceMissing(model, status, source.detail ?? ''));
  }
  return { title: m.weatherTitle, lines, gaps };
}

function spots(c: Context): Partial<Answer> {
  const { h, m } = c;
  const found = hazardsBetween(c, h.p.km, Number.POSITIVE_INFINITY);
  return {
    title: m.spotsTitle,
    lines: found.length ? found : [m.noSpotAhead],
    gaps: [...h.gaps, ...unassessedFrom(c, h.p.km), ...(found.length ? [] : [m.absenceIsNotProof]), ...storedGaps(c)],
  };
}

function judgement(c: Context | null, m: Messages): Partial<Answer> {
  const found = c ? hazardsBetween(c, c.h.p.km, Number.POSITIVE_INFINITY) : [];
  return {
    title: m.judgeTitle,
    lines: [m.judgeLine, ...(found.length ? [m.savedAhead, ...found] : c ? [m.noSpotAhead] : [])],
    gaps: c ? [...c.h.gaps, ...unassessedFrom(c, c.h.p.km), ...storedGaps(c)] : [],
  };
}

function sourcesOf(tour: Tour, cited: Set<string>, now: Instant, m: Messages): AnswerSource[] {
  return tour.evidence
    .filter((entry) => cited.has(entry.id))
    .map((entry) => {
      const status = evidenceStatusAt(entry, now);
      return {
        evidenceId: entry.id,
        label: entry.model ? `${entry.provider.name} · ${entry.model.name}` : entry.provider.name,
        status,
        statusLabel: m.status(status),
        synthetic: entry.synthetic,
        checkedAt: entry.checkedAt,
        issuedAt: entry.issuedAt,
        validUntil: entry.valid?.until ?? null,
      };
    });
}


const slice = (t: Trail, fromKm: number, toKm: number): Position[] =>
  t.points.filter((point) => point.km >= fromKm - 1e-9 && point.km <= toKm + 1e-9).map((point) => point.position);

/** About 200 points are enough for a profile a few hundred pixels wide. */
function profileOf(t: Trail): { km: number; elevationM: number }[] {
  const step = Math.max(1, Math.floor(t.points.length / 200));
  return t.points
    .filter((_, index) => index % step === 0 || index === t.points.length - 1)
    .map((point) => ({ km: point.km, elevationM: Math.round(point.elevationM) }));
}

function focusOf(c: Context, command: Command): AnswerFocus {
  const { t, h } = c;
  const here = h.p;
  const focus: AnswerFocus = {
    here: { km: here.km, position: here.position, measured: h.measured },
    stretches: [],
    hazards: [],
    exits: [],
    pins: [],
    profile: null,
    daylight: null,
  };
  const ahead = () => focus.stretches.push({ kind: 'ahead', coordinates: slice(t, here.km, t.totalKm) });
  const hazardsFrom = (fromKm: number, toKm: number) => {
    focus.hazards = t.hazards
      .filter((entry) => entry.toKm >= fromKm && entry.fromKm <= toKm)
      .map((entry) => ({
        severity: entry.hazard.severity,
        title: entry.hazard.title,
        coordinates: slice(t, entry.fromKm, entry.toKm),
      }));
  };
  switch (command.befehl) {
    case 'rest':
    case 'verspaetung':
    case 'pause':
      ahead();
      focus.profile = profileOf(t);
      break;
    case 'ankunft': {
      ahead();
      focus.profile = profileOf(t);
      const target =
        command.ziel === 'huette'
          ? (namedIn(t, c.s, 'huette') ??
            t.places.filter((place) => place.kind === 'huette' && place.km >= here.km).sort((a, b) => a.km - b.km)[0])
          : command.ziel === 'hoechster_punkt'
            ? (namedIn(t, c.s, 'pass') ??
              nextPass(t, here.km) ??
              t.points.reduce((best, point) => (point.elevationM > best.elevationM ? point : best), firstPoint(t)))
            : lastPoint(t);
      const label = target && 'label' in target ? target.label : command.ziel === 'ende' ? t.endName : '';
      if (target) focus.pins.push({ label, position: target.position, kind: 'target' });
      break;
    }
    case 'tageslicht': {
      const sunNow = sun(c);
      focus.daylight = {
        nowMin: h.nowMin - h.dayIndex * 1440,
        sunriseMin: sunNow.rise === null ? null : sunNow.rise - h.dayIndex * 1440,
        sunsetMin: sunNow.set === null ? null : sunNow.set - h.dayIndex * 1440,
        arriveMin: null,
      };
      // the arrival goes on the bar only when it falls on the same day
      const arrive = arrivalAtEnd(t, h) - h.dayIndex * 1440;
      if (command.frage === 'ankunft' && arrive < 1440) focus.daylight.arriveMin = arrive;
      ahead();
      break;
    }
    case 'finde': {
      focus.pins = t.places
        .filter((place) => place.kind === command.was)
        .filter((place) =>
          command.richtung === 'voraus' ? place.km >= here.km : command.richtung === 'zurueck' ? place.km <= here.km : true,
        )
        .sort((a, b) => Math.abs(a.km - here.km) - Math.abs(b.km - here.km))
        .slice(0, 3)
        .map((place) => ({ label: place.label, position: place.position, kind: place.kind }));
      break;
    }
    case 'abstieg':
    case 'umkehr':
      focus.stretches.push({ kind: 'back', coordinates: slice(t, 0, here.km) });
      if (command.befehl === 'abstieg') {
        ahead();
        // the ways down the answer lists
        focus.exits = chosenWays(c, command.art).flatMap((way) =>
          way.geometry ? [{ label: way.name, coordinates: way.geometry }] : [],
        );
      }
      break;
    case 'wetter':
    case 'stellen':
    case 'unklar':
      ahead();
      hazardsFrom(here.km, t.totalKm);
      break;
    case 'position':
    case 'notfall':
      break;
  }
  return focus;
}

/** A note from the stored tour shown without a question; it says what is saved, never that something is safe. */
export interface HeadsUp {
  kind: 'hazard' | 'coverage' | 'last-departure' | 'dusk';
  text: string;
  /** Red rather than amber. */
  danger: boolean;
  focus: AnswerFocus;
}

const SOON_MIN = 90;

/** The heads-ups for where the hiker is now, most pressing first. */
export function headsUp(tour: Tour, situation: Situation, extras: TourExtras = NO_EXTRAS): HeadsUp[] {
  const m = MESSAGES[situation.lang ?? 'de'];
  const t = trailOf(tour, extras);
  const c: Context = { t, s: situation, m, h: locate(t, situation, m), cited: new Set() };
  const { h } = c;
  const base = (): AnswerFocus => focusOf(c, { befehl: 'position', was: 'ort' });
  const minutesTo = (km: number): number => Math.max(0, pointAt(t, nearestByKm(t, km)).min - h.p.min);
  const out: HeadsUp[] = [];

  const hazard = t.hazards.filter((entry) => entry.toKm >= h.p.km).sort((a, b) => a.fromKm - b.fromKm)[0];
  if (hazard && (hazard.fromKm <= h.p.km || minutesTo(hazard.fromKm) <= SOON_MIN)) {
    const name = hazard.hazard.title.split(',')[0]!.trim();
    const focus = base();
    const coordinates = slice(t, hazard.fromKm, hazard.toKm);
    focus.hazards = [{ severity: hazard.hazard.severity, title: hazard.hazard.title, coordinates }];
    out.push({
      kind: 'hazard',
      danger: hazard.hazard.severity === 'hazard',
      text:
        hazard.fromKm <= h.p.km
          ? m.headsHazardNow(name, hazard.fromKm, hazard.toKm)
          : m.headsHazardSoon(name, m.dur(Math.max(1, minutesTo(hazard.fromKm))), hazard.fromKm, hazard.toKm),
      focus,
    });
  }

  const gap = t.coverageGaps.filter((entry) => entry.toKm >= h.p.km).sort((a, b) => a.fromKm - b.fromKm)[0];
  if (gap && (gap.fromKm <= h.p.km || minutesTo(gap.fromKm) <= SOON_MIN)) {
    const focus = base();
    focus.hazards = [{ severity: 'caution', title: 'coverage', coordinates: slice(t, gap.fromKm, gap.toKm) }];
    const soon = gap.fromKm > h.p.km ? m.dur(Math.max(1, minutesTo(gap.fromKm))) : null;
    out.push({ kind: 'coverage', danger: false, text: m.headsNoCoverage(gap.fromKm, gap.toKm, soon), focus });
  }

  const train = chosenWays(c, 'kurz').find((way) => way.stop?.availability === 'available' && way.stop.departures);
  if (train?.stop) {
    const arriveMin = h.nowMin + train.minutes - h.dayIndex * 1440;
    const risk = lastDepartureRisk(train.stop, h.date, arriveMin);
    if (risk && (risk.late || risk.tight)) {
      const focus = base();
      focus.exits = train.geometry ? [{ label: train.name, coordinates: train.geometry }] : [];
      focus.pins = [{ label: train.stop.label, position: train.stop.position, kind: 'haltestelle' }];
      const text = m.headsLastTrain(train.stop.label, risk.last, m.clock(arriveMin));
      out.push({ kind: 'last-departure', danger: risk.late, text, focus });
    }
  }

  const s = sun(c);
  if (s.set !== null) {
    const reserve = s.set - arrivalAtEnd(t, h);
    if (reserve < RESERVE_MIN) {
      const focus = base();
      focus.stretches = [{ kind: 'ahead', coordinates: slice(t, h.p.km, t.totalKm) }];
      out.push({ kind: 'dusk', danger: reserve < 0, text: m.headsDusk(reserve < 0, m.clock(s.set)), focus });
    }
  }
  return out.sort((a, b) => Number(b.danger) - Number(a.danger));
}

/** The answer to one command from the stored tour, or the emergency path, which needs no tour. */
export function answer(
  command: Command,
  tour: Tour | null,
  situation: Situation,
  extras: TourExtras = NO_EXTRAS,
): Answer {
  const lang = situation.lang ?? 'de';
  const m = MESSAGES[lang];
  const done = (part: Partial<Answer>, sources: AnswerSource[] = [], gaps: string[] = []): Answer => ({
    command: command.befehl,
    lang,
    title: part.title ?? '',
    lines: part.lines ?? [],
    gaps: uniq([...(part.gaps ?? []), ...gaps]),
    sources,
    savedAt: tour === null ? null : (situation.savedAt ?? tour.generatedAt),
    ...(part.emergency ? { emergency: part.emergency } : {}),
  });

  if (command.befehl === 'notfall') {
    const info = emergencyInfo(situation);
    return done({
      title: m.emergencyTitle,
      lines: [m.call112, info.position ? m.yourPosition(info.position.coords, info.positionNote) : info.positionNote],
      gaps: [m.noSignal],
      emergency: info,
    });
  }
  if (command.befehl === 'unklar' && command.grund !== 'beurteilung') {
    // a missed emergency most likely lands here, so the numbers are shown too
    return done({
      title: command.grund === 'ausserhalb' ? m.outsideTitle : m.notUnderstoodTitle,
      lines: [m.help],
      emergency: emergencyInfo(situation),
    });
  }
  if (tour === null) {
    if (command.befehl === 'unklar') return done(judgement(null, m));
    return done({ title: m.noTourTitle, lines: [m.noTourLine] });
  }

  const t = trailOf(tour, extras);
  const c: Context = { t, s: situation, m, h: locate(t, situation, m), cited: new Set() };
  const part = ((): Partial<Answer> => {
    switch (command.befehl) {
      case 'verspaetung':
        return delay(c, command);
      case 'pause':
        return pause(c, command);
      case 'abstieg':
        return descent(c, command);
      case 'umkehr':
        return turnBack(c);
      case 'tageslicht':
        return daylight(c, command);
      case 'finde':
        return find(c, command);
      case 'ankunft':
        return arrival(c, command);
      case 'rest':
        return rest(c, command);
      case 'position':
        return position(c, command);
      case 'wetter':
        return weather(c, command);
      case 'stellen':
        return spots(c);
      case 'unklar':
        return judgement(c, m);
    }
  })();
  const sources = sourcesOf(tour, c.cited, situation.now, m);
  const synthetic = tour.synthetic || sources.some((source) => source.synthetic);
  return { ...done(part, sources, synthetic ? [m.synthetic] : []), focus: focusOf(c, command) };
}
