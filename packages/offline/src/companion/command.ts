import * as z from 'zod';

/**
 * The closed set of things the companion understands. A model or the rules map
 * one sentence to exactly one command; the answer is computed from the stored
 * tour. Names and values are the model's output format and stay German.
 */
export const COMMAND_VALUES = {
  richtung: ['spaeter', 'frueher'],
  grund: ['schmerz', 'muede', 'wetter', 'zeit'],
  art: ['kurz', 'sanft'],
  frage: ['dunkel', 'hell', 'ankunft'],
  finde: ['wasser', 'huette', 'einkehr', 'unterstand', 'haltestelle', 'wc'],
  findeRichtung: ['egal', 'voraus', 'zurueck'],
  ziel: ['ende', 'hoechster_punkt', 'huette'],
  rest: ['strecke', 'zeit', 'aufstieg', 'abstieg', 'morgen'],
  position: ['ort', 'hoehe', 'empfang', 'gipfel'],
  wann: ['jetzt', 'spaeter', 'hoechster_punkt', 'ende', 'lawinen'],
  unklar: ['unverstaendlich', 'ausserhalb', 'beurteilung'],
} as const;

const V = COMMAND_VALUES;
const minuten = z.number().int().min(1).max(1440).nullable();

export const CommandSchema = z.discriminatedUnion('befehl', [
  z.strictObject({ befehl: z.literal('verspaetung'), minuten, richtung: z.enum(V.richtung) }),
  z.strictObject({ befehl: z.literal('pause'), minuten }),
  z.strictObject({ befehl: z.literal('abstieg'), grund: z.enum(V.grund).nullable(), art: z.enum(V.art) }),
  z.strictObject({ befehl: z.literal('umkehr') }),
  z.strictObject({ befehl: z.literal('tageslicht'), frage: z.enum(V.frage) }),
  z.strictObject({ befehl: z.literal('finde'), was: z.enum(V.finde), richtung: z.enum(V.findeRichtung) }),
  z.strictObject({ befehl: z.literal('ankunft'), ziel: z.enum(V.ziel) }),
  z.strictObject({ befehl: z.literal('rest'), was: z.enum(V.rest) }),
  z.strictObject({ befehl: z.literal('position'), was: z.enum(V.position) }),
  z.strictObject({ befehl: z.literal('wetter'), wann: z.enum(V.wann) }),
  z.strictObject({ befehl: z.literal('stellen') }),
  z.strictObject({ befehl: z.literal('notfall') }),
  z.strictObject({ befehl: z.literal('unklar'), grund: z.enum(V.unklar) }),
]);

export type Command = z.infer<typeof CommandSchema>;
export type CommandName = Command['befehl'];
export type CommandOf<N extends CommandName> = Extract<Command, { befehl: N }>;

/** One field of a command: its allowed values, or minutes as an integer 1–1440. */
export interface FieldSpec {
  name: string;
  values: readonly string[] | 'minutes';
  nullable: boolean;
}

const field = (name: string, values: FieldSpec['values'], nullable = false): FieldSpec => ({ name, values, nullable });

/** Fields per command in the one order used for training, grammar and scoring. */
export const COMMAND_FIELDS: Record<CommandName, readonly FieldSpec[]> = {
  verspaetung: [field('minuten', 'minutes', true), field('richtung', V.richtung)],
  pause: [field('minuten', 'minutes', true)],
  abstieg: [field('grund', V.grund, true), field('art', V.art)],
  umkehr: [],
  tageslicht: [field('frage', V.frage)],
  finde: [field('was', V.finde), field('richtung', V.findeRichtung)],
  ankunft: [field('ziel', V.ziel)],
  rest: [field('was', V.rest)],
  position: [field('was', V.position)],
  wetter: [field('wann', V.wann)],
  stellen: [],
  notfall: [],
  unklar: [field('grund', V.unklar)],
};

export const COMMAND_NAMES = Object.keys(COMMAND_FIELDS) as CommandName[];

/** One line of JSON with keys in fixed order, so equal commands are equal text. */
export function serializeCommand(command: Command): string {
  const values = command as Record<string, unknown>;
  const out: Record<string, unknown> = { befehl: command.befehl };
  for (const spec of COMMAND_FIELDS[command.befehl]) out[spec.name] = values[spec.name] ?? null;
  return JSON.stringify(out);
}

function firstObject(text: string): unknown {
  const start = text.indexOf('{');
  if (start < 0) return undefined;
  for (let end = text.indexOf('}', start); end > 0; end = text.indexOf('}', end + 1)) {
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      // a later closing brace may complete the object
    }
  }
  return undefined;
}

/**
 * Reads model output. Anything that is not one valid command is null and the
 * caller falls back to the rules. An emergency is never dropped over its form.
 */
export function parseCommand(text: string): Command | null {
  const clean = text.replace(/<think>[\s\S]*?<\/think>/g, '');
  const raw = firstObject(clean);
  if (typeof raw === 'object' && raw !== null && (raw as { befehl?: unknown }).befehl === 'notfall') {
    return { befehl: 'notfall' };
  }
  if (raw === undefined && /"befehl"\s*:\s*"notfall"/.test(clean)) return { befehl: 'notfall' };
  const result = CommandSchema.safeParse(raw);
  return result.success ? result.data : null;
}

const literal = (text: string): string => JSON.stringify(text);

/** GBNF for llama.cpp: exactly one command, keys in order, no spaces. */
export function commandGrammar(): string {
  const rules = COMMAND_NAMES.map((name) => {
    let body = literal(`{"befehl":"${name}"`);
    for (const spec of COMMAND_FIELDS[name]) {
      const alternatives = spec.values === 'minutes' ? ['minuten'] : spec.values.map((value) => literal(`"${value}"`));
      if (spec.nullable && spec.values !== 'minutes') alternatives.push(literal('null'));
      body += ` ${literal(`,"${spec.name}":`)} (${alternatives.join(' | ')})`;
    }
    return `c-${name} ::= ${body} ${literal('}')}`;
  });
  return [
    `root ::= ${COMMAND_NAMES.map((name) => `c-${name}`).join(' | ')}`,
    ...rules,
    'minuten ::= "null" | [1-9] | [1-9] [0-9] | [1-9] [0-9] [0-9] | "1" [0-4] [0-9] [0-9]',
    '',
  ].join('\n');
}

/** The same constraint as JSON Schema, for response_format on OpenAI-compatible servers. */
export function commandJsonSchema(): { type: 'object'; oneOf: Record<string, unknown>[] } {
  return {
    type: 'object',
    oneOf: COMMAND_NAMES.map((name) => {
      const properties: Record<string, unknown> = { befehl: { const: name } };
      for (const spec of COMMAND_FIELDS[name]) {
        const base =
          spec.values === 'minutes' ? { type: 'integer', minimum: 1, maximum: 1440 } : { enum: [...spec.values] };
        properties[spec.name] = spec.nullable ? { anyOf: [base, { type: 'null' }] } : base;
      }
      return {
        type: 'object',
        properties,
        required: ['befehl', ...COMMAND_FIELDS[name].map((spec) => spec.name)],
        additionalProperties: false,
      };
    }),
  };
}

/**
 * Every allowed output line, keys in schema order. "#" stands for the minutes
 * digits. Used to constrain decoding where the runtime's grammar sampler fails.
 */
export function commandLines(): string[] {
  return COMMAND_NAMES.flatMap((name) => {
    let lines = [`{"befehl":"${name}"`];
    for (const spec of COMMAND_FIELDS[name]) {
      const alternatives =
        spec.values === 'minutes' ? ['#', 'null'] : spec.values.map((value) => JSON.stringify(value));
      if (spec.nullable && spec.values !== 'minutes') alternatives.push('null');
      lines = lines.flatMap((line) => alternatives.map((value) => `${line},"${spec.name}":${value}`));
    }
    return lines.map((line) => `${line}}`);
  });
}
