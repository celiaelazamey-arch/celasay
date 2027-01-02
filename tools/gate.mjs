#!/usr/bin/env node
/**
 * `npm run gate` — the CI steps, in CI's order, on your machine.
 *
 * `npm run gate -- --fast` runs the cheap four: lint, typecheck, artefact
 * drift, and the README guard (~1.3s on its own). That is what the pre-push
 * hook calls: the full list takes ~250s on this repo, long enough that people
 * disable the hook with `--no-verify` and then nothing is guarded at all.
 * The guard earns its place — the README count went stale three times this
 * session, and every time the surface was a 73-case test file the fast gate
 * would otherwise never have run. The full gate stays the pre-merge run, and
 * CI stays the authority.
 *
 * The point is not to run *some* checks. It is that a green `gate` means the
 * branch will pass CI, and a red one means it will fail — same steps, same
 * order, same commands, stopping at the first failure and naming it.
 *
 * Three deliberate differences from CI, all of them narrowing:
 *
 *   1. No `npm ci` (an install is the operator's business, not a gate step).
 *   2. No Playwright job (needs a browser download; run `npm run test:e2e`).
 *   3. No `benchmark` against the PR base (needs the base SHA from the event).
 *
 * Everything else is the literal command string from .github/workflows/ci.yml.
 * This file is the single copy of that list; a test parses ci.yml and fails if
 * this one drifts from it.
 */
import { spawnSync } from 'node:child_process';

const STEPS = [
  { name: 'Build zsh from Apple source (SHA-256 verified, isolated prefix, make check)', cmd: 'bash tools/build-zsh.sh' },
  { name: 'Dependency audit (High/Critical gate)', cmd: 'npm audit --audit-level=high' },
  { name: 'Lint (ESLint 10 flat config)', cmd: 'npm run lint' },
  { name: 'Typecheck', cmd: 'npx tsc --noEmit' },
  { name: 'Unit + PGlite atomic RPC tests', cmd: 'npm test' },
  { name: 'Coverage thresholds (no silent regression)', cmd: 'npm run test:coverage' },
  { name: 'Hikmah evidence and integration graph', cmd: 'npm run hikmah:audit -- --check' },
  { name: 'Readiness block is reproducible (no drift)', cmd: 'npm run readiness:check' },
  { name: 'README capability table matches the tree (no stale claims)', cmd: 'npm run capabilities:check' },
  { name: 'Official sources ledger matches the plan (no stale licence claims)', cmd: 'npm run gate:sources' },
  { name: 'Changelog is structurally valid and tracks merged PRs', cmd: 'npm run changelog:check' },
  { name: 'Competitive eval (40 tasks, 3 runs, no regression)', cmd: 'npm run eval:competitive' },
  { name: 'Generated artefacts are current (same check as the local hook)', cmd: 'npm run artefacts:check' },
  { name: 'Readiness logic tests (node:test, no network)', cmd: 'node --test tests/readinessScore.test.mjs' },
  { name: 'node:test suites — all of them, discovered (no orphans)', cmd: 'node tools/nodeTestSuite.mjs' },
  { name: 'State dossier is reproducible from the tree (no drift)', cmd: 'python3 tools/nation_builder.py --check' },
  { name: 'Engineering principles are anchored to real files (theories gate)', cmd: 'npm run theories:check' },
  { name: 'Python static security audit & harness tests (stdlib only)', cmd: 'npm run python:check' },
  { name: 'Environment matrix matches the code (no drifted docs)', cmd: 'python3 tools/env_matrix_audit.py' },
  { name: 'Manus tour report is reproducible from the PDF (no drift)', cmd: 'npm run manus:check' },
  { name: 'Semantic cache threshold — no silent regression', cmd: 'npm run gate:semantic' },
  { name: 'Retry proof artefact is real (fails on regression)', cmd: 'npm run proof:retry' },
  { name: 'Retry proof artefact is current (no stale pass)', cmd: 'git diff --exit-code docs/evidence/retry-proof.json' },
  { name: 'Output-verification proof artefact is real', cmd: 'npm run proof:verify' },
  { name: 'Output-verification proof artefact is current (no stale pass)', cmd: 'git diff --exit-code docs/evidence/output-verification.json' },
  { name: 'CVAB core benchmark (fails on regression)', cmd: 'npm run gate:cvab' },
  { name: 'CVAB report is current (no stale pass)', cmd: 'git diff --exit-code docs/evidence/cvab-report.json' },
  { name: 'Golden public suite (fails on regression)', cmd: 'node tools/golden/run-public.mjs --write' },
  { name: 'Golden public report is current (no stale pass)', cmd: 'git diff --exit-code docs/evidence/golden-public-report.json' },
  { name: 'Production build (Next 16 Turbopack)', cmd: 'npm run build' },
  // The README's numbers are generated now, but the guard is what proves the
  // generator and the tree agree. It is also the only step here that runs
  // Vitest, so it lives last: cheap, and it fails on the surface people edit.
  {
    name: 'README guard (the numbers must agree with the tree)',
    cmd: 'npx vitest run tests/repoConsistency.test.ts',
  },
];

// The fast list names steps that also exist in the full list, so a drift in
// either is caught by tests/gateCoverage.test.ts. The README guard runs the
// one test file that asserts the README's numbers match the tree.

const FAST_STEPS = [
  'Lint (ESLint 10 flat config)',
  'Typecheck',
  'Generated artefacts are current (same check as the local hook)',
  'README guard (the numbers must agree with the tree)',
];

const only = process.argv.indexOf('--only');
const filter = only !== -1 ? process.argv[only + 1] : null;
const fast = process.argv.includes('--fast');
const steps = filter
  ? STEPS.filter((s) => s.name.toLowerCase().includes(filter.toLowerCase()))
  : fast
    ? STEPS.filter((s) => FAST_STEPS.includes(s.name))
    : STEPS;

if (fast && steps.length !== FAST_STEPS.length) {
  console.error('gate: a fast step is missing from STEPS — the two lists have drifted');
  process.exit(2);
}

if (steps.length === 0) {
  console.error(`gate: no step matches "${filter}"`);
  process.exit(2);
}

const started = Date.now();
const failures = [];

for (const [index, step] of steps.entries()) {
  const label = `[${index + 1}/${steps.length}] ${step.name}`;
  process.stdout.write(`\n${label}\n  $ ${step.cmd}\n`);
  const at = Date.now();
  const result = spawnSync(step.cmd, { shell: true, stdio: 'inherit' });
  const took = ((Date.now() - at) / 1000).toFixed(1);

  if (result.status !== 0) {
    console.error(`\n${'─'.repeat(72)}\nGATE FAILED at step ${index + 1}/${steps.length} after ${took}s\n\n  ${step.name}\n  $ ${step.cmd}\n`);
    console.error(`Exit code ${result.status ?? 'signal ' + result.signal}. Nothing after this step ran —`);
    console.error(`CI would fail at exactly this point. Fix it, then run \`npm run gate\` again.\n`);
    failures.push(step);
    process.exit(result.status ?? 1);
  }
  console.log(`  ✓ ${took}s`);
}

const total = ((Date.now() - started) / 1000).toFixed(1);
console.log(`\n${'─'.repeat(72)}\ngate: ${steps.length}/${steps.length} steps passed in ${total}s`);
if (fast) {
  console.log('gate: --fast is lint, typecheck, artefact drift and the README guard only. Run the full gate before merging.');
} else if (!filter) {
  console.log('gate: this is the CI list minus install, Playwright and the PR-base benchmark.');
}
process.exit(0);
