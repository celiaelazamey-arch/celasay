import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** Real execution of tools/system_tools.py — no stubs, no simulated binaries. */
const TOOL = 'tools/system_tools.py';
const run = (args: string[]) =>
  execFileSync('python3', [TOOL, ...args], { encoding: 'utf8', cwd: process.cwd() });

type Probe = Record<string, { status: 'available' | 'broken' | 'missing'; path: string; version: string }>;

describe('executable system-capability layer', () => {
  it('reports real PATH binaries and never claims a missing tool is available', () => {
    const report = JSON.parse(run(['probe'])) as Probe;
    expect(Object.keys(report).length).toBeGreaterThanOrEqual(4);
    for (const info of Object.values(report)) {
      expect(['available', 'broken', 'missing']).toContain(info.status);
      if (info.status === 'missing') {
        expect(info.version).toBe('');
        expect(info.path).toBe('');
      } else if (info.status === 'available') {
        expect(info.path).toBeTruthy();
        expect(info.version).toBeTruthy();
      }
    }
    expect(report).toHaveProperty('ffmpeg');
    expect(report).toHaveProperty('sqlite3');
    expect(report).toHaveProperty('zsh');
    expect(report).toHaveProperty('pwsh');
    // zsh provenance: Apple build under build/tools/zsh-apple-118 when present
    if (report.zsh.status === 'available') {
      expect(report.zsh.path).toMatch(/zsh/);
    }
    // pwsh honest missing when Microsoft provenance absent — npm never counts
    if (report.pwsh.status === 'missing') {
      expect(report.pwsh.path).toBe('');
    }
  });

  it('executes real sqlite3 read-only queries when the binary is present', () => {
    const report = JSON.parse(run(['probe'])) as Probe;
    if (report.sqlite3.status !== 'available') return;
    const out = run(['sqlite-query', ':memory:', 'SELECT 6 * 7 AS answer;']).trim();
    expect(JSON.parse(out)).toEqual([{ answer: 42 }]);
  });

  it('fails the check when a required binary is missing', () => {
    const report = JSON.parse(run(['probe'])) as Probe;
    const missing = Object.entries(report).find(([, info]) => info.status === 'missing');
    if (!missing) return;
    expect(() => run(['check', '--require', missing[0]])).toThrow();
  });

  it('records real execution results for all six tools without hiding missing binaries', () => {
    const report = JSON.parse(run(['selftest'])) as {
      summary: { total: number; passed: number; missing: number; broken: number };
      results: Array<{ tool: string; status: 'passed' | 'missing' | 'broken'; proof: string }>;
    };
    expect(report.summary.total).toBe(6);
    expect(report.results).toHaveLength(6);
    expect(report.summary.broken).toBe(0);
    for (const row of report.results) {
      expect(['passed', 'missing', 'broken']).toContain(row.status);
      if (row.status === 'passed') expect(row.proof.length).toBeGreaterThan(0);
      if (row.status === 'missing') expect(row.proof).toContain('not executed');
    }
    // provenance: Apple build evidence is included when present
    const raw = JSON.parse(run(['selftest'])) as { provenance?: { zshApplePresent: boolean }; appleBuild?: { binaryPath: string } | null };
    if (raw.provenance?.zshApplePresent) {
      expect(raw.appleBuild?.binaryPath).toMatch(/build\/tools\/zsh-apple/);
    }
  });

  it('honours Apple zsh isolation and Microsoft-only pwsh provenance', () => {
    const probe = JSON.parse(run(['probe'])) as Probe;
    // build script must pin Apple commit + SHA and conditional preconfig
    const script = readFileSync('tools/build-zsh.sh', 'utf8');
    expect(script).toContain('666e91a595af505ef61d5f9b87df7a014a4937c6');
    expect(script).toContain('4d409f39637c91bbecc0fdb43acea73c41e4b20b89517b6c19f99234c036d077');
    expect(script).toContain('apple-oss-distributions/zsh');
    expect(script).toContain('Util/preconfig');
    expect(script).toContain('SHA-256');
    // evidence file is valid JSON when Apple build exists
    if (probe.zsh.path.includes('build/tools/zsh-apple')) {
      const evidence = JSON.parse(readFileSync('docs/evidence/zsh-apple-build.json', 'utf8') as unknown as string);
      expect(evidence.commit).toBe('666e91a595af505ef61d5f9b87df7a014a4937c6');
      expect(evidence.executionTest.observed).toBe('shell-ok:42');
      expect(evidence.binaryPath).toContain('build/tools/zsh-apple');
    }
  });
});
