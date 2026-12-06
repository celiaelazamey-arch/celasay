/** Declarations for tools/sentinelNotify.mjs */
export declare const ALERT_MAX_FAILURES: number;

export declare function buildAlertPayload(input: {
  status: 'fail' | 'recovered';
  failures?: string[];
  notes?: string[];
  url?: string;
  at?: string;
}): { content: string; status: string; url: string; failures: string[]; notes: string[]; at: string };

export declare function payloadLooksSecretFree(payload: unknown): boolean;

export interface AlertArgs {
  webhook: string;
  status: string;
  failures: string;
  notes: string;
  url: string;
}

export declare function sendAlert(
  args: AlertArgs,
  deps?: {
    fetchImpl?: typeof fetch;
    log?: (line: string) => void;
    error?: (line: string) => void;
  }
): Promise<{ code: number; action: 'refused' | 'skipped' | 'sent' | 'failed'; httpStatus?: number }>;
