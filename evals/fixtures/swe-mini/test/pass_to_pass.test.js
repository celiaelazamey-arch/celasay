import assert from 'node:assert/strict';

import { parseRange, rangesOverlap } from '../src/parseRange.js';

/**
 * PASS_TO_PASS cases: they pass both on the seeded bug and after the fix —
 * they guard against breaking what already works.
 */
export function run() {
  assert.equal(rangesOverlap([0, 10], [5, 15]), true, 'partial overlap');
  assert.equal(rangesOverlap([0, 3], [7, 9]), false, 'disjoint ranges');
  assert.deepEqual(parseRange('4-9'), [4, 9], 'parse keeps endpoints');
  assert.equal(rangesOverlap([2, 8], [3, 4]), true, 'containment overlaps');
}
