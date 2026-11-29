import type { FastifyInstance } from 'fastify';
import { toInstant } from '@wander/contracts';
import { isEmergency } from '@wander/offline/companion';
import type { PlanningConfig } from '../planning/providers.ts';

type AssistFetch = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

export interface OnlineAssistDeps {
  config: PlanningConfig;
  fetch: AssistFetch;
  now: () => number;
  /** Questions per client (account or IP) and 10 minutes. */
  maxPerWindow?: number;
  /** Questions per instance and hour, so a leaked link cannot burn the Gemini budget. */
  maxPerHour?: number;
}

const WINDOW_MS = 10 * 60_000;
const MAX_CONTEXT_CHARS = 14_000;
/** Keys that would reach Object.prototype when copied from untrusted JSON. */
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const BULKY_KEYS = new Set(['coordinates', 'geometry', 'track', 'tracks', 'samples', 'profile', 'points', 'polyline', 'elevations', 'bbox']);

/** The stored tour without geometry: names, stages, times, huts, hazards and sources fit in the prompt. */
export function tourContext(tour: unknown): string {
  const slim = (value: unknown, depth: number): unknown => {
    if (depth > 8) return undefined;
    if (Array.isArray(value)) {
      if (value.length > 0 && value.every((entry) => typeof entry === 'number' || Array.isArray(entry))) return undefined;
      return value.slice(0, 40).map((entry) => slim(entry, depth + 1));
    }
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = Object.create(null);
      for (const [key, entry] of Object.entries(value)) {
        if (BULKY_KEYS.has(key) || UNSAFE_KEYS.has(key)) continue;
        const kept = slim(entry, depth + 1);
        if (kept !== undefined) out[key] = kept;
      }
      return out;
    }
    return typeof value === 'string' ? value.slice(0, 400) : value;
  };
  const text = JSON.stringify(slim(tour, 0) ?? null);
  return text.length > MAX_CONTEXT_CHARS ? `${text.slice(0, MAX_CONTEXT_CHARS)}…` : text;
}

const PROMPT = (question: string, lang: 'de' | 'en', context: string) => `You answer one question from a hiker on a multi-day tour, as a short note in ${lang === 'de' ? 'German' : 'English'}.
Rules:
- At most 4 short sentences, plain text, no lists, no markdown.
- Use the stored tour below for anything about this route; say when the tour data does not contain the answer.
- General hiking knowledge is fine, but never judge whether something is safe, never call anything "safe" or "sicher", and never tell the hiker to continue or to turn back. If asked, say you cannot judge that and point to the local hut warden, guide or the official bulletin.
- Never give medical instructions. In an emergency the hiker must call 112.
Stored tour (JSON, geometry removed):
${context}
Question: ${question}`;

/** Drops any sentence that calls something safe; Wander never makes that judgement. */
export function withoutSafetyClaims(text: string, lang: 'de' | 'en'): string {
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/);
  const kept = sentences.filter((sentence) => !/\b(safe|safely|safety|sicher|ungefährlich|unbedenklich)\b/i.test(sentence));
  const fallback = lang === 'de'
    ? 'Ob etwas sicher ist, kann Wander nicht beurteilen. Frag die Hütte, einen Bergführer oder das offizielle Bulletin.'
    : 'Wander cannot judge whether something is safe. Ask the hut warden, a guide or the official bulletin.';
  return kept.length === sentences.length ? kept.join(' ') : [...kept, fallback].join(' ');
}

export function registerOnlineAssistRoutes(app: FastifyInstance, deps: OnlineAssistDeps): void {
  const perClient = new Map<string, number[]>();
  let hourly: number[] = [];
  const maxPerWindow = deps.maxPerWindow ?? 8;
  const maxPerHour = deps.maxPerHour ?? 300;

  app.post<{ Body: { question?: unknown; lang?: unknown; tour?: unknown } }>('/companion/ask-online', { bodyLimit: 8 * 1024 * 1024 }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    const question = typeof request.body?.question === 'string' ? request.body.question.replace(/\s+/g, ' ').trim().slice(0, 500) : '';
    const lang = request.body?.lang === 'de' ? 'de' : 'en';
    if (!question) return reply.code(400).send({ error: 'invalid_question', message: 'Ask a question first.' });
    // Emergencies never go online: the 112 view opens on the device.
    if (isEmergency(question)) return reply.send({ emergency: true });
    const key = deps.config.geminiKey;
    if (!key) return reply.code(503).send({ error: 'not_configured', message: 'Online answers are not configured on this server.' });
    const at = deps.now();
    const client = request.account?.id ?? request.ip;
    const recent = (perClient.get(client) ?? []).filter((time) => at - time < WINDOW_MS);
    hourly = hourly.filter((time) => at - time < 60 * 60_000);
    if (recent.length >= maxPerWindow || hourly.length >= maxPerHour) {
      return reply.code(429).send({ error: 'rate_limited', message: 'Too many online questions. Try again in a few minutes.' });
    }
    perClient.set(client, [...recent, at]);
    hourly.push(at);
    const model = deps.config.geminiModel;
    try {
      const response = await deps.fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: PROMPT(question, lang, tourContext(request.body?.tour ?? null)) }] }],
          generationConfig: { temperature: 0.2, ...(/^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: 'low' } } : {}) },
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) return reply.code(502).send({ error: 'upstream', message: `Gemini answered ${response.status}.` });
      const body = (await response.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[] };
      const text = (body.candidates?.[0]?.content?.parts ?? []).filter((part) => !part.thought).map((part) => part.text ?? '').join(' ').trim();
      if (!text) return reply.code(502).send({ error: 'empty', message: 'Gemini gave no answer.' });
      return reply.send({ answer: withoutSafetyClaims(text, lang).slice(0, 900), model, checkedAt: toInstant(deps.now()) });
    } catch {
      return reply.code(504).send({ error: 'timeout', message: 'Gemini did not answer in time.' });
    }
  });
}
