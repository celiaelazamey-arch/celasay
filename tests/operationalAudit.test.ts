import { afterEach, describe, expect, it, vi } from 'vitest';
import { operationalAudit } from '@/lib/operationalAudit';

afterEach(() => vi.restoreAllMocks());

describe('content-free operational audit', () => {
  it('emits only closed metadata and a bounded aggregate count', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    operationalAudit({
      component: 'leaderboard',
      action: 'aggregate-read',
      outcome: 'succeeded',
      count: Number.MAX_SAFE_INTEGER,
      truncated: true,
    });
    expect(info).toHaveBeenCalledTimes(1);
    const event = JSON.parse(String(info.mock.calls[0][0]));
    expect(event).toMatchObject({
      event: 'celasay-operation',
      component: 'leaderboard',
      action: 'aggregate-read',
      outcome: 'succeeded',
      count: 1_000_000_000,
      truncated: true,
    });
    expect(Object.keys(event).sort()).toEqual(
      ['action', 'at', 'component', 'count', 'event', 'outcome', 'truncated'].sort()
    );
  });

  it('emits drive-search detail and duration only when provided', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    operationalAudit({
      component: 'drive-index',
      action: 'drive-search',
      outcome: 'failed',
      detail: 'unavailable',
      count: 0,
      durationMs: 42,
    });
    const event = JSON.parse(String(info.mock.calls[0][0]));
    expect(event).toMatchObject({
      component: 'drive-index', action: 'drive-search', outcome: 'failed',
      detail: 'unavailable', count: 0, durationMs: 42,
    });
    // بلا تفصيل/زمن: الحقول غائبة تمامًا لا `undefined` مسرّبة.
    operationalAudit({ component: 'diagnostics', action: 'checks-read', outcome: 'succeeded' });
    const plain = JSON.parse(String(info.mock.calls[1][0]));
    expect('detail' in plain).toBe(false);
    expect('durationMs' in plain).toBe(false);
  });

  it('drops non-integer or negative durations instead of emitting them', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    operationalAudit({
      component: 'drive-index', action: 'drive-search', outcome: 'succeeded',
      detail: 'ok', durationMs: -1,
    });
    expect('durationMs' in JSON.parse(String(info.mock.calls[0][0]))).toBe(false);
  });

  it('has no API for user, token, prompt, resource, or raw error fields', () => {
    const source = operationalAudit.toString();
    for (const forbidden of ['userId', 'token', 'prompt', 'resourceId', 'rawError']) {
      expect(source).not.toContain(forbidden);
    }
  });
});
