import { z } from "zod";

// The closed set of things the trail companion understands. A model (or the
// rules) maps one German sentence to exactly one command; the answer the hiker
// sees is computed from the stored tour. No command judges a danger.

export const WERTE = {
  richtung: ["spaeter", "frueher"],
  grund: ["schmerz", "muede", "wetter", "zeit"],
  art: ["kurz", "sanft"],
  frage: ["dunkel", "hell", "ankunft"],
  finde: ["wasser", "huette", "einkehr", "unterstand", "haltestelle", "wc"],
  findeRichtung: ["egal", "voraus", "zurueck"],
  ziel: ["ende", "hoechster_punkt", "huette"],
  rest: ["strecke", "zeit", "aufstieg", "abstieg", "morgen"],
  position: ["ort", "hoehe", "empfang", "gipfel"],
  wann: ["jetzt", "spaeter", "hoechster_punkt", "ende", "lawinen"],
  unklar: ["unverstaendlich", "ausserhalb", "beurteilung"],
} as const;

const minuten = z.number().int().min(1).max(1440).nullable();

export const commandSchema = z.discriminatedUnion("befehl", [
  z.strictObject({ befehl: z.literal("verspaetung"), minuten, richtung: z.enum(WERTE.richtung) }),
  z.strictObject({ befehl: z.literal("pause"), minuten }),
  z.strictObject({ befehl: z.literal("abstieg"), grund: z.enum(WERTE.grund).nullable(), art: z.enum(WERTE.art) }),
  z.strictObject({ befehl: z.literal("umkehr") }),
  z.strictObject({ befehl: z.literal("tageslicht"), frage: z.enum(WERTE.frage) }),
  z.strictObject({ befehl: z.literal("finde"), was: z.enum(WERTE.finde), richtung: z.enum(WERTE.findeRichtung) }),
  z.strictObject({ befehl: z.literal("ankunft"), ziel: z.enum(WERTE.ziel) }),
  z.strictObject({ befehl: z.literal("rest"), was: z.enum(WERTE.rest) }),
  z.strictObject({ befehl: z.literal("position"), was: z.enum(WERTE.position) }),
  z.strictObject({ befehl: z.literal("wetter"), wann: z.enum(WERTE.wann) }),
  z.strictObject({ befehl: z.literal("stellen") }),
  z.strictObject({ befehl: z.literal("notfall") }),
  z.strictObject({ befehl: z.literal("unklar"), grund: z.enum(WERTE.unklar) }),
]);

export type Command = z.infer<typeof commandSchema>;
export type CommandName = Command["befehl"];

/** Field names per command, in the one order used for training, grammar and scoring. */
export const FIELDS: Record<CommandName, readonly string[]> = {
  verspaetung: ["minuten", "richtung"],
  pause: ["minuten"],
  abstieg: ["grund", "art"],
  umkehr: [],
  tageslicht: ["frage"],
  finde: ["was", "richtung"],
  ankunft: ["ziel"],
  rest: ["was"],
  position: ["was"],
  wetter: ["wann"],
  stellen: [],
  notfall: [],
  unklar: ["grund"],
};

export const COMMAND_NAMES = Object.keys(FIELDS) as CommandName[];

/** One line of JSON, keys in fixed order, so equal commands are equal text. */
export function serializeCommand(c: Command): string {
  const out: Record<string, unknown> = { befehl: c.befehl };
  for (const f of FIELDS[c.befehl]) out[f] = (c as Record<string, unknown>)[f] ?? null;
  return JSON.stringify(out);
}

function firstObject(text: string): unknown {
  const start = text.indexOf("{");
  if (start < 0) return undefined;
  for (let end = text.indexOf("}", start); end > 0; end = text.indexOf("}", end + 1)) {
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      // keep looking for a later closing brace
    }
  }
  return undefined;
}

/**
 * Reads a model answer. Anything that is not one valid command is null, and the
 * caller falls back to the rules. An emergency is never dropped over its form.
 */
export function parseCommand(text: string): Command | null {
  const clean = text.replace(/<think>[\s\S]*?<\/think>/g, "");
  const raw = firstObject(clean) as Record<string, unknown> | null | undefined;
  if (raw?.befehl === "notfall") return { befehl: "notfall" };
  if (raw === undefined && /"befehl"\s*:\s*"notfall"/.test(clean)) return { befehl: "notfall" };
  const r = commandSchema.safeParse(raw);
  return r.success ? r.data : null;
}

/** System prompt on the device and task_description at Distil: the same text. */
export const TASK_DESCRIPTION =
  "Übersetze den Satz einer wandernden Person in genau einen Befehl und antworte nur mit einer Zeile JSON ohne weiteren Text; beantworte die Frage nicht und beurteile keine Gefahr. " +
  "Der Satz kann deutsch oder englisch sein, die Antwort ist in beiden Fällen dieselbe Zeile mit denselben Werten; oft ist er Text einer Spracherkennung (klein, ohne Satzzeichen, Füllwörter, Wiederholungen), das ändert die Antwort nicht. " +
  'Zuerst steht "befehl", danach alle Felder dieses Befehls in der genannten Reihenfolge und keine anderen. ' +
  "verspaetung (minuten: ganze Zahl oder null; richtung: spaeter|frueher): die Gruppe ist hinter oder vor dem Zeitplan; frueher nur bei ausdrücklichem Vorsprung. " +
  "pause (minuten): ob die Zeit für eine Pause reicht. " +
  "abstieg (grund: schmerz|muede|wetter|zeit|null; art: kurz|sanft): abbrechen und hinunter, auch bei Schmerzen, Blasen oder Erschöpfung ohne Notlage; art ist sanft nur, wenn ein flacher, bequemer oder gelenkschonender Weg gewünscht ist, „langsam“ allein reicht nicht. " +
  "umkehr: zum Startpunkt zurück oder nach dem Rückweg dorthin fragen. " +
  "tageslicht (frage: dunkel|hell|ankunft): wann es dunkel wird oder wie lange noch Licht ist, wann es hell wird, oder ob man vor der Dunkelheit am Ende der Tour ist; hell nur für das Hellwerden am Morgen, wie lange es noch hell ist, ist dunkel. " +
  "finde (was: wasser|huette|einkehr|unterstand|haltestelle|wc; richtung: egal|voraus|zurueck): etwas in der Nähe suchen; wasser ist Trinkwasser, Quelle oder Brunnen, huette eine Berghütte zum Übernachten, einkehr Essen oder Trinken kaufen, unterstand Schutz vor Regen oder Wind, haltestelle Bus, Bahn oder Seilbahn, auch wo sie abfahren; richtung ist voraus nur für den kommenden Weg, zurueck für den schon gegangenen, sonst egal. " +
  "ankunft (ziel: ende|hoechster_punkt|huette): um wie viel Uhr man ankommt, auch wie lange noch bis Hütte oder Gipfel oder ob man sie vor der Dunkelheit erreicht; hoechster_punkt ist Gipfel, Pass oder oben. " +
  "rest (was: strecke|zeit|aufstieg|abstieg|morgen): wie viel noch vor einem liegt an Kilometern, Gehzeit oder Höhenmetern hinauf oder hinunter, immer bis zum Ende der Tour; wie weit es noch ist, ist strecke, wie lange man noch geht, ist zeit; morgen ist die nächste Etappe: wie lang, wie viele Höhenmeter, wie lange, und wann man losgehen muss, um vor Sonnenuntergang anzukommen. " +
  "position (was: ort|hoehe|empfang|gipfel): wo man gerade ist, ob man noch auf dem Weg ist, in welche Richtung er weitergeht oder wo der nächste Wegweiser ist, oder wie hoch, nie wie weit es noch ist; empfang ist Handyempfang, Netz oder Funkloch hier oder auf dem weiteren Weg; gipfel ist, welcher Berg, Gipfel, Gletscher oder See das ist, den man sieht oder vor sich hat. " +
  "wetter (wann: jetzt|spaeter|hoechster_punkt|ende|lawinen): was die Vorhersage sagt; lawinen ist, was das Lawinenbulletin sagt: Gefahrenstufe, Triebschnee, Schneelage; wer von einer Lawine erfasst, mitgerissen oder verschüttet wurde, ist notfall. " +
  "stellen: welche schwierigen oder gefährlichen Stellen auf dem weiteren Weg gespeichert sind; ob etwas gefährlich oder sicher ist, ist unklar mit beurteilung. " +
  "notfall: jemand ist verletzt oder schwer krank, abgestürzt, verschüttet, vermisst, sitzt fest, hat sich verirrt, braucht Rettung, kann wegen einer Verletzung nicht mehr weitergehen, oder es wird nach der Notrufnummer gefragt; Schmerzen ohne Notlage sind nie notfall, auch neben einer anderen Frage; Lawinengefahr, Funkloch oder kein Empfang allein sind nie notfall. " +
  "unklar (grund: unverstaendlich|ausserhalb|beurteilung): ein Satz ohne erkennbaren Sinn, ein Thema außerhalb dieser Liste, oder es soll entschieden werden, ob unterwegs etwas sicher, erlaubt oder machbar ist. " +
  "Zeitangaben in Minuten umrechnen und ungefähre Wörter weglassen, ohne Zahl null. Bei mehreren Anliegen gilt notfall immer zuerst, sonst das ausdrücklich wichtigere, sonst das zuerst genannte. Ein ausdrücklich verneinter Notfall oder einer, der längst vorbei ist, gilt nicht.";

/** Short system prompt for a student trained without the long description (phone, no prefix cache). */
export const SHORT_TASK_DESCRIPTION = "Befehl als JSON.";

type FieldSpec = { values: readonly string[] | "minuten"; nullable: boolean };

function fieldSpecs(name: CommandName): [string, FieldSpec][] {
  const option = commandSchema.options.find((o) => o.shape.befehl.value === name)!;
  return FIELDS[name].map((f) => {
    let s = (option.shape as Record<string, z.ZodType>)[f];
    const nullable = s instanceof z.ZodNullable;
    if (s instanceof z.ZodNullable) s = s.unwrap() as z.ZodType;
    return [f, { values: s instanceof z.ZodEnum ? (s.options as string[]) : "minuten", nullable }];
  });
}

const lit = (s: string) => JSON.stringify(s);

/** GBNF for llama.cpp / wllama: exactly one command, keys in order, no spaces. */
export function commandGrammar(): string {
  const rules = COMMAND_NAMES.map((name) => {
    let body = lit(`{"befehl":"${name}"`);
    for (const [f, spec] of fieldSpecs(name)) {
      const alts = spec.values === "minuten" ? ["minuten"] : spec.values.map((v) => lit(`"${v}"`));
      if (spec.nullable && spec.values !== "minuten") alts.push(lit("null"));
      body += ` ${lit(`,"${f}":`)} (${alts.join(" | ")})`;
    }
    return `c-${name} ::= ${body} ${lit("}")}`;
  });
  return [
    `root ::= ${COMMAND_NAMES.map((n) => `c-${n}`).join(" | ")}`,
    ...rules,
    `minuten ::= "null" | [1-9] | [1-9] [0-9] | [1-9] [0-9] [0-9] | "1" [0-4] [0-9] [0-9]`,
    "",
  ].join("\n");
}

/** The same grammar as JSON Schema, for response_format on OpenAI-compatible servers. */
export function commandJsonSchema() {
  return {
    type: "object",
    oneOf: COMMAND_NAMES.map((name) => {
      const properties: Record<string, unknown> = { befehl: { const: name } };
      for (const [f, spec] of fieldSpecs(name)) {
        const base = spec.values === "minuten" ? { type: "integer", minimum: 1, maximum: 1440 } : { enum: [...spec.values] };
        properties[f] = spec.nullable ? { anyOf: [base, { type: "null" }] } : base;
      }
      return { type: "object", properties, required: ["befehl", ...FIELDS[name]], additionalProperties: false };
    }),
  };
}
