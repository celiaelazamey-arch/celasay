/** Synthetic local fixtures only: no agent, network, production writes, or persistence. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildTaskDossier, type LocalCheckResult, type TaskDossier } from '@/lib/taskDossier';

const tsc = resolve('node_modules/typescript/bin/tsc');
const vitest = resolve('node_modules/vitest/vitest.mjs');
const fixtureConfig = JSON.stringify({ compilerOptions: {
  strict: true, target: 'ES2022', module: 'CommonJS', types: [], skipLibCheck: true,
}, include: ['*.ts'] });

type Execution = { exitCode: number | null; output: string; error: string | null };

/** Only this local harness knows it invoked the fixed Vitest fixture. Never accept API evidence. */
function recordVitestFixture(dossier: TaskDossier, result: Execution | null): TaskDossier {
  const failedFixture = result?.output.includes('intentional synthetic failure')
    && result.output.includes('T03 intentional failure');
  const passedFixture = result?.output.includes('intentional synthetic success')
    && result.output.includes('1 passed');
  let localCheck: LocalCheckResult = { status: 'unknown', source: 'unknown', exitCode: null };
  if (result && !result.error && result.exitCode === 1 && failedFixture) {
    localCheck = { status: 'fail', source: 'vitest', exitCode: 1 };
  } else if (result && !result.error && result.exitCode === 0 && passedFixture) {
    localCheck = { status: 'pass', source: 'vitest', exitCode: 0 };
  }
  return { ...dossier, verification: { ...dossier.verification, localCheck } };
}

function run(args: string[], cwd: string): Execution {
  const result = spawnSync(process.execPath, args, {
    cwd, encoding: 'utf8', timeout: 30_000, maxBuffer: 1_000_000,
    env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' },
  });
  return { exitCode: result.status, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
    error: result.error?.message ?? (result.signal ? `signal:${result.signal}` : null) };
}
function typecheck(directory: string): Execution {
  return run([tsc, '--project', join(directory, 'tsconfig.json'), '--noEmit'], directory);
}
function snapshot(directory: string): Record<string, string> {
  return Object.fromEntries(readdirSync(directory).sort().map((name) => [name, readFileSync(join(directory, name), 'utf8')]));
}
function changed(before: Record<string, string>, after: Record<string, string>): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((name) => before[name] !== after[name]).sort();
}

export type FixtureEvidence = {
  T01: { verified: boolean; initialTypecheck: number | null; finalTypecheck: number | null; runtimeExit: number | null; changedFiles: string[] };
  T02: { verified: boolean; brokenTypecheck: number | null; expectedDiagnostic: boolean; repairedTypecheck: number | null; changedFiles: string[] };
  T03: { observedFailure: boolean; recordedInDossier: boolean; dossierCheck: LocalCheckResult | null; missingEvidenceCheck: LocalCheckResult | null; malformedEvidenceCheck: LocalCheckResult | null; interruptedCheck: LocalCheckResult | null; passedCheck: LocalCheckResult | null; dossierChars: number; rawOutputExcluded: boolean };
};

/** Fixtures are hard-coded, applied by the harness, and removed even on failure. */
export function runOfflineFixtures(): FixtureEvidence {
  const root = mkdtempSync(join(tmpdir(), 'celasay-offline-fixtures-'));
  try {
    const one = join(root, 'one');
    const two = join(root, 'two');
    const three = join(root, 'three');
    const out = join(root, 'out');
    // These directories are isolated from the repository and are never passed to an agent.
    for (const dir of [one, two, three]) {
      mkdirSync(dir, { recursive: true });
    }
    const put = (dir: string, name: string, content: string) => writeFileSync(join(dir, name), content);
    put(one, 'tsconfig.json', fixtureConfig);
    put(one, 'helper.ts', 'export function label(value: string): string { return value; }\n');
    put(one, 'consumer.ts', "import { label } from './helper';\nif (label('  ada  ') !== '  ada  ') throw new Error('T01 runtime');\n");
    put(one, 'untouched.txt', 'unchanged\n');
    const beforeOne = snapshot(one);
    const initial = typecheck(one);
    put(one, 'helper.ts', 'export function label(value: string, prefix: string): string { return prefix + value.trim(); }\n');
    put(one, 'consumer.ts', "import { label } from './helper';\nif (label('  ada  ', 'Hi ') !== 'Hi ada') throw new Error('T01 runtime');\n");
    const changedOne = changed(beforeOne, snapshot(one));
    const finalCheck = typecheck(one);
    const compile = run([tsc, '--project', join(one, 'tsconfig.json'), '--outDir', out], one);
    const runtime = compile.exitCode === 0 && !compile.error ? run([join(out, 'consumer.js')], one) : null;
    const t01 = !initial.error && initial.exitCode === 0 && !finalCheck.error && finalCheck.exitCode === 0
      && !!runtime && !runtime.error && runtime.exitCode === 0
      && JSON.stringify(changedOne) === JSON.stringify(['consumer.ts', 'helper.ts']);

    put(two, 'tsconfig.json', fixtureConfig);
    put(two, 'helper.ts', "export function getValue(): string { return '42'; }\n");
    put(two, 'consumer.ts', "import { getValue } from './helper';\nexport const result = getValue().toUpperCase();\n");
    put(two, 'untouched.txt', 'unchanged\n');
    const beforeTwo = snapshot(two);
    put(two, 'helper.ts', 'export function getValue(): number { return 42; }\n');
    const broken = typecheck(two);
    put(two, 'consumer.ts', "import { getValue } from './helper';\nexport const result = getValue().toFixed(0);\n");
    const changedTwo = changed(beforeTwo, snapshot(two));
    const repaired = typecheck(two);
    const diagnostic = broken.output.includes('TS2339') && broken.output.includes('toUpperCase');
    const t02 = !broken.error && broken.exitCode === 2 && diagnostic && !repaired.error && repaired.exitCode === 0
      && JSON.stringify(changedTwo) === JSON.stringify(['consumer.ts', 'helper.ts']);

    put(three, 'vitest.config.mjs', "export default { test: { globals: true, include: ['failure.test.js'], maxWorkers: 1 } };\n");
    put(three, 'failure.test.js', "test('intentional synthetic failure', () => { expect('T03 intentional failure').toBe('not this'); });\n");
    const test = run([vitest, 'run', '--root', three, '--config', join(three, 'vitest.config.mjs'), '--no-color'], three);
    const marker = test.output.includes('T03 intentional failure') && test.output.includes('intentional synthetic failure');
    const dossier = buildTaskDossier({
      taskId: 'T03', contractHash: 'synthetic-contract', constraintCount: 0, forbiddenCount: 0,
      toolStepsUsed: 0, toolStepsLimit: 0, elapsedMs: 0, timeLimitMs: 0,
      tokenUsage: null, output: 'unknown', evidence: 'unknown',
      toolAttempts: { ok: 0, repaired: 0, failed: 0 },
    });
    const recorded = recordVitestFixture(dossier, test);
    const missing = recordVitestFixture(dossier, null);
    const malformed = recordVitestFixture(dossier, { exitCode: 1, output: '', error: null });
    const interrupted = recordVitestFixture(dossier, { ...test, error: 'interrupted' });
    put(three, 'failure.test.js', "test('intentional synthetic success', () => { expect(1).toBe(1); });\n");
    const passTest = run([vitest, 'run', '--root', three, '--config', join(three, 'vitest.config.mjs'), '--no-color', '--reporter=verbose'], three);
    const passed = recordVitestFixture(dossier, passTest);
    const serialized = JSON.stringify(recorded);
    const dossierCheck = recorded.verification.localCheck ?? null;
    return {
      T01: { verified: !!t01, initialTypecheck: initial.exitCode, finalTypecheck: finalCheck.exitCode, runtimeExit: runtime?.exitCode ?? null, changedFiles: changedOne },
      T02: { verified: !!t02, brokenTypecheck: broken.exitCode, expectedDiagnostic: diagnostic, repairedTypecheck: repaired.exitCode, changedFiles: changedTwo },
      T03: {
        observedFailure: !test.error && test.exitCode === 1 && marker,
        recordedInDossier: dossierCheck?.status === 'fail' && dossierCheck.source === 'vitest' && dossierCheck.exitCode === 1,
        dossierCheck, missingEvidenceCheck: missing.verification.localCheck ?? null,
        malformedEvidenceCheck: malformed.verification.localCheck ?? null,
        interruptedCheck: interrupted.verification.localCheck ?? null,
        passedCheck: passed.verification.localCheck ?? null,
        dossierChars: serialized.length,
        rawOutputExcluded: !serialized.includes('T03 intentional failure') && !serialized.includes('intentional synthetic failure')
          && !!dossierCheck && Object.keys(dossierCheck).sort().join(',') === 'exitCode,source,status',
      },
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
