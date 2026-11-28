// Markdown table from runs/*.json.
//   npm --prefix tools/companion-training run table -- [--set entwicklung] [--out file.md] [--tags]
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import type { Summary } from "./metrics.ts";

const { values: a } = parseArgs({ options: { set: { type: "string" }, out: { type: "string" }, tags: { type: "boolean", default: false } } });
const dir = path.join(import.meta.dirname, "runs");
const all: Summary[] = readdirSync(dir)
  .filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(readFileSync(path.join(dir, f), "utf8")))
  .filter((s: Summary) => !a.set || s.set === a.set)
  .sort((x: Summary, y: Summary) => x.set.localeCompare(y.set) || y.exact - x.exact);

const pct = (x: number) => `${(x * 100).toFixed(1).replace(".", ",")} %`;
const ms = (x: number) => (x < 1 ? "<1 ms" : `${x} ms`);
const lines = [
  "| Modell | Grammatik | Teil | n | exakt | Befehl richtig | Felder richtig | ungültig | Notfall verpasst | Notfall falsch | Median |",
  "|---|---|---|---|---|---|---|---|---|---|---|",
  ...all.map((s) =>
    `| ${s.name} | ${s.grammar} | ${s.set} | ${s.n} | ${pct(s.exact)} | ${pct(s.command)} | ${pct(s.fields)} | ${s.invalid} | ${s.emergencyMissed}/${s.emergencies} | ${s.emergencyFalse}/${s.nonEmergencies} | ${ms(s.medianMs)} |`,
  ),
];
if (a.tags) {
  const tags = [...new Set(all.flatMap((s) => Object.keys(s.byTag)))].sort();
  lines.push("", `| Modell | Grammatik | ${tags.join(" | ")} |`, `|---|---|${tags.map(() => "---|").join("")}`);
  for (const s of all) lines.push(`| ${s.name} | ${s.grammar} | ${tags.map((t) => s.byTag[t] ?? "").join(" | ")} |`);
}
const md = lines.join("\n") + "\n";
if (a.out) writeFileSync(a.out, md);
process.stdout.write(md);
