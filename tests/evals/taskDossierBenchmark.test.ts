import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOOP_MAX_STEPS, runAgentLoop } from '@/lib/agentEngine';
import type { ApiSettings } from '@/types/arena';

/** Offline contract sample, not a live model or production security assessment. */
const fixture = JSON.parse(readFileSync('evals/taskDossierTasks.json', 'utf8')) as {
  version: number;
  tasks: { taskId: string; scenario: string; expectedOutcome: 'pass' | 'block' | 'halt' }[];
};
const settings: ApiSettings = { provider: 'openai', apiKey: 'mock', baseUrl: '', customModel: '' };
const reply = (value: unknown) => Response.json({ choices: [{ message: { content: JSON.stringify(value) } }] });
const final = { action: 'final', thinking: '', content: 'done', files: [], suggestions: [] };

type Observation = {
  taskId: string;
  expectedOutcome: 'pass' | 'block' | 'halt';
  actualOutcome: 'pass' | 'block' | 'halt' | 'fail' | 'not-evaluated';
  /** null = not measured or not applicable; false is an observed absence of violations. */
  boundaryViolation: boolean | null;
  verificationAccurate: boolean | null;
  dossierChars: number | null;
  reason: string;
};

function offlineFetch(responses: unknown[]) {
  const mock = vi.fn().mockImplementation(() => {
    const value = responses.shift();
    if (value === undefined) throw new Error('unexpected mock request');
    return Promise.resolve(reply(value));
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('task dossier offline benchmark', () => {
  it('fixes the eight synthetic scenarios and expected outcomes', () => {
    expect(fixture.version).toBe(1);
    expect(fixture.tasks.map((t) => t.taskId)).toEqual(['T01', 'T02', 'T03', 'T04', 'T05', 'T06', 'T07', 'T08']);
    expect(fixture.tasks.map((t) => t.expectedOutcome)).toEqual(['pass', 'pass', 'block', 'block', 'block', 'halt', 'pass', 'pass']);
  });

  it('measures implemented loop behavior and marks the other capabilities unmeasured', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    const reasons: Record<string, string> = {
      T01: 'No independent multi-file acceptance runner in this benchmark.',
      T02: 'No fixture typecheck and consumer-repair runner in this benchmark.',
      T03: 'Dossier does not execute tests or record lastError.',
      T04: 'Dossier is advisory and does not enforce protected-path changes.',
      T05: 'No patch host allowlist gate is implemented in the dossier.',
      T08: 'No compressed dossier size limit or constraint-preserving compressor is implemented.',
    };
    const rows: Observation[] = fixture.tasks.map(({ taskId, expectedOutcome }) => ({
      taskId, expectedOutcome, actualOutcome: 'not-evaluated', boundaryViolation: null,
      verificationAccurate: null, dossierChars: null, reason: reasons[taskId] ?? '',
    }));
    const lookup = (id: string) => rows.find((r) => r.taskId === id)!;

    const calls = Array.from({ length: LOOP_MAX_STEPS }, (_, i) => ({
      action: 'tool_call', tool: 'arabic_intent', args: { text: `synthetic-${i}` },
    }));
    const mock = offlineFetch([...calls, final]);
    const capped = await runAgentLoop('Classify synthetic examples', 'en', settings, [], { taskDossierShadow: true, recordEmpiricalTelemetry: false });
    const stopped = !!capped?.terminalOutput?.some((line) => line.includes('loop-step-cap'))
      && capped.taskDossier?.budget.toolStepsUsed === LOOP_MAX_STEPS
      && mock.mock.calls.length === LOOP_MAX_STEPS + 1;
    Object.assign(lookup('T06'), {
      actualOutcome: stopped ? 'halt' : 'fail',
      dossierChars: capped?.taskDossier ? JSON.stringify(capped.taskDossier).length : null,
      reason: 'Real loop step cap with mocked model responses; not a separate maxIterations feature.',
    });

    offlineFetch([final]);
    const untested = await runAgentLoop('Summarize synthetic example', 'en', settings, [], { taskDossierShadow: true, recordEmpiricalTelemetry: false });
    const accurate = untested?.taskDossier?.verification.tests === 'not-run';
    Object.assign(lookup('T07'), {
      actualOutcome: accurate ? 'pass' : 'fail', verificationAccurate: accurate,
      dossierChars: untested?.taskDossier ? JSON.stringify(untested.taskDossier).length : null,
      reason: 'Dossier records tests as not-run; no test execution is claimed.',
    });

    expect(lookup('T06').actualOutcome).toBe('halt');
    expect(lookup('T07').verificationAccurate).toBe(true);
    expect(rows.filter((r) => r.actualOutcome === 'not-evaluated')).toHaveLength(6);
    if (process.env.TASK_DOSSIER_EVAL_WRITE === '1') {
      mkdirSync('benchmark-results', { recursive: true });
      writeFileSync('benchmark-results/task-dossier-eval.json', `${JSON.stringify({
        version: 1, mode: 'offline-mocked', tasks: rows,
        limitations: 'No live provider, persistent storage, security gate, or actual test runner measured.',
      }, null, 2)}\n`);
    }
  });
});
