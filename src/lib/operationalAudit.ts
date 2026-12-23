export type AuditComponent =
  | 'google-drive'
  | 'google-workspace'
  | 'notion'
  | 'github'
  | 'linear'
  | 'dropbox'
  | 'leaderboard'
  | 'diagnostics'
  | 'drive-index';

export type AuditAction =
  | 'connect-started'
  | 'connect-completed'
  | 'disconnected'
  | 'draft-created'
  | 'aggregate-read'
  | 'checks-read'
  | 'project-synced'
  | 'drive-indexed'
  | 'drive-search';

export type AuditOutcome = 'succeeded' | 'failed' | 'denied';

/** تفصيل مغلق لنتيجة بحث الفهرس — بلا نص استعلام ولا مقتطفات ولا معرّفات. */
export type DriveSearchAuditDetail = 'ok' | 'no-matches' | 'unavailable' | 'error';

export interface OperationalAuditEvent {
  component: AuditComponent;
  action: AuditAction;
  outcome: AuditOutcome;
  /** Aggregate count only; never a user, row, receipt, message, or resource id. */
  count?: number;
  truncated?: boolean;
  /** تفصيل نتيجة بحث فهرس Drive فقط؛ يُحذف إن لم يُقدَّم. */
  detail?: DriveSearchAuditDetail;
  /** زمن العملية بالمللي ثانية — عدد صحيح آمن فقط؛ يُحذف إن لم يُقدَّم. */
  durationMs?: number;
}

/**
 * Emits a deliberately content-free operational event. Its closed type prevents
 * callers from attaching tokens, prompts, account identities, resource ids, or
 * raw provider errors. Audit failure never changes the user request outcome.
 */
export function operationalAudit(event: OperationalAuditEvent): void {
  try {
    const count =
      typeof event.count === 'number' && Number.isSafeInteger(event.count) && event.count >= 0
        ? Math.min(event.count, 1_000_000_000)
        : undefined;
    const durationMs =
      typeof event.durationMs === 'number' &&
      Number.isSafeInteger(event.durationMs) &&
      event.durationMs >= 0
        ? event.durationMs
        : undefined;
    console.info(
      JSON.stringify({
        at: new Date().toISOString(),
        event: 'celasay-operation',
        component: event.component,
        action: event.action,
        outcome: event.outcome,
        ...(count !== undefined ? { count } : {}),
        ...(typeof event.truncated === 'boolean' ? { truncated: event.truncated } : {}),
        ...(event.detail !== undefined ? { detail: event.detail } : {}),
        ...(durationMs !== undefined ? { durationMs } : {}),
      })
    );
  } catch {
    // Observability is best-effort and must never break the product path.
  }
}
