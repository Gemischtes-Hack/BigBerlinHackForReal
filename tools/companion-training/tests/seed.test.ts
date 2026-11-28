import { test } from "node:test";
import assert from "node:assert/strict";
import { COMMAND_NAMES } from "../src/schema.ts";
import { loadTestSet, parseExamples } from "../src/data.ts";
import { checkSeed } from "../seed/check.ts";

const header: Record<string, string> = {
  verspaetung: '{"befehl":"verspaetung","minuten":null,"richtung":"spaeter"}',
  pause: '{"befehl":"pause","minuten":null}',
  abstieg: '{"befehl":"abstieg","grund":null,"art":"kurz"}',
  tageslicht: '{"befehl":"tageslicht","frage":"dunkel"}',
  finde: '{"befehl":"finde","was":"wasser","richtung":"egal"}',
  ankunft: '{"befehl":"ankunft","ziel":"ende"}',
  rest: '{"befehl":"rest","was":"strecke"}',
  position: '{"befehl":"position","was":"ort"}',
  wetter: '{"befehl":"wetter","wann":"jetzt"}',
  unklar: '{"befehl":"unklar","grund":"ausserhalb"}',
};
const fixture = (n: number) =>
  COMMAND_NAMES.map((c) => `== ${c} | ${header[c] ?? `{"befehl":"${c}"}`}\n` + Array.from({ length: n }, (_, i) => `xq ${c} zz${i} yy`).join("\n")).join("\n\n");

test("overrides: fields, bare command, full JSON", () => {
  const { examples, errors } = parseExamples(
    '== v | {"befehl":"verspaetung","minuten":null,"richtung":"spaeter"}\naa [d][w] => minuten=45\nbb => richtung=frueher minuten=null\ncc => notfall\ndd => {"befehl":"rest","was":"zeit"}\nee => farbe=rot\nff => minuten=dreissig',
  );
  assert.deepEqual(examples.map((e) => e.gold), [
    { befehl: "verspaetung", minuten: 45, richtung: "spaeter" },
    { befehl: "verspaetung", minuten: null, richtung: "frueher" },
    { befehl: "notfall" },
    { befehl: "rest", was: "zeit" },
  ]);
  assert.deepEqual(examples[0].tags, ["dialekt", "zahlwort"]);
  assert.deepEqual(errors.map((e) => e.line), [6, 7]);
});

test("empty template is not ready, a full one is", () => {
  assert.equal(checkSeed(fixture(0)).problems.length, 13);
  const r = checkSeed(fixture(10));
  assert.deepEqual(r.problems, []);
  assert.equal(r.examples.length, 130);
});

test("test-set sentences and duplicates are rejected", () => {
  const leaked = loadTestSet("entwicklung")[0].text;
  const r = checkSeed(fixture(10) + `\n${leaked}\nxq notfall zz1 yy`);
  assert.equal(r.problems.length, 2);
});
