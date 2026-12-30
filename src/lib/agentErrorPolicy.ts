/**
 * سياسة أخطاء مزوّدي النماذج — نُقلت حرفيًا من `agentEngine.ts` (الأسطر 222–280)
 * في شريحة استخراج بلا تغيير سلوك (المرحلة 1). بلا أي واردات:
 * `sanitizeFallbackReason` و`isRetryableAutoProviderError` نقيتان تمامًا،
 * و`autoAttemptTimeout` تعتمد `Date.now()` فقط. التغيير النصي الوحيد عن الأصل:
 * إضافة `export` إلى `autoAttemptTimeout` كي يستوردها المحرك.
 */
/** Maps arbitrary upstream/network errors to safe, bounded ASCII fallback codes. */
export function sanitizeFallbackReason(err: unknown): string {
  const msg = err instanceof Error ? err.message : '';
  if (msg === 'llm-timeout' || /timeout/i.test(msg)) return 'upstream-timeout';
  if (msg === 'upstream-response-too-large') return 'upstream-response-too-large';
  if (msg === 'upstream-stream-line-too-long') return 'upstream-stream-line-too-long';
  if (msg.startsWith('Custom baseUrl')) return 'invalid-custom-base-url';
  // رموز الحلقة الصادقة تمر كما هي للسجل والتليمترية؛ الواجهة تعرض لغة بشرية فقط.
  if (
    msg === 'loop-step-cap' ||
    msg === 'loop-budget-exceeded' ||
    msg === 'loop-detected' ||
    msg === 'loop-oscillation' ||
    msg === 'loop-cost-cap' ||
    msg === 'loop-stalled'
  ) {
    return msg;
  }
  if (/returned an empty completion|completed with no content/i.test(msg)) {
    return 'upstream-empty-response';
  }
  const httpMatch = msg.match(/\bHTTP\s+(\d{3})\b/);
  if (httpMatch) return `upstream-http-${httpMatch[1]}`;
  if (msg === 'Upstream stream error') return 'upstream-stream-error';
  return 'external-llm-error';
}

/**
 * Auto may cross providers only for failures that another healthy provider can
 * plausibly recover from. Authentication/permission failures, custom-endpoint
 * validation, client aborts, and local safety limits stay fail-closed.
 */
export function isRetryableAutoProviderError(err: unknown): boolean {
  if (err instanceof Error && (err.name === 'AbortError' || /\baborted\b/i.test(err.message))) {
    return false;
  }
  const code = sanitizeFallbackReason(err);
  const http = code.match(/^upstream-http-(\d{3})$/);
  if (http) {
    const status = Number(http[1]);
    return status === 400 || status === 404 || status === 429 || status >= 500;
  }
  if (
    code === 'upstream-timeout' ||
    code === 'upstream-stream-error' ||
    code === 'upstream-empty-response'
  ) {
    return true;
  }
  if (code !== 'external-llm-error' || !(err instanceof Error)) return false;
  return (
    err instanceof TypeError ||
    /fetch failed|network|socket|econn|enotfound|dns/i.test(err.message)
  );
}

/** Shares one request budget across candidates, reserving time for fallbacks. */
export function autoAttemptTimeout(deadline: number, candidatesLeft: number): number {
  const remaining = Math.max(1, deadline - Date.now());
  return Math.max(1, Math.floor(remaining / Math.max(1, candidatesLeft)));
}
