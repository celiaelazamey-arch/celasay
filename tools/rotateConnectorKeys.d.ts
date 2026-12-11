/** Declarations for tools/rotateConnectorKeys.mjs */

export type RotationCliMode = 'preview' | 'execute' | 'verify-retirement';

export interface ParsedRotationCliArgs {
  mode: RotationCliMode;
  pageSize: number;
  maxPages: number;
  allowLegacyKeyFormat: boolean;
}

export interface RotationVerificationSummary {
  safeToRemovePreviousKey: boolean;
  totalRows: number;
  activeKeyReadyRows: number;
  stillRequiresPreviousKeyRows: number;
  unreadableRows: number;
  complete: boolean;
}

export interface RotationSweepSummary {
  scannedCount: number;
  rotatedCount: number;
  alreadyCurrentCount: number;
  casSkippedCount: number;
  failedCount: number;
  complete: boolean;
}

export interface RotationCliReport {
  ok: boolean;
  exitCode: 0 | 1;
  mode: RotationCliMode;
  writesPerformed?: boolean;
  blockedReason?: string | null;
  usingScopedDbKey: boolean;
  activeKeyValid32Bytes: boolean;
  previousKeyConfigured: boolean;
  sweep?: RotationSweepSummary;
  verification?: RotationVerificationSummary;
}

export declare function parseRotationCliArgs(argv: string[]): ParsedRotationCliArgs;

export declare function runConnectorKeyRotationCli(
  argv?: string[],
  deps?: {
    env?: Record<string, string | undefined>;
    fetchImpl?: typeof fetch;
  }
): Promise<RotationCliReport>;
