import type { SearchResult } from '@wander/supplies';
import type { Fetch, PlanningConfig } from '../planning/providers.ts';

/** Token use of one Gemini call. */
export interface Usage {
  inputTokens: number;
  outputTokens: number;
}

/** Gemini `responseSchema` (OpenAPI subset). */
export type Schema =
  | { type: 'STRING'; enum?: readonly string[]; description?: string; nullable?: boolean }
  | { type: 'NUMBER' | 'INTEGER' | 'BOOLEAN'; description?: string; nullable?: boolean }
  | { type: 'ARRAY'; items: Schema; description?: string }
  | { type: 'OBJECT'; properties: Record<string, Schema>; required?: string[]; description?: string };

export const S = {
  str: (description?: string, values?: readonly string[]): Schema => ({ type: 'STRING', ...(values ? { enum: values } : {}), ...(description ? { description } : {}) }),
  num: (description?: string, nullable = false): Schema => ({ type: 'NUMBER', ...(description ? { description } : {}), ...(nullable ? { nullable } : {}) }),
  bool: (description?: string): Schema => ({ type: 'BOOLEAN', ...(description ? { description } : {}) }),
  arr: (items: Schema, description?: string): Schema => ({ type: 'ARRAY', items, ...(description ? { description } : {}) }),
  obj: (properties: Record<string, Schema>, optional: string[] = []): Schema => ({
    type: 'OBJECT',
    properties,
    required: Object.keys(properties).filter((k) => !optional.includes(k)),
  }),
};

const signal = (parent: AbortSignal, ms: number) => AbortSignal.any([parent, AbortSignal.timeout(ms)]);

/**
 * One Gemini call with structured JSON output (`responseMimeType` +
 * `responseSchema`). Same REST pattern and key handling as planning.
 */
export async function geminiJson(
  cfg: PlanningConfig,
  f: Fetch,
  request: { system: string; prompt: string; schema: Schema; timeoutMs: number; temperature?: number; thinking?: 'minimal' | 'low' | 'medium' | 'high' },
  abort: AbortSignal,
): Promise<{ data: unknown; usage: Usage }> {
  if (!cfg.geminiKey) throw new Error('Gemini nicht konfiguriert');
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${cfg.geminiModel}:generateContent`;
  const call = (thinking: boolean) =>
    f(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.geminiKey as string },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: request.system }] },
        contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: request.schema,
          temperature: request.temperature ?? 0.2,
          // Structured extraction needs little reasoning; low thinking keeps latency and cost down.
          ...(thinking && request.thinking ? { thinkingConfig: { thinkingLevel: request.thinking } } : {}),
        },
      }),
      signal: signal(abort, request.timeoutMs),
    });
  let res = await call(true);
  // Models without thinking levels reject the field; ask once more without it.
  if (res.status === 400 && request.thinking) res = await call(false);
  if (!res.ok) {
    const detail = ((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? '';
    throw new Error(`Gemini HTTP ${res.status} ${detail.slice(0, 80)}`.trim());
  }
  const body = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  };
  const usage = {
    inputTokens: body.usageMetadata?.promptTokenCount ?? 0,
    outputTokens: (body.usageMetadata?.candidatesTokenCount ?? 0) + (body.usageMetadata?.thoughtsTokenCount ?? 0),
  };
  const candidate = body.candidates?.[0];
  const text = candidate?.content?.parts?.filter((p) => !p.thought && p.text).map((p) => p.text).join('');
  if (!text) throw new Error(`Gemini ohne Antwort${candidate?.finishReason ? ` (${candidate.finishReason})` : ''}`);
  try {
    return { data: JSON.parse(text) as unknown, usage };
  } catch {
    throw new Error(candidate?.finishReason === 'MAX_TOKENS' ? 'Gemini-Antwort abgeschnitten' : 'Gemini-Antwort kein JSON');
  }
}

/** Tavily web search; results carry the page excerpt the validators check prices and names against. */
export async function tavilySearch(
  cfg: PlanningConfig,
  f: Fetch,
  query: string,
  abort: AbortSignal,
  maxResults = 6,
  options: { domains?: readonly string[]; depth?: 'basic' | 'advanced' } = {},
): Promise<SearchResult[]> {
  if (!cfg.tavilyKey) throw new Error('Tavily nicht konfiguriert');
  const res = await f('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.tavilyKey}` },
    body: JSON.stringify({
      query,
      max_results: maxResults,
      search_depth: options.depth ?? 'advanced',
      ...(options.depth === 'basic' ? {} : { chunks_per_source: 3 }),
      country: 'germany',
      include_answer: false,
      ...(options.domains ? { include_domains: options.domains } : {}),
    }),
    signal: signal(abort, 20_000),
  });
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
  const body = (await res.json()) as { results?: { title?: string; url?: string; content?: string }[] };
  return (body.results ?? [])
    .filter((r): r is { title?: string; url: string; content?: string } => typeof r.url === 'string' && /^https?:\/\//.test(r.url))
    .map((r) => ({ title: (r.title ?? r.url).slice(0, 200), url: r.url, content: (r.content ?? '').slice(0, 4000) }));
}

/** Search results as numbered prompt context. */
export function sourcesBlock(results: SearchResult[]): string {
  return results.map((r, i) => `[${i + 1}] ${r.title}\nURL: ${r.url}\nAuszug: ${r.content.replace(/\s+/g, ' ').slice(0, 1800)}`).join('\n\n');
}
