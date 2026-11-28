import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { staticTourSource, tourSource } from '../../src/companion/index.ts';

const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(fileURLToPath(import.meta.resolve(`@wander/contracts/fixtures/${name}`)), 'utf8'));
const savedAt = '2026-10-09T20:00:00Z';

test('the shared example is read from its stored bytes, with its gaps', async () => {
  const active = await staticTourSource({ document: fixture('zermatt-schwarzsee/tour.json'), savedAt }).active();
  assert.equal(active.state, 'ready');
  if (active.state !== 'ready') return;
  assert.equal(active.tour.id, exampleId());
  assert.equal(active.savedAt, savedAt);
  assert.deepEqual(
    active.gaps.map((gap) => gap.evidenceId),
    ['ev-weather-a', 'ev-weather-b'],
  );
});

test('nothing stored, a newer major version and a broken document are told apart', async () => {
  assert.deepEqual(await staticTourSource(null).active(), { state: 'none' });
  const newer = await staticTourSource({
    document: fixture('variants/tour.incompatible-version.json'),
    savedAt,
  }).active();
  assert.equal(newer.state, 'unreadable');
  assert.match(newer.state === 'unreadable' ? newer.explanation : '', /Schema-Version 2\.0\.0/);
  const broken = await staticTourSource({
    document: { schema: 'wander.tour', schemaVersion: '1.0.0' },
    savedAt,
  }).active();
  assert.match(broken.state === 'unreadable' ? broken.explanation : '', /beschädigt/);
});

test('a failing store is reported instead of thrown', async () => {
  const failing = await tourSource(async () => {
    throw new Error('QuotaExceededError');
  }).active();
  assert.deepEqual(failing, {
    state: 'unreadable',
    explanation: 'Die gespeicherte Tour konnte nicht gelesen werden (QuotaExceededError).',
  });
});

function exampleId(): string {
  return (fixture('zermatt-schwarzsee/tour.json') as { id: string }).id;
}
