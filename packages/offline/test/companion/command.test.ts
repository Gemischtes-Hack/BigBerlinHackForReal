import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  COMMAND_FIELDS,
  COMMAND_NAMES,
  CommandSchema,
  commandGrammar,
  commandJsonSchema,
  commandLines,
  parseCommand,
  serializeCommand,
} from '../../src/companion/index.ts';

test('thirteen commands, each with its fields in a fixed order', () => {
  assert.equal(COMMAND_NAMES.length, 13);
  assert.deepEqual(
    COMMAND_FIELDS.verspaetung.map((spec) => spec.name),
    ['minuten', 'richtung'],
  );
  assert.equal(
    serializeCommand({ richtung: 'spaeter', minuten: 40, befehl: 'verspaetung' } as never),
    '{"befehl":"verspaetung","minuten":40,"richtung":"spaeter"}',
  );
});

test('every allowed line is a valid command, and the field table matches the schema', () => {
  const lines = commandLines();
  assert.equal(lines.length, 56);
  for (const line of lines) {
    const command = parseCommand(line.replace('#', '40'));
    assert.ok(command, line);
    assert.equal(serializeCommand(command), line.replace('#', '40'));
  }
  for (const option of commandJsonSchema().oneOf) {
    const name = (option.properties as { befehl: { const: string } }).befehl.const;
    assert.ok(COMMAND_NAMES.includes(name as never));
  }
});

test('model output is read leniently, but only one valid command counts', () => {
  assert.deepEqual(parseCommand('Sure: {"befehl":"rest","was":"strecke"} done'), { befehl: 'rest', was: 'strecke' });
  assert.deepEqual(parseCommand('<think>{"befehl":"pause"}</think>{"befehl":"stellen"}'), { befehl: 'stellen' });
  assert.equal(parseCommand('{"befehl":"rest","was":"kilometer"}'), null);
  assert.equal(parseCommand('{"befehl":"rest","was":"strecke","extra":1}'), null);
  assert.equal(parseCommand('ich weiss nicht'), null);
  assert.equal(parseCommand('{"befehl":"pause","minuten":0}'), null);
});

test('an emergency survives malformed output', () => {
  assert.deepEqual(parseCommand('{"befehl":"notfall","grund":"sturz"}'), { befehl: 'notfall' });
  assert.deepEqual(parseCommand('{"befehl":"notfall", "ort":'), { befehl: 'notfall' });
  assert.equal(CommandSchema.safeParse({ befehl: 'notfall', grund: 'x' }).success, false);
});

test('the grammar lists every command and bounds minutes to 1–1440', () => {
  const grammar = commandGrammar();
  for (const name of COMMAND_NAMES) assert.match(grammar, new RegExp(`^c-${name} ::= `, 'm'));
  assert.match(grammar, /^minuten ::= "null" \| \[1-9\] .* "1" \[0-4\] \[0-9\] \[0-9\]$/m);
  assert.match(grammar, /c-abstieg ::= .*"\\"schmerz\\"".*\| "null"\)/);
});
