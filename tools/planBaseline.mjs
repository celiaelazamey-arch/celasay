#!/usr/bin/env node
/**
 * Immutable wave-1 baseline captured from a clean tree on 2026-12-16.
 *
 * `--write` renders the pinned evidence below; `--check` verifies that the
 * checked-in snapshot is byte-for-byte identical. It intentionally does not
 * re-measure the current checkout: this is historical evidence tied to the
 * recorded source SHA, not a live dashboard. A future baseline is a new dated
 * snapshot, not a rewrite of this one.
 *
 * Standard library only. No network, child process, or production access.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const OUTPUT_PATH = resolve(ROOT, 'docs/evidence/plan-baseline-2026-12-16.json');

const GATE_NAMES = [
  'Dependency audit (High/Critical gate)',
  'Lint (ESLint 10 flat config)',
  'Typecheck',
  'Unit + PGlite atomic RPC tests',
  'Coverage thresholds (no silent regression)',
  'Hikmah evidence and integration graph',
  'Readiness block is reproducible (no drift)',
  'README capability table matches the tree (no stale claims)',
  'Changelog is structurally valid and tracks merged PRs',
  'Competitive eval (40 tasks, 3 runs, no regression)',
  'Generated artefacts are current (same check as the local hook)',
  'Readiness logic tests (node:test, no network)',
  'node:test suites — all of them, discovered (no orphans)',
  'State dossier is reproducible from the tree (no drift)',
  'Engineering principles are anchored to real files (theories gate)',
  'Python static security audit & harness tests (stdlib only)',
  'Environment matrix matches the code (no drifted docs)',
  'Manus tour report is reproducible from the PDF (no drift)',
  'Semantic cache threshold — no silent regression',
  'Retry proof artefact is real (fails on regression)',
  'Retry proof artefact is current (no stale pass)',
  'Output-verification proof artefact is real',
  'Output-verification proof artefact is current (no stale pass)',
  'CVAB core benchmark (fails on regression)',
  'CVAB report is current (no stale pass)',
  'Golden public suite (fails on regression)',
  'Golden public report is current (no stale pass)',
  'Production build (Next 16 Turbopack)',
  'README guard (the numbers must agree with the tree)',
];

const READINESS_ITEMS = [
  { id: 'tests', value: 2080, target: 250, unit: 'test', evidence: '198 files in tests/', pass: true },
  { id: 'routeAuth', value: 100, target: 100, unit: '%', evidence: '34/34 API routes (+7 auth surfaces explicitly excluded)', pass: true },
  { id: 'ciGates', value: 12, target: 12, unit: 'gate', evidence: '.github/workflows/ci.yml', pass: true },
  { id: 'supplyChain', value: 100, target: 100, unit: '%', evidence: '22/22 action references pinned in 9 files', pass: true },
  { id: 'statusContract', value: 5, target: 5, unit: 'connector', evidence: 'src/app/api/connectors/*/status/route.ts', pass: true },
  { id: 'bounds', value: 3, target: 1, unit: 'bound', evidence: 'docs/real-verification-2026-12-05.md §9', pass: true },
  { id: 'docs', value: 119, target: 10, unit: 'doc', evidence: 'docs/*.md + SECURITY.md + CONTRIBUTING.md', pass: true },
  { id: 'honesty', value: 2, target: 1, unit: 'component', evidence: 'src/components/*.tsx', pass: true },
];

export const BASELINE = {
  schemaVersion: 1,
  capturedAt: '2026-12-16',
  source: {
    branch: 'arena/0e567545-celasay',
    commit: 'ddeb4ae85f5f3b1338cbb54797cf764d913264f6',
    worktreeBeforeCapture: 'clean',
    note: 'Captured before adding this baseline generator, report, and test.',
  },
  environment: {
    node: 'v22.22.3',
    npm: '10.9.8',
    python: '3.11.2',
    packageEngine: '^24.0.0 || >=26.0.0',
    ciNodeTargets: ['24', '26'],
  },
  verification: {
    unitTests: {
      command: 'npm test',
      status: 'PASS',
      testFiles: 198,
      testsPassed: 2862,
      testsFailed: 0,
    },
    fullGate: {
      command: 'npm run gate',
      status: 'PASS',
      stepsPassed: 29,
      stepsTotal: 29,
      elapsedSeconds: 431.7,
      omittedCiJobs: ['dependency installation', 'Playwright browser job', 'PR-base benchmark'],
      steps: GATE_NAMES.map((name, index) => ({ number: index + 1, name, status: 'PASS' })),
    },
    productionBuild: {
      command: 'npm run build',
      status: 'PASS',
      framework: 'Next.js 16.5.1 (Turbopack)',
      staticGenerationCount: 47,
    },
    capabilities: {
      command: 'npm run capabilities:check',
      status: 'PASS',
      rows: 14,
    },
    artefacts: {
      command: 'npm run artefacts:check',
      status: 'PASS',
    },
    nationBuilder: {
      command: 'python3 tools/nation_builder.py --check',
      status: 'PASS',
      pathsVerified: 137,
    },
    python: {
      command: 'npm run python:check',
      status: 'PASS',
      note: 'The full CI-mirror gate completed this step successfully.',
    },
  },
  readinessScore: {
    command: 'node tools/readinessScore.mjs --json',
    total: 8,
    max: 8,
    items: READINESS_ITEMS,
  },
  repositoryStats: {
    command: 'python3 tools/nation_builder.py --stats',
    filesTotal: 806,
    directories: 101,
    linesTotal: 179057,
    sourceFiles: 216,
    apiRoutes: 41,
    protectedRoutes: 34,
    protectedPercent: 100,
    appPages: 14,
    testsFiles: 256,
    vitestSpecs: 204,
    pythonTests: 39,
    docsFiles: 116,
    toolsFiles: 133,
    ciSteps: 39,
    ciGates: 39,
    actionsPinned: 22,
    statusWeightedPercent: 57.0,
  },
  interpretation: [
    'The readinessScore tests value (2080) is a static declared-count metric; npm test measured 2862 passing runtime tests. These figures are different measures and must not be conflated.',
    'The local Node version (22.22.3) is below the repository engine and CI targets (24/26). Passing locally does not replace verification on the CI Node versions.',
    'npm run gate mirrors the CI list except dependency installation, Playwright, and the PR-base benchmark.',
    'This is a historical snapshot of the recorded source SHA, not a claim about the current working tree after this report was added.',
  ],
};

export function renderBaseline() {
  return `${JSON.stringify(BASELINE, null, 2)}\n`;
}

export function checkBaselineFile(path = OUTPUT_PATH) {
  let current;
  try {
    current = readFileSync(path, 'utf8');
  } catch (error) {
    return { ok: false, reason: `cannot read ${path}: ${error.message}` };
  }
  return current === renderBaseline()
    ? { ok: true, reason: 'snapshot is byte-for-byte current' }
    : { ok: false, reason: 'snapshot differs from the pinned baseline data' };
}

function main(argv) {
  if (argv.length !== 1 || !['--check', '--write'].includes(argv[0])) {
    console.error('Usage: node tools/planBaseline.mjs --check|--write');
    return 2;
  }

  if (argv[0] === '--write') {
    writeFileSync(OUTPUT_PATH, renderBaseline(), 'utf8');
    console.log('plan baseline: wrote docs/evidence/plan-baseline-2026-12-16.json');
    return 0;
  }

  const result = checkBaselineFile();
  if (!result.ok) {
    console.error(`plan baseline: FAIL — ${result.reason}`);
    console.error('Regenerate intentionally with: node tools/planBaseline.mjs --write');
    return 1;
  }
  console.log('plan baseline: PASS — snapshot is byte-for-byte current');
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = main(process.argv.slice(2));
}
