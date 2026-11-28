// Runs one model over a test set and writes runs/<set>__<name>.{jsonl,json}.
//   npm --prefix tools/companion-training run eval -- --set entwicklung --url http://127.0.0.1:3209/v1 --name LFM2.5-350M [options]
// Options:
//   --model ID            model field of the request (default: --name)
//   --key-env VAR         send "Authorization: Bearer $VAR" (cloud endpoints)
//   --grammar gbnf|json   constrain output: gbnf = llama.cpp "grammar", json = response_format json_schema
//   --no-think            chat_template_kwargs.enable_thinking=false (llama.cpp, Qwen3/3.5)
//   --extra '{...}'       merged into every request body
//   --module FILE#fn      instead of an endpoint: a local function (text) => Command | null, e.g. the rules
//   --plus-emergency FILE#fn  OR a rule (text) => boolean on top: true forces notfall
//   --limit N             first N sentences only (smoke test)
//   --confirm-gesperrt    required for the locked set; every run is logged in runs/gesperrt-log.txt
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { commandGrammar, commandJsonSchema, parseCommand, TASK_DESCRIPTION, type Command } from "../src/schema.ts";
import { loadTestSet, parseExamples, TEST_SETS, type TestSet } from "../src/data.ts";
import { score, type Prediction } from "./metrics.ts";

const { values: a } = parseArgs({
  options: {
    set: { type: "string", default: "entwicklung" },
    url: { type: "string" },
    name: { type: "string" },
    model: { type: "string" },
    "key-env": { type: "string" },
    grammar: { type: "string" },
    "no-think": { type: "boolean", default: false },
    extra: { type: "string" },
    module: { type: "string" },
    "plus-emergency": { type: "string" },
    limit: { type: "string" },
    "max-tokens": { type: "string", default: "64" },
    "confirm-gesperrt": { type: "boolean", default: false },
  },
});

const runs = path.join(import.meta.dirname, "runs");
mkdirSync(runs, { recursive: true });

if (a.set === "gesperrt" && !a["confirm-gesperrt"])
  throw new Error("gesperrt nur einmal für die Endmessung, mit --confirm-gesperrt.");
const examples = (TEST_SETS.includes(a.set as TestSet)
  ? loadTestSet(a.set as TestSet)
  : parseExamples(readFileSync(a.set!, "utf8")).examples
).slice(0, a.limit ? Number(a.limit) : undefined);
const setName = path.basename(a.set!, ".txt");
const name = a.name ?? a.model ?? (a.module ? path.basename(a.module.split("#")[0]) : undefined);
if (!name) throw new Error("--name fehlt");
if (!a.url && !a.module) throw new Error("--url oder --module fehlt");
if (a.set === "gesperrt") appendFileSync(path.join(runs, "gesperrt-log.txt"), `${new Date().toISOString()} ${name}\n`);

async function load<T>(spec: string): Promise<T> {
  const [file, fn] = spec.split("#");
  const mod = await import(pathToFileURL(path.resolve(file)).href);
  if (typeof mod[fn] !== "function") throw new Error(`${file} exportiert keine Funktion ${fn}`);
  return mod[fn];
}
const local = a.module ? await load<(t: string) => Command | null | Promise<Command | null>>(a.module) : null;
const emergency = a["plus-emergency"] ? await load<(t: string) => boolean>(a["plus-emergency"]) : null;

const key = a["key-env"] ? process.env[a["key-env"]] : undefined;
if (a["key-env"] && !key) throw new Error(`${a["key-env"]} ist nicht gesetzt`);
const grammar = a.grammar === "gbnf" ? { grammar: commandGrammar() } : a.grammar === "json"
  ? { response_format: { type: "json_schema", json_schema: { name: "befehl", strict: true, schema: commandJsonSchema() } } }
  : {};

async function ask(text: string): Promise<string> {
  const body = {
    model: a.model ?? name,
    messages: [{ role: "system", content: TASK_DESCRIPTION }, { role: "user", content: text }],
    temperature: 0,
    max_tokens: Number(a["max-tokens"]),
    ...grammar,
    ...(a["no-think"] ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    ...(a.extra ? JSON.parse(a.extra) : {}),
  };
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${a.url!.replace(/\/$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    });
    if (res.ok) {
      const j = (await res.json()) as { choices: { message: { content: string | null } }[] };
      return j.choices[0]?.message?.content ?? "";
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
      continue;
    }
    throw new Error(`${res.status} ${await res.text()}`);
  }
}

if (!local) await ask("Hallo"); // warm-up, not timed

const rows: (Prediction & { raw: string })[] = [];
for (const ex of examples) {
  const t0 = performance.now();
  let raw = "";
  let pred: Command | null;
  if (local) {
    pred = await local(ex.text);
    raw = JSON.stringify(pred);
  } else {
    raw = await ask(ex.text);
    pred = parseCommand(raw);
  }
  const ms = performance.now() - t0;
  if (emergency?.(ex.text)) pred = { befehl: "notfall" };
  rows.push({ example: ex, pred, ms, raw });
  process.stdout.write(".");
}
process.stdout.write("\n");

const summary = { name, set: setName, grammar: a.module ? "–" : (a.grammar ?? "none"), date: new Date().toISOString(), ...score(rows) };
const base = path.join(runs, `${setName}__${name.replace(/[^\w.-]+/g, "_")}${a.grammar ? `__${a.grammar}` : ""}`);
writeFileSync(`${base}.jsonl`, rows.map((r) => JSON.stringify({ id: r.example.id, text: r.example.text, gold: r.example.gold, pred: r.pred, raw: r.raw, ms: Math.round(r.ms) })).join("\n") + "\n");
writeFileSync(`${base}.json`, JSON.stringify(summary, null, 2) + "\n");
console.log(summary);
