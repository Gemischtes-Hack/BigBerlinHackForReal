import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Position } from '@wander/contracts';
import {
  askedSide,
  checkEmergency,
  isPeakSideQuestion,
  onSide,
  peaksOnSide,
  relativeAngle,
  travelHeading,
  understand,
  type Landmark,
} from '../../src/companion/index.ts';

// A walker at the origin heading north; one peak in each direction about 3 km off.
const here: Position = [10, 46];
const north = 0.027; // ~3 km in latitude
const east = 0.039; // ~3 km in longitude at 46°
const peak = (label: string, position: Position, elevationM: number | null): Landmark => ({
  id: `peak-${label}`,
  kind: 'peak',
  label,
  position,
  elevationM,
  evidenceId: 'ev-osm',
});
const marks: Landmark[] = [
  peak('Ahead', [10, 46 + north], 3000),
  peak('Right', [10 + east, 46], 3100),
  peak('Behind', [10, 46 - north], 2900),
  peak('Left', [10 - east, 46], 3200),
  peak('LeftKnoll', [10 - 0.008, 46 + 0.002], 2300),
  { id: 'lake-1', kind: 'lake', label: 'Lake', position: [10 - east, 46 + 0.001], elevationM: null, evidenceId: 'ev-osm' },
];

test('askedSide: the side the walker points to, in English and German', () => {
  assert.equal(askedSide('What is that beautiful peak on my left side?'), 'left');
  assert.equal(askedSide('which mountain is to our right'), 'right');
  assert.equal(askedSide('what summit is that ahead of us'), 'ahead');
  assert.equal(askedSide('the peak in front of us'), 'ahead');
  assert.equal(askedSide('what is that mountain behind us'), 'behind');
  assert.equal(askedSide('Welcher Berg ist das links?'), 'left');
  assert.equal(askedSide('Wie heißt der Gipfel hinter uns?'), 'behind');
  // "right" as in correct, and "left" as in remaining, are no side
  assert.equal(askedSide('is that right?'), null);
  assert.equal(askedSide('how much climbing is left'), null);
});

test('isPeakSideQuestion: a peak word or a pointing question, plus a side', () => {
  assert.equal(isPeakSideQuestion('What is that beautiful peak on my left side?'), true);
  assert.equal(isPeakSideQuestion("what's that on my right"), true);
  assert.equal(isPeakSideQuestion('Welcher Gipfel ist das rechts?'), true);
  assert.equal(isPeakSideQuestion('which peak is the highest'), false);
  assert.equal(isPeakSideQuestion('how far is the hut ahead'), false);
  assert.equal(isPeakSideQuestion('any dangerous spots ahead?'), false);
  assert.equal(isPeakSideQuestion('what is that path on the left'), false);
  assert.equal(isPeakSideQuestion('Welcher Weg ist der richtige, links?'), false);
});

test('relativeAngle and onSide: negative is left, sectors overlap loosely', () => {
  assert.equal(relativeAngle(0, 270), -90);
  assert.equal(relativeAngle(350, 20), 30);
  assert.equal(relativeAngle(90, 0), -90);
  assert.ok(onSide('left', -90) && !onSide('left', 90));
  assert.ok(onSide('ahead', 40) && !onSide('ahead', 50));
  assert.ok(onSide('behind', 180) && onSide('behind', -140));
  // quarters of 90°: a peak 40° off the way ahead is not on the left
  assert.ok(!onSide('left', -40) && !onSide('left', -140) && onSide('left', -50) && onSide('left', -130));
});

test('travelHeading: towards the route a little further on, from behind at the end', () => {
  const line = [{ position: [10, 46] as Position }, { position: [10, 46.0005] as Position }, { position: [10, 46.01] as Position }];
  assert.ok(Math.abs(travelHeading(line, 0)! - 0) < 0.5);
  assert.ok(Math.abs(travelHeading(line, 2)! - 0) < 0.5);
  assert.equal(travelHeading([{ position: [10, 46] }], 0), null);
});

test('peaksOnSide: each side gets its own peak, the big one before the knoll', () => {
  for (const [side, heading, expected] of [
    ['left', 0, 'Left'],
    ['right', 0, 'Right'],
    ['ahead', 0, 'Ahead'],
    ['behind', 0, 'Behind'],
    // walking east, the northern peak is on the left
    ['left', 90, 'Ahead'],
    ['right', 90, 'Behind'],
  ] as const) {
    assert.equal(peaksOnSide(marks, here, 2200, heading, side)[0]?.mark.label, expected, `${side} at ${heading}°`);
  }
  const left = peaksOnSide(marks, here, 2200, 0, 'left');
  assert.deepEqual(left.map((entry) => entry.mark.label), ['Left', 'LeftKnoll']);
  assert.ok(left.every((entry) => entry.mark.kind === 'peak'));
  assert.ok(Math.abs(left[0]!.distanceM - 3000) < 50);
});

test('peaksOnSide with a fixed heading: only peaks inside the 90° quarter on that side', () => {
  // walking north-west (315°): left is south-west (225°), so a peak due south (rel −135°) still counts, south-east (rel −180°) not
  const around: Landmark[] = [
    peak('SW', [10 - 0.028, 46 - 0.019], 3100),
    peak('S', [10, 46 - 0.027], 3300),
    peak('SE', [10 + 0.028, 46 - 0.019], 3400),
    peak('W', [10 - east, 46], 3000),
    peak('N', [10, 46 + north], 3500),
  ];
  const left = peaksOnSide(around, here, 2200, 315, 'left');
  assert.deepEqual(left.map((entry) => entry.mark.label).sort(), ['S', 'SW']);
  assert.ok(left.every((entry) => entry.relativeDeg <= -45 && entry.relativeDeg >= -135));
  assert.deepEqual(peaksOnSide(around, here, 2200, 315, 'ahead').map((entry) => entry.mark.label).sort(), ['N', 'W']);
  assert.deepEqual(peaksOnSide(around, here, 2200, 315, 'behind').map((entry) => entry.mark.label), ['SE']);
});

test('peaksOnSide: nothing beyond the view distance, nothing underfoot', () => {
  assert.deepEqual(peaksOnSide(marks, here, 2200, 0, 'left', 2000).map((entry) => entry.mark.label), ['LeftKnoll']);
  assert.deepEqual(peaksOnSide([peak('Underfoot', [10.001, 46.0005], 2300)], here, 2200, 0, 'right'), []);
});

test('a peak question with a side is read by the rules before the model, emergencies still win', async () => {
  const engine = { ready: () => true, generate: async () => ({ text: '{"befehl":"position","was":"ort"}' }) };
  const peakAsked = await understand('What is that beautiful peak on my left side?', engine as never);
  assert.deepEqual(peakAsked.command, { befehl: 'position', was: 'gipfel' });
  assert.equal(peakAsked.source, 'regeln');
  const emergency = await understand('my friend fell, help, the peak on our left', engine as never);
  assert.equal(emergency.command.befehl, 'notfall');
  assert.equal(checkEmergency('What is that beautiful peak on my left side?').emergency, false);
});
