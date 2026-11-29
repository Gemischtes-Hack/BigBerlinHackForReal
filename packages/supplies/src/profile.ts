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
    group: 'Experience',
    label: 'How much mountain experience do you have?',
    kind: 'choice',
    options: [
      { value: 'beginner', label: 'Beginner', hint: 'marked hiking trails' },
      { value: 'intermediate', label: 'Intermediate', hint: 'mountain trails, steep sections' },
      { value: 'expert', label: 'Experienced', hint: 'alpine, also off-trail' },
    ],
  },
  {
    id: 'fitness',
    group: 'Experience',
    label: 'What can you manage comfortably in a day?',
    kind: 'choice',
    options: [
      { value: 'easy', label: 'Easy', hint: 'up to 4 h, 500 m up' },
      { value: 'medium', label: 'Medium', hint: 'up to 6 h, 1000 m up' },
      { value: 'strong', label: 'Strong', hint: '8 h or more, 1500 m up' },
    ],
  },
  {
    id: 'surefooted',
    group: 'Experience',
    label: 'Are you sure-footed and free of vertigo?',
    kind: 'choice',
    options: [
      { value: 'yes', label: 'Yes' },
      { value: 'unsure', label: 'Not sure' },
      { value: 'no', label: 'No' },
    ],
  },
  {
    id: 'overnight',
    group: 'Experience',
    label: 'How often have you spent a night outdoors?',
    kind: 'choice',
    options: [
      { value: 'never', label: 'Never' },
      { value: 'some', label: 'A few times' },
      { value: 'often', label: 'Often' },
    ],
  },
  {
    id: 'winter',
    group: 'Experience',
    label: 'Experience in snow?',
    kind: 'choice',
    options: [
      { value: 'none', label: 'None' },
      { value: 'snowshoe', label: 'Winter hiking', hint: 'snowshoes, microspikes' },
      { value: 'trained', label: 'Avalanche course', hint: 'trained' },
    ],
  },
  { id: 'groupSize', group: 'Group', label: 'How many of you usually go?', kind: 'number', unit: 'people', min: 1, max: 20 },
  {
    id: 'withKids',
    group: 'Group',
    label: 'Are children coming?',
    kind: 'choice',
    options: [
      { value: 'no', label: 'No' },
      { value: 'yes', label: 'Yes' },
    ],
  },
  { id: 'home', group: 'Group', label: 'Where do you travel from?', kind: 'text', placeholder: 'e.g. Munich' },
  { id: 'weightKg', group: 'Body and food', label: 'Body weight', kind: 'number', unit: 'kg', min: 30, max: 200 },
  { id: 'heightCm', group: 'Body and food', label: 'Height', kind: 'number', unit: 'cm', min: 120, max: 230 },
  { id: 'age', group: 'Body and food', label: 'Age', kind: 'number', unit: 'years', min: 10, max: 99 },
  {
    id: 'sex',
    group: 'Body and food',
    label: 'Sex (for basal metabolic rate)',
    kind: 'choice',
    options: [
      { value: 'f', label: 'Female' },
      { value: 'm', label: 'Male' },
      { value: 'x', label: 'Prefer not to say' },
    ],
  },
  {
    id: 'diet',
    group: 'Body and food',
    label: 'How do you eat?',
    kind: 'choice',
    options: [
      { value: 'omnivore', label: 'Everything' },
      { value: 'vegetarian', label: 'Vegetarian' },
      { value: 'vegan', label: 'Vegan' },
    ],
  },
  { id: 'allergies', group: 'Body and food', label: 'Allergies or foods you avoid', kind: 'text', placeholder: 'e.g. nuts, lactose' },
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
  return lines.length ? lines.join('\n') : '(no answers)';
}

export function canEstimateEnergy(profile: Profile): boolean {
  return profile.weightKg != null && profile.heightCm != null;
}

/** What is missing for the energy estimate, or null when complete. */
export function missingForEnergy(profile: Profile): string | null {
  const missing = [profile.weightKg == null ? 'body weight' : '', profile.heightCm == null ? 'height' : ''].filter(Boolean);
  return missing.length ? `To estimate energy needs, your profile is missing: ${missing.join(' and ')}.` : null;
}
