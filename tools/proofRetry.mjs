#!/usr/bin/env node
/**
 * `npm run proof:retry` — one small, reproducible artefact for the retry claim.
 *
 * Runs a single targeted test (`tests/claimRetryThroughRoute.test.ts`: commit
 * then lost response, retry with the same key, no second write) and writes the
 * result to `docs/evidence/retry-proof.json` so the claim can be quoted with a
 * file instead of an adjective.
 *
 * Rules this tool follows (docs/DOC-STYLE.md):
 * - It never invents a pass: the exit code and the JSON both come from the run.
 * - It never claims a live network: `scope` says the hop is simulated.
 * - It is idempotent: re-running overwrites the same file with fresh numbers.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const TEST_FILE = 'tests/claimRetryThroughRoute.test.ts';
const OUT = 'docs/evidence/retry-proof.json';

const startedAt = new Date().toISOString();
// Parse the machine-readable report, not the coloured text: scraping a
// pretty reporter once produced "0 passed, 0 failed" for a green run, which is
// exactly the kind of quiet lie this tool exists to prevent.
const reportPath = join(mkdtempSync(join(tmpdir(), 'proof-retry-')), 'report.json');
let ok = false;
let passed = 0;
let failed = 0;

let note = '';

// vitest writes the JSON report even when tests fail, so parse it in both
// branches: a failure must carry real numbers, not a silent zero.
try {
  execFileSync('npx', ['vitest', 'run', TEST_FILE, '--reporter=json', `--outputFile=${reportPath}`], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, CI: 'true' },
  });
} catch {
  note = 'vitest exited non-zero';
}

try {
  const report = JSON.parse(readFileSync(reportPath, 'utf8'));
  passed = Number(report.numPassedTests ?? 0);
  failed = Number(report.numFailedTests ?? 0);
  ok = report.success === true && failed === 0 && passed > 0;
  if (!ok && !note) note = `${failed} test(s) failed`;
} catch {
  note = note || 'machine-readable report missing — treat as failure';
  ok = false;
}

const evidence = {
  claim: 'A claim whose HTTP response is lost never writes twice when retried with the same key.',
  test: TEST_FILE,
  testSha256: createHash('sha256').update(readFileSync(TEST_FILE)).digest('hex'),
  command: `npx vitest run ${TEST_FILE}`,
  passed,
  failed,
  ok,
  ...(note ? { note } : {}),
  scope: {
    real: ['POST /api/supabase route', 'sync_owned_session SQL function', 'PostgreSQL (PGlite) rows'],
    simulated: ['the HTTP network hop', 'the lost response'],
    notProven: ['a live Supabase/PostgREST deployment', 'TLS/proxies in between'],
  },
};

mkdirSync('docs/evidence', { recursive: true });
writeFileSync(OUT, `${JSON.stringify(evidence, null, 2)}\n`);

// Timestamps stay out of the file on purpose: CI runs
// `git diff --exit-code docs/evidence/retry-proof.json`, so the committed
// artefact must be byte-identical for identical input.
console.log(`${ok ? 'PASS' : 'FAIL'} — ${passed} passed, ${failed} failed → ${OUT}`);
console.log(`run finished at ${new Date().toISOString()} (not written to the file)`);
if (!ok) process.exit(1);
