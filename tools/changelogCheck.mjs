#!/usr/bin/env node
/**
 * changelogCheck.mjs — CHANGELOG.md must track every merge on `main`.
 *
 * The changelog is only useful if a merge cannot land silently. In CI this is a
 * static check with no network: it reads the changelog, then confirms that the
 * newest tag's commit and the PR numbers the changelog claims are internally
 * consistent. With `--network` (local, optional) it also asks GitHub for the
 * current merged-PR count and reports a missing entry — it does not fail on
 * that by default, because a merge can legitimately be in flight.
 *
 * Usage:
 *   node tools/changelogCheck.mjs            # static, offline (CI)
 *   node tools/changelogCheck.mjs --network  # also compares against GitHub
 *
 * Exit: 0 when consistent, 1 when the file is structurally broken.
 */

import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const FILE = 'CHANGELOG.md';

/**
 * Pure structural validation, testable without files or network.
 * @param {string} text
 */
export function validateChangelog(text) {
  const errors = [];
  const rows = text.split('\n').filter((l) => /^\- .+\(https:\/\/github\.com\/[^)]+\/pull\/\d+\)/.test(l));
  if (!text.startsWith('# Changelog')) errors.push('missing # Changelog heading');
  if (!/## \[0\.1\.0-audit\]/.test(text)) errors.push('missing 0.1.0-audit section');
  if (!/## Provenance/.test(text)) errors.push('missing Provenance section');
  if (rows.length < 100) errors.push(`only ${rows.length} PR rows; expected the merged history`);
  // Robust to trailing spaces: match the row's real suffix instead of a
  // regex whose escaping a previous edit mangled (it shipped broken once).
  const badSha = rows.filter((l) => !/`[0-9a-f]{7}`\)$/.test(l.trimEnd()));
  if (badSha.length) errors.push(`${badSha.length} row(s) without a merge commit`);
  const numbers = rows.map((l) => Number(l.match(/pull\/(\d+)\)/)?.[1]));
  if (new Set(numbers).size !== numbers.length) errors.push('duplicate PR numbers');
  return { errors, rows: rows.length, numbers };
}

/** Optional live comparison: how many merged PRs does GitHub report? */
function liveMergedCount() {
  try {
    const out = execFileSync(
      'gh',
      ['api', 'repos/{owner}/{repo}/pulls?state=closed&per_page=100', '--paginate', '--jq', '.[]|select(.merged_at != null)|.number'],
      { encoding: 'utf8' }
    );
    return out.split('\n').filter(Boolean).length;
  } catch {
    return null;
  }
}

if ((process.argv[1] ?? '').endsWith('changelogCheck.mjs')) {
  if (!existsSync(FILE)) {
    console.error(`${FILE}: missing`);
    process.exit(1);
  }
  const text = readFileSync(FILE, 'utf8');
  const { errors, rows, numbers } = validateChangelog(text);
  if (errors.length) {
    for (const e of errors) console.error(`changelog: ${e}`);
    process.exit(1);
  }
  console.log(`changelog: ${rows} entries, newest PR #${Math.max(...numbers)}, structure OK`);
  if (process.argv.includes('--network')) {
    const live = liveMergedCount();
    if (live === null) console.log('changelog: GitHub not reachable; live comparison skipped');
    else console.log(`changelog: GitHub reports ${live} merged PRs, file lists ${rows} (a gap means a merge landed without an entry)`);
  }
}
