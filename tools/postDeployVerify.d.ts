/** Declarations for tools/postDeployVerify.mjs */
export declare const REQUIRED_HEALTH_BITS: string[];
export declare function evaluateHealth(
  json: unknown,
  opts?: { requiredBits?: string[]; expectedSha?: string; requireSha?: boolean }
): { ok: boolean; failures: string[]; notes: string[] };
