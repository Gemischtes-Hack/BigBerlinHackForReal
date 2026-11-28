// Text format shared by the test sets and the seed file:
//   == family | {"befehl":...}          default answer for the lines below
//   sentence [d]                         uses the default
//   sentence => minuten=30               default with some fields changed
//   sentence => {"befehl":"notfall"}     a different answer
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { commandSchema, FIELDS, serializeCommand, type Command, type CommandName } from "./schema.ts";

export const TAGS: Record<string, string> = {
  d: "dialekt",
  t: "tippfehler",
  a: "spracherkennung",
  m: "mehrdeutig",
  o: "ausserhalb",
  w: "zahlwort",
  n: "verneint",
  x: "mehrere",
};

export type Example = { id: string; family: string; line: number; text: string; gold: Command; tags: string[] };
export type ParseError = { line: number; message: string };

const TEST_DIR = path.join(import.meta.dirname, "..", "data", "test");
export type TestSet = "entwicklung" | "gesperrt" | "englisch" | "mensch";
export const TEST_SETS: TestSet[] = ["entwicklung", "gesperrt", "englisch", "mensch"];

export function sha256(file: string) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

/** Loads a test set. The locked one must still match its checksum. */
export function loadTestSet(name: TestSet): Example[] {
  const file = path.join(TEST_DIR, `${name}.txt`);
  if (name === "gesperrt") {
    const want = readFileSync(path.join(TEST_DIR, "gesperrt.sha256"), "utf8").trim();
    if (sha256(file) !== want) throw new Error("gesperrt.txt wurde verändert, Ergebnisse wären nicht vergleichbar.");
  }
  const { examples, errors } = parseExamples(readFileSync(file, "utf8"));
  if (errors.length) throw new Error(`${file}: ${errors.map((e) => `Zeile ${e.line}: ${e.message}`).join("; ")}`);
  return examples;
}

function parseAnswer(spec: string, base: Command | null): Command {
  spec = spec.trim();
  if (spec.startsWith("{")) return commandSchema.parse(JSON.parse(spec));
  if (/^[a-z]+$/.test(spec) && spec in FIELDS) return commandSchema.parse({ befehl: spec });
  if (!base) throw new Error("Feldänderung ohne Standardantwort darüber");
  const out: Record<string, unknown> = { ...base };
  for (const part of spec.split(/\s+/)) {
    const m = part.match(/^([a-z]+)=(.+)$/);
    if (!m) throw new Error(`"${part}" ist kein feld=wert`);
    if (!FIELDS[base.befehl].includes(m[1])) throw new Error(`${base.befehl} hat kein Feld "${m[1]}"`);
    out[m[1]] = m[2] === "null" ? null : /^\d+$/.test(m[2]) ? Number(m[2]) : m[2];
  }
  return commandSchema.parse(out);
}

const reason = (e: unknown) =>
  e instanceof Error && "issues" in e
    ? (e as { issues: { path: unknown[]; message: string }[] }).issues.map((i) => `${i.path.join(".") || "befehl"}: ${i.message}`).join(", ")
    : e instanceof Error
      ? e.message
      : String(e);

export function parseExamples(text: string): { examples: Example[]; errors: ParseError[] } {
  const examples: Example[] = [];
  const errors: ParseError[] = [];
  let family = "";
  let base: Command | null = null;
  let n = 0;
  text.split("\n").forEach((raw, i) => {
    const line = i + 1;
    const s = raw.trim();
    if (!s || s.startsWith("#")) return;
    if (s.startsWith("==")) {
      const [name, gold] = s.replace(/^==\s*/, "").split(/\s*\|\s*/);
      family = name;
      n = 0;
      try {
        base = gold ? parseAnswer(gold, null) : null;
      } catch (e) {
        base = null;
        errors.push({ line, message: `Standardantwort ungültig: ${reason(e)}` });
      }
      return;
    }
    const [left, answer] = s.split(/\s*=>\s*/);
    const tags = [...left.matchAll(/\[([a-z])\]/g)].map((m) => TAGS[m[1]] ?? `?${m[1]}`);
    const sentence = left.replace(/\s*\[[a-z]\]/g, "").trim();
    if (!family) return errors.push({ line, message: "Satz vor der ersten ==-Zeile" });
    if (!sentence) return errors.push({ line, message: "leerer Satz" });
    try {
      const gold = answer !== undefined ? parseAnswer(answer, base) : base;
      if (!gold) throw new Error("keine Antwort: weder Standardantwort noch =>");
      examples.push({ id: `${family}-${++n}`, family, line, text: sentence, gold, tags });
    } catch (e) {
      errors.push({ line, message: reason(e) });
    }
  });
  return { examples, errors };
}

/** Lowercase, no punctuation, single spaces: for duplicate checks. */
export function normalize(s: string) {
  return s.toLowerCase().normalize("NFC").replace(/[^\p{L}\p{N} ]/gu, " ").replace(/\s+/g, " ").trim();
}

export const answerText = (e: Example) => serializeCommand(e.gold);
export const commandOf = (e: Example): CommandName => e.gold.befehl;
