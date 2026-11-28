/** How a hiker spends the night after a day's stage. */
export type Overnight = 'hut' | 'tent' | 'hotel' | 'none';

export const OVERNIGHT_LABEL: Record<Overnight, string> = {
  hut: 'Hütte',
  tent: 'Zelt',
  hotel: 'Hotel/Unterkunft',
  none: 'keine (Tagestour oder letzte Etappe)',
};

export interface TripDay {
  day: number;
  /** YYYY-MM-DD in the route's local time. */
  date: string;
  fromName: string;
  toName: string;
  km: number;
  ascentM: number;
  descentM: number;
  /** Walking time in hours. */
  hours: number;
  maxElevationM: number;
  overnight: Overnight;
}

export interface TripConditions {
  minTempC?: number;
  maxTempC?: number;
  wet?: boolean;
  snow?: boolean;
  glacier?: boolean;
  viaFerrata?: boolean;
}

/**
 * The input to gear and meal planning: a planned or saved tour reduced to
 * what supplies depend on. Planner and map map their tour onto this shape.
 */
export interface TripSummary {
  title: string;
  region: string;
  /** YYYY-MM-DD */
  startDate: string;
  groupSize: number;
  days: TripDay[];
  conditions?: TripConditions;
}

export const SUPPLY_COMMENT_LIMIT = 600;

export function parseSupplyComment(raw: unknown): { ok: true; comment: string } | { ok: false } {
  if (raw === undefined) return { ok: true, comment: '' };
  if (typeof raw !== 'string' || raw.trim().length > SUPPLY_COMMENT_LIMIT) return { ok: false };
  return { ok: true, comment: raw.trim() };
}

const OVERNIGHTS: Overnight[] = ['hut', 'tent', 'hotel', 'none'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const num = (value: unknown, min: number, max: number): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : undefined;
const text = (value: unknown, max = 120): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

/**
 * Checks a trip coming from a browser. Returns the trip or a German reason.
 * At most 21 days; numbers outside plausible ranges are rejected, not clamped.
 */
export function parseTrip(raw: unknown): { ok: true; trip: TripSummary } | { ok: false; reason: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, reason: 'Keine Tour übergeben.' };
  const src = raw as Record<string, unknown>;
  const title = text(src['title']) ?? 'Tour';
  const region = text(src['region']) ?? '';
  const startDate = typeof src['startDate'] === 'string' && DATE.test(src['startDate']) ? src['startDate'] : undefined;
  if (!startDate) return { ok: false, reason: 'Startdatum fehlt oder ist nicht im Format JJJJ-MM-TT.' };
  const groupSize = num(src['groupSize'], 1, 30);
  if (groupSize === undefined || !Number.isInteger(groupSize)) return { ok: false, reason: 'Gruppengröße muss zwischen 1 und 30 liegen.' };
  const rawDays = Array.isArray(src['days']) ? src['days'] : [];
  if (rawDays.length === 0 || rawDays.length > 21) return { ok: false, reason: 'Die Tour braucht 1 bis 21 Tage.' };
  const days: TripDay[] = [];
  for (const [index, entry] of rawDays.entries()) {
    const d = (entry ?? {}) as Record<string, unknown>;
    const km = num(d['km'], 0, 80);
    const ascentM = num(d['ascentM'], 0, 6000);
    const descentM = num(d['descentM'], 0, 6000);
    const hours = num(d['hours'], 0, 20);
    const maxElevationM = num(d['maxElevationM'], -500, 9000);
    const overnight = OVERNIGHTS.find((o) => o === d['overnight']);
    if (km === undefined || ascentM === undefined || descentM === undefined || hours === undefined || maxElevationM === undefined || !overnight) {
      return { ok: false, reason: `Tag ${index + 1}: Strecke, Höhenmeter, Gehzeit, höchster Punkt oder Übernachtung fehlen oder sind unplausibel.` };
    }
    days.push({
      day: index + 1,
      date: typeof d['date'] === 'string' && DATE.test(d['date']) ? d['date'] : startDate,
      fromName: text(d['fromName']) ?? `Start Tag ${index + 1}`,
      toName: text(d['toName']) ?? `Ziel Tag ${index + 1}`,
      km,
      ascentM,
      descentM,
      hours,
      maxElevationM,
      overnight,
    });
  }
  const c = (src['conditions'] ?? {}) as Record<string, unknown>;
  const conditions: TripConditions = {};
  const minTempC = num(c['minTempC'], -60, 50);
  const maxTempC = num(c['maxTempC'], -60, 50);
  if (minTempC !== undefined) conditions.minTempC = minTempC;
  if (maxTempC !== undefined) conditions.maxTempC = maxTempC;
  for (const key of ['wet', 'snow', 'glacier', 'viaFerrata'] as const) if (c[key] === true) conditions[key] = true;
  return { ok: true, trip: { title, region, startDate, groupSize, days, conditions } };
}

/** One line per day for prompts and logs. */
export function describeTrip(trip: TripSummary): string {
  const c = trip.conditions ?? {};
  const flags = [
    c.minTempC !== undefined ? `Tiefsttemperatur ${c.minTempC} °C` : '',
    c.maxTempC !== undefined ? `Höchsttemperatur ${c.maxTempC} °C` : '',
    c.wet ? 'nass/Regen erwartet' : '',
    c.snow ? 'Schnee möglich' : '',
    c.glacier ? 'Gletscher' : '',
    c.viaFerrata ? 'Klettersteig' : '',
  ].filter(Boolean);
  const lines = trip.days.map(
    (d) =>
      `Tag ${d.day} (${d.date}): ${d.fromName} → ${d.toName}, ${d.km} km, ↑${d.ascentM} m, ↓${d.descentM} m, ${d.hours} h Gehzeit, höchster Punkt ${d.maxElevationM} m, Übernachtung: ${OVERNIGHT_LABEL[d.overnight]}`,
  );
  return [`Tour: ${trip.title}${trip.region ? ` (${trip.region})` : ''}, Start ${trip.startDate}, ${trip.groupSize} Person(en)`, ...lines, `Bedingungen: ${flags.join(', ') || 'keine Angaben'}`].join('\n');
}

export const maxElevation = (trip: TripSummary) => Math.max(...trip.days.map((d) => d.maxElevationM));
export const nights = (trip: TripSummary) => trip.days.filter((d) => d.overnight !== 'none').length;
