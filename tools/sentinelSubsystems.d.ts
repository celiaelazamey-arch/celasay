/** Declarations for tools/sentinelSubsystems.mjs */
export declare const ALERT_LEVELS: string[];
export declare const ALERT_SEVERITIES: string[];
export declare const SUBSYSTEM_STATES: string[];

export interface SubsystemsVerdict {
  ok: boolean;
  failures: string[];
  notes: string[];
}

export declare function evaluateSubsystems(json: unknown): SubsystemsVerdict;

export declare function evaluateSubsystemsFile(file: string): SubsystemsVerdict;
