import { parseCommand, type Command } from './command.ts';
import { isPeakSideQuestion } from './peak-sector.ts';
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
  /** The model picked a token far down its ranking and the rules read the sentence differently. */
  lowConfidence?: boolean;
  /** German note on why the rules answered or the model was overruled. */
  note: string | null;
  ms: { total: number; model: number | null; rules: number; prefill?: number; decode?: number; tokens?: number };
}

/** A question picked from the suggestions: its checked command, no model and no keyword guessing. */
export function chosen(sentence: string, command: Command): Understood {
  const emergency = checkEmergency(sentence);
  return {
    command: emergency.emergency ? { befehl: 'notfall' } : command,
    source: 'regeln',
    raw: null,
    overridden: null,
    emergency,
    note: 'Vorgeschlagene Frage.',
    ms: { total: 0, model: null, rules: 0 },
  };
}

/**
 * A pick this far down the model's ranking (or from the long list) counts as unsure.
 * Measured on the Kesch scenarios with r8: correct mappings stay below it.
 */
export const LOW_CONFIDENCE_RANK = 3;

/** The values schema v2 added: reception, peaks, tomorrow's stage, the avalanche bulletin. */
function isV2(command: Command): boolean {
  return (
    (command.befehl === 'position' && (command.was === 'empfang' || command.was === 'gipfel')) ||
    (command.befehl === 'rest' && command.was === 'morgen') ||
    (command.befehl === 'wetter' && command.wann === 'lawinen')
  );
}

/**
 * Questions the keyword rules read reliably and the browser model (trained on
 * schema v1) does not: reception, peaks, tomorrow, the avalanche bulletin, a
 * storm or fog setting in. They are answered by the rules whether or not the
 * model is loaded, so the same question gets the same answer.
 */
const LAST_DEPARTURE = /\b(last (train|bus|postbus|connection)|letzte\w* (zug|bus|postauto|bahn|verbindung))\b/i;

function rulesFirst(command: Command, sentence: string): boolean {
  return (
    LAST_DEPARTURE.test(sentence) ||
    isV2(command) ||
    (command.befehl === 'abstieg' && command.grund === 'wetter') ||
    (command.befehl === 'position' && command.was === 'ort' && /\b(fog|whiteout|nebel)/i.test(sentence))
  );
}

/** Same command and the same main field (what, where to, which question). */
function sameIntent(a: Command, b: Command): boolean {
  if (a.befehl !== b.befehl) return false;
  const main = (command: Command) => {
    const fields = command as Record<string, unknown>;
    return fields['was'] ?? fields['ziel'] ?? fields['frage'] ?? fields['wann'] ?? null;
  };
  return main(a) === main(b);
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/**
 * One sentence to one command. The emergency rules always run and win over the
 * model; without a model, on invalid output, an error or a timeout the rules answer.
 */
export async function understand(
  sentence: string,
  engine: Engine | null,
  options: { timeoutMs?: number; lowConfidenceRank?: number } = {},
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

  if (!emergency.emergency && LAST_DEPARTURE.test(sentence)) {
    // "the last train from Preda": the stops with their last departures, wherever they are
    const ruled = fromRules('Feste Regel für diese Frage.');
    return { ...ruled, command: { befehl: 'finde', was: 'haltestelle', richtung: 'egal' } };
  }
  if (!emergency.emergency && isPeakSideQuestion(sentence)) {
    // "that peak on my left": answered from the stored peaks and the direction of travel, never guessed by the model
    const ruled = fromRules('Feste Regel für diese Frage.');
    return { ...ruled, command: { befehl: 'position', was: 'gipfel' } };
  }
  if (!emergency.emergency && rulesFirst(ruleParser(sentence), sentence)) return fromRules('Feste Regel für diese Frage.');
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
    // "wir haben uns nicht verlaufen": every emergency word is negated, so the negation wins over the model's notfall
    if (parsed.befehl === 'notfall' && !emergency.emergency && emergency.negated.length > 0)
      return fromRules('Notfallwort verneint, feste Regeln.', out.text, modelMs);
    // Until a model is trained on schema v2 it files those questions as out of scope; the rules know them.
    if (parsed.befehl === 'unklar' && parsed.grund !== 'beurteilung' && !emergency.emergency && isV2(ruleParser(sentence)))
      return fromRules('Modell kennt diese Frage noch nicht, feste Regeln.', out.text, modelMs);
    const unsure = (out.worstRank ?? 0) >= (options.lowConfidenceRank ?? LOW_CONFIDENCE_RANK);
    if (unsure && !emergency.emergency && parsed.befehl !== 'notfall' && !sameIntent(ruleParser(sentence), parsed)) {
      // unsure and the rules disagree: better to ask again than to answer the wrong question
      return {
        command: { befehl: 'unklar', grund: 'unverstaendlich' },
        source: 'modell',
        raw: out.text,
        overridden: parsed,
        lowConfidence: true,
        emergency,
        note: 'Modell unsicher, bitte anders fragen.',
        ms: { total: now() - t0, model: modelMs, rules: rulesMs },
      };
    }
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
