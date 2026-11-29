import type { Tour } from '@wander/contracts';
import { briefingSources, buildBriefingFacts } from './facts.ts';
import { BRIEFING_SCHEMA, CLOSING, type BriefingFact, type BriefingLang, type BriefingSentence, type BriefingSource, type BulletinSummary, type TourBriefing } from './model.ts';
import { MAX_BRIEFING_CHARS } from './validate.ts';

export interface PreparedBriefing {
  lang: BriefingLang;
  facts: BriefingFact[];
  sources: BriefingSource[];
}

export function prepareBriefing(tour: Tour, options: { lang: BriefingLang; now: string; bulletin?: BulletinSummary | undefined }): PreparedBriefing {
  const facts = buildBriefingFacts(tour, options);
  return { lang: options.lang, facts, sources: briefingSources(tour, facts, options.now, options.bulletin) };
}

/** The deterministic briefing: each fact as written. */
export const templateSentences = (facts: readonly BriefingFact[]): BriefingSentence[] => facts.map((fact) => ({ text: fact.text, factIds: [fact.id] }));

export function assembleBriefing(
  tour: Tour,
  prepared: PreparedBriefing,
  result: { generatedAt: string; sentences: BriefingSentence[]; method: 'gemini' | 'template'; model: string | null; fallbackReason: string | null },
): TourBriefing {
  const closing = CLOSING[prepared.lang];
  return {
    schema: BRIEFING_SCHEMA,
    tourId: tour.id,
    tourTitle: tour.title,
    lang: prepared.lang,
    timeZone: tour.timeZone,
    synthetic: tour.synthetic,
    generatedAt: result.generatedAt,
    dataAsOf: tour.generatedAt,
    method: result.method,
    model: result.model,
    fallbackReason: result.fallbackReason,
    text: [...result.sentences.map((sentence) => sentence.text), closing].join(' '),
    sentences: result.sentences,
    closing,
    facts: prepared.facts,
    sources: prepared.sources,
  };
}

/** Instructions for a model that may only rephrase the numbered facts. */
export function rephrasePrompt(prepared: PreparedBriefing): { system: string; prompt: string } {
  const de = prepared.lang === 'de';
  const system = [
    `You turn numbered facts about a saved hiking tour into a short spoken briefing in ${de ? 'German (informal "du")' : 'English'}.`,
    'Rules that are never broken:',
    '- Use only the facts. Add no information, no advice, no judgement and no recommendation.',
    '- Copy every number, time and date exactly as written in the facts, in digits. Never spell numbers out and never round or convert them.',
    '- Never call the tour, a stretch or the weather safe, harmless, unproblematic or guaranteed (German: sicher, ungefährlich, harmlos, problemlos, garantiert).',
    '- Cite in factIds every fact a sentence uses. Every fact marked required must be cited at least once.',
    '- Keep hazards, gaps and "not checked" facts; you may merge or shorten other facts or leave optional ones out.',
    `- At most 12 sentences, about 1000 and never more than ${MAX_BRIEFING_CHARS} characters in total, natural to read aloud, overview first.`,
  ].join('\n');
  const prompt = `Facts (JSON):\n${JSON.stringify(prepared.facts.map(({ id, required, topic, text }) => ({ id, required, topic, text })))}`;
  return { system, prompt };
}

/** Structured output for the rephrasing call (Gemini responseSchema subset). */
export const REPHRASE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    sentences: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { text: { type: 'STRING' }, factIds: { type: 'ARRAY', items: { type: 'STRING' } } },
        required: ['text', 'factIds'],
      },
    },
  },
  required: ['sentences'],
} as const;

/** Text chunks for a speech service with a per-request limit, split at sentence ends. */
export function speechChunks(text: string, limit = 600): string[] {
  // A sentence ends at . ! ? before a capital; "10.10. um" and "1.5 km" stay whole.
  const sentences = text.split(/(?<=[.!?]["“”)]?)\s+(?=[\p{Lu}"„])/u).map((part) => part.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = '';
  for (const sentence of sentences) {
    const pieces = sentence.length > limit ? sentence.match(new RegExp(`.{1,${limit}}(?:\\s|$)`, 'g'))!.map((p) => p.trim()) : [sentence];
    for (const piece of pieces) {
      if (current && current.length + 1 + piece.length > limit) {
        chunks.push(current);
        current = piece;
      } else current = current ? `${current} ${piece}` : piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
