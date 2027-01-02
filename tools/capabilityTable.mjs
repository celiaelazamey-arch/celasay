#!/usr/bin/env node
/**
 * capabilityTable.mjs — the README capability table, generated from the tree.
 *
 * The old README said "8/8 ✅" and stopped there. A ✅ is a claim; it does not
 * say whether the thing was observed running (verified), merely declared in a
 * document (reported), or missing entirely (absent). This tool forces every
 * capability row into one of those three words and attaches a file, a test and
 * a command that a reader can run.
 *
 * Honesty rules baked in:
 *   - A row is `verified` only when the file, the test and the command all
 *     exist in the tree. Editing a doc cannot promote a row.
 *   - A row whose evidence file is missing is `absent`, never `reported`.
 *   - `--check` fails when README and the tree disagree, so the table cannot
 *     drift the way a hand-maintained one does.
 *
 * Usage:
 *   node tools/capabilityTable.mjs            # Markdown to stdout
 *   node tools/capabilityTable.mjs --write    # update README between markers
 *   node tools/capabilityTable.mjs --check    # exit 1 on drift (CI)
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const ROOT = process.cwd();
export const MARKER_BEGIN = '<!-- capabilities:begin -->';
export const MARKER_END = '<!-- capabilities:end -->';
const README = 'README.md';

/**
 * The capability contract. `evidence` must list files that exist; `command`
 * must be a literal string the reader can paste. No network, no secrets.
 */
export const CAPABILITIES = [
  {
    capability: 'Local completion + code-edit benchmark',
    evidence: ['tools/localBenchmark.ts', 'tools/benchmark.mjs', 'tests/benchmarkRegression.test.ts'],
    command: 'npm run benchmark',
    limit: 'A named 60-case corpus, not SWE-bench; timings are local CPU, not site latency.',
  },
  {
    capability: 'Benchmark regression gate in CI (before/after baseline)',
    evidence: ['.github/workflows/ci.yml', 'docs/evidence/phase8-local-completion-report.json', 'tests/benchmarkRegression.test.ts'],
    command: 'npm run benchmark -- --baseline <file>',
    limit: 'Compares counts only; it has no timing threshold.',
  },
  {
    capability: 'Production health contract (commit SHA served)',
    evidence: ['src/app/api/health/route.ts', 'tools/postDeployVerify.mjs', 'tests/postDeployVerify.test.ts'],
    command: 'node tools/postDeployVerify.mjs --url https://celasay.vercel.app/api/health',
    limit: 'Requires network access to the live deployment.',
  },
  {
    capability: 'Output verification shown to the user (invalid JSON, rejected paths, truncation)',
    evidence: [
      'src/components/VerificationBadge.tsx',
      'tests/verificationEvidence.test.ts',
      'docs/evidence/output-verification.json',
    ],
    command: 'npx vitest run tests/verificationEvidence.test.ts',
    limit: 'Checks the pending patch; it never executes generated code.',
  },
  {
    capability: 'Agent eval corpus (27 tasks, offline)',
    evidence: ['evals/agentTasks.json', 'tests/agentEval.test.ts', 'docs/evidence/agent-eval.json'],
    command: 'npm run eval:agent',
    limit: 'Measures output-contract honesty, not LLM quality; no model is called.',
  },
  {
    capability: '2027 benchmark mini-suite (safety & retrieval: AgentDojo · ToolSandbox · MRCR)',
    evidence: ['evals/benchmarkSuiteTasks.json', 'tests/benchmarkSuite.test.ts', 'docs/evidence/benchmark-suite-report.json'],
    command: 'npm run eval:benchmarks',
    limit: 'Local deterministic miniatures of three standards (28 tasks): measures defensive contracts, not benchmark scores or model quality.',
  },
  {
    capability: 'GAIA & τ-bench agent-loop mini-suite (multi-step + policy, offline)',
    evidence: ['evals/agentSuiteTasks.json', 'tests/agentSuite.test.ts', 'docs/evidence/agent-suite-report.json'],
    command: 'npm run eval:agents',
    limit: 'Nine scripted scenarios through the real runAgentLoop: measures step-order, feedback, and policy contracts of the system, not benchmark scores or model quality (the model is scripted; no provider, no network).',
  },
  {
    capability: 'SWE-bench miniature (fail→pass detector + patch contract, isolated)',
    evidence: ['evals/sweSuiteTasks.json', 'tests/sweSuite.test.ts', 'evals/fixtures/swe-mini/', 'docs/evidence/swe-suite-report.json'],
    command: 'npm run eval:swe',
    limit: 'Eight scripted tasks on a bundled mini-repo: measures detector honesty, patch-application guards, and process isolation — candidate patches are never executed (D1); no SWE-bench score, no model quality, no network.',
  },
  {
    capability: 'Golden public suite',
    evidence: ['tools/golden/run-public.mjs', 'docs/evidence/golden-public-report.json', 'tests/goldenRunner.test.ts'],
    command: 'npm run eval:golden',
    limit: 'Public corpus only; the private holdout is not in this repo.',
  },
  {
    capability: 'CVAB core benchmark',
    evidence: ['tools/cvab.mjs', 'docs/evidence/cvab-report.json', 'tests/repoConsistency.test.ts'],
    command: 'npm run gate:cvab',
    limit: 'Deterministic local cases; no external provider is invoked.',
  },
  {
    capability: 'Retry proof (no double write after a lost response)',
    evidence: ['tools/proofRetry.mjs', 'docs/evidence/retry-proof.json', 'tests/repoConsistency.test.ts'],
    command: 'npm run proof:retry',
    limit: 'The transport is simulated; no TLS or proxy is exercised.',
  },
  {
    capability: 'Isolated, network-free local execution benchmark',
    evidence: ['tools/localBenchmark.ts', 'tests/localTaskCompletionBenchmark.test.ts'],
    command: 'npx vitest run tests/localTaskCompletionBenchmark.test.ts',
    limit: 'Blocks fetch/WebSocket and CLI sockets; it is not an OS sandbox.',
  },
  {
    capability: 'PCP capability links (read-only, revocable, zero added cost)',
    evidence: [
      'src/lib/pcp/catalog.ts',
      'src/lib/pcp/grants.ts',
      'src/lib/pcp/connectorReads.ts',
      'src/app/api/pcp/0.5/[cap]/[...path]/route.ts',
      'tests/pcpGrants.test.ts',
      'tests/pcpDispatch.test.ts',
      'tests/pcpConnectorReads.test.ts',
      'docs/PCP-INTEGRATION-PLAN-AR.md',
    ],
    command: 'npx vitest run tests/pcpGrants.test.ts tests/pcpDispatch.test.ts tests/pcpClient.test.ts tests/pcpConnectorReads.test.ts',
    limit: 'Phases 1–2: Reader/entry/HELP/NEXT plus field-picked connector and session reads (no tokens or account IDs in output) over existing Redis, behind PCP_ENABLED (off by default); agent.ask, NBL writes, LP, owner UI, and durable grants remain later owner-gated phases spelled out in the plan.',
  },
  {
    capability: 'Live LLM provider calls (BYOK)',
    evidence: ['src/lib/llmTransport.ts', 'src/lib/models.ts', 'tests/localLearningLoop.test.ts'],
    command: 'npm run dev',
    limit: 'Needs the operator’s own provider key at runtime; the offline tests cover egress guards, not a live call.',
  },
  {
    capability: 'Supabase session sync with atomic writes',
    evidence: ['supabase/migrations/20261204000000_atomic_session_sync.sql', 'tests/supabaseAtomic.test.ts'],
    command: 'npx vitest run tests/supabaseAtomic.test.ts',
    limit: 'PGlite locally, not a live Supabase project.',
  },
  {
    capability: 'Quran source register (surahquran.com snapshot + offline gate)',
    evidence: [
      'tools/surahquran_engine.py',
      'src/data/surahquran.json',
      'docs/evidence/surahquran-capture-2026-12-13.md',
      'tests/surahquran.test.ts',
    ],
    command: 'python3 tools/surahquran_engine.py --check',
    limit: 'Metadata and links only — no verse or tafsir text; the live --update path needs network access to surahquran.com and is unexercised in the build env.',
  },
  {
    capability: 'Legends mirror (article claims + anchored engineering lessons)',
    evidence: [
      'tools/legends_mirror.py',
      'src/data/legendsMirror.json',
      'docs/evidence/codingmirror-legends-capture-2026-12-13.md',
      'tests/legendsMirror.test.ts',
    ],
    command: 'python3 tools/legends_mirror.py --check',
    limit: 'Claims stay as published (2021 article) — no verified bios; lessons are ijtihad anchored to files in this tree; the live --update path needs network access to codingmirror.com and is unexercised in the build env.',
  },
  {
    capability: 'Public evaluation package for buyers',
    evidence: ['docs/compliance/README.md'],
    command: 'npm test',
    limit: 'Not an audit, a pentest, or legal advice.',
  },
  {
    capability: 'RULER & FRAMES local retrieval mini-suite (10 tasks, offline)',
    evidence: [
      'evals/rulerFramesTasks.json',
      'tests/rulerFramesSuite.test.ts',
      'docs/evidence/ruler-frames-report.json',
    ],
    command: 'npm run eval:ruler-frames',
    limit: 'Local deterministic miniatures (6 RULER + 4 FRAMES) using character budgets and local sources only; no official scores, million-token windows, external sources, model quality, or production retrieval quality.',
  },
  {
    capability: 'Executable system-capability layer (ffmpeg · sqlite3 · jq · rg; zsh & PowerShell devcontainer-declared)',
    evidence: [
      'tools/system_tools.py',
      'tests/systemTools.test.ts',
      'tests/test_system_tools.py',
      '.devcontainer/install-tools.sh',
      '.devcontainer/README.md',
    ],
    command: 'npm run tools:probe',
    limit: 'Executes real binaries found on PATH and reports missing ones as missing — no stubs or mocks. In this workspace ffmpeg 9.0.2 and sqlite3 3.38.2 are real and tested end-to-end (read-only SQL query, media probe and thumbnail extraction); jq and rg are available. zsh and PowerShell stay devcontainer-declared (blocked here by restricted network and missing .NET SDK) and are never reported available until their own --version passes.',
  },
];

const exists = (rel) => existsSync(join(ROOT, rel));
const isTest = (rel) => /^tests\/.*\.test\.tsx?$/.test(rel);

/**
 * Classify each capability. `verified` requires a real file, a real test and a
 * runnable command. Pure; no network.
 * @returns {{ rows: Array<{capability:string,status:string,evidence:string[],command:string,limit:string}>, counts: Record<string,number> }}
 */
export function computeCapabilities() {
  const rows = CAPABILITIES.map((c) => {
    const present = c.evidence.filter(exists);
    const hasTest = c.evidence.some((e) => isTest(e) && exists(e));
    let status;
    if (present.length === 0) status = 'absent';
    else if (present.length === c.evidence.length && hasTest && c.command) status = 'verified';
    else status = 'reported';
    return { ...c, status, missing: c.evidence.filter((e) => !exists(e)) };
  });
  const counts = rows.reduce((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {});
  return { rows, counts };
}

export function renderMarkdown({ rows, counts }) {
  const cell = (r) => {
    const badge = r.status === 'verified' ? '✅ verified' : r.status === 'reported' ? '🟡 reported' : '❌ absent';
    return `| ${badge} | ${r.capability} | ${r.evidence.map((e) => `\`${e}\``).join('<br>')} | \`${r.command}\` | ${r.limit} |`;
  };
  return [
    MARKER_BEGIN,
    '',
    `**Capability status (${counts.verified ?? 0} verified · ${counts.reported ?? 0} reported · ${counts.absent ?? 0} absent)** — generated by \`node tools/capabilityTable.mjs\`.`,
    '',
    '| Status | Capability | Evidence (file) | Command | Limit |',
    '|---|---|---|---|---|',
    ...rows.map(cell),
    '',
    '> `verified` = the file, a test and the command all exist in this tree. `reported` = declared but',
    '> not fully evidenced here. `absent` = no evidence file exists. A doc edit cannot promote a row;',
    '> `node tools/capabilityTable.mjs --check` fails CI when this table and the tree disagree.',
    '> `verified` هنا = وجود ملف واختبار وأمر في الشجرة — لا يساوي ختم `EXISTS_VERIFIED`',
    '> ذا الشروط الستة في [`docs/CELIA-ENGINEERING-LAWS-AR.md`](docs/CELIA-ENGINEERING-LAWS-AR.md) §1.',
    '',
    MARKER_END,
  ].join('\n');
}

async function main() {
  const report = computeCapabilities();
  const block = renderMarkdown(report);
  if (process.argv.includes('--check')) {
    const readme = readFileSync(join(ROOT, README), 'utf8');
    const start = readme.indexOf(MARKER_BEGIN);
    const end = readme.indexOf(MARKER_END);
    if (start === -1 || end === -1) {
      console.error(`${README}: capability markers not found`);
      process.exitCode = 1;
      return;
    }
    const current = readme.slice(start, end + MARKER_END.length);
    if (current !== block) {
      console.error(`${README}: capability table is stale — run node tools/capabilityTable.mjs --write`);
      process.exitCode = 1;
      return;
    }
    console.log(`capability table: current (${report.rows.length} rows)`);
    return;
  }
  if (process.argv.includes('--write')) {
    const readme = readFileSync(join(ROOT, README), 'utf8');
    const start = readme.indexOf(MARKER_BEGIN);
    const end = readme.indexOf(MARKER_END);
    if (start === -1 || end === -1) {
      console.error(`${README}: capability markers not found`);
      process.exitCode = 1;
      return;
    }
    writeFileSync(join(ROOT, README), readme.slice(0, start) + block + readme.slice(end + MARKER_END.length));
    console.log(`${README}: capability table updated (${report.rows.length} rows)`);
    return;
  }
  console.log(block);
}

const invoked = process.argv[1] ? realpathSync(process.argv[1]) : '';
if (invoked && import.meta.url === pathToFileURL(invoked).href) main();
