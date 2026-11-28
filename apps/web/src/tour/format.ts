import type { EvidenceStatus, Hazard, HazardSeverity, Stage } from './model.ts';

/** German-first copy. Field language follows docs/brief.md. */
export const NOT_CHECKED = 'nicht geprüft';

const MINUS = '−';
const typographicMinus = (text: string) => text.replace(/^-/, MINUS);

const decimal = (digits: number) =>
  new Intl.NumberFormat('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const oneDecimal = decimal(1);
const whole = decimal(0);
/**
 * Swiss grouping for elevations: 1’610. Written by hand because the de-CH
 * separator differs between browser ICU versions.
 */
const groupThousands = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2019');

/** "3,2" for 3 200 m. Whole kilometres drop the decimal: "0", "6". */
export function km(distanceM: number, { trimZero = false } = {}): string {
  const text = oneDecimal.format(distanceM / 1000);
  return trimZero ? text.replace(/,0$/, '') : text;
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
    format = new Intl.DateTimeFormat('de-DE', { ...options, timeZone });
    formatters.set(cacheKey, format);
  }
  return format;
}

/** Clock time on the route, never on the device: "09:59". */
export function clock(instant: string, timeZone: string): string {
  return dateTimeFormat(timeZone, 'clock', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    new Date(instant),
  );
}

/** "So 29.11." */
export function shortDate(instant: string, timeZone: string): string {
  const parts = dateTimeFormat(timeZone, 'date', { weekday: 'short', day: '2-digit', month: '2-digit' }).formatToParts(
    new Date(instant),
  );
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('weekday').replace(/\.$/, '')} ${part('day')}.${part('month')}.`;
}

/** "28.11. 18:00" for source timestamps. */
export function stamp(instant: string, timeZone: string): string {
  const parts = dateTimeFormat(timeZone, 'stamp', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '';
  return `${part('day')}.${part('month')}. ${part('hour')}:${part('minute')}`;
}

/** Zone abbreviation at that instant: "MEZ", "MESZ". */
export function zoneName(instant: string, timeZone: string): string {
  const parts = dateTimeFormat(timeZone, 'zone', { hour: '2-digit', timeZoneName: 'short' }).formatToParts(
    new Date(instant),
  );
  return parts.find((p) => p.type === 'timeZoneName')?.value ?? timeZone;
}

export const severityLabel: Record<HazardSeverity, string> = { hazard: 'Gefahr', caution: 'Vorsicht' };

export function hazardWhen(hazard: Hazard, timeZone: string): string | null {
  const window = hazard.window;
  if (!window) return null;
  if (window.from && window.to) return `${clock(window.from, timeZone)}–${clock(window.to, timeZone)} Uhr`;
  if (window.from) return `ab ${clock(window.from, timeZone)} Uhr`;
  if (window.to) return `bis ${clock(window.to, timeZone)} Uhr`;
  return null;
}

/** "km 0–3,5 · 08:00–10:17 Uhr" */
export function hazardWhere(hazard: Hazard, timeZone: string): string {
  return [kmRange(hazard.fromM, hazard.toM), hazardWhen(hazard, timeZone), hazard.note].filter(Boolean).join(' · ');
}

export const stageName = (stage: Stage) => `${stage.fromName} → ${stage.toName}`;

export const evidenceStatusLabel: Record<EvidenceStatus, string> = {
  checked: 'geprüft',
  stale: 'veraltet',
  unavailable: `${NOT_CHECKED} · Quelle nicht erreichbar`,
  unsupported: `${NOT_CHECKED} · Region nicht abgedeckt`,
  incompatible: `${NOT_CHECKED} · Datenversion nicht lesbar`,
};
