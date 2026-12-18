import { describe, expect, it, vi } from 'vitest';

vi.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: ResponseInit) => ({ body, init }),
  },
}));

import {
  capabilityErrorPayload,
  capabilityErrorResponse,
  capabilityStateForReason,
} from '../src/lib/capabilityContract';

describe('capability error contract', () => {
  it('distinguishes an unconfigured capability from a configured provider outage', () => {
    expect(capabilityStateForReason('no-live-provider-configured')).toBe('not_configured');
    expect(capabilityStateForReason('second-provider-required')).toBe('not_configured');
    expect(capabilityStateForReason('provider-timeout')).toBe('unavailable');
  });

  it('returns the not_configured contract with retry guidance', () => {
    expect(capabilityErrorResponse({
      capability: 'live-search',
      reason: 'no-live-provider-configured',
      message: 'Search is not configured.',
    })).toEqual({
      body: {
        status: 'not_configured',
        error: 'capability-unavailable',
        capability: 'live-search',
        reason: 'no-live-provider-configured',
        message: 'Search is not configured.',
      },
      init: { status: 503, headers: { 'Retry-After': '30' } },
    });
  });

  it('returns unavailable for runtime failures without changing the reason', () => {
    expect(capabilityErrorPayload({
      capability: 'live-search',
      reason: 'provider-timeout',
      message: 'Search provider timed out.',
    })).toEqual({
      status: 'unavailable',
      error: 'capability-unavailable',
      capability: 'live-search',
      reason: 'provider-timeout',
      message: 'Search provider timed out.',
    });
  });
});
