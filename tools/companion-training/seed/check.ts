// Checks the seed file: format, counts per command, mix, overlap with the test sets.
//   npm --prefix tools/companion-training run seed:check -- [file ...]   (default: saat.txt and saat_en.txt)
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { COMMAND_NAMES } from "../src/schema.ts";
import { loadTestSet, normalize, parseExamples, TEST_SETS, type Example } from "../src/data.ts";

export const TARGET = 10;
const MIN = 8;

const words = (s: string) => new Set(normalize(s).split(" "));
function jaccard(a: Set<string>, b: Set<string>) {
  let both = 0;
  for (const w of a) if (b.has(w)) both++;
  return both / (a.size + b.size - both);
}

export function checkSeed(text: string) {
  const { examples, errors } = parseExamples(text);
  const problems = errors.map((e) => `Zeile ${e.line}: ${e.message}`);
  const warnings: string[] = [];

  const seen = new Map<string, number>();
  for (const e of examples) {
    if (e.text.includes("<") || e.text.includes(">")) problems.push(`Zeile ${e.line}: Platzhalter oder Pfeil falsch ("=>" mit Leerzeichen davor)`);
    if (e.tags.some((t) => t.startsWith("?"))) problems.push(`Zeile ${e.line}: unbekanntes Merkmal ${e.tags.join(" ")}`);
    const k = normalize(e.text);
    if (seen.has(k)) problems.push(`Zeile ${e.line}: gleicher Satz wie Zeile ${seen.get(k)}`);
    seen.set(k, e.line);
    if (k.split(" ").length > 30) warnings.push(`Zeile ${e.line}: sehr lang (${k.split(" ").length} Wörter)`);
  }

  // Overlap with the test sets. Only the seed line is shown, never the test sentence.
  const test = TEST_SETS.flatMap(loadTestSet);
  const exact = new Set(test.map((t) => normalize(t.text)));
  const testWords = test.map((t) => words(t.text));
  for (const e of examples) {
    if (exact.has(normalize(e.text))) problems.push(`Zeile ${e.line}: steht so in einem Testteil, bitte neu formulieren`);
    else {
      const w = words(e.text);
      if (w.size >= 4 && testWords.some((t) => jaccard(w, t) >= 0.75)) warnings.push(`Zeile ${e.line}: sehr ähnlich zu einem Testsatz, besser umformulieren`);
    }
  }

  const perCommand = Object.fromEntries(COMMAND_NAMES.map((c) => [c, examples.filter((e) => e.gold.befehl === c).length]));
  for (const [c, n] of Object.entries(perCommand)) if (n < MIN) problems.push(`${c}: ${n} Sätze, mindestens ${MIN} (Ziel ${TARGET})`);
  const tagCount = (t: string) => examples.filter((e) => e.tags.includes(t)).length;
  const mix = { dialekt: tagCount("dialekt"), "tippfehler/spracherkennung": tagCount("tippfehler") + tagCount("spracherkennung"), zahlwort: tagCount("zahlwort"), verneint: tagCount("verneint"), mehrere: tagCount("mehrere") };
  const want = { dialekt: 25, "tippfehler/spracherkennung": 13, zahlwort: 6, verneint: 5, mehrere: 10 };
  for (const [k, n] of Object.entries(mix)) if (n < want[k as keyof typeof want]) warnings.push(`Merkmal ${k}: ${n}, empfohlen mindestens ${want[k as keyof typeof want]}`);
  const notfallWord = examples.filter((e) => e.gold.befehl === "notfall" && /notfall/i.test(e.text)).length;
  if (notfallWord > 3) warnings.push(`notfall: ${notfallWord} Sätze enthalten das Wort "Notfall", besser umschreiben`);

  return { examples, problems, warnings, perCommand, mix };
}

const defaults = ["saat.txt", "saat_en.txt"].map((f) => path.join(import.meta.dirname, f)).filter(existsSync);
if (process.argv[1]?.endsWith("check.ts")) for (const file of process.argv.length > 2 ? process.argv.slice(2) : defaults) {
  const r = checkSeed(readFileSync(file, "utf8"));
  console.log(`${file}: ${r.examples.length} Sätze\n`);
  for (const [c, n] of Object.entries(r.perCommand)) console.log(`  ${c.padEnd(12)} ${String(n).padStart(3)} ${n >= TARGET ? "ok" : n >= MIN ? "knapp" : "fehlt"}`);
  console.log(`\n  Merkmale: ${Object.entries(r.mix).map(([k, n]) => `${k} ${n}`).join(", ")}\n`);
  for (const w of r.warnings) console.log(`  Hinweis: ${w}`);
  for (const p of r.problems) console.log(`  FEHLER: ${p}`);
  console.log(r.problems.length ? `\nNicht bereit: ${r.problems.length} Fehler.` : `\nBereit für den Export (${r.warnings.length} Hinweise).`);
  if (r.problems.length) process.exitCode = 1;
  console.log("");
}
