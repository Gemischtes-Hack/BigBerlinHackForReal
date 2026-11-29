import { EVIDENCE_STATUS_LABEL_EN, localTime } from '@wander/contracts';
import type { Evidence, Hazard, HazardCategory, HazardSeverity, Unassessed } from './model.ts';

/** English copy (en-GB). Field language follows docs/brief.md and the contract's status labels. */
export const NOT_CHECKED = EVIDENCE_STATUS_LABEL_EN.not_checked;

const MINUS = '−';
const typographicMinus = (text: string) => text.replace(/^-/, MINUS);

const decimal = (digits: number) =>
  new Intl.NumberFormat('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const oneDecimal = decimal(1);
const whole = decimal(0);
/** en-GB grouping for elevations: 1,610. Written by hand so it never depends on browser ICU. */
const groupThousands = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** "3.2" for 3,200 m. Whole kilometres drop the decimal: "0", "6". */
export function km(distanceM: number, { trimZero = false } = {}): string {
  const text = oneDecimal.format(distanceM / 1000);
  return trimZero ? text.replace(/\.0$/, '') : text;
}

export const kmPoint = (distanceM: number) => `km ${km(distanceM)}`;
export const kmRange = (fromM: number, toM: number) =>
  `km ${km(fromM, { trimZero: true })}–${km(toM, { trimZero: true })}`;

export const metres = (value: number) => `${groupThousands(Math.round(value))} m`;

export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')} h`;
}

export const temperature = (celsius: number) => {
  const rounded = Math.round(celsius);
  // Avoid "−0 °C" for values just below zero.
  return `${typographicMinus(whole.format(rounded === 0 ? 0 : rounded))} °C`;
};
export const speed = (kmh: number) => `${whole.format(kmh)} km/h`;
export const precipitation = (mmH: number) => `${oneDecimal.format(mmH)} mm/h`;

const formatters = new Map<string, Intl.DateTimeFormat>();
function dateTimeFormat(timeZone: string, key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const cacheKey = `${timeZone}|${key}`;
  let format = formatters.get(cacheKey);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone });
    formatters.set(cacheKey, format);
  }
  return format;
}

/** Clock time on the route, never on the device: "09:59". Uses the contract's `localTime`. */
export function clock(instant: string, timeZone: string): string {
  return localTime(instant, timeZone).time;
}

/** "Sun 29 Nov" */
export function shortDate(instant: string, timeZone: string): string {
  const parts = dateTimeFormat(timeZone, 'date', { weekday: 'short', day: 'numeric', month: 'short' }).formatToParts(
    new Date(instant),
  );
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')} ${part('day')} ${part('month')}`;
}

/** "28 Nov 18:00" for source timestamps. */
export function stamp(instant: string, timeZone: string): string {
  const parts = dateTimeFormat(timeZone, 'stamp', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('day')} ${part('month')} ${part('hour')}:${part('minute')}`;
}

/** Zone abbreviation at that instant: "CET", "CEST". */
export function zoneName(instant: string, timeZone: string): string {
  const parts = dateTimeFormat(timeZone, 'zone', { hour: '2-digit', timeZoneName: 'short' }).formatToParts(
    new Date(instant),
  );
  return parts.find((p) => p.type === 'timeZoneName')?.value ?? timeZone;
}

export const severityLabel: Record<HazardSeverity, string> = { hazard: 'Hazard', caution: 'Caution' };

export function hazardWhen(hazard: Hazard, timeZone: string): string | null {
  const window = hazard.window;
  if (!window) return null;
  if (window.from && window.until) return `${clock(window.from, timeZone)}–${clock(window.until, timeZone)}`;
  if (window.from) return `from ${clock(window.from, timeZone)}`;
  if (window.until) return `until ${clock(window.until, timeZone)}`;
  return null;
}

/** "km 0.5–1 · until 10:00" */
export function hazardWhere(hazard: Hazard, timeZone: string): string {
  return [kmRange(hazard.fromM, hazard.toM), hazardWhen(hazard, timeZone)].filter(Boolean).join(' · ');
}

/**
 * For a hazard with a time window: when the planned walk crosses the stretch
 * and whether the window is open then. Null for permanent hazards.
 */
export function hazardPassageText(hazard: Hazard, timeZone: string): string | null {
  if (!hazard.window) return null;
  const crossing = `${clock(hazard.passage.enterAt, timeZone)}–${clock(hazard.passage.exitAt, timeZone)}`;
  return hazard.passage.active ? `Planned crossing ${crossing}` : `Planned crossing ${crossing}, outside the time window`;
}

export const categoryLabel: Record<HazardCategory, string> = {
  steep_trail: 'Steep trail',
  exposure: 'Exposure',
  via_ferrata: 'Via ferrata',
  glacier: 'Glacier',
  scree: 'Scree',
  storm: 'Storm',
  lightning: 'Thunderstorm',
  heat: 'Heat',
  cold: 'Cold',
  fog: 'Fog',
  darkness: 'Darkness',
  recent_snow: 'Fresh snow',
  rain_on_snow: 'Rain on snow',
  icing: 'Icing',
};

export const unassessedCategories = (entry: Unassessed) => entry.categories.map((category) => categoryLabel[category]).join(', ');

const productLabel: Record<Evidence['product'], string> = {
  deterministic: 'Single run',
  ensemble: 'Ensemble',
  observation: 'Observation',
  bulletin: 'Bulletin',
  computed: 'computed',
  map_data: 'Map data',
};

/** "checked", "partly checked", "out of date" or "not checked", as of now. */
export function evidenceLabel(evidence: Evidence): string {
  if (evidence.statusNow !== 'ok') return EVIDENCE_STATUS_LABEL_EN[evidence.statusNow];
  return evidence.coverage.extent === 'partial' ? 'partly checked' : EVIDENCE_STATUS_LABEL_EN.ok;
}

/** One line that keeps provider, model and product apart: sources are never merged into one. */
export function evidenceLine(evidence: Evidence, timeZone: string): string {
  return [
    evidence.provider.name,
    evidence.model?.name ?? null,
    productLabel[evidence.product],
    evidence.issuedAt ? `as of ${stamp(evidence.issuedAt, timeZone)}` : null,
    evidenceLabel(evidence),
  ]
    .filter(Boolean)
    .join(' · ');
}
