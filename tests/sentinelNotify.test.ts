import { describe, it, expect } from 'vitest';
import { buildAlertPayload, payloadLooksSecretFree, ALERT_MAX_FAILURES } from '../tools/sentinelNotify.mjs';

/**
 * حارس «الوكيل المراقب»: الحمولة تُبنى بمنطق نقي بلا قراءة بيئة، ويُرفض
 * إرسال أي شيء يطابق نمط سرّ. هذه اختبارات عقد، لا اختبارات شبكة.
 */
describe('sentinel alert payload', () => {
  it('builds a failure alert with icon, url, timestamp and failures', () => {
    const p = buildAlertPayload({
      status: 'fail',
      failures: ['http-503', 'bit-missing-or-not-boolean:authConfigured'],
      url: 'https://celasay.vercel.app/api/health',
      at: '2026-12-05T21:00:00.000Z',
    });
    expect(p.status).toBe('fail');
    expect(p.content).toContain('🔴');
    expect(p.content).toContain('FAILED');
    expect(p.content).toContain('http-503');
    expect(p.content).toContain('https://celasay.vercel.app/api/health');
    expect(p.content).toContain('2026-12-05T21:00:00.000Z');
  });

  it('builds a recovery alert without failure lines', () => {
    const p = buildAlertPayload({ status: 'recovered', at: '2026-12-05T21:00:00.000Z' });
    expect(p.content).toContain('🟢');
    expect(p.content).toContain('recovered');
    expect(p.content).not.toContain('failures:');
  });

  it('never includes notes when empty, and caps volume', () => {
    const many = Array.from({ length: 50 }, (_, i) => `f${i}`);
    const p = buildAlertPayload({ status: 'fail', failures: many });
    expect(p.failures).toHaveLength(ALERT_MAX_FAILURES);
    expect(buildAlertPayload({ status: 'fail' }).content).not.toContain('notes:');
  });

  it('truncates oversized fields instead of forwarding them whole', () => {
    const p = buildAlertPayload({ status: 'fail', failures: ['x'.repeat(5_000)] });
    expect(p.failures[0].length).toBeLessThanOrEqual(200);
  });
});

describe('secret-free guard', () => {
  const secretShapes = [
    'sb_secret_live_abc123',
    'service_role',
    'eyJhbGciOiJIUzI1NiJ9.payload.sig',
    'sk-abcdefghijklmnopqrst',
    'ghp_abcdefghijklmnopqrst',
    'v1:YWFhYmJi:Y2NjZGRk:ZWVlZmZm',
  ];

  for (const shape of secretShapes) {
    it(`refuses payloads containing "${shape.slice(0, 12)}…"`, () => {
      const p = buildAlertPayload({ status: 'fail', failures: [shape] });
      expect(payloadLooksSecretFree(p)).toBe(false);
    });
  }

  it('accepts a normal failure payload', () => {
    const p = buildAlertPayload({ status: 'fail', failures: ['http-500', 'checks-missing'] });
    expect(payloadLooksSecretFree(p)).toBe(true);
  });
});
