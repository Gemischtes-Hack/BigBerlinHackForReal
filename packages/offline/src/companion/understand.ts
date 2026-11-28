import { parseCommand, type Command } from './command.ts';
import { checkEmergency, ruleParser, type EmergencyCheck } from './rules.ts';
import { ANSWER_TIMEOUT_MS, type Engine } from './runtime.ts';

export interface Understood {
  command: Command;
  source: 'modell' | 'regeln';
  /** What the model said, as is. */
  raw: string | null;
  /** The model proposed this, but emergency words were found. */
  overridden: Command | null;
  emergency: EmergencyCheck;
  /** German note on why the rules answered or the model was overruled. */
  note: string | null;
  ms: { total: number; model: number | null; rules: number; prefill?: number; decode?: number; tokens?: number };
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * One sentence to one command. The emergency rules always run and win over the
 * model; without a model, on invalid output, an error or a timeout the rules answer.
 */
export async function understand(
  sentence: string,
  engine: Engine | null,
  options: { timeoutMs?: number } = {},
): Promise<Understood> {
  const timeoutMs = options.timeoutMs ?? ANSWER_TIMEOUT_MS;
  const t0 = now();
  const emergency = checkEmergency(sentence);
  const rulesMs = now() - t0;
  const fromRules = (note: string, raw: string | null = null, modelMs: number | null = null): Understood => {
    const r0 = now();
    const command = ruleParser(sentence);
    return {
      command,
      source: 'regeln',
      raw,
      overridden: null,
      emergency,
      note,
      ms: { total: now() - t0, model: modelMs, rules: rulesMs + now() - r0 },
    };
  };

  if (engine === null) return fromRules('Kein Sprachmodell, feste Regeln.');
  if (!engine.ready()) return fromRules('Sprachmodell noch nicht geladen, feste Regeln.');

  const controller = new AbortController();
  const m0 = now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const out = await Promise.race([
      engine.generate(sentence, controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('timeout'));
        }, timeoutMs);
      }),
    ]);
    const modelMs = now() - m0;
    const parsed = parseCommand(out.text);
    if (parsed === null) return fromRules('Modell gab keinen gültigen Befehl, feste Regeln.', out.text, modelMs);
    const override = emergency.emergency && parsed.befehl !== 'notfall';
    const ms: Understood['ms'] = { total: now() - t0, model: modelMs, rules: rulesMs };
    if (out.prefillMs !== undefined) ms.prefill = out.prefillMs;
    if (out.decodeMs !== undefined) ms.decode = out.decodeMs;
    if (out.tokens !== undefined) ms.tokens = out.tokens;
    return {
      command: override ? { befehl: 'notfall' } : parsed,
      source: 'modell',
      raw: out.text,
      overridden: override ? parsed : null,
      emergency,
      note: override ? 'Notfallwörter erkannt: Notruf geht vor.' : null,
      ms,
    };
  } catch (error) {
    const note =
      error instanceof Error && error.message === 'timeout'
        ? `Modell zu langsam (> ${timeoutMs} ms), feste Regeln.`
        : 'Modell fehlgeschlagen, feste Regeln.';
    return fromRules(note, null, now() - m0);
  } finally {
    clearTimeout(timer);
  }
}
