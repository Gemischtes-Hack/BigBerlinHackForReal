import { localTime, type HazardCategory } from '@wander/contracts';
import type { BriefingLang } from './model.ts';

/**
 * Number formats the validator can compare: no thousands separators,
 * a decimal comma in German and a point in English, 24-hour times.
 */
export function decimal(value: number, lang: BriefingLang, digits = 1): string {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(digits).replace(/0+$/, '');
  return lang === 'de' ? text.replace('.', ',') : text;
}

export const km = (metres: number, lang: BriefingLang) => `${decimal(metres / 1000, lang)} km`;
export const metres = (value: number) => `${Math.round(value)} m`;
export const clock = (instant: string, timeZone: string) => localTime(instant, timeZone).time;
export const localDate = (instant: string, timeZone: string) => localTime(instant, timeZone).date;

/** "Samstag, 10.10." or "Saturday 10/10" in the tour's zone. */
export function day(instant: string, timeZone: string, lang: BriefingLang): string {
  const weekday = new Intl.DateTimeFormat(lang === 'de' ? 'de-DE' : 'en-GB', { timeZone, weekday: 'long' }).format(new Date(instant));
  const [, month, date] = localDate(instant, timeZone).split('-');
  return lang === 'de' ? `${weekday}, ${date}.${month}.` : `${weekday} ${date}/${month}`;
}

/** Day and time, e.g. "Freitag, 09.10. um 17:00" or "Friday 09/10 at 17:00". */
export const when = (instant: string, timeZone: string, lang: BriefingLang) =>
  `${day(instant, timeZone, lang)} ${lang === 'de' ? 'um' : 'at'} ${clock(instant, timeZone)}`;

export function duration(minutes: number, lang: BriefingLang): string {
  const total = Math.round(Math.abs(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const h = lang === 'de' ? (hours === 1 ? 'Stunde' : 'Stunden') : hours === 1 ? 'hour' : 'hours';
  const m = lang === 'de' ? (rest === 1 ? 'Minute' : 'Minuten') : rest === 1 ? 'minute' : 'minutes';
  if (hours === 0) return `${rest} ${m}`;
  return rest === 0 ? `${hours} ${h}` : `${hours} ${h} ${rest} ${m}`;
}

export const CATEGORY: Record<HazardCategory, Record<BriefingLang, string>> = {
  steep_trail: { de: 'steiler Weg', en: 'steep trail' },
  exposure: { de: 'Ausgesetztheit', en: 'exposure' },
  via_ferrata: { de: 'Klettersteig', en: 'via ferrata' },
  glacier: { de: 'Gletscher', en: 'glacier' },
  scree: { de: 'Geröll', en: 'scree' },
  storm: { de: 'Sturm', en: 'storm' },
  lightning: { de: 'Gewitter', en: 'lightning' },
  heat: { de: 'Hitze', en: 'heat' },
  cold: { de: 'Kälte', en: 'cold' },
  fog: { de: 'Nebel', en: 'fog' },
  darkness: { de: 'Dunkelheit', en: 'darkness' },
  recent_snow: { de: 'Neuschnee', en: 'recent snow' },
  rain_on_snow: { de: 'Regen auf Schnee', en: 'rain on snow' },
  icing: { de: 'Vereisung', en: 'icing' },
};

export const KIND: Record<string, Record<BriefingLang, string>> = {
  route: { de: 'Route', en: 'Route' },
  terrain: { de: 'Gelände', en: 'Terrain' },
  weather: { de: 'Wetter', en: 'Weather' },
  daylight: { de: 'Tageslicht', en: 'Daylight' },
  avalanche_bulletin: { de: 'Lawinenbulletin', en: 'Avalanche bulletin' },
  place: { de: 'Orte', en: 'Places' },
};
