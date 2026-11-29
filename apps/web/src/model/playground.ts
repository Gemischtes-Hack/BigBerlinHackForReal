// The model page's playground: the trained student in this browser (the same
// wllama 2.3.7 engine, constrained decoder and schema v1 as Unterwegs), the
// emergency rules in front of it, and the answer from the stored Kesch-Trek.
import type { Instant } from '@wander/contracts';
import {
  createCompanion,
  parseCommand,
  plannedAt,
  readStored,
  serializeCommand,
  stageView,
  type ActiveTour,
  type Command,
  type CompanionEngine,
  type Exchange,
  type LoadState,
} from '@wander/offline/companion';
import wasmUrl from '@wllama/wllama/esm/single-thread/wllama.wasm?url';
import { BASE_MODEL, readCompanionConfig } from '../companion/config.ts';
import { keschForCompanion, type KeschDocument } from '../companion/kesch.ts';
import { createWllamaEngine } from '../companion/wllama-engine.ts';

export const config = readCompanionConfig(import.meta.env as Record<string, string | undefined>, wasmUrl);

/** Stage 2 of the Kesch-Trek (Grialetschhütte → Scalettapass → Keschhütte), 3 km in, at the planned time. */
export const STAGE_INDEX = 1;
export const KM = 3;

/** One engine per model for the whole visit. */
let trained: CompanionEngine | null = null;
let base: CompanionEngine | null = null;
export const trainedEngine = (): CompanionEngine => (trained ??= createWllamaEngine(config));
export const baseEngine = (): CompanionEngine =>
  (base ??= createWllamaEngine({ ...config, model: { ...BASE_MODEL, name: 'LFM2.5-350M (base)' } }));

interface Stage {
  view: ActiveTour;
  /** The planned time at KM on the stage's day. */
  now: Instant;
}

let kesch: Promise<Stage> | null = null;
/** The bundled trek, read once and cut to stage 2 like the stage picker does. */
export function keschStage(): Promise<Stage> {
  kesch ??= fetch('/examples/kesch-trek.tour.json')
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const raw = (await response.json()) as KeschDocument;
      const whole = readStored({ document: keschForCompanion(raw), savedAt: raw.generatedAt });
      if (whole.state !== 'ready') throw new Error('The Kesch-Trek could not be read.');
      const view = stageView(whole.tour, whole.extras, STAGE_INDEX);
      return { view: { ...whole, tour: view.tour, extras: view.extras }, now: plannedAt(whole.tour, STAGE_INDEX, KM * 1000) };
    })
    .catch((error: unknown) => {
      kesch = null;
      throw error;
    });
  return kesch;
}

export interface Asked {
  exchange: Exchange;
  /** The raw line of the base model, when it is loaded. */
  base: { text: string; command: Command | null; ms: number } | null;
}

/** One question: emergency rules, then the trained model, then the answer from the stored stage. */
export async function ask(sentence: string, withBase: boolean): Promise<Asked> {
  const stage = await keschStage();
  const engine = trainedEngine();
  const companion = createCompanion({
    source: { active: async () => stage.view },
    // before the model is ready the rules answer, and the page says so
    engine: () => (engine.ready() ? engine : null),
    timeoutMs: config.timeoutMs,
  });
  const exchange = await companion.ask(sentence, { now: stage.now, location: null, locationStatus: 'unavailable', manualKm: KM });
  let baseOut: Asked['base'] = null;
  const other = base;
  if (withBase && other?.ready()) {
    const t0 = performance.now();
    const out = await other.generate(sentence, new AbortController().signal);
    baseOut = { text: out.text, command: parseCommand(out.text), ms: performance.now() - t0 };
  }
  return { exchange, base: baseOut };
}

export const commandText = (command: Command): string => serializeCommand(command);

export type { LoadState };
