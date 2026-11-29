import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import { headsUp, readStored, type Situation } from '../../src/companion/index.ts';

const document = {
  ...exampleTour,
  coverageGaps: [{ stageId: 'stage-2', fromM: 200, toM: 900, evidenceId: 'ev-route' }],
};
const stored = readStored({ document, savedAt: '2026-10-09T20:00:00Z' });
assert.equal(stored.state, 'ready');
const extras = stored.state === 'ready' ? stored.extras : { places: [], exits: [] };

test('heads-ups name what the saved tour holds ahead and never call anything safe', () => {
  // 09:45 by the plan: stage 2 has a coverage gap and saved spots coming up
  const at: Situation = { now: '2026-10-10T07:45:00Z', location: null, lang: 'en' };
  const notes = headsUp(exampleTour, at, extras);
  assert.ok(notes.length > 0);
  assert.ok(notes.some((note) => note.kind === 'coverage' && /^No mobile coverage km/.test(note.text)), JSON.stringify(notes.map((n) => n.text)));
  for (const note of notes) {
    assert.doesNotMatch(note.text, /\bsafe\b|sicher\b/i);
    assert.ok(note.focus.here.position.length === 2);
  }
  // danger first
  const order = notes.map((note) => note.danger);
  assert.deepEqual(order, [...order].sort((a, b) => Number(b) - Number(a)));
});

test('late in the day the thin daylight reserve is a heads-up', () => {
  const late: Situation = { now: '2026-10-10T15:30:00Z', location: null, lang: 'en', manualKm: 1 };
  assert.ok(headsUp(exampleTour, late, extras).some((note) => note.kind === 'dusk'));
});
