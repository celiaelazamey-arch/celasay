#!/usr/bin/env node
/**
 * competitiveEval.mjs — run the 40-task competitive eval, offline.
 *
 * Writes docs/evidence/competitive-eval.json with success rate, per-run timing
 * and cost. Refuses to guess: the whole point of this file is that the number
 * in the evidence folder is produced by running the suite, never typed.
 *
 * Usage:
 *   node tools/competitiveEval.mjs               # run, print, compare to the committed evidence
 *   node tools/competitiveEval.mjs --write       # also rewrite the evidence file
 *   node tools/competitiveEval.mjs --tier <tier> # default hybrid-small-generative
 *
 * Exit: 0 when the run is valid, 1 when it regresses against committed evidence,
 * 2 when the run itself is invalid (no sockets, no provider keys, like the
 * benchmark CLI).
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { Socket } from 'node:net';
import { dirname, resolve } from 'node:path';
import { createJiti } from 'jiti';

for (const key of ['OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY', 'AI_GATEWAY_API_KEY']) {
  delete process.env[key];
}
let attempts = 0;
Socket.prototype.connect = () => {
  attempts++;
  throw new Error('Network access forbidden during the competitive eval');
};

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i === -1 ? undefined : args[i + 1];
};

try {
  const write = args.includes('--write');
  const tier = flag('--tier') ?? 'hybrid-small-generative';
  const out = resolve('docs/evidence/competitive-eval.json');
  const jiti = createJiti(import.meta.url, { tsconfigPaths: true, interopDefault: false });
  const { runCompetitiveEval, RUBRIC } = await jiti.import('./competitiveEval.ts');

  const report = runCompetitiveEval(tier);
  if (attempts) throw new Error(`Blocked ${attempts} network attempt(s)`);

  // A suite below the agreed floor is an invalid run, not a success.
  if (report.suiteSize < 30 || report.suiteSize > 50) {
    throw new Error(`Suite size ${report.suiteSize} is outside the agreed 30–50 range`);
  }

  // No wall-clock timestamp: the evidence must be byte-reproducible from the tree.
  const payload = { ...report, rubric: RUBRIC };
  const body = JSON.stringify(payload, null, 2) + '\n';

  console.log(`competitive eval · ${report.suiteSize} tasks · ${report.runs.length} runs · tier ${tier}`);
  for (const run of report.runs) {
    console.log(
      `run ${run.run}: ${run.completed}/${run.total} = ${(run.successRate * 100).toFixed(2)}% · mean ${run.meanDurationMs} ms · p95 ${run.p95DurationMs} ms · blocked egress ${run.blockedEgressAttempts}`
    );
  }
  console.log(
    `success rate ${(report.meanSuccessRate * 100).toFixed(2)}% ± ${(report.stdevSuccessRate * 100).toFixed(2)} pts · cost $${report.cost.usd}`
  );

  let reference = null;
  if (existsSync(out) && !write) {
    try {
      reference = JSON.parse(readFileSync(out, 'utf8'));
    } catch {
      reference = null;
    }
  }
  const sha = createHash('sha256').update(body).digest('hex').slice(0, 12);
  console.log(`result sha256:${sha}`);

  if (reference) {
    const delta = report.meanSuccessRate - reference.meanSuccessRate;
    const passed = delta >= 0;
    console.log(
      `${passed ? 'PASS' : 'REGRESSION'} vs committed evidence: ${(reference.meanSuccessRate * 100).toFixed(2)}% → ${(report.meanSuccessRate * 100).toFixed(2)}% (${(delta * 100).toFixed(2)} pts)`
    );
    if (!passed) process.exitCode = 1;
  } else if (!write) {
    console.log('no committed evidence yet; run with --write to record it');
  }

  if (write) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, body);
    console.log(`wrote ${out}`);
  }
} catch (error) {
  console.error(`EVAL ERROR: ${error.message}`);
  process.exitCode = 2;
}
