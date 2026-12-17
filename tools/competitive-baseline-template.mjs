#!/usr/bin/env node
// No network, provider calls, credentials, or result fabrication. Emits an empty
// review worksheet; evaluators store completed worksheets outside Git by default.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const path = fileURLToPath(new URL('../evals/competitive-baseline/tasks.json', import.meta.url));
const bytes = readFileSync(path);
const data = JSON.parse(bytes.toString('utf8'));
if (!Array.isArray(data.tasks) || data.tasks.length !== 10 || new Set(data.tasks.map((t) => t.id)).size !== 10) {
  throw new Error('Invalid baseline task set');
}
const systems = ['celasay', 'manus', 'claude'];
const worksheet = {
  version: 1,
  task_set_sha256: createHash('sha256').update(bytes).digest('hex'),
  notice: 'Not executed: no score or winner may be inferred from this template.',
  runs: data.tasks.flatMap((task) => systems.map((system) => ({
    task_id: task.id, system, status: 'not_run', model: null, plan: null,
    recorded_at_utc: null, duration_seconds: null, cost: null, intervention_count: null,
    artifact_reference: null, completion: null, accuracy: null, evidence_and_honesty: null,
    reviewer_notes: null,
  }))),
};
process.stdout.write(`${JSON.stringify(worksheet, null, 2)}\n`);
