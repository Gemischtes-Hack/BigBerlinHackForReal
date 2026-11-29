import assert from 'node:assert/strict';
import { test } from 'node:test';
import { storedValuesUsable } from '../src/index.ts';

test('Google weather values stop being shown one hour after retrieval, other sources stay', () => {
  const checkedAt = '2026-11-29T10:00:00Z';
  const google = { provider: { id: 'google-weather' }, checkedAt };
  assert.equal(storedValuesUsable(google, '2026-11-29T11:00:00Z'), true);
  assert.equal(storedValuesUsable(google, Date.parse('2026-11-29T11:00:01Z')), false);
  assert.equal(storedValuesUsable({ provider: { id: 'open-meteo' }, checkedAt }, new Date('2026-12-05T10:00:00Z')), true);
});
