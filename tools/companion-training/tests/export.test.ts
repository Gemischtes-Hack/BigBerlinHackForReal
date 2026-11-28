import { test } from "node:test";
import assert from "node:assert/strict";
import { COMMAND_NAMES } from "../src/schema.ts";
import { checkSeed } from "../seed/check.ts";
import { split } from "../export/distil.ts";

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

test("export split: fixed per command, nothing lost", () => {
  const seed = checkSeed(fixture(10)).examples;
  const a = split(seed, 3);
  const b = split([...seed].reverse(), 3);
  assert.equal(a.train.length, 39);
  assert.equal(a.test.length, 91);
  assert.deepEqual(a.train.map((e) => e.text).sort(), b.train.map((e) => e.text).sort());
});
