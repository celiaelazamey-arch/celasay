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

  it('has no API for user, token, prompt, resource, or raw error fields', () => {
    const source = operationalAudit.toString();
    for (const forbidden of ['userId', 'token', 'prompt', 'resourceId', 'rawError']) {
      expect(source).not.toContain(forbidden);
    }
  });
});
