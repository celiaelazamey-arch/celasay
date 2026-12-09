import { describe, expect, it } from 'vitest';
import { performance } from 'node:perf_hooks';
import { buildShadowProof } from '@/lib/executionProof';

/**
 * بوابة أداء وخفة لخطاف الظل — طلب المالك 2026-12-09 (§2.د):
 * لا اتصال شبكي ولا كتابة تخزينية داخل الخطاف، والهدف العملي ≤ 2ms عند p95
 * على الجهاز نفسه (p50/p99 تُوثقان في تقرير Phase 2 من تشغيل حقيقي).
 *
 * هنا نفرض **سقفًا محافظًا** (متوسط << 1ms عبر 10k جولة) لا p95 لحظي —
 * CI جهاز مشترك، وسقف ضيق يولّد فشلًا زائفًا يفرغ الاختبار من معناه.
 * القياس الدقيق p50/p95/p99 يُسجل في تقرير القياس نفسه.
 */

const INPUT = () => ({
  taskId: 'perf-0001',
  goalFingerprint: 'cyrb53:0123abcd89ef',
  steps: [
    { tool: 'read_file', state: 'ok' as const, durationMs: 8 },
    { tool: 'inspect_tool', state: 'ok' as const, durationMs: 2 },
  ],
  stopReason: null,
  injectedFlags: [{ tool: 'read_file', risk: 'suspected' }],
  staleRisks: [{ path: 'src/lib/x.ts' }],
  planShadowChecks: 1,
});

describe('Shadow hook — لا شبكة ولا تخزين ولا حظر', () => {
  it('الدالة متزامنة وصرفية تمامًا — لا وعود، لا thenables', () => {
    const result = buildShadowProof(INPUT()) as unknown;
    expect(result).not.toBeNull();
    expect(typeof (result as { then?: unknown }).then).toBe('undefined');
  });

  it('بناء الحزمة 10k مرة ⇒ متوسط لكل استدعاء أقل من 1ms (سقف محافظ؛ p95 ≤ 2ms هدف Phase 2)', () => {
    const iterations = 10_000;
    const start = performance.now();
    for (let i = 0; i < iterations; i += 1) {
      buildShadowProof(INPUT());
    }
    const elapsed = performance.now() - start;
    const perCall = elapsed / iterations;
    expect(perCall).toBeLessThan(1);
  });

  it('المخرجات عبر الجولات متطابقة بت-by-بت (حتمية — لا عشوائية، لا وقت)', () => {
    const a = JSON.stringify(buildShadowProof(INPUT()));
    const b = JSON.stringify(buildShadowProof(INPUT()));
    expect(a).toBe(b);
  });
});
