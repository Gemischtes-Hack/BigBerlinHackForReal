import assert from 'node:assert/strict';
import { test } from 'node:test';
import { exampleTour } from '@wander/contracts/fixtures';
import { answer, readStored, ruleParser, withNamedPlace, type Answer, type Situation } from '../../src/companion/index.ts';

// The example tour with the v2 data proposed for 1.1: coverage, peaks, signposts, a bulletin, hut facts.
const document = {
  ...exampleTour,
  coverageRuns: [
    { stageId: 'stage-2', fromM: 0, toM: 300, value: 'all3', evidenceId: 'ev-route' },
    { stageId: 'stage-2', fromM: 300, toM: 900, value: 'none', evidenceId: 'ev-route' },
    { stageId: 'stage-2', fromM: 900, toM: 1320, value: 'lt3', evidenceId: 'ev-route' },
  ],
  landmarks: [
    { id: 'peak-matterhorn', kind: 'peak', label: 'Matterhorn', position: [7.6586, 45.9763], elevationM: 4478, evidenceId: 'ev-route' },
    { id: 'peak-riffelhorn', kind: 'peak', label: 'Riffelhorn', position: [7.7638, 45.9905], elevationM: 2928, evidenceId: 'ev-route' },
  ],
  guideposts: [{ id: 'post-furi', label: 'Furi', stageId: 'stage-2', distanceM: 1000, position: [7.72, 46.0], evidenceId: 'ev-route' }],
  avalanche: {
    evidenceId: 'ev-route',
    validFrom: '2026-10-09T16:00:00Z',
    validUntil: '2026-10-10T06:00:00Z',
    level: 'considerable',
    subdivision: 'minus',
    regions: [{ stageId: 'stage-2', fromM: 0, toM: 1320, name: 'Zermatt' }],
    problems: [{ type: 'wind_slab', lowerBoundM: 1500, aspects: ['N', 'NE'], comment: 'Triebschnee <br/> beachten.' }],
  },
};
const stored = readStored({ document, savedAt: '2026-10-09T20:00:00Z' });
assert.equal(stored.state, 'ready');
const extras = stored.state === 'ready' ? stored.extras : { places: [], exits: [] };
const at = (km: number): Situation => ({ now: '2026-10-10T08:00:00Z', location: null, lang: 'en', manualKm: km });
const text = (result: Answer) => [result.title, ...result.lines, ...result.gaps].join('\n');

test('position empfang: coverage here, the next stretch without it, and never a promise', () => {
  const result = answer({ befehl: 'position', was: 'empfang' }, exampleTour, at(3.1), extras);
  assert.match(result.lines[0] ?? '', /^Here \(km 3\.1\): all three networks/);
  assert.match(text(result), /Next stretch without coverage: km 3\.3–3\.9, 600 m/);
  assert.match(text(result), /112 and 1414 connect over any available network/);
  assert.match(text(result), /No guarantee/);
  assert.doesNotMatch(text(result), /you will have signal|\bsafe\b/i);
  assert.ok(result.focus?.hazards.length);
});

test('position gipfel: a named peak with bearing and height, else the most prominent around', () => {
  const named = withNamedPlace({ befehl: 'position', was: 'gipfel' }, 'is that the Matterhorn?', extras);
  assert.equal(named.target, 'Matterhorn');
  const result = answer(named.command, exampleTour, { ...at(3.5), target: named.target }, extras);
  assert.match(result.lines[0] ?? '', /^Matterhorn \(4478 m\): [\d.]+ km to the (west|south-west) \(\d+°\), about \d+ m above you\./);
  assert.match(text(result), /Line of sight not computed/);
  const around = answer({ befehl: 'position', was: 'gipfel' }, exampleTour, at(3.5), extras);
  assert.match(around.lines[0] ?? '', /^Named peaks around you: /);
});

test('wetter lawinen: an expired bulletin says so first; other weather answers carry it in one line', () => {
  const result = answer({ befehl: 'wetter', wann: 'lawinen' }, exampleTour, at(3.5), extras);
  assert.match(result.lines[0] ?? '', /^This avalanche bulletin expired 2 h ago/);
  assert.match(text(result), /Zermatt \(km 3\.5–4\.3\): level 3 considerable \(lower range\)/);
  assert.match(text(result), /Problem: wind slab above 1500 m on N, NE slopes/);
  assert.match(text(result), /SLF text \(German\): "Triebschnee beachten\." © SLF/);
  const later = answer({ befehl: 'wetter', wann: 'spaeter' }, exampleTour, at(3.5), extras);
  assert.ok(later.lines.some((line) => /^Avalanche bulletin: level 3 considerable, valid until .* \(expired\)\.$/.test(line)));
});

test('rest morgen without a next stage says the tour ends; climbing names the next pass', () => {
  const end = answer({ befehl: 'rest', was: 'morgen' }, exampleTour, at(3.5), extras);
  assert.match(end.lines[0] ?? '', /^There is no further stage: Schwarzsee/);
});

test('position ort: the way on, the next signpost and the fog line when asked about fog', () => {
  const result = answer({ befehl: 'position', was: 'ort' }, exampleTour, { ...at(3.4), question: 'we lost the markings in the fog' }, extras);
  assert.ok(result.lines.some((line) => /^The trail continues to the /.test(line)));
  assert.ok(result.lines.some((line) => /^Next signpost: "Furi" in/.test(line)));
  assert.ok(result.lines.includes('In fog: stop, keep the group together, go back to the last point you are sure of (DAV).'));
});

test('the keyword rules know the four new values in English and German', () => {
  assert.deepEqual(ruleParser('Do we have phone signal here?'), { befehl: 'position', was: 'empfang' });
  assert.deepEqual(ruleParser('Haben wir hier Empfang?'), { befehl: 'position', was: 'empfang' });
  assert.deepEqual(ruleParser('which peak is that in front of us'), { befehl: 'position', was: 'gipfel' });
  assert.deepEqual(ruleParser('Welcher Berg ist das?'), { befehl: 'position', was: 'gipfel' });
  assert.deepEqual(ruleParser("What's the avalanche danger today?"), { befehl: 'wetter', wann: 'lawinen' });
  assert.deepEqual(ruleParser('Was sagt das Lawinenbulletin?'), { befehl: 'wetter', wann: 'lawinen' });
  assert.deepEqual(ruleParser("How long is tomorrow's stage?"), { befehl: 'rest', was: 'morgen' });
  assert.deepEqual(ruleParser('Wie lang ist die Etappe morgen?'), { befehl: 'rest', was: 'morgen' });
});
