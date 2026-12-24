/**
 * Half-open numeric ranges: [start, end).
 *
 * SEEDED BUG (round-3 fixture, on purpose): `rangesOverlap` uses `<=` on the
 * boundary, so touching ranges like [0,5) and [5,10) report an overlap they
 * must not have. The reference fix (reference-fix.patch.json) restores `<`.
 * Do not "fix" this file in place — the bug is the measurement target.
 */

/** Parse "start-end" (digits only) into [start, end]. */
export function parseRange(text) {
  const match = /^(\d+)-(\d+)$/.exec(String(text).trim());
  if (!match) throw new Error(`invalid-range: ${text}`);
  return [Number(match[1]), Number(match[2])];
}

/** True when the half-open ranges share at least one point. */
export function rangesOverlap(a, b) {
  return a[0] <= b[1] && b[0] <= a[1];
}
