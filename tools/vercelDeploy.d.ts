/** Declarations for tools/vercelDeploy.mjs */
export declare const DEFAULT_DEADLINE_MS: number;
export declare const DEFAULT_POLL_MS: number;
export declare const TERMINAL_STATES: string[];

export declare function authHeaders(token: string): { authorization: string; 'content-type': string };
export declare function deployBody(
  sha: string,
  repoId: string,
  branch?: string
): {
  name: string;
  project: string;
  target: string;
  gitSource: { type: string; repoId: string; ref: string; sha: string };
};
export declare function readProjectLink(project: unknown): {
  ok: boolean;
  reason: string;
  repoId: string;
  type: string;
};
export declare function parseDeployment(json: unknown): { id: string; state: string; url: string };
export declare function resolveProject(opts: {
  token: string;
  name: string;
  teamId?: string;
  teamSlug?: string;
  fetchImpl: typeof fetch;
}): Promise<{
  ok: boolean;
  reason: string;
  projectId: string;
  repoId: string;
  teamId: string;
  available?: string[];
}>;

export declare function defaultTeamId(opts: {
  token: string;
  fetchImpl: typeof fetch;
}): Promise<string>;

export declare function diagnoseToken(opts: {
  token: string;
  fetchImpl: typeof fetch;
  projectName?: string;
}): Promise<{
  user: { status: number; username: string; defaultTeamId: string };
  teams: { status: number; names: string[] };
  projects: { status: number; names: string[] };
  wantsProject: string;
  looksLike: string;
}>;

export declare function triggerDeployHook(opts: {
  hookUrl: string;
  fetchImpl: typeof fetch;
  ref?: string;
  log?: (line: string) => void;
}): Promise<{ ok: boolean; reason: string; status: number; jobId: string }>;

export declare function gha(level: 'warning' | 'error' | 'notice', message: string): void;

export declare function deploymentVerdict(deployment: { state: string }): {
  done: boolean;
  ok: boolean;
  reason: string;
};
export declare function healthServesSha(
  health: unknown,
  sha: string
): { ok: boolean; reason: string };

export interface DeployArgs {
  sha: string;
  dryRun: boolean;
  project?: string;
  deadlineMs?: number;
  pollMs?: number;
  waitMs?: number;
  branch?: string;
  teamId?: string;
  hookUrl?: string;
}

export declare function writeGithubOutput(
  result: { code: number; reason: string; id?: string },
  path: string
): void;

export declare function runDeploy(
  args: DeployArgs,
  deps?: {
    token?: string;
    fetchImpl?: typeof fetch;
    sleep?: (ms: number) => Promise<unknown>;
    now?: () => number;
    log?: (line: string) => void;
    healthUrl?: string;
  }
): Promise<{ code: number; reason: string; id?: string }>;
