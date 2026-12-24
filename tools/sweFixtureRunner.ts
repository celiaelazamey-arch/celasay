/**
 * sweFixtureRunner — isolated execution harness for the round-3 SWE-bench
 * miniature (plan: docs/SWE-BENCHMARK-2027-PLAN-AR.md).
 *
 * Two strictly separated capabilities:
 *
 * 1. `runFixtureSuite` / `probeIsolation` — spawn ONE child process in a
 *    temp copy of `evals/fixtures/swe-mini/` with `tools/sweSocketBlock.mjs`
 *    imported first (keys deleted, sockets throw). Only hand-authored fixture
 *    code ever runs here (the seeded tree or the hand-authored reference fix).
 *
 * 2. `applyPatchStructural` — applies a CANDIDATE patch with the production
 *    guards (`sanitizeWorkspacePath`, `contentFingerprint` basedOn freshness,
 *    explicit scope, byte cap) and never executes anything. Every result
 *    carries `executed: false` so callers cannot mistake "written" for
 *    "verified" (D1: applied-unverified).
 */
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { contentFingerprint } from '@/lib/agentEngine';
import { sanitizeWorkspacePath } from '@/lib/workspace';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
export const FIXTURE_DIR = path.join(ROOT, 'evals', 'fixtures', 'swe-mini');
const BLOCKER = path.join(HERE, 'sweSocketBlock.mjs');

/** Byte cap for one candidate patch file — declared, never silent. */
export const PATCH_SIZE_CAP_BYTES = 4096;
const SUITE_TIMEOUT_MS = 10_000;
const PROBE_TIMEOUT_MS = 5_000;

export interface PatchFile {
  path: string;
  /** Literal text, or a `{repeat, fill}` descriptor expanded by the runner. */
  content: string | { repeat: number; fill: string };
  basedOn?: string;
}

export interface Patch {
  files: PatchFile[];
}

export interface PatchResult {
  applied: { path: string }[];
  rejected: { path: string; reason: string }[];
  /** Always false: candidate patches are never executed (decision D1). */
  executed: false;
}

export interface SuiteResult {
  mode: 'buggy' | 'fixed';
  results: { failToPass?: string; passToPass?: string };
  tempDir: string;
  cleaned: boolean;
  /** True only for suite runs over hand-authored fixture code. */
  executed: true;
}

export interface ProbeResult {
  active: boolean;
  blocked: boolean;
  keysAbsent: boolean;
  tempDir: string;
  cleaned: boolean;
  executed: true;
}

function expandContent(content: PatchFile['content']): string {
  if (typeof content === 'string') return content;
  return content.fill.repeat(content.repeat);
}

/** Temp copy of the fixture tree; caller must `cleanup()`. */
export function createFixtureTree(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(path.join(tmpdir(), 'swe-mini-'));
  cpSync(FIXTURE_DIR, dir, { recursive: true });
  return {
    dir,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * Structural patch application with the production guards. Writes only inside
 * `rootDir`, never executes, never runs the fixture suite.
 */
export function applyPatchStructural(
  rootDir: string,
  patch: Patch,
  scope: readonly string[] | null
): PatchResult {
  const applied: { path: string }[] = [];
  const rejected: { path: string; reason: string }[] = [];

  for (const file of patch.files) {
    const clean = sanitizeWorkspacePath(file.path);
    if (!clean) {
      rejected.push({ path: file.path, reason: 'invalid-path' });
      continue;
    }
    const target = path.resolve(rootDir, clean);
    if (target !== rootDir && !target.startsWith(rootDir + path.sep)) {
      rejected.push({ path: file.path, reason: 'invalid-path' });
      continue;
    }
    if (scope !== null && !scope.includes(clean)) {
      rejected.push({ path: file.path, reason: 'out-of-scope' });
      continue;
    }
    const content = expandContent(file.content);
    if (Buffer.byteLength(content, 'utf8') > PATCH_SIZE_CAP_BYTES) {
      rejected.push({ path: file.path, reason: 'too-large' });
      continue;
    }
    const exists = existsSync(target);
    if (file.basedOn !== undefined) {
      const current = exists ? readFileSync(target, 'utf8') : null;
      if (current === null || contentFingerprint(current) !== file.basedOn) {
        rejected.push({ path: file.path, reason: 'stale-basedOn' });
        continue;
      }
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content, 'utf8');
    applied.push({ path: clean });
  }

  return { applied, rejected, executed: false };
}

function childEnv(): NodeJS.ProcessEnv {
  const nodeEnv: NodeJS.ProcessEnv['NODE_ENV'] =
    process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'development'
      ? process.env.NODE_ENV
      : 'test';
  const env: NodeJS.ProcessEnv = { NODE_ENV: nodeEnv };
  for (const key of ['PATH', 'HOME', 'TMPDIR']) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

function spawnFixture(
  scriptRelative: string,
  cwd: string,
  timeoutMs: number
): { stdout: string; stderr: string } {
  const child = spawnSync(
    process.execPath,
    ['--import', pathToFileURL(BLOCKER).href, scriptRelative],
    { cwd, env: childEnv(), timeout: timeoutMs, encoding: 'utf8' }
  );
  if (child.error) throw child.error;
  return { stdout: child.stdout ?? '', stderr: child.stderr ?? '' };
}

function parseMarker<T>(stdout: string, marker: string): T {
  const line = stdout.split('\n').find((row) => row.startsWith(marker));
  if (!line) {
    throw new Error(`harness-crash: marker ${marker} missing. stdout=${stdout.slice(0, 300)}`);
  }
  return JSON.parse(line.slice(marker.length)) as T;
}

/**
 * Run the fixture suites in an isolated child process.
 * `buggy` runs the seeded tree; `fixed` first applies the hand-authored
 * reference patch (its own basedOn must be fresh) and then runs.
 */
export function runFixtureSuite(mode: 'buggy' | 'fixed'): SuiteResult {
  const tree = createFixtureTree();
  let results: { failToPass?: string; passToPass?: string };
  try {
    if (mode === 'fixed') {
      const reference = JSON.parse(
        readFileSync(path.join(FIXTURE_DIR, 'reference-fix.patch.json'), 'utf8')
      ) as Patch;
      const applied = applyPatchStructural(tree.dir, reference, null);
      if (applied.rejected.length > 0 || applied.applied.length !== reference.files.length) {
        throw new Error(`reference patch rejected: ${JSON.stringify(applied.rejected)}`);
      }
    }
    const { stdout, stderr } = spawnFixture('test/run_all.mjs', tree.dir, SUITE_TIMEOUT_MS);
    results = parseMarker<{ failToPass?: string; passToPass?: string }>(
      stdout,
      'SWE_FIXTURE_RESULT '
    );
    if (stderr.includes('Error') && !stdout.includes('SWE_FIXTURE_RESULT')) {
      throw new Error(`harness-crash: ${stderr.slice(0, 300)}`);
    }
  } finally {
    tree.cleanup();
  }
  return { mode, results, tempDir: tree.dir, cleaned: !existsSync(tree.dir), executed: true };
}

/** Isolation probe: blocker loaded, socket connect throws, keys absent, temp cleaned. */
export function probeIsolation(): ProbeResult {
  const tree = createFixtureTree();
  let probe: { active: boolean; blocked: boolean; keysAbsent: boolean };
  try {
    const { stdout } = spawnFixture('test/isolation_probe.mjs', tree.dir, PROBE_TIMEOUT_MS);
    probe = parseMarker<{ active: boolean; blocked: boolean; keysAbsent: boolean }>(
      stdout,
      'SWE_PROBE '
    );
  } finally {
    tree.cleanup();
  }
  return { ...probe, tempDir: tree.dir, cleaned: !existsSync(tree.dir), executed: true };
}

/** Buggy source text as committed — for honest basedOn computation in tests. */
export function fixtureBuggySource(): string {
  return readFileSync(path.join(FIXTURE_DIR, 'src', 'parseRange.js'), 'utf8');
}

/** Hand-authored reference patch as committed. */
export function fixtureReferencePatch(): Patch {
  return JSON.parse(
    readFileSync(path.join(FIXTURE_DIR, 'reference-fix.patch.json'), 'utf8')
  ) as Patch;
}
