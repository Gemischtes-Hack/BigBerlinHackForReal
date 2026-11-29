/**
 * Maps the Kesch scenarios and chip phrasings with the trained model, the way
 * the phone does: same system prompt and chat template, the companion's
 * constrained decoding and understand() (emergency rules, rephrase when unsure).
 *
 *   llama-server -m wander-lfm2.5-350m-r8-short-Q4_K_M.gguf --port 3299 -np 1 -c 2048 --no-jinja
 *   node scripts/kesch-model-check.ts [--url http://127.0.0.1:3299]
 */
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import {
  commandLines,
  constrainedDecode,
  createCompanion,
  makeMatcher,
  plannedAt,
  readStored,
  SHORT_TASK_DESCRIPTION,
  stageView,
  type Command,
  type Engine,
  type TokenModel,
} from '@wander/offline/companion';

import { keschForCompanion, type KeschDocument } from '../src/companion/kesch.ts';

import { CHIP_CANDIDATES } from '../src/companion/kesch-chips.ts';
import { SCENARIOS } from '../src/companion/kesch-scenarios.ts';

const { values } = parseArgs({ options: { url: { type: 'string', default: 'http://127.0.0.1:3299' } } });
const base = values.url!;

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(base + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${path}: ${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}

const tokenize = async (content: string, special = false) =>
  (await post<{ tokens: number[] }>('/tokenize', { content, add_special: special, parse_special: true })).tokens;
const MARKER = 'QQSATZQQ';
const full = (
  await post<{ prompt: string }>('/apply-template', {
    messages: [
      { role: 'system', content: SHORT_TASK_DESCRIPTION },
      { role: 'user', content: MARKER },
    ],
  })
).prompt;
const cut = full.indexOf(MARKER);
const [withBos, without] = [await tokenize('a', true), await tokenize('a', false)];
const bos = withBos.length > without.length ? withBos[0] : undefined;
const prefix = await tokenize(full.slice(0, cut));
if (bos !== undefined && prefix[0] !== bos) prefix.unshift(bos);
const tail = full.slice(cut + MARKER.length);
const matcher = makeMatcher(commandLines());
const decoder = new TextDecoder();
const pieces = new Map<number, string>();

let lastRank = 0;
const engine: Engine = {
  ready: () => true,
  async generate(sentence) {
    const context = [...prefix, ...(await tokenize(sentence + tail))];
    let cached: { length: number; ids: number[] } | null = null;
    const top = async (n: number) => {
      const result = await post<{ completion_probabilities: { top_logprobs: { id: number; bytes: number[] }[] }[] }>(
        '/completion',
        { prompt: context, n_predict: 1, n_probs: n, temperature: 0, cache_prompt: true },
      );
      const list = result.completion_probabilities[0]?.top_logprobs ?? [];
      for (const entry of list) if (!pieces.has(entry.id)) pieces.set(entry.id, decoder.decode(new Uint8Array(entry.bytes)));
      return list.map((entry) => entry.id);
    };
    const model: TokenModel = {
      async top(k) {
        if (k < 0) return top(100_000);
        if (cached?.length !== context.length) cached = { length: context.length, ids: await top(1024) };
        return cached.ids.slice(0, k);
      },
      async piece(token) {
        let piece = pieces.get(token);
        if (piece === undefined) {
          piece = (await post<{ content: string }>('/detokenize', { tokens: [token] })).content;
          pieces.set(token, piece);
        }
        return piece;
      },
      accept: async (tokens) => void context.push(...tokens),
      tokenize: (text) => tokenize(text),
    };
    const result = await constrainedDecode(model, matcher);
    lastRank = result.worstRank;
    return { text: result.text, worstRank: result.worstRank };
  },
};

/** Same command and the fields that change the answer. */
function matches(got: Command, want: Command): boolean {
  const pick = (command: Command) => {
    const { minuten: _m, grund, ...rest } = command as Record<string, unknown>;
    return JSON.stringify({ ...rest, ...(command.befehl === 'unklar' ? { grund } : {}) });
  };
  return pick(got) === pick(want);
}

const raw = JSON.parse(
  readFileSync(new URL('../public/examples/kesch-trek.tour.json', import.meta.url), 'utf8'),
) as KeschDocument;
const stored = readStored({ document: keschForCompanion(raw), savedAt: raw.generatedAt });
if (stored.state !== 'ready') throw new Error('the Kesch example does not read');

/** Asked in the companion on that stage, so named places and emergencies count as on the phone. */
async function check(question: string, want: Command, stage: number, also: Command[] = []) {
  if (stored.state !== 'ready') throw new Error('unreachable');
  const view = stageView(stored.tour, stored.extras, stage - 1);
  const active = { ...stored, tour: view.tour, extras: view.extras };
  const companion = createCompanion({ source: { active: async () => active }, engine: () => engine, timeoutMs: 60_000 });
  const exchange = await companion.ask(question, { now: plannedAt(stored.tour, stage - 1, 0), location: null });
  const understood = exchange.understood;
  return {
    ok: [want, ...also].some((command) => matches(understood.command, command)),
    got: understood.command,
    raw: understood.raw,
    rank: lastRank,
    unsure: understood.lowConfidence === true,
  };
}

const ranks: { ok: boolean; rank: number }[] = [];

let right = 0;
console.log('## Scenarios');
for (const scenario of SCENARIOS) {
  const result = await check(scenario.question, scenario.command, scenario.stage);
  if (result.ok) right += 1;
  ranks.push(result);
  console.log(`${result.ok ? 'ok  ' : 'FAIL'} s${scenario.stage} ${scenario.question} → ${JSON.stringify(result.got)}${result.unsure ? ' (unsure)' : ''} rank ${result.rank}${result.ok ? '' : ` want ${JSON.stringify(scenario.command)} raw ${result.raw}`}`);
}
console.log(`scenarios: ${right}/${SCENARIOS.length}`);

console.log('\n## Chips (3 phrasings each)');
const passed: Record<number, string[]> = {};
for (const [stage, chips] of Object.entries(CHIP_CANDIDATES)) {
  for (const chip of chips) {
    const results = [];
    for (const phrasing of chip.phrasings) results.push({ phrasing, ...(await check(phrasing, chip.command, Number(stage), chip.also)) });
    ranks.push(...results);
    const all = results.every((result) => result.ok);
    if (all) (passed[Number(stage)] ??= []).push(chip.label);
    console.log(`${all ? 'keep' : 'DROP'} s${stage} ${chip.label}`);
    for (const result of results.filter((entry) => !entry.ok))
      console.log(`     "${result.phrasing}" → ${JSON.stringify(result.got)}${result.unsure ? ' (unsure)' : ''}`);
  }
}
console.log(`\nCHIPS_BY_STAGE = ${JSON.stringify(passed, null, 2)}`);
const worst = (ok: boolean) => Math.max(0, ...ranks.filter((entry) => entry.ok === ok).map((entry) => entry.rank));
console.log(`worst pick rank: right mappings ${worst(true)}, wrong mappings ${worst(false)}`);
console.log(`rank histogram (right): ${JSON.stringify(Object.fromEntries([...new Set(ranks.filter((e) => e.ok).map((e) => e.rank))].sort((a, b) => a - b).map((r) => [r, ranks.filter((e) => e.ok && e.rank === r).length])))}`);
console.log(`rank histogram (wrong): ${JSON.stringify(ranks.filter((e) => !e.ok).map((e) => e.rank))}`);
