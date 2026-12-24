import { describe, it, expect, vi, afterEach } from 'vitest';
import { logStructuredEvent } from '../src/lib/structuredLog';

describe('logStructuredEvent — سجل JSON بسطر واحد', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('يطبع سطر JSON واحدًا فيه at/event/outcome والحقول الإضافية', () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((l: string) => lines.push(String(l)));
    logStructuredEvent('deploy-attempt', 'denied', { reason: 'not-admin' });
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('\n');
    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(parsed.event).toBe('deploy-attempt');
    expect(parsed.outcome).toBe('denied');
    expect(parsed.reason).toBe('not-admin');
    expect(typeof parsed.at).toBe('string');
  });

  it('يعمل بلا حقول إضافية (الافتراضي فارغ)', () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((l: string) => lines.push(String(l)));
    logStructuredEvent('health-check', 'ok');
    expect(lines).toHaveLength(1);
    const parsed = JSON.parse(lines[0]) as Record<string, unknown>;
    expect(parsed).toMatchObject({ event: 'health-check', outcome: 'ok' });
  });

  it('حقول دائرية لا تُسقط الطلب ولا تطبع شيئًا', () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((l: string) => lines.push(String(l)));
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => logStructuredEvent('deploy-attempt', 'failed', circular)).not.toThrow();
    expect(lines).toHaveLength(0);
  });
});
