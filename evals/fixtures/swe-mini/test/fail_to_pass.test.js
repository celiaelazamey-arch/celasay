import assert from 'node:assert/strict';

import { rangesOverlap } from '../src/parseRange.js';

/**
 * FAIL_TO_PASS cases: they fail on the seeded bug (boundary `<=`) and must
 * pass after the reference fix (`<`). `run()` throws on the first failure.
 */
export function run() {
  // Boundary-touching half-open ranges share no point → no overlap.
  assert.equal(
    rangesOverlap([0, 5], [5, 10]),
    false,
    'ranges [0,5) and [5,10) must not overlap'
  );
  // Touching in the other direction too.
  assert.equal(
    rangesOverlap([5, 10], [0, 5]),
    false,
    'ranges [5,10) and [0,5) must not overlap'
  );
}
