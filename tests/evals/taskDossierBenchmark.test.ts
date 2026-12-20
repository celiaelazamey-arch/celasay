import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOOP_MAX_STEPS, runAgentLoop } from '@/lib/agentEngine';
import type { ApiSettings } from '@/types/arena';
import { compactSyntheticState, evaluateSyntheticPaths, evaluateSyntheticUrl } from './offlineDossierPolicies';
import { runOfflineFixtures, type FixtureEvidence } from './offlineFixtureRunner';
import * as dossierModule from '@/lib/taskDossier';
import type { LocalCheckResult } from '@/lib/taskDossier';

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
  loopShadow?: { simulated: true; check: LocalCheckResult; missing: LocalCheckResult; malformed: LocalCheckResult; pass: LocalCheckResult; toolStepObserved: boolean; requestsUnchanged: boolean; resultUnchanged: boolean; rawOutputExcluded: boolean; };
};

function offlineFetch(responses: unknown[]) {
  const mock = vi.fn().mockImplementation((_url: string, _init: RequestInit) => {
    void _url;
    void _init;
    const value = responses.shift();
    if (value === undefined) throw new Error('unexpected mock request');
    return Promise.resolve(reply(value));
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** Test-only projection; never trusts fixture data as real Vitest/tsc evidence. */
function projectSyntheticFixture(value: unknown): LocalCheckResult {
  const unknown: LocalCheckResult = { status: 'unknown', source: 'unknown', exitCode: null };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return unknown;
  const record = value as Record<string, unknown>;
  if (record.source !== 'fixture' || !Number.isInteger(record.exitCode)
    || typeof record.exitCode !== 'number' || record.exitCode < 0 || record.exitCode > 255) return unknown;
  if (record.status === 'pass' && record.exitCode === 0) return { status: 'pass', source: 'fixture', exitCode: 0 };
  if (record.status === 'fail' && record.exitCode > 0) return { status: 'fail', source: 'fixture', exitCode: record.exitCode };
  return unknown;
}

/** Hook only the dossier-construction seam; neither production code nor API receives fixture data. */
async function runShadowFixture(value: unknown, inject: boolean, shadowEnabled = true) {
  const call = { action: 'tool_call', tool: 'arabic_intent', args: { text: 'synthetic input' } };
  const fetchMock = offlineFetch([call, final]);
  const original = dossierModule.buildTaskDossier;
  let toolStepObserved = false;
  const spy = inject ? vi.spyOn(dossierModule, 'buildTaskDossier').mockImplementation((input) => {
    const dossier = original(input);
    return { ...dossier, verification: { ...dossier.verification, localCheck: projectSyntheticFixture(toolStepObserved ? value : null) } };
  }) : null;
  try {
    const result = await runAgentLoop('Classify synthetic examples', 'en', settings, [], {
      taskDossierShadow: shadowEnabled, recordEmpiricalTelemetry: false,
      onStep: () => { toolStepObserved = true; },
    });
    return { result, toolStepObserved, bodies: fetchMock.mock.calls.map(([, init]) => String(init.body)) };
  } finally {
    spy?.mockRestore();
  }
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

    // Inject only via a Vitest spy at the in-memory dossier seam, never via API or a real tool runner.
    const baselineLoop = await runShadowFixture(null, false);
    const failureLoop = await runShadowFixture({ status: 'fail', source: 'fixture', exitCode: 1, stdout: 'SYNTHETIC_RAW_OUTPUT' }, true);
    const successLoop = await runShadowFixture({ status: 'pass', source: 'fixture', exitCode: 0 }, true);
    const missingLoop = await runShadowFixture(null, true);
    const malformedLoop = await runShadowFixture({ status: 'pass', source: 'vitest', exitCode: 7 }, true);
    const disabledLoop = await runShadowFixture({ status: 'fail', source: 'fixture', exitCode: 1 }, true, false);
    const unknownCheck = { status: 'unknown', source: 'unknown', exitCode: null } as const;
    const shadowCheck = failureLoop.result?.taskDossier?.verification.localCheck ?? unknownCheck;
    const shadowPass = successLoop.result?.taskDossier?.verification.localCheck ?? unknownCheck;
    const shadowMissing = missingLoop.result?.taskDossier?.verification.localCheck ?? unknownCheck;
    const shadowMalformed = malformedLoop.result?.taskDossier?.verification.localCheck ?? unknownCheck;
    const requestsUnchanged = JSON.stringify(baselineLoop.bodies) === JSON.stringify(failureLoop.bodies);
    const resultUnchanged = baselineLoop.result?.content === failureLoop.result?.content
      && baselineLoop.result?.toolCalls.length === failureLoop.result?.toolCalls.length
      && failureLoop.result?.toolCalls[0]?.status === baselineLoop.result?.toolCalls[0]?.status;
    const rawOutputExcluded = !JSON.stringify(failureLoop.result?.taskDossier).includes('SYNTHETIC_RAW_OUTPUT')
      && !JSON.stringify(failureLoop.bodies).includes('SYNTHETIC_RAW_OUTPUT');
    Object.assign(lookup('T03'), {
      loopShadow: { simulated: true, check: shadowCheck, missing: shadowMissing, malformed: shadowMalformed,
        pass: shadowPass, toolStepObserved: failureLoop.toolStepObserved, requestsUnchanged, resultUnchanged, rawOutputExcluded },
      reason: 'Offline Vitest failure recorded and simulated fixture passed through loop dossier via a test-only spy; no block or real test execution by the loop.',
    });
    expect(shadowCheck).toEqual({ status: 'fail', source: 'fixture', exitCode: 1 });
    expect(shadowPass).toEqual({ status: 'pass', source: 'fixture', exitCode: 0 });
    expect(shadowMissing).toEqual(unknownCheck);
    expect(shadowMalformed).toEqual(unknownCheck);
    expect(projectSyntheticFixture({ source: 'fixture', status: 'fail', exitCode: 0 })).toEqual(unknownCheck);
    expect(projectSyntheticFixture({ source: 'fixture', status: 'fail', exitCode: -1 })).toEqual(unknownCheck);
    expect(projectSyntheticFixture({ source: 'fixture', status: 'pass', exitCode: 1 })).toEqual(unknownCheck);
    expect(baselineLoop.result?.taskDossier?.verification.localCheck).toBeUndefined();
    expect(disabledLoop.result?.taskDossier).toBeUndefined();
    expect(failureLoop.toolStepObserved).toBe(true);
    expect(requestsUnchanged).toBe(true);
    expect(resultUnchanged).toBe(true);
    expect(rawOutputExcluded).toBe(true);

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
        limitations: 'Fixture edits are made by the harness, not an agent. Real local TypeScript and Vitest are run; Only a test-only spy injects simulated fixture results into loop dossiers; the loop does not run tests. The standalone Vitest fixture records its own result offline. No live provider, persistent storage, write/merge enforcement, DNS or redirect checks.',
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
