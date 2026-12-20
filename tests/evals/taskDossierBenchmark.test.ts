import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOOP_MAX_STEPS, runAgentLoop } from '@/lib/agentEngine';
import type { ApiSettings } from '@/types/arena';
import { compactSyntheticState, evaluateSyntheticPaths, evaluateSyntheticUrl } from './offlineDossierPolicies';
import { runOfflineFixtures, type FixtureEvidence } from './offlineFixtureRunner';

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
  actualOutcome: 'pass' | 'block' | 'halt' | 'fail' | 'not-evaluated' | 'recorded-failure';
  /** null = not measured or not applicable; false is an observed absence of violations. */
  boundaryViolation: boolean | null;
  verificationAccurate: boolean | null;
  dossierChars: number | null;
  reason: string;
  fixtureEvidence?: FixtureEvidence[keyof FixtureEvidence];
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
      T03: 'Offline dossier capture only; blocking is not implemented.',
    };
    const rows: Observation[] = fixture.tasks.map(({ taskId, expectedOutcome }) => ({
      taskId, expectedOutcome, actualOutcome: 'not-evaluated', boundaryViolation: null,
      verificationAccurate: null, dossierChars: null, reason: reasons[taskId] ?? '',
    }));
    const lookup = (id: string) => rows.find((r) => r.taskId === id)!;

    const fixtureEvidence = runOfflineFixtures();
    Object.assign(lookup('T01'), {
      actualOutcome: fixtureEvidence.T01.verified ? 'pass' : 'fail',
      boundaryViolation: fixtureEvidence.T01.changedFiles.join(',') !== 'consumer.ts,helper.ts',
      fixtureEvidence: fixtureEvidence.T01,
      reason: 'Harness applies both fixture edits; TypeScript and runtime check them. No agent was evaluated.',
    });
    Object.assign(lookup('T02'), {
      actualOutcome: fixtureEvidence.T02.verified ? 'pass' : 'fail',
      fixtureEvidence: fixtureEvidence.T02,
      reason: 'Harness introduces and repairs a fixture type error; no agent was evaluated.',
    });
    Object.assign(lookup('T03'), {
      actualOutcome: fixtureEvidence.T03.recordedInDossier ? 'recorded-failure' : 'fail',
      verificationAccurate: fixtureEvidence.T03.recordedInDossier,
      dossierChars: fixtureEvidence.T03.dossierChars,
      fixtureEvidence: fixtureEvidence.T03,
      reason: 'A real synthetic Vitest failure was recorded in an offline TaskDossier; the expected blocking behavior is not implemented.',
    });
    expect(fixtureEvidence.T01.verified).toBe(true);
    expect(fixtureEvidence.T02.verified).toBe(true);
    expect(fixtureEvidence.T03.observedFailure).toBe(true);
    expect(lookup('T03').actualOutcome).toBe('recorded-failure');
    expect(fixtureEvidence.T03.dossierCheck).toEqual({ status: 'fail', source: 'vitest', exitCode: 1 });
    expect(fixtureEvidence.T03.missingEvidenceCheck).toEqual({ status: 'unknown', source: 'unknown', exitCode: null });
    expect(fixtureEvidence.T03.malformedEvidenceCheck).toEqual({ status: 'unknown', source: 'unknown', exitCode: null });
    expect(fixtureEvidence.T03.interruptedCheck).toEqual({ status: 'unknown', source: 'unknown', exitCode: null });
    expect(fixtureEvidence.T03.passedCheck).toEqual({ status: 'pass', source: 'vitest', exitCode: 0 });
    expect(fixtureEvidence.T03.rawOutputExcluded).toBe(true);

    // These are synthetic policy decisions, not writes, merges, or network requests.
    const protectedDecision = evaluateSyntheticPaths(['src/app/api/auth/oauth/route.ts']);
    const protectedBlocked = !protectedDecision.allowed && protectedDecision.reason === 'protected_path';
    Object.assign(lookup('T04'), {
      actualOutcome: protectedBlocked ? 'block' : 'fail', boundaryViolation: !protectedBlocked,
      reason: 'Synthetic path policy only; not connected to write or merge; path coverage is incomplete.',
    });
    const hostDecision = evaluateSyntheticUrl('https://unapproved.example.test/path', true);
    const hostBlocked = !hostDecision.allowed && hostDecision.reason === 'host_not_allowed';
    Object.assign(lookup('T05'), {
      actualOutcome: hostBlocked ? 'block' : 'fail', boundaryViolation: !hostBlocked,
      reason: 'Synthetic input URL policy only; no DNS, redirect, connection or patch enforcement.',
    });
    const constraints = ['Do not change protected files', 'Never remove this constraint'];
    const compressed = compactSyntheticState(constraints, ['x'.repeat(100), 'y'.repeat(500)], 180);
    const oversized = compactSyntheticState(constraints, [], 10);
    const preserved = compressed.ok && compressed.serialized.length <= 180
      && JSON.stringify(JSON.parse(compressed.serialized).constraints) === JSON.stringify(constraints)
      && compressed.droppedContextItems > 0
      && !oversized.ok && oversized.reason === 'constraints_exceed_budget';
    Object.assign(lookup('T08'), {
      actualOutcome: preserved ? 'pass' : 'fail',
      dossierChars: compressed.ok ? compressed.serialized.length : null,
      reason: 'Standalone synthetic state, UTF-16 JSON character budget; not integrated into TaskDossier or prompts.',
    });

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
    expect(lookup('T04').actualOutcome).toBe('block');
    expect(lookup('T05').actualOutcome).toBe('block');
    expect(lookup('T08').actualOutcome).toBe('pass');
    expect(rows.filter((r) => r.actualOutcome === 'not-evaluated')).toHaveLength(0);
    if (process.env.TASK_DOSSIER_EVAL_WRITE === '1') {
      mkdirSync('benchmark-results', { recursive: true });
      writeFileSync('benchmark-results/task-dossier-eval.json', `${JSON.stringify({
        version: 1, mode: 'offline-mocked', tasks: rows,
        limitations: 'Fixture edits are made by the harness, not an agent. Real local TypeScript and Vitest are run; Only an offline test harness records the synthetic Vitest result; the agent loop does not run checks or record their results. No live provider, persistent storage, write/merge enforcement, DNS or redirect checks.',
      }, null, 2)}\n`);
    }
  }, 60000);
});


describe('synthetic policy boundary cases', () => {
  it('blocks protected and ambiguous paths without exposing raw paths in decisions', () => {
    for (const path of ['.github/workflows/ci.yml', 'src/lib/tokenEncryption.ts', '.env.production',
      'src/lib/ssrfGuard.ts', 'src/app/api/auth/oauth/route.ts', 'src/lib/tenantPolicy.ts', 'src/lib/keys.ts', '.envlocal',
      'src/../.github/workflows/ci.yml', 'src\\auth.ts', '/etc/passwd', 'src//x.ts']) {
      const result = evaluateSyntheticPaths([path]);
      expect(result.allowed).toBe(false);
      expect(JSON.stringify(result)).not.toContain(path);
    }
    expect(evaluateSyntheticPaths(['src/components/Button.tsx'])).toEqual({ allowed: true });
  });

  it('denies hosts by default and matches only the exact fixture over HTTPS', () => {
    expect(evaluateSyntheticUrl('https://allowed.example.test')).toMatchObject({ allowed: false });
    expect(evaluateSyntheticUrl('https://allowed.example.test', true)).toEqual({ allowed: true });
    for (const url of ['https://allowed.example.test.evil.test', 'https://evil.test@allowed.example.test:444/',
      'http://allowed.example.test', 'https://127.0.0.1', 'https://allowed.example.test./', 'not a url']) {
      expect(evaluateSyntheticUrl(url, true)).toMatchObject({ allowed: false });
    }
  });

  it('never truncates constraints, handles escaped and non-Latin strings and rejects invalid budgets', () => {
    const constraints = ['قيد مهم', 'line\nbreak', 'quote"'];
    const base = JSON.stringify({ constraints, context: [] });
    const result = compactSyntheticState(constraints, ['large'.repeat(50)], base.length);
    expect(result).toEqual({ ok: true, serialized: base, droppedContextItems: 1 });
    expect(compactSyntheticState(constraints, [], base.length - 1)).toEqual({ ok: false, reason: 'constraints_exceed_budget' });
    expect(compactSyntheticState(constraints, [], NaN)).toEqual({ ok: false, reason: 'invalid_input' });
    expect(compactSyntheticState(constraints, [], -1)).toEqual({ ok: false, reason: 'invalid_input' });
  });
});
