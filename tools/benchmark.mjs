#!/usr/bin/env node
// npm run benchmark [-- --baseline FILE] — 0: passed, 1: regression, 2: invalid run.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Socket } from 'node:net';
import { basename, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createJiti } from 'jiti';

// This process runs only the local corpus. Block sockets before loading any project
// code, in addition to the engine's per-turn fetch and WebSocket guards.
for (const key of ['OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY']) {
  delete process.env[key];
}
let attempts = 0;
Socket.prototype.connect = () => {
  attempts++;
  throw new Error('Network access forbidden during the local benchmark');
};

try {
  const { values } = parseArgs({ options: { baseline: { type: 'string' } } });
  const baseline =
    values.baseline === undefined
      ? resolve(import.meta.dirname, '../docs/evidence/phase8-local-completion-report.json')
      : resolve(values.baseline);
  const dir = resolve('benchmark-results');
  const results = resolve(dir, 'report.json');
  const candidate = resolve(dir, 'current.json');
  if (baseline === results || baseline === candidate) {
    throw new Error('The baseline must be a different file from the generated reports');
  }
  // Never present a previous pass after a failed or incomplete measurement.
  rmSync(results, { force: true });
  rmSync(candidate, { force: true });
  const referenceText = readFileSync(baseline, 'utf8');
  const reference = JSON.parse(referenceText);
  const jiti = createJiti(import.meta.url, { tsconfigPaths: true, interopDefault: false });
  const { measureLocalBenchmark, compareBenchmark } = await jiti.import('./localBenchmark.ts');
  const { current, timings, warmups, rounds } = measureLocalBenchmark();
  if (attempts) throw new Error(`Blocked ${attempts} network attempts`);
  const comparison = compareBenchmark(reference, current);
  const report = {
    schemaVersion: 1,
    phase: current.phase,
    node: process.version,
    warmups,
    rounds,
    baseline: basename(baseline),
    baselineSha256: createHash('sha256').update(referenceText).digest('hex'),
    holdoutSuiteSize: current.holdoutSuiteSize,
    holdoutDisjointVerified: current.holdoutDisjointVerified,
    holdoutInputsSha256: current.holdoutInputsSha256,
    ...comparison,
    timings,
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(candidate, JSON.stringify(current, null, 2) + '\n');
  writeFileSync(results, JSON.stringify(report, null, 2) + '\n');

  console.log(
    `CELIA local benchmark · ${current.holdoutSuiteSize} cases · ${warmups} warmups + ${rounds} rounds`
  );
  for (const { tier, metric, totalCases, before, after, afterRate, regressed } of comparison.rows) {
    const { meanMs, p95Ms } = timings[tier][metric];
    console.log(
      `${regressed ? 'REGRESSION' : 'OK'} ${tier} ${metric}: ${before}/${totalCases} → ${after}/${totalCases} (${(afterRate * 100).toFixed(2)}%) · mean ${meanMs} ms · p95 ${p95Ms} ms`
    );
  }
  console.log(`${comparison.passed ? 'PASS' : 'FAIL'} → benchmark-results/{report,current}.json`);
  if (!comparison.passed) process.exitCode = 1;
} catch (error) {
  const reason = error instanceof SyntaxError ? 'Invalid JSON or module syntax' : error.message;
  console.error(`BENCHMARK ERROR: ${reason}`);
  process.exitCode = 2;
}
