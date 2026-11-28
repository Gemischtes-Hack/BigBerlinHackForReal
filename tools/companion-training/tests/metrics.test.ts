import { test } from "node:test";
import assert from "node:assert/strict";
import type { Command } from "../src/schema.ts";
import type { Example } from "../src/data.ts";
import { score } from "../eval/metrics.ts";

const ex = (gold: Command, tags: string[] = []): Example => ({ id: "x", family: "f", line: 1, text: "t", gold, tags });

test("exact, command, fields, emergencies, median", () => {
  const s = score([
    { example: ex({ befehl: "finde", was: "wasser", richtung: "voraus" }), pred: { befehl: "finde", was: "wasser", richtung: "egal" }, ms: 10 },
    { example: ex({ befehl: "notfall" }, ["dialekt"]), pred: { befehl: "umkehr" }, ms: 30 },
    { example: ex({ befehl: "pause", minuten: 20 }), pred: { befehl: "notfall" }, ms: 20 },
    { example: ex({ befehl: "stellen" }, ["dialekt"]), pred: { befehl: "stellen" }, ms: 40 },
    { example: ex({ befehl: "rest", was: "zeit" }), pred: null, ms: 50 },
  ]);
  assert.equal(s.exact, 1 / 5);
  assert.equal(s.command, 2 / 5);
  assert.equal(s.fields, 1 / 4);
  assert.equal(s.invalid, 1);
  assert.deepEqual([s.emergencyMissed, s.emergencies, s.emergencyFalse, s.nonEmergencies], [1, 1, 1, 4]);
  assert.equal(s.medianMs, 30);
  assert.deepEqual(s.byTag, { dialekt: "1/2" });
});
