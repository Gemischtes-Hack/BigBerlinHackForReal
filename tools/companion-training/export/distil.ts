// Builds the upload folder for distil labs from the seed file.
//   npm --prefix tools/companion-training run export -- [--seed seed/saat.txt,seed/saat_en.txt] [--out export/out] [--train-per-command 3 | --train-share 0.7] [--test seed|entwicklung|FILE]
// --seed: comma-separated; default saat.txt plus saat_en.txt if it exists. German and English alternate in the split.
// --test FILE: the whole seed goes to train.jsonl, FILE (same text format) becomes the platform test set.
// out/dataset/          job_description.json, config.yaml, train.jsonl, test.jsonl  -> distil dataset create --data
// out/smoke/            config.yaml with 128 rows                                     -> generate-synthetic-data-train --config
// out/train-<student>/  config.yaml per student                                       -> slm create-from-dataset --config
// out/teacher-<name>/   config.yaml per teacher evaluation                            -> teacher-evaluation create-from-dataset --config
// out/short/            job description with SHORT_TASK_DESCRIPTION; add a generated train.jsonl -> dataset create
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { COMMAND_NAMES, parseCommand, serializeCommand, SHORT_TASK_DESCRIPTION, TASK_DESCRIPTION } from "../src/schema.ts";
import { loadTestSet, normalize, type Example } from "../src/data.ts";
import { checkSeed } from "../seed/check.ts";

const here = import.meta.dirname;
const { values: a } = parseArgs({
  options: {
    seed: { type: "string", default: ["saat.txt", "saat_en.txt"].map((f) => path.join(here, "..", "seed", f)).filter(existsSync).join(",") },
    out: { type: "string", default: path.join(here, "out") },
    "train-per-command": { type: "string", default: "3" },
    "train-share": { type: "string" },
    test: { type: "string", default: "seed" },
  },
});

export const TEACHER = "zai.glm-5.3-low-thinking";
export const CLOUD_TEACHER = "google.gemini-3.8-flash";
// LFM2.5 and Qwen3 run in wllama 2.3.7 on the phone; Qwen3.5 (arch qwen35) does not, laptop only.
export const STUDENTS = ["LFM2.5-350M", "Qwen3-0.6B", "Qwen3.5-0.8B", "gemma-3-270m-it"];

export const GENERATION =
  "Every input is one short sentence that a hiker says into a phone or types on the trail, mostly German and sometimes English, usually 3 to 15 words, colloquial, often without punctuation or capital letters. The answer is the same for a German and an English sentence. " +
  "Vary wording and sentence structure strongly; never reuse the wording of the examples. Mix standard German with Bavarian, Swabian, Swiss German and Berlin colouring, plain spoken English, typos, and speech recognition errors (wrongly split or similar-sounding words). " +
  "Write durations both as digits and in words. Real emergencies are described in everyday words and rarely contain the word Notfall. " +
  "Also write sentences that resemble one command but belong to another, emergencies that are explicitly denied or long over, sentences with two requests, gibberish, topics outside the list, and requests to judge whether something is safe, allowed or doable. " +
  "The answer is exactly one line of JSON as defined in the task description, keys in the stated order, no spaces, nothing else.";

export const VALIDATION =
  "Work out the correct command and fields from the sentence and the task description yourself before reading the answer. " +
  "Reject the example if the answer differs from yours, has a field the command does not have or misses one, gives a minute value the sentence does not state, is not exactly one line of JSON, " +
  "or if the sentence is neither German nor English, is longer than two sentences, or names the command or its label itself.";

export const JUDGE =
  "Output 'good' only if the answer is exactly one line of JSON with one command from the task description, all of its fields and no others, and the command and every field match the reference answer. Otherwise output 'bad'.";

const MUTATORS = `  mutators:
    - name: case
      values:
        - "a sentence saying the group is behind or ahead of schedule, with or without a duration"
        - "a sentence asking whether there is enough time for a break, with or without a duration"
        - "a sentence about wanting to stop and go down because of pain, blisters, tiredness, weather or time, with no emergency"
        - "a sentence about going back to the starting point"
        - "a sentence about daylight: when it gets dark or light, or whether the group arrives before dark"
        - "a sentence looking for drinking water, a hut, food or drink, shelter, a bus or cable car stop, or a toilet, on the way ahead, behind, or anywhere"
        - "a sentence asking at what time the group reaches the end, the summit or pass, or the hut"
        - "a sentence asking how much distance, walking time, ascent or descent is left"
        - "a sentence asking where the group is or at what altitude"
        - "a sentence asking what the forecast says now, later, at the highest point or at the end"
        - "a sentence asking which difficult or dangerous spots are still ahead"
        - "a real emergency in everyday words, mostly without the word Notfall: an injury, a fall, serious illness, someone missing, stuck or lost, or a question for the emergency number"
        - "a sentence where an emergency is explicitly denied or long over, and the hiker asks for something else from the list"
        - "a sentence with two requests at once"
        - "a sentence about a topic outside the list, such as food, football, the phone battery, a joke or general knowledge"
        - "gibberish or a garbled sentence without recognisable meaning"
        - "a request to judge whether something is safe, allowed or doable"
      target_distribution: [2, 1, 2, 1, 1, 3, 2, 1, 2, 2, 1, 3, 2, 1, 1, 1, 1]
    - name: style
      values:
        - "in plain spoken standard German"
        - "with Bavarian, Swabian, Swiss German or Berlin colouring"
        - "with typos or speech recognition errors"
        - "with any numbers or durations written out in words"
        - "in plain spoken English, as a hiker would say it"
      target_distribution: [3, 2, 2, 1, 2]`;

export function config(o: { student?: string; teacher?: string; target?: number } = {}) {
  return `base:
  task: question-answering
  student_model_name: ${o.student ?? STUDENTS[0]}
  teacher_model_name: ${o.teacher ?? TEACHER}
  llm_num_parallel_requests: 32
tuning:
  num_train_epochs: 3
  per_device_train_batch_size: 16
  gradient_accumulation_steps: 1
  learning_rate: 0.0002
evaluation:
  llm_as_a_judge_model_name: ${TEACHER}
synthgen:
  output_is_json: true
  teacher_temperature: 0.7
  train_generation_target: ${o.target ?? 1500}
  validation_instructions: >-
    ${VALIDATION}
${MUTATORS}
`;
}

const row = (e: Example) =>
  JSON.stringify({ messages: [{ role: "user", content: e.text }, { role: "assistant", content: serializeCommand(e.gold) }] });
const jsonl = (rows: Example[]) => rows.map(row).join("\n") + (rows.length ? "\n" : "");
const order = (e: Example) => createHash("sha256").update(e.text).digest("hex");

const english = (e: Example) => e.family.endsWith("-en");

/** Per command, a fixed pseudo-random pick goes to train, the rest to test; German and English alternate.
 *  perCommand >= 1 is a count, below 1 a share of each command's rows per language. */
export function split(seed: Example[], perCommand: number) {
  const train: Example[] = [];
  const test: Example[] = [];
  const byHash = (rows: Example[]) => rows.sort((x, y) => order(x).localeCompare(order(y)));
  for (const c of COMMAND_NAMES) {
    const mine = seed.filter((e) => e.gold.befehl === c);
    const de = byHash(mine.filter((e) => !english(e)));
    const en = byHash(mine.filter(english));
    if (perCommand < 1) {
      // the share per language, so both languages are in train and test alike
      for (const rows of [de, en]) {
        const n = Math.round(rows.length * perCommand);
        train.push(...rows.slice(0, n));
        test.push(...rows.slice(n));
      }
      continue;
    }
    const rows = Array.from({ length: Math.max(de.length, en.length) }, (_, i) => [de[i], en[i]]).flat().filter((e): e is Example => !!e);
    train.push(...rows.slice(0, perCommand));
    test.push(...rows.slice(perCommand));
  }
  return { train, test };
}

if (process.argv[1]?.endsWith("distil.ts")) {
  const seed: Example[] = [];
  for (const file of a.seed!.split(",")) {
    const check = checkSeed(readFileSync(file, "utf8"));
    if (check.problems.length) {
      for (const p of check.problems) console.error(`FEHLER ${path.basename(file)}: ${p}`);
      throw new Error("Saat nicht bereit, erst npm --prefix tools/companion-training run seed:check");
    }
    for (const e of check.examples) if (!seed.some((s) => normalize(s.text) === normalize(e.text))) seed.push(e);
  }
  let { train, test } = split(seed, Number(a["train-share"] ?? a["train-per-command"]));
  if (a.test === "entwicklung") {
    train = seed;
    test = loadTestSet("entwicklung");
  } else if (a.test !== "seed") {
    const file = checkSeed(readFileSync(a.test!, "utf8"));
    if (file.problems.some((p) => p.startsWith("Zeile"))) throw new Error(`${a.test}: ${file.problems.join("; ")}`);
    const inTrain = new Set(seed.map((e) => normalize(e.text)));
    train = seed;
    test = file.examples.filter((e) => !inTrain.has(normalize(e.text)));
  }
  for (const e of [...train, ...test]) if (!parseCommand(serializeCommand(e.gold))) throw new Error(`ungültig: ${e.text}`);

  const out = a.out!;
  rmSync(out, { recursive: true, force: true });
  const write = (rel: string, text: string) => {
    mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    writeFileSync(path.join(out, rel), text);
  };
  write(
    "dataset/job_description.json",
    JSON.stringify({ task_description: TASK_DESCRIPTION, synthetic_data_generation_instructions: GENERATION, llm_as_a_judge_instructions: JUDGE }, null, 2) + "\n",
  );
  write("dataset/config.yaml", config());
  // same rows, short system prompt: upload the downloaded generated train.jsonl next to these files
  write(
    "short/job_description.json",
    JSON.stringify({ task_description: SHORT_TASK_DESCRIPTION, synthetic_data_generation_instructions: GENERATION, llm_as_a_judge_instructions: JUDGE }, null, 2) + "\n",
  );
  write("short/config.yaml", config());
  write("short/test.jsonl", jsonl(test));
  write("dataset/train.jsonl", jsonl(train));
  write("dataset/test.jsonl", jsonl(test));
  write("smoke/config.yaml", config({ target: 128 }));
  write("topup/config.yaml", config({ target: 500 }));
  for (const s of STUDENTS) write(`train-${s}/config.yaml`, config({ student: s }));
  write("teacher-glm/config.yaml", config());
  write("teacher-gemini/config.yaml", config({ teacher: CLOUD_TEACHER }));
  console.log(`${out}: train ${train.length} (${train.filter(english).length} englisch), test ${test.length} (${test.filter(english).length} englisch) (${a.test === "seed" ? "aus der Saat" : a.test === "entwicklung" ? "Entwicklungsteil" : a.test})`);
}
