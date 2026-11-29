import assert from 'node:assert/strict';
import test from 'node:test';
import { tourContext } from '../src/companion/online.ts';

test('tour context drops prototype keys from untrusted JSON', () => {
  const tour = JSON.parse('{"title":"Kesch","__proto__":{"polluted":true},"stages":[{"constructor":{"prototype":{"x":1}},"name":"A"}]}');
  const context = tourContext(tour);
  assert.equal(({} as Record<string, unknown>)['polluted'], undefined);
  assert.doesNotMatch(context, /polluted|constructor|prototype/);
  assert.match(context, /Kesch/);
  assert.match(context, /"name":"A"/);
});
