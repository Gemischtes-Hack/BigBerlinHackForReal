import type { BriefingFact, BriefingLang, BriefingSentence } from './model.ts';

export const MAX_BRIEFING_CHARS = 1800;
const MAX_SENTENCES = 16;

/** Words that reassure. A briefing never calls a tour or a stretch safe. */
const REASSURING =
  /(?<![\p{L}\d])(sicher|sichere[nmrs]?|sicherheit|ungefährlich\p{L}*|gefahrlos\p{L}*|risikolos\p{L}*|unbedenklich\p{L}*|harmlos\p{L}*|garantiert\p{L}*|bedenkenlos\p{L}*|problemlos\p{L}*|safe|safer|safely|safety|harmless|risk-free|riskless|guarantee\p{L}*|no problem)(?![\p{L}\d])/iu;

const SPELLED: Record<BriefingLang, RegExp> = {
  de: /(?<![\p{L}])(null|zwei|drei|vier|fünf|sechs|sieben|acht|neun|zehn|elf|zwölf|zwanzig|dreißig|vierzig|fünfzig|hundert|tausend|halbe?|viertel|dutzend)(?![\p{L}])/giu,
  en: /(?<![\p{L}])(zero|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|hundred|thousand|half|quarter|dozen)(?![\p{L}])/giu,
};

const NUMBER = /(?<![\p{L}\d])[-−]?\d+(?:[.,:/]\d+)*/gu;

/** Number, time or date as comparable text: "07:05" → "7:5", "1,5" → "1.5", "−3" → "-3". */
function normalize(token: string): string {
  const unsigned = token.replace('−', '-').replace(/,/g, '.');
  const sign = unsigned.startsWith('-') ? '-' : '';
  const body = sign ? unsigned.slice(1) : unsigned;
  return sign + body.replace(/\d+/g, (part) => String(Number(part)));
}

export const numbersIn = (text: string): string[] => [...text.matchAll(NUMBER)].map((match) => normalize(match[0]));
const wordsIn = (text: string, lang: BriefingLang): string[] => [...text.toLowerCase().matchAll(SPELLED[lang])].map((match) => match[0]);

export type Validation = { ok: true; sentences: BriefingSentence[] } | { ok: false; reason: string };

/**
 * Accepts rephrased sentences only when they say nothing the facts do not:
 * every number, time and date in a sentence appears in the facts it cites,
 * every required fact is cited, and nothing reassures.
 */
export function validateSentences(raw: unknown, facts: readonly BriefingFact[], lang: BriefingLang): Validation {
  const list = (raw as { sentences?: unknown } | null)?.sentences;
  if (!Array.isArray(list) || list.length === 0) return { ok: false, reason: 'no sentences' };
  if (list.length > MAX_SENTENCES) return { ok: false, reason: `${list.length} sentences` };
  const byId = new Map(facts.map((fact) => [fact.id, fact]));
  const cited = new Set<string>();
  const sentences: BriefingSentence[] = [];
  for (const [index, entry] of list.entries()) {
    const text = typeof entry?.text === 'string' ? entry.text.replace(/\s+/g, ' ').trim() : '';
    const ids: unknown = entry?.factIds;
    if (!text) return { ok: false, reason: `sentence ${index + 1} is empty` };
    if (!Array.isArray(ids) || ids.length === 0 || !ids.every((id) => typeof id === 'string' && byId.has(id))) {
      return { ok: false, reason: `sentence ${index + 1} cites no known facts` };
    }
    const sourceText = (ids as string[]).map((id) => byId.get(id)!.text).join(' ');
    const allowed = new Set(numbersIn(sourceText));
    const invented = numbersIn(text).filter((token) => !allowed.has(token));
    if (invented.length) return { ok: false, reason: `sentence ${index + 1} has unsupported numbers: ${invented.join(', ')}` };
    const allowedWords = new Set(wordsIn(sourceText, lang));
    const spelled = wordsIn(text, lang).filter((word) => !allowedWords.has(word));
    if (spelled.length) return { ok: false, reason: `sentence ${index + 1} spells out numbers: ${spelled.join(', ')}` };
    const reassuring = REASSURING.exec(text);
    if (reassuring && !REASSURING.test(sourceText)) return { ok: false, reason: `sentence ${index + 1} reassures ("${reassuring[0]}")` };
    for (const id of ids as string[]) cited.add(id);
    sentences.push({ text, factIds: [...new Set(ids as string[])] });
  }
  const missing = facts.filter((fact) => fact.required && !cited.has(fact.id)).map((fact) => fact.id);
  if (missing.length) return { ok: false, reason: `required facts missing: ${missing.join(', ')}` };
  const length = sentences.reduce((total, sentence) => total + sentence.text.length + 1, 0);
  if (length > MAX_BRIEFING_CHARS) return { ok: false, reason: `${length} characters` };
  return { ok: true, sentences };
}

/** True when a text contains a reassuring word; used to guard the template too. */
export const reassures = (text: string): boolean => REASSURING.test(text);
