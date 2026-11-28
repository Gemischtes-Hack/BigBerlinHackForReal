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
}

export const INTENT_KEYS = ['region', 'date', 'lengthKm', 'ascentM', 'loop', 'transport', 'dog', 'destinations'] as const;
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
    case 'loop':
    case 'dog':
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
  const region = intent.region.value.trim().toLowerCase();
  // The region is the start area, not a stop; extractors sometimes repeat it as a destination.
  intent.destinations.value = intent.destinations.value
    .map((d) => d.trim())
    .filter((d) => d && d.toLowerCase() !== region)
    .slice(0, 4);
  if (intent.destinations.value.length === 0) intent.destinations.source = raw.destinations ? 'explicit' : 'angenommen';
  return intent;
}

const NUM = String.raw`(\d+(?:[.,]\d+)?)`;
const num = (s: string) => Number(s.replace(',', '.'));

/**
 * Rule-based fallback used when Gemini is unavailable. It only reads what is
 * literally in the sentence; everything else stays an assumption.
 */
export function ruleIntent(sentence: string, todayIso: string): RawIntent {
  const s = sentence.toLowerCase();
  const raw: RawIntent = {};
  const km = s.match(new RegExp(`${NUM}\\s*(?:km|kilometer)`));
  if (km?.[1]) raw.lengthKm = num(km[1]);
  const hm = s.match(new RegExp(`${NUM}\\s*(?:hm|höhenmeter|m aufstieg)`));
  if (hm?.[1]) raw.ascentM = num(hm[1]);
  if (/rundweg|rundtour|runde|zurück zum start/.test(s)) raw.loop = true;
  else if (/streckenwanderung|von .+ nach /.test(s)) raw.loop = false;
  if (/\bhund\b|mit hund/.test(s)) raw.dog = true;
  if (/öffentlich|öpnv|bahn|zug|bus\b/.test(s)) raw.transport = 'oepnv';
  else if (/\bauto\b|parkplatz/.test(s)) raw.transport = 'auto';
  if (/morgen/.test(s)) {
    const d = new Date(`${todayIso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + 1);
    raw.date = d.toISOString().slice(0, 10);
  }
  const iso = s.match(/(\d{4}-\d{2}-\d{2})/);
  if (iso?.[1]) raw.date = iso[1];
  const region = sentence.match(/(?:am|an der|in der|im|in|bei|um)\s+([A-ZÄÖÜ][\wäöüß-]+(?:\s+[A-ZÄÖÜ][\wäöüß-]+)?)/);
  if (region?.[1]) raw.region = region[1];
  const dest = [...sentence.matchAll(/([A-ZÄÖÜ][\wäöüß-]*(?:hütte|alm|see|spitze|kopf|berg))/g)].map((m) => m[1] as string);
  if (dest.length) raw.destinations = [...new Set(dest)].filter((d) => d !== raw.region);
  return raw;
}
