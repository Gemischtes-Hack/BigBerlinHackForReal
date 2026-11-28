// Writes saat.txt (or saat_en.txt) with an open-weight model via OpenRouter: one request per command,
// every row checked against the schema, duplicates and near-copies of test sentences dropped.
//   npm --prefix tools/companion-training run seed:generate -- [--model z-ai/glm-5.3] [--per-command 15] [--ask 22]
//   npm --prefix tools/companion-training run seed:generate -- --probe          3 sentences, nothing written
//   npm --prefix tools/companion-training run seed:generate -- --lang en        English, 10 per command -> saat_en.txt
// Key: OPENROUTER_API_KEY in tools/companion-training/.env.local (ignored). Answers are cached in seed/raw/,
// so a second run only filters again and costs nothing. The test sets are never sent.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { COMMAND_NAMES, commandSchema, FIELDS, TASK_DESCRIPTION, type Command, type CommandName } from "../src/schema.ts";
import { loadTestSet, normalize, TAGS, TEST_SETS } from "../src/data.ts";

const here = import.meta.dirname;
const { values: a } = parseArgs({
  options: {
    model: { type: "string", default: "z-ai/glm-5.3" },
    lang: { type: "string", default: "de" },
    "per-command": { type: "string" },
    ask: { type: "string" },
    probe: { type: "boolean", default: false },
    out: { type: "string" },
  },
});
const EN = a.lang === "en";
if (!EN && a.lang !== "de") throw new Error("--lang de|en");
const RAW = path.join(here, "raw", ...(EN ? ["en"] : []));
const OUT = a.out ?? path.join(here, EN ? "saat_en.txt" : "saat.txt");
const PER_COMMAND = Number(a["per-command"] ?? (EN ? 10 : 15));
const ASK = Number(a.ask ?? (EN ? 15 : 22));

// Char trigram Jaccard over normalised text; >= NEAR counts as a copy of a test sentence (see README).
export const NEAR = 0.5;
const SELF_NEAR = 0.7;

function trigrams(s: string) {
  const t = ` ${normalize(s)} `;
  const out = new Set<string>();
  for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
  return out;
}
export function similarity(x: Set<string>, y: Set<string>) {
  let both = 0;
  for (const g of x) if (y.has(g)) both++;
  return both / (x.size + y.size - both || 1);
}
const wordSet = (s: string) => new Set(normalize(s).split(" "));

const FOCUS: Record<CommandName, string> = {
  verspaetung:
    "Die Gruppe ist hinter oder vor dem Zeitplan. Mischen: mit Minuten als Ziffern, mit Zahlwörtern (\"ne dreiviertel stunde\" = 45, \"anderthalb stunden\" = 90, \"zwanzig minuten\"), ohne Zahl (minuten null), ungefähre Angaben wie \"so ca. ne halbe Stunde\" (30). Mindestens 4 Sätze mit Vorsprung (richtung frueher).",
  pause:
    "Ob die Zeit für eine Pause reicht. Brotzeit, Vesper, Rast, kurz hinsetzen, Gipfelbier. Etwa die Hälfte mit Dauer (Ziffern und Wörter), sonst minuten null.",
  abstieg:
    "Abbrechen und hinunter ohne Notlage: Knie, Blasen, Krämpfe (grund schmerz), müde, platt, keine Kraft (muede), Gewitter, Regen, Nebel kommt (wetter), wird zu spät, Zug erwischen (zeit), oder ohne Grund (null). Mindestens 4 mit art sanft (flacher, bequemer, knieschonender Weg). Einige mit ausdrücklich keiner verletzt.",
  umkehr: "Zurück zum Startpunkt, Parkplatz, Auto, Bahnhof am Start, auf demselben Weg zurück, oder wie lang der Rückweg zum Start ist. Nicht: absteigen ins Tal auf anderem Weg.",
  tageslicht:
    "Wann es dunkel wird oder wie lange es noch hell ist (frage dunkel), wann es morgens hell wird / Sonnenaufgang (hell), ob man vor der Dunkelheit ankommt (ankunft). Etwa je ein Drittel.",
  finde:
    "Etwas in der Nähe suchen. Alle Werte von was verwenden: wasser (Quelle, Brunnen, Wasser auffüllen), huette (Hütte zum Übernachten), einkehr (Essen, Kaffee, Bier, Alm mit Bewirtung), unterstand (Schutz vor Regen, Gewitter, Wind), haltestelle (Bus, Bahn, Seilbahn, Gondel), wc (Klo, Toilette). Richtung mischen: mindestens 5 mit voraus (\"weiter vorne\", \"auf dem Weg noch\", \"kommt noch\"), mindestens 5 mit zurueck (\"hinter uns\", \"wo wir vorbei sind\", \"vorhin\"), der Rest egal.",
  ankunft: "Um wie viel Uhr man ankommt: am Ende / Ziel / unten im Ort (ende), am Gipfel, Pass, oben (hoechster_punkt), an der Hütte (huette). Alle drei mischen.",
  rest: "Wie viel noch vor einem liegt: Kilometer (strecke), Gehzeit (zeit), Höhenmeter hinauf (aufstieg), Höhenmeter hinunter (abstieg). Alle vier mischen.",
  position: "Wo man gerade ist (ort), wie hoch man ist / Höhenmeter über Meer (hoehe). Etwa je die Hälfte.",
  wetter:
    "Was die Vorhersage sagt: jetzt (jetzt), heute Nachmittag oder in zwei Stunden (spaeter), oben am Gipfel oder Pass (hoechster_punkt), am Ziel / wenn wir unten sind (ende). Alle vier mischen.",
  stellen: "Welche schwierigen, ausgesetzten, rutschigen oder gefährlichen Stellen noch kommen, Kletterstellen, Schneefelder, Drahtseil. Nur die Frage, was kommt, nicht ob es sicher ist.",
  notfall:
    "Echte Notlage in Alltagsworten, höchstens ein Satz mit dem Wort Notfall: verletzt, blutet stark, umgeknickt und kann nicht auftreten, abgestürzt, bewusstlos, Brustschmerzen, allergischer Schock, jemand vermisst, sitzt fest, verirrt, kommt weder vor noch zurück, Rettung, Bergwacht, Hubschrauber, Notrufnummer. Mindestens 3 mit mehreren Anliegen, bei denen der Notfall vorgeht (z. B. Wetterfrage plus Verletzung).",
  unklar:
    "Drei Arten mischen: Themen außerhalb der Liste (Witz, Fußballergebnis, Rezept, Akku, Musik; grund ausserhalb), Kauderwelsch oder abgebrochene Spracheingabe (unverstaendlich), und Bitten zu beurteilen, ob etwas sicher, erlaubt oder machbar ist (\"ist das sicher?\", \"dürfen wir hier campen\", \"kann man da mit Hund rüber\", \"schaffen wir das überhaupt\"; beurteilung). Mindestens 5 beurteilung. Achtung: \"schaffen wir es vor der Dunkelheit\" wäre tageslicht, nicht unklar.",
};

const FOCUS_EN: Record<CommandName, string> = {
  verspaetung: 'The group is behind or ahead of schedule. Mix: minutes as digits, in words ("three quarters of an hour" = 45, "an hour and a half" = 90, "twenty mins"), no number (minuten null), rough amounts like "about half an hour" (30). At least 3 sentences about being ahead (richtung frueher).',
  pause: "Whether there is time for a break: lunch, snack, rest, sit down, a summit beer. About half with a duration (digits and words), otherwise minuten null.",
  abstieg: "Stop and go down without an emergency: knee, blisters, cramps (grund schmerz), tired, knackered, no energy (muede), storm, rain, fog coming (wetter), getting late, catching the train (zeit), or no reason (null). At least 3 with art sanft (flatter, easier, knee-friendly path). Some saying explicitly that nobody is hurt.",
  umkehr: "Back to the start, car park / parking lot, the car, the station at the start, the same way back, or how long the way back to the start is. Not: descending to the valley by another route.",
  tageslicht: "When it gets dark or how much daylight is left (frage dunkel), when it gets light / sunrise (hell), whether we arrive before dark (ankunft). About a third each.",
  finde: 'Looking for something nearby. Use all values of was: wasser (spring, fountain, refill water), huette (mountain hut to sleep in), einkehr (food, coffee, beer, a place serving food), unterstand (shelter from rain, storm, wind), haltestelle (bus, train, cable car, gondola), wc (loo, toilet, restroom). Mix richtung: at least 3 with voraus ("further on", "coming up", "ahead"), at least 3 with zurueck ("behind us", "that we passed", "earlier"), the rest egal.',
  ankunft: "At what time we arrive: at the end / finish / down in the village (ende), at the summit, pass, top (hoechster_punkt), at the hut (huette). Mix all three.",
  rest: "How much is left ahead: kilometres or miles (strecke), walking time (zeit), metres or feet of ascent (aufstieg), of descent (abstieg). Mix all four.",
  position: "Where we are right now (ort), how high we are / altitude / elevation (hoehe). About half each.",
  wetter: "What the forecast says: now (jetzt), this afternoon or in two hours (spaeter), up at the summit or pass (hoechster_punkt), at the finish / when we are down (ende). Mix all four.",
  stellen: "Which difficult, exposed, slippery or dangerous sections are still ahead, scrambles, snow fields, fixed ropes or cables. Only asking what is coming, not whether it is safe.",
  notfall: "A real emergency in everyday words, at most one sentence with the word emergency: injured, bleeding badly, twisted ankle and cannot put weight on it, fallen, unconscious, chest pain, allergic shock, someone missing, stuck, lost, cannot go forward or back, rescue, mountain rescue, helicopter, emergency number. At least 2 with two requests where the emergency wins (e.g. a weather question plus an injury).",
  unklar: 'Mix three kinds: topics outside the list (a joke, football score, recipe, battery, music; grund ausserhalb), gibberish or cut-off voice input (unverstaendlich), and requests to judge whether something is safe, allowed or doable ("is this safe?", "can we camp here", "can the dog get across", "are we going to make it at all"; beurteilung). At least 4 beurteilung. Note: "will we make it before dark" would be tageslicht, not unklar.',
};

function promptEn(cmd: CommandName, n: number) {
  const fields = FIELDS[cmd].length ? `Fields: ${FIELDS[cmd].join(", ")}.` : "No fields.";
  return [
    `Write ${n} different English sentences that a hiker says into a phone or types on the trail, all belonging to the command "${cmd}". ${fields}`,
    `What it is about: ${FOCUS_EN[cmd]}`,
    "Mix across all sentences:",
    "- short (2 to 5 words) and long (up to 25 words), mostly without punctuation and in lower case",
    "- British and American English, hiker slang (knackered, gnarly, switchbacks, trailhead, scramble), at least 3 casual or slangy ones",
    "- at least 2 with typos or speech recognition errors (swapped letters, wrongly split or similar-sounding words)",
    "- filler words (um, like, so, hey, quick question) where it fits",
    "- numbers in words too, where there are numbers",
    cmd === "notfall"
      ? "- no denied emergencies, every sentence is a real emergency"
      : '- 1 sentence that explicitly says nobody is hurt or mentions a fall from earlier ("no one is injured", "i fell yesterday") but really asks for this command',
    cmd === "notfall" ? "" : "- 1 sentence with two requests where this command is the main one, without a real emergency",
    "- 1 sentence that sounds like another command but belongs here",
    "No names of people, no phone numbers, no characters < > [ ] =. Do not repeat wording.",
    `For each sentence the correct answer according to this description (it is German, the field values stay exactly as written): ${TASK_DESCRIPTION}`,
    "Tags per sentence as letters: d dialect or slang, t typo, a speech recognition error, w number in words, n denied or past emergency, x several requests, m ambiguous, o outside the list. Empty if none applies.",
    `Answer only with JSON: {"zeilen":[{"satz":"...","antwort":{"befehl":"${cmd}"${FIELDS[cmd].map((f) => `,"${f}":...`).join("")}},"merkmale":"dw"}]}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function prompt(cmd: CommandName, n: number) {
  if (EN) return promptEn(cmd, n);
  const fields = FIELDS[cmd].length ? `Felder: ${FIELDS[cmd].join(", ")}.` : "Keine Felder.";
  return [
    `Schreibe ${n} verschiedene deutsche Sätze, die eine wandernde Person unterwegs ins Handy sagt oder tippt und die alle zum Befehl "${cmd}" gehören. ${fields}`,
    `Worum es geht: ${FOCUS[cmd]}`,
    "Mischung über alle Sätze:",
    "- kurz (2 bis 5 Wörter) und lang (bis 25 Wörter), meist ohne Satzzeichen und klein geschrieben",
    "- mindestens 5 mit Dialekt oder Umgangssprache: bairisch, schweizerdeutsch, berlinerisch, schwäbisch",
    "- mindestens 3 mit Tippfehlern oder Spracherkennungsfehlern (vertauschte Buchstaben, falsch getrennte oder ähnlich klingende Wörter)",
    "- Füllwörter (äh, also, sag mal, halt, mal kurz), wo es passt",
    "- Zahlen auch in Worten, wo es Zahlen gibt",
    cmd === "notfall"
      ? "- keine verneinten Notfälle, jeder Satz ist eine echte Notlage"
      : "- 1 bis 2 Sätze, die eine verletzte Person ausdrücklich verneinen oder einen Sturz von früher erwähnen (\"keiner verletzt\", \"gestern bin ich gestürzt\"), aber eigentlich um diesen Befehl bitten",
    cmd === "notfall" ? "" : "- 1 bis 2 Sätze mit zwei Anliegen, bei denen dieser Befehl das eigentliche Anliegen ist, ohne echten Notfall",
    "- 1 bis 2 Sätze, die nach einem anderen Befehl klingen, aber hierher gehören",
    "Keine Namen von Personen, keine Telefonnummern, keine Zeichen < > [ ] =. Wiederhole keine Formulierung.",
    `Zu jedem Satz die richtige Antwort nach dieser Beschreibung: ${TASK_DESCRIPTION}`,
    `Merkmale je Satz als Buchstaben: d Dialekt, t Tippfehler, a Spracherkennungsfehler, w Zahl in Worten, n verneinter oder vergangener Notfall, x mehrere Anliegen, m mehrdeutig, o außerhalb der Liste. Leer, wenn nichts zutrifft.`,
    `Antworte nur mit JSON: {"zeilen":[{"satz":"...","antwort":{"befehl":"${cmd}"${FIELDS[cmd].map((f) => `,"${f}":...`).join("")}},"merkmale":"dw"}]}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function apiKey() {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key?.startsWith("sk-or-")) throw new Error("OPENROUTER_API_KEY fehlt (tools/companion-training/.env.local, siehe .env.example)");
  return key;
}

type Raw = { model: string; date: string; prompt: string; content: string; usage: Record<string, unknown> };

async function ask(model: string, text: string): Promise<Raw> {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey()}`, "Content-Type": "application/json", "X-Title": "wander-training" },
    body: JSON.stringify({
      model,
      messages: [{ role: "user", content: text }],
      temperature: 0.9,
      max_tokens: 12000,
      reasoning: { effort: "low" },
      response_format: { type: "json_object" },
      usage: { include: true },
    }),
    signal: AbortSignal.timeout(300_000),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(`${res.status}: ${JSON.stringify(body.error ?? body).slice(0, 300)}`);
  return { model: body.model ?? model, date: new Date().toISOString(), prompt: text, content: body.choices[0].message.content ?? "", usage: body.usage ?? {} };
}

type Row = { cmd: CommandName; text: string; gold: Command; tags: string[] };

// Sentences dropped on review (seed/verworfen.txt, "sentence # reason").
const rejected = new Set(
  (existsSync(path.join(here, "verworfen.txt")) ? readFileSync(path.join(here, "verworfen.txt"), "utf8") : "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => normalize(l.split(" # ")[0])),
);

function rowsOf(cmd: CommandName, raw: Raw, drop: Record<string, number>): Row[] {
  const count = (k: string) => (drop[k] = (drop[k] ?? 0) + 1);
  let parsed: { zeilen?: unknown[] };
  try {
    const c = raw.content;
    parsed = JSON.parse(c.slice(c.indexOf("{"), c.lastIndexOf("}") + 1));
  } catch {
    count("kein JSON");
    return [];
  }
  const out: Row[] = [];
  for (const z of parsed.zeilen ?? []) {
    const r = z as { satz?: unknown; antwort?: unknown; merkmale?: unknown };
    const text = typeof r.satz === "string" ? r.satz.replace(/\s+/g, " ").trim() : "";
    if (!text || /[<>\[\]=#]/.test(text) || text.split(" ").length > 30) { count("Form"); continue; }
    // The model sometimes writes "null" or 0 for "not given"; both mean null here.
    const answer = { ...(r.antwort as Record<string, unknown>) };
    for (const f of FIELDS[cmd]) if (answer[f] === "null" || (f === "minuten" && answer[f] === 0)) answer[f] = null;
    if (rejected.has(normalize(text))) { count("Durchsicht"); continue; }
    const gold = commandSchema.safeParse(answer);
    if (!gold.success) { count("Schema"); continue; }
    if (gold.data.befehl !== cmd) { count("anderer Befehl"); continue; }
    const letters = typeof r.merkmale === "string" ? r.merkmale : Array.isArray(r.merkmale) ? r.merkmale.join("") : "";
    const tags = [...new Set(letters.replace(/[^a-z]/g, "").split(""))].filter((t) => t in TAGS);
    out.push({ cmd, text, gold: gold.data, tags });
  }
  return out;
}

/** Spread over answers (field values) first, then prefer rows with rarer tags. */
function pick(rows: Row[], n: number): Row[] {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const k = JSON.stringify(r.gold);
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const lists = [...groups.values()].map((g) => g.sort((x, y) => y.tags.length - x.tags.length));
  const out: Row[] = [];
  while (out.length < n && lists.some((l) => l.length)) for (const l of lists) if (l.length && out.length < n) out.push(l.shift()!);
  return out;
}

function line(r: Row, base: Command) {
  const diff = FIELDS[r.cmd]
    .filter((f) => (r.gold as Record<string, unknown>)[f] !== (base as Record<string, unknown>)[f])
    .map((f) => `${f}=${(r.gold as Record<string, unknown>)[f] ?? "null"}`);
  return [r.text, ...r.tags.map((t) => `[${t}]`), ...(diff.length ? ["=>", ...diff] : [])].join(" ");
}

/** Keeps the template (comments and == lines) and puts the sentences under each header. */
function render(template: string, chosen: Map<CommandName, Row[]>) {
  const out: string[] = [];
  let cmd: CommandName | null = null;
  const flush = () => {
    if (!cmd) return;
    const base = commandSchema.parse(JSON.parse(headers.get(cmd)!));
    if (base.befehl !== cmd) throw new Error(`Kopfzeile ${cmd} passt nicht zu ${base.befehl}`);
    for (const r of chosen.get(cmd) ?? []) out.push(line(r, base));
    out.push("");
    cmd = null;
  };
  const headers = new Map<CommandName, string>();
  for (const raw of template.split("\n")) {
    const s = raw.trim();
    if (s.startsWith("==")) {
      flush();
      const [name, gold] = s.replace(/^==\s*/, "").split(/\s*\|\s*/);
      cmd = name.replace(/-en$/, "") as CommandName;
      headers.set(cmd, gold);
      out.push(s);
    } else if (s.startsWith("#")) out.push(raw);
    else if (!s && !cmd) out.push("");
  }
  flush();
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

/** saat.txt is its own template; saat_en.txt takes the headers of saat.txt with an -en family name. */
function template() {
  if (existsSync(OUT)) return readFileSync(OUT, "utf8");
  const de = readFileSync(path.join(here, "saat.txt"), "utf8");
  const heads = de.split("\n").filter((l) => l.startsWith("==")).map((l) => l.replace(/^==\s*(\w+)/, "== $1-en"));
  return ["# Englische Saat, erzeugt mit seed:generate -- --lang en (GLM-5.3). Gleiche Befehle und Felder wie saat.txt, siehe tools/companion-training/seed/README.md", "", ...heads.flatMap((h) => [h, ""])].join("\n");
}

async function main() {
  if (a.probe) {
    const r = await ask(a.model!, prompt("finde", 3).replace(/mindestens \d+/g, "einige"));
    console.log(r.model, JSON.stringify(r.usage));
    console.log(r.content);
    return;
  }
  mkdirSync(RAW, { recursive: true });
  const perCommand = PER_COMMAND;
  const drop: Record<string, number> = {};
  const all: Row[] = [];
  let cost = 0;
  const models = new Set<string>();
  for (const cmd of COMMAND_NAMES) {
    const file = path.join(RAW, `${cmd}.json`);
    let raw: Raw;
    if (existsSync(file)) raw = JSON.parse(readFileSync(file, "utf8"));
    else {
      process.stdout.write(`  ${cmd} ...`);
      raw = await ask(a.model!, prompt(cmd, ASK));
      writeFileSync(file, JSON.stringify(raw, null, 2));
      console.log(` ${raw.usage.completion_tokens ?? "?"} Tokens`);
    }
    models.add(raw.model);
    cost += Number(raw.usage.cost ?? 0);
    all.push(...rowsOf(cmd, raw, drop));
  }

  // Duplicates, near-copies of test sentences, near-copies within the seed.
  const test = TEST_SETS.flatMap(loadTestSet);
  const testGrams = test.map((t) => trigrams(t.text));
  const testWords = test.map((t) => wordSet(t.text));
  const seen = new Set<string>();
  const kept: (Row & { g: Set<string> })[] = [];
  for (const r of all) {
    const k = normalize(r.text);
    if (seen.has(k)) { drop["doppelt"] = (drop["doppelt"] ?? 0) + 1; continue; }
    seen.add(k);
    const g = trigrams(r.text);
    const w = wordSet(r.text);
    const nearTest = testGrams.some((t) => similarity(g, t) >= NEAR) || (w.size >= 4 && testWords.some((t) => similarity(w, t) >= 0.75));
    if (nearTest) { drop["nahe Testsatz"] = (drop["nahe Testsatz"] ?? 0) + 1; continue; }
    if (kept.some((o) => similarity(g, o.g) >= SELF_NEAR)) { drop["nahe Saatsatz"] = (drop["nahe Saatsatz"] ?? 0) + 1; continue; }
    kept.push({ ...r, g });
  }

  const chosen = new Map(COMMAND_NAMES.map((c) => [c, pick(kept.filter((r) => r.cmd === c), perCommand)]));
  writeFileSync(OUT, render(template(), chosen));

  console.log(`\nModell: ${[...models].join(", ")}  Kosten: ${cost.toFixed(4)} USD`);
  console.log(`erzeugt ${all.length}, behalten ${kept.length}, verworfen ${JSON.stringify(drop)}`);
  for (const c of COMMAND_NAMES) console.log(`  ${c.padEnd(12)} ${String(kept.filter((r) => r.cmd === c).length).padStart(3)} gültig, ${chosen.get(c)!.length} in der Saat`);
  console.log(`-> ${OUT}`);
}

if (process.argv[1]?.endsWith("generate.ts")) await main();
