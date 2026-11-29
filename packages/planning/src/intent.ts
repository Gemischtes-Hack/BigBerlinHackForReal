/**
 * Planning intent: every field carries whether the user said it (explicit)
 * or the system filled it in (angenommen). The UI shows the latter as "angenommen".
 */
export type FieldSource = 'explicit' | 'angenommen';

export interface Field<T> {
  value: T;
  source: FieldSource;
}

export type Transport = 'oepnv' | 'auto' | 'egal';

export interface Intent {
  region: Field<string>;
  /** Local date of the route, YYYY-MM-DD. */
  date: Field<string>;
  lengthKm: Field<number>;
  ascentM: Field<number>;
  loop: Field<boolean>;
  transport: Field<Transport>;
  dog: Field<boolean>;
  /** Named places the route must visit (huts, lakes, summits), in order. */
  destinations: Field<string[]>;
  /** Number of hiking days, 1–14. Length and ascent are per day. */
  days: Field<number>;
  /** People hiking together, 1–20. */
  groupSize: Field<number>;
  /** Children in the group: no exposed paths, shorter days. */
  children: Field<boolean>;
}

export const INTENT_KEYS = ['region', 'date', 'days', 'groupSize', 'children', 'lengthKm', 'ascentM', 'loop', 'transport', 'dog', 'destinations'] as const;

export const MAX_DAYS = 14;
export const MAX_GROUP = 20;
export type IntentKey = (typeof INTENT_KEYS)[number];

/** Raw extraction output (from Gemini or the rule fallback). Missing keys are assumptions. */
export type RawIntent = { [K in IntentKey]?: Intent[K]['value'] | null };

export function nextSaturday(todayIso: string): string {
  const d = new Date(`${todayIso}T12:00:00Z`);
  const add = (6 - d.getUTCDay() + 7) % 7 || 7;
  d.setUTCDate(d.getUTCDate() + add);
  return d.toISOString().slice(0, 10);
}

export function defaults(todayIso: string): { [K in IntentKey]: Intent[K]['value'] } {
  return {
    region: 'Tegernsee',
    date: nextSaturday(todayIso),
    lengthKm: 12,
    ascentM: 500,
    loop: true,
    transport: 'egal',
    dog: false,
    destinations: [],
    days: 1,
    groupSize: 1,
    children: false,
  };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

function valid(key: IntentKey, value: unknown): boolean {
  switch (key) {
    case 'region':
      return typeof value === 'string' && value.trim().length > 0 && value.length < 120;
    case 'date':
      return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value));
    case 'lengthKm':
    case 'ascentM':
      return typeof value === 'number' && Number.isFinite(value) && value > 0;
    case 'days':
    case 'groupSize':
      return typeof value === 'number' && Number.isFinite(value) && value >= 1;
    case 'loop':
    case 'dog':
    case 'children':
      return typeof value === 'boolean';
    case 'transport':
      return value === 'oepnv' || value === 'auto' || value === 'egal';
    case 'destinations':
      return Array.isArray(value) && value.every((v) => typeof v === 'string');
  }
}

/** Merges an extraction with defaults; anything missing or invalid becomes "angenommen". */
export function normalizeIntent(raw: RawIntent, todayIso: string): Intent {
  const base = defaults(todayIso);
  const out = {} as Record<IntentKey, Field<unknown>>;
  for (const key of INTENT_KEYS) {
    const v = raw[key];
    out[key] = v !== undefined && v !== null && valid(key, v) ? { value: v, source: 'explicit' } : { value: base[key], source: 'angenommen' };
  }
  const intent = out as unknown as Intent;
  intent.lengthKm.value = clamp(intent.lengthKm.value, 1, 60);
  intent.ascentM.value = clamp(intent.ascentM.value, 0, 3000);
  intent.days.value = clamp(Math.round(intent.days.value), 1, MAX_DAYS);
  intent.groupSize.value = clamp(Math.round(intent.groupSize.value), 1, MAX_GROUP);
  const region = intent.region.value.trim().toLowerCase();
  // The region is the start area, not a stop; extractors sometimes repeat it as a destination.
  intent.destinations.value = intent.destinations.value
    .map((d) => d.trim())
    .filter((d) => d && d.toLowerCase() !== region)
    .slice(0, 4);
  if (intent.destinations.value.length === 0) intent.destinations.source = raw.destinations ? 'explicit' : 'angenommen';
  return intent;
}

/** Fills fields an older client did not send (e.g. days) with assumed defaults. */
export function completeIntent(intent: Partial<Intent>, todayIso: string): Intent {
  const base = defaults(todayIso);
  const out = { ...intent } as Record<IntentKey, Field<unknown>>;
  for (const key of INTENT_KEYS) if (!out[key] || typeof out[key] !== 'object') out[key] = { value: base[key], source: 'angenommen' };
  return out as unknown as Intent;
}

/**
 * Applies values the hiker set explicitly in the form (days, group, start date).
 * They win over the sentence and are always "explicit".
 */
export function withOverrides(intent: Intent, overrides: TripOverrides | undefined): Intent {
  if (!overrides) return intent;
  const next = { ...intent };
  if (overrides.days !== undefined && valid('days', overrides.days)) next.days = { value: clamp(Math.round(overrides.days), 1, MAX_DAYS), source: 'explicit' };
  if (overrides.groupSize !== undefined && valid('groupSize', overrides.groupSize)) {
    next.groupSize = { value: clamp(Math.round(overrides.groupSize), 1, MAX_GROUP), source: 'explicit' };
  }
  if (overrides.children !== undefined && typeof overrides.children === 'boolean') next.children = { value: overrides.children, source: 'explicit' };
  if (overrides.startDate !== undefined && valid('date', overrides.startDate)) next.date = { value: overrides.startDate, source: 'explicit' };
  // A group with children counts at least two people.
  if (next.children.value && next.groupSize.value < 2) next.groupSize = { value: 2, source: next.groupSize.source === 'explicit' ? 'explicit' : 'angenommen' };
  return next;
}

/** Explicit trip fields from the planning form; anything unset is read from the sentence. */
export interface TripOverrides {
  days?: number;
  groupSize?: number;
  children?: boolean;
  /** YYYY-MM-DD */
  startDate?: string;
}

/** Optional hiker profile from the profile store. Free text values are passed on as given. */
export interface HikerProfile {
  experience?: string;
  fitness?: string;
  surefooted?: boolean;
}

const WORD_NUMBERS: Record<string, number> = {
  ein: 1, eine: 1, einen: 1, einem: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7, acht: 8, neun: 9, zehn: 10, elf: 11, zwölf: 12,
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
};
const GROUP_WORDS: Record<string, number> = { zweit: 2, dritt: 3, viert: 4, fünft: 5, sechst: 6, siebt: 7, acht: 8, neunt: 9, zehnt: 10 };
const toCount = (s: string): number | null => (/^\d+$/.test(s) ? Number(s) : (WORD_NUMBERS[s] ?? null));

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const num = (s: string) => Number(s.replace(',', '.'));

/**
 * Rule-based fallback used when Gemini is unavailable. It only reads what is
 * literally in the sentence; everything else stays an assumption.
 */
export function ruleIntent(sentence: string, todayIso: string): RawIntent {
  const s = sentence.toLowerCase();
  const raw: RawIntent = {};
  const km = s.match(new RegExp(`${NUM}\\s*(?:km|kilometer|kilometre)`));
  if (km?.[1]) raw.lengthKm = num(km[1]);
  const hm = s.match(new RegExp(`${NUM}\\s*(?:hm|höhenmeter|m aufstieg|m (?:of )?(?:ascent|climb|elevation gain))`));
  if (hm?.[1]) raw.ascentM = num(hm[1]);
  if (/rundweg|rundtour|runde|zurück zum start|\bloop\b|round trip|circular|back to the start/.test(s)) raw.loop = true;
  else if (/streckenwanderung|von .+ nach |\bfrom .+ to /.test(s)) raw.loop = false;
  if (/\bhund\b|mit hund|\bdog\b/.test(s)) raw.dog = true;
  if (/öffentlich|öpnv|bahn|zug|bus\b|public transport|\btrain\b/.test(s)) raw.transport = 'oepnv';
  else if (/\bauto\b|parkplatz|\bcar\b|parking/.test(s)) raw.transport = 'auto';
  if (/morgen|tomorrow/.test(s)) {
    const d = new Date(`${todayIso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    raw.date = d.toISOString().slice(0, 10);
  }
  const count = String.raw`(\d+|ein|eine|einen|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf)`;
  const en = String.raw`\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)`;
  const days = s.match(new RegExp(`${count}[\\s-]*(?:tage|tag\\b|tägig|tages)`)) ?? s.match(new RegExp(`${en}[\\s-]*days?\\b`));
  if (days?.[1] && toCount(days[1])) raw.days = toCount(days[1]);
  else if (/wochenende|weekend/.test(s)) raw.days = 2;
  else if (/tageswanderung|tagestour|day hike|day trip|day tour/.test(s)) raw.days = 1;
  const nights = s.match(new RegExp(`${count}\\s*(?:nächte|nacht|übernachtung)`)) ?? s.match(new RegExp(`${en}\\s*nights?\\b`));
  if (!raw.days && nights?.[1] && toCount(nights[1])) raw.days = (toCount(nights[1]) as number) + 1;
  const group = s.match(/zu\s*(zweit|dritt|viert|fünft|sechst|siebt|acht|neunt|zehnt)/);
  if (group?.[1]) raw.groupSize = GROUP_WORDS[group[1]] ?? null;
  const people = s.match(new RegExp(`${count}\\s*(?:personen|leute|erwachsene|wanderer)`))
    ?? s.match(new RegExp(`${en}\\s*(?:people|persons|adults|hikers|of us)\\b`)) ?? s.match(new RegExp(`(?:group of|for)\\s+${en}\\b(?!\\s*(?:days?|nights?|km|hours?|h)\\b)`));
  if (people?.[1] && toCount(people[1])) raw.groupSize = toCount(people[1]);
  const kids = s.match(new RegExp(`(?:mit\\s+)?${count}?\\s*(?:kindern|kinder|kind)\\b`)) ?? s.match(new RegExp(`(?:with\\s+)?(?:${en})?\\s*(?:children|kids|child|kid)\\b`));
  if (kids && !/(?:ohne|keine)\s+kinder|(?:without|no)\s+(?:children|kids)/.test(s)) {
    raw.children = true;
    const n = kids[1] ? toCount(kids[1]) : undefined;
    if (n) raw.groupSize = Math.max(raw.groupSize ?? 1, n) + (raw.groupSize ? 0 : 1);
  }
  if (!raw.groupSize && /\bzu zweit\b|\bmit (?:meiner|meinem) (?:freundin|freund|frau|mann|partner|partnerin)\b|\bwith my (?:girlfriend|boyfriend|wife|husband|partner|friend)\b/.test(s)) raw.groupSize = 2;
  if (/\ballein\b|\bsolo\b|\balone\b|\bon my own\b/.test(s)) raw.groupSize = 1;
  const iso = s.match(/(\d{4}-\d{2}-\d{2})/);
  if (iso?.[1]) raw.date = iso[1];
  const region = sentence.match(/(?:am|an der|in der|im|in|bei|um)\s+([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/)
    ?? sentence.match(/\b(?:in|near|around|from|at)\s+(?:the\s+)?([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/);
  if (region?.[1]) raw.region = region[1];
  const dest = [
    ...[...sentence.matchAll(/([A-ZÄÖÜ][\wäöüß-]*(?:hütte|alm|see|spitze|kopf|berg))/g)].map((m) => m[1] as string),
    ...[...sentence.matchAll(/\b(?:to|via)\s+(?:the\s+)?([A-ZÄÖÜ][\wäöüß-]+(?:\s+(?:Hut|Lake|Pass|Peak))?)/g)].map((m) => m[1] as string),
  ];
  if (dest.length) raw.destinations = [...new Set(dest)].filter((d) => d !== raw.region);
  return raw;
}
