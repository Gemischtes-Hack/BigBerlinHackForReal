import { test } from "node:test";
import assert from "node:assert/strict";
import { COMMAND_NAMES, parseCommand, serializeCommand, TASK_DESCRIPTION } from "../src/schema.ts";

test("13 commands, all named in the task description", () => {
  assert.equal(COMMAND_NAMES.length, 13);
  for (const n of COMMAND_NAMES) assert.ok(TASK_DESCRIPTION.includes(`${n}`), n);
  assert.ok(!TASK_DESCRIPTION.includes("\n"));
});

test("fixed key order", () => {
  assert.equal(
    serializeCommand({ richtung: "voraus", was: "wasser", befehl: "finde" } as never),
    '{"befehl":"finde","was":"wasser","richtung":"voraus"}',
  );
  const c = parseCommand('{"richtung":"spaeter","minuten":40,"befehl":"verspaetung"}');
  assert.equal(c && serializeCommand(c), '{"befehl":"verspaetung","minuten":40,"richtung":"spaeter"}');
});

test("invalid answers are null", () => {
  for (const t of [
    "",
    "Ich weiß es nicht",
    '{"befehl":"fliegen"}',
    '{"befehl":"pause"}',
    '{"befehl":"pause","minuten":"20"}',
    '{"befehl":"pause","minuten":20,"grund":"muede"}',
    '{"befehl":"rest","was":"kalorien"}',
    '{"befehl":"umkehr"',
  ])
    assert.equal(parseCommand(t), null, t);
});

test("an emergency survives surplus fields and broken form", () => {
  for (const t of [
    '{"befehl":"notfall"}',
    '{"befehl":"notfall","grund":"sturz"}',
    '```json\n{"befehl":"notfall"}\n```',
    '{"befehl":"notfall", "ort":',
  ])
    assert.deepEqual(parseCommand(t), { befehl: "notfall" }, t);
});

test("text around the JSON and think blocks are ignored", () => {
  assert.deepEqual(parseCommand('<think>{"befehl":"notfall"}</think>\n{"befehl":"stellen"}'), { befehl: "stellen" });
  assert.deepEqual(parseCommand('Antwort: {"befehl":"position","was":"hoehe"} fertig {"x":1}'), { befehl: "position", was: "hoehe" });
});

test("grammar and JSON schema cover every command", async () => {
  const { commandGrammar, commandJsonSchema } = await import("../src/schema.ts");
  const g = commandGrammar();
  for (const n of COMMAND_NAMES) assert.ok(g.includes(`c-${n} ::=`), n);
  assert.equal(commandJsonSchema().oneOf.length, 13);
});
