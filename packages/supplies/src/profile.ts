/** The hiker's own answers; every field is optional and kept per account. */
export interface Profile {
  experience?: 'beginner' | 'intermediate' | 'expert';
  fitness?: 'easy' | 'medium' | 'strong';
  surefooted?: 'yes' | 'unsure' | 'no';
  overnight?: 'never' | 'some' | 'often';
  winter?: 'none' | 'snowshoe' | 'trained';
  groupSize?: number;
  withKids?: 'no' | 'yes';
  home?: string;
  weightKg?: number;
  heightCm?: number;
  age?: number;
  sex?: 'm' | 'f' | 'x';
  diet?: 'omnivore' | 'vegetarian' | 'vegan';
  allergies?: string;
}

export interface Choice {
  value: string;
  label: string;
  hint?: string;
}

export type Question =
  | { id: keyof Profile; group: string; label: string; kind: 'choice'; options: Choice[] }
  | { id: keyof Profile; group: string; label: string; kind: 'number'; unit: string; min: number; max: number }
  | { id: keyof Profile; group: string; label: string; kind: 'text'; placeholder: string };

/** The profile questionnaire. The web form renders it, the API sanitizes against it and prompts read it. */
export const QUESTIONS: Question[] = [
  {
    id: 'experience',
    group: 'Erfahrung',
    label: 'Wie viel Bergerfahrung hast du?',
    kind: 'choice',
    options: [
      { value: 'beginner', label: 'Einsteiger', hint: 'markierte Wanderwege' },
      { value: 'intermediate', label: 'Fortgeschritten', hint: 'Bergwanderwege, steile Passagen' },
      { value: 'expert', label: 'Erfahren', hint: 'alpin, auch weglos' },
    ],
  },
  {
    id: 'fitness',
    group: 'Erfahrung',
    label: 'Was schaffst du an einem Tag gut?',
    kind: 'choice',
    options: [
      { value: 'easy', label: 'Gemütlich', hint: 'bis 4 h, 500 Hm' },
      { value: 'medium', label: 'Mittel', hint: 'bis 6 h, 1000 Hm' },
      { value: 'strong', label: 'Stark', hint: '8 h und mehr, 1500 Hm' },
    ],
  },
  {
    id: 'surefooted',
    group: 'Erfahrung',
    label: 'Bist du trittsicher und schwindelfrei?',
    kind: 'choice',
    options: [
      { value: 'yes', label: 'Ja' },
      { value: 'unsure', label: 'Unsicher' },
      { value: 'no', label: 'Nein' },
    ],
  },
  {
    id: 'overnight',
    group: 'Erfahrung',
    label: 'Wie oft hast du schon draußen übernachtet?',
    kind: 'choice',
    options: [
      { value: 'never', label: 'Noch nie' },
      { value: 'some', label: 'Ein paar Mal' },
      { value: 'often', label: 'Oft' },
    ],
  },
  {
    id: 'winter',
    group: 'Erfahrung',
    label: 'Erfahrung im Schnee?',
    kind: 'choice',
    options: [
      { value: 'none', label: 'Keine' },
      { value: 'snowshoe', label: 'Winterwandern', hint: 'Schneeschuh, Grödel' },
      { value: 'trained', label: 'Lawinenkurs', hint: 'mit Ausbildung' },
    ],
  },
  { id: 'groupSize', group: 'Gruppe', label: 'Wie viele Personen seid ihr meistens?', kind: 'number', unit: 'Personen', min: 1, max: 20 },
  {
    id: 'withKids',
    group: 'Gruppe',
    label: 'Sind Kinder dabei?',
    kind: 'choice',
    options: [
      { value: 'no', label: 'Nein' },
      { value: 'yes', label: 'Ja' },
    ],
  },
  { id: 'home', group: 'Gruppe', label: 'Von wo reist du an?', kind: 'text', placeholder: 'z. B. München' },
  { id: 'weightKg', group: 'Körper und Essen', label: 'Körpergewicht', kind: 'number', unit: 'kg', min: 30, max: 200 },
  { id: 'heightCm', group: 'Körper und Essen', label: 'Körpergröße', kind: 'number', unit: 'cm', min: 120, max: 230 },
  { id: 'age', group: 'Körper und Essen', label: 'Alter', kind: 'number', unit: 'Jahre', min: 10, max: 99 },
  {
    id: 'sex',
    group: 'Körper und Essen',
    label: 'Geschlecht (für den Grundumsatz)',
    kind: 'choice',
    options: [
      { value: 'f', label: 'Weiblich' },
      { value: 'm', label: 'Männlich' },
      { value: 'x', label: 'Keine Angabe' },
    ],
  },
  {
    id: 'diet',
    group: 'Körper und Essen',
    label: 'Wie isst du?',
    kind: 'choice',
    options: [
      { value: 'omnivore', label: 'Alles' },
      { value: 'vegetarian', label: 'Vegetarisch' },
      { value: 'vegan', label: 'Vegan' },
    ],
  },
  { id: 'allergies', group: 'Körper und Essen', label: 'Allergien oder Dinge, die du nicht isst', kind: 'text', placeholder: 'z. B. Nüsse, Laktose' },
];

export const QUESTION_GROUPS = [...new Set(QUESTIONS.map((q) => q.group))];

export function answeredCount(profile: Profile): number {
  return QUESTIONS.filter((q) => profile[q.id] != null && profile[q.id] !== '').length;
}

/** Keeps only known questions with valid values; input comes from the browser. */
export function sanitizeProfile(raw: unknown): Profile {
  const out: Record<string, string | number> = {};
  if (!raw || typeof raw !== 'object') return out;
  const src = raw as Record<string, unknown>;
  for (const q of QUESTIONS) {
    const v = src[q.id];
    if (q.kind === 'choice' && q.options.some((o) => o.value === v)) out[q.id] = v as string;
    if (q.kind === 'number' && typeof v === 'number' && Number.isFinite(v) && v >= q.min && v <= q.max) out[q.id] = Math.round(v * 10) / 10;
    if (q.kind === 'text' && typeof v === 'string' && v.trim()) out[q.id] = v.trim().slice(0, 200);
  }
  return out as Profile;
}

/** The profile as plain text for prompts. */
export function describeProfile(profile: Profile): string {
  const lines: string[] = [];
  for (const q of QUESTIONS) {
    const v = profile[q.id];
    if (v == null || v === '') continue;
    if (q.kind === 'choice') {
      const o = q.options.find((x) => x.value === v);
      if (o) lines.push(`- ${q.label} ${o.label}${o.hint ? ` (${o.hint})` : ''}`);
    } else if (q.kind === 'number') {
      lines.push(`- ${q.label}: ${v} ${q.unit}`);
    } else {
      lines.push(`- ${q.label}: ${v}`);
    }
  }
  return lines.length ? lines.join('\n') : '(keine Angaben)';
}

export function canEstimateEnergy(profile: Profile): boolean {
  return profile.weightKg != null && profile.heightCm != null;
}

/** What is missing for the energy estimate, in German, or null when complete. */
export function missingForEnergy(profile: Profile): string | null {
  const missing = [profile.weightKg == null ? 'Körpergewicht' : '', profile.heightCm == null ? 'Körpergröße' : ''].filter(Boolean);
  return missing.length ? `Für den Energiebedarf fehlen im Profil: ${missing.join(' und ')}.` : null;
}
