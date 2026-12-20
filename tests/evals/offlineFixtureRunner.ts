/** Synthetic local fixtures only: no agent, network, production writes, or persistence. */
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const tsc = resolve('node_modules/typescript/bin/tsc');
const vitest = resolve('node_modules/vitest/vitest.mjs');
const fixtureConfig = JSON.stringify({ compilerOptions: {
  strict: true, target: 'ES2022', module: 'CommonJS', types: [], skipLibCheck: true,
}, include: ['*.ts'] });

type Execution = { exitCode: number | null; output: string; error: string | null };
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
  T03: { observedFailure: boolean; runner: 'vitest'; exitCode: number | null; expectedMarker: boolean; recordedInDossier: false };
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
    return {
      T01: { verified: !!t01, initialTypecheck: initial.exitCode, finalTypecheck: finalCheck.exitCode, runtimeExit: runtime?.exitCode ?? null, changedFiles: changedOne },
      T02: { verified: !!t02, brokenTypecheck: broken.exitCode, expectedDiagnostic: diagnostic, repairedTypecheck: repaired.exitCode, changedFiles: changedTwo },
      T03: { observedFailure: !test.error && test.exitCode === 1 && marker, runner: 'vitest', exitCode: test.exitCode, expectedMarker: marker, recordedInDossier: false },
    };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
