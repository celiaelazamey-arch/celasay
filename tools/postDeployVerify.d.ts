/** Declarations for tools/postDeployVerify.mjs */
export declare const REQUIRED_HEALTH_BITS: string[];
export declare function evaluateHealth(
  json: unknown,
  opts?: { requiredBits?: string[]; expectedSha?: string; requireSha?: boolean }
): { ok: boolean; failures: string[]; notes: string[] };

export interface VerificationArgs {
  url: string;
  attempts: number;
  delayMs: number;
  expectedSha: string;
  requireSha: boolean;
}

export declare function runVerification(
  args: VerificationArgs,
  deps?: {
    fetchImpl?: typeof fetch;
    sleep?: (ms: number) => Promise<unknown>;
    log?: (line: string) => void;
  }
): Promise<{ ok: boolean; failures: string[]; notes: string[] }>;
