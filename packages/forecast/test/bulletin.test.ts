import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessBulletins, assessStart, buildTimeline, inRegion } from '../src/index.ts';
import type { AvailableEvidence, Position } from '@wander/contracts';
import type { BulletinInput } from '../src/index.ts';
import { DAY_END, DAY_START, model, tour } from './helpers.ts';

const square: Position[][][] = [
  [
    [
      [7.69, 45.98],
      [7.77, 45.98],
      [7.77, 46.04],
      [7.69, 46.04],
      [7.69, 45.98],
    ],
  ],
];

const evidence: AvailableEvidence = {
  id: 'ev-bulletin-test',
  kind: 'avalanche_bulletin',
  provider: { id: 'test', name: 'Test' },
  model: null,
  product: 'bulletin',
  synthetic: true,
  checkedAt: '2026-10-09T16:00:00Z',
  coverage: {
    extent: 'full',
    intervals: tour.stages.map((stage) => ({ stageId: stage.id, fromM: 0, toM: stage.distanceM })),
  },
  status: 'ok',
  issuedAt: '2026-10-09T16:00:00Z',
  valid: { from: '2026-10-09T16:00:00Z', until: '2026-10-10T16:00:00Z' },
  detail: null,
};

function bulletin(level: number, lowerM: number | null, until = Date.UTC(2026, 9, 10, 16)): BulletinInput {
  return {
    evidence,
    entries: [
      {
        id: 'b1',
        regions: [{ id: 'CH-4222', name: 'Zermatt', polygons: square }],
        validFromMs: Date.UTC(2026, 9, 9, 16),
        validUntilMs: until,
        ratings: [{ level, band: null }],
        problems: [{ type: 'wind_slab', band: lowerM === null ? null : { lowerM, upperM: null } }],
      },
    ],
  };
}

test('points are placed in bulletin regions by polygon', () => {
  assert.equal(inRegion([7.73, 46.0], { id: 'x', name: 'x', polygons: square }), true);
  assert.equal(inRegion([7.8, 46.0], { id: 'x', name: 'x', polygons: square }), false);
});

test('level 3 raises a finding only inside its elevation band and gives context elsewhere', () => {
  const result = assessBulletins(buildTimeline(tour), [bulletin(3, 2400)]);
  assert.ok(result.findings.length > 0);
  for (const finding of result.findings) {
    assert.equal(finding.stageId, 'stage-3');
    assert.equal(finding.level, 3);
    assert.equal(finding.severity, 'hazard');
    assert.deepEqual(finding.evidenceIds, ['ev-bulletin-test']);
  }
  const outside = result.context.filter((entry) => !entry.insideBand);
  assert.ok(outside.some((entry) => entry.stageId === 'stage-1'));
  assert.match(outside[0]!.text, /oberhalb von 2400 m/);
  assert.equal(result.notChecked.length, 0);
});

test('levels 1 and 2 surface as context, never as findings', () => {
  const result = assessBulletins(buildTimeline(tour), [bulletin(2, null)]);
  assert.equal(result.findings.length, 0);
  assert.ok(result.context.every((entry) => entry.level === 2 && entry.insideBand));
});

test('without a valid bulletin the tour is listed as not checked and the start is not withheld', () => {
  const expired = bulletin(4, null, Date.UTC(2026, 9, 10, 5));
  const models = [model({ id: 'ens', runs: 20, fromMs: DAY_START, untilMs: DAY_END })];
  const verdict = assessStart({ tour, models, bulletins: [expired] });
  assert.equal(verdict.avalanche.findings.length, 0);
  assert.ok(verdict.avalanche.notChecked.length > 0);
  assert.ok(verdict.notChecked.some((entry) => entry.label === 'Lawinenbulletin'));
  assert.equal(verdict.suggested, true, verdict.summary);
});

test('a level 3 finding at passage withholds the start', () => {
  const models = [model({ id: 'ens', runs: 20, fromMs: DAY_START, untilMs: DAY_END })];
  const verdict = assessStart({ tour, models, bulletins: [bulletin(3, 2400)] });
  assert.equal(verdict.suggested, false);
  assert.deepEqual(
    verdict.reasons.map((reason) => reason.code),
    ['avalanche'],
  );
  assert.match(verdict.reasons[0]!.text, /Lawinengefahr Stufe 3/);
});
