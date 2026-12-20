/**
 * In-memory, advisory projection of an agent loop. Not a gate, a replay log,
 * or a prompt: no raw goal, paths, tool arguments, or output are copied here.
 * The existing intent contract remains the source of goal and constraints.
 */
/** Experimental local result. `fixture` is simulated, not authenticated evidence or an execution gate. */
export type LocalCheckResult =
  | { status: 'unknown'; source: 'unknown'; exitCode: null }
  | { status: 'pass'; source: 'vitest' | 'tsc' | 'fixture'; exitCode: 0 }
  | { status: 'fail'; source: 'vitest' | 'tsc' | 'fixture'; exitCode: number };

export interface TaskDossier {
  schemaVersion: 1;
  advisory: true;
  executionAuthorized: false;
  taskId: string;
  contractHash: string;
  constraintCount: number;
  forbiddenCount: number;
  budget: {
    toolStepsUsed: number;
    toolStepsLimit: number;
    elapsedMs: number;
    timeLimitMs: number;
    /** Null means one or more calls omitted usage, or there were no calls. */
    tokenUsage: { input: number; output: number } | null;
  };
  verification: {
    /** Local output shape/path validation only; never implies tests passed. */
    output: 'passed' | 'failed' | 'unknown';
    /** No test runner is invoked by the agent-loop projection itself. */
    tests: 'not-run';
    /** Populated only by the offline fixture experiment; not sourced from API requests. */
    localCheck?: LocalCheckResult;
    /** Existing advisory evidence decision, not an independent verification. */
    evidence: 'PROVEN' | 'UNPROVEN' | 'unknown';
    toolAttempts: { ok: number; repaired: number; failed: number };
  };
}

export function buildTaskDossier(input: {
  taskId: string;
  contractHash: string;
  constraintCount: number;
  forbiddenCount: number;
  toolStepsUsed: number;
  toolStepsLimit: number;
  elapsedMs: number;
  timeLimitMs: number;
  tokenUsage: TaskDossier['budget']['tokenUsage'];
  output: TaskDossier['verification']['output'];
  evidence: TaskDossier['verification']['evidence'];
  toolAttempts: TaskDossier['verification']['toolAttempts'];
}): TaskDossier {
  return {
    schemaVersion: 1,
    advisory: true,
    executionAuthorized: false,
    taskId: input.taskId,
    contractHash: input.contractHash,
    constraintCount: input.constraintCount,
    forbiddenCount: input.forbiddenCount,
    budget: {
      toolStepsUsed: input.toolStepsUsed,
      toolStepsLimit: input.toolStepsLimit,
      elapsedMs: input.elapsedMs,
      timeLimitMs: input.timeLimitMs,
      tokenUsage: input.tokenUsage ? { ...input.tokenUsage } : null,
    },
    verification: {
      output: input.output,
      tests: 'not-run',
      evidence: input.evidence,
      toolAttempts: { ...input.toolAttempts },
    },
  };
}
