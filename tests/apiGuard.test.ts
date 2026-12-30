import { describe, expect, it, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { withApiGuard, type ApiGuardDeps } from '@/lib/apiGuard';

/**
 * `withApiGuard` contract, with injected deps (the `guardWriteRequest`
 * pattern): fixed order identity → same-origin → rate limit, exact pilot
 * error shapes preserved, and `x-request-id` stamped on EVERY response so a
 * client-visible id always ties a denial to its server log line.
 */
function request(): NextRequest {
  return new NextRequest('http://localhost/api/connectors/github/disconnect', { method: 'POST' });
}

function fakeDeps(overrides: Partial<ApiGuardDeps> = {}): ApiGuardDeps {
  return {
    verifyUser: vi.fn(async () => ({ ok: true as const, user: { id: 'user-1', email: 'u@example.com' } })),
    checkOrigin: vi.fn(() => ({ ok: true as const })),
    rateLimit: vi.fn(async () => ({ ok: true, retryAfterSec: 0 })),
    newRequestId: () => 'req-test-id',
    ...overrides,
  };
}

const OPTIONS = {
  rateLimitKey: (userId: string) => `gh-oauth-disconnect:${userId}`,
  limit: 15,
  windowMs: 60_000,
};

describe('withApiGuard', () => {
  it('passes an auth failure through untouched (plus request id) and never reaches the handler', async () => {
    const failure = NextResponse.json({ error: 'unauthorized' }, { status: 401 });
    const deps = fakeDeps({ verifyUser: vi.fn(async () => ({ ok: false as const, response: failure })) });
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const res = await withApiGuard(request(), OPTIONS, handler, deps);
    expect(res.status).toBe(401);
    expect(res.headers.get('x-request-id')).toBe('req-test-id');
    expect(handler).not.toHaveBeenCalled();
    expect(deps.rateLimit).not.toHaveBeenCalled();
  });

  it('rejects a cross-origin cookie request before consuming any rate quota', async () => {
    const deps = fakeDeps({
      checkOrigin: vi.fn(() => ({ ok: false as const, reason: 'origin-mismatch' as const })),
    });
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const res = await withApiGuard(request(), OPTIONS, handler, deps);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ ok: false, error: 'csrf-origin-mismatch' });
    expect(res.headers.get('x-request-id')).toBe('req-test-id');
    expect(deps.rateLimit).not.toHaveBeenCalled();
    expect(handler).not.toHaveBeenCalled();
  });

  it('skips the origin check when csrf is explicitly false', async () => {
    const deps = fakeDeps({
      checkOrigin: vi.fn(() => ({ ok: false as const, reason: 'origin-mismatch' as const })),
    });
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const res = await withApiGuard(request(), { ...OPTIONS, csrf: false }, handler, deps);
    expect(res.status).toBe(200);
    expect(handler).toHaveBeenCalledTimes(1);
  });

  it('returns the pilot 429 shape with Retry-After and a per-user key', async () => {
    const deps = fakeDeps({
      rateLimit: vi.fn(async () => ({ ok: false, retryAfterSec: 42 })),
    });
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const res = await withApiGuard(request(), OPTIONS, handler, deps);
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ ok: false, error: 'rate-limited', retryAfterSec: 42 });
    expect(res.headers.get('retry-after')).toBe('42');
    expect(res.headers.get('x-request-id')).toBe('req-test-id');
    expect(deps.rateLimit).toHaveBeenCalledWith('gh-oauth-disconnect:user-1', 15, 60_000);
    expect(handler).not.toHaveBeenCalled();
  });

  it('invokes onRateLimited exactly once on denial, and not when allowed', async () => {
    const onRateLimited = vi.fn();
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const denied = fakeDeps({ rateLimit: vi.fn(async () => ({ ok: false, retryAfterSec: 5 })) });
    await withApiGuard(request(), { ...OPTIONS, onRateLimited }, handler, denied);
    expect(onRateLimited).toHaveBeenCalledTimes(1);
    const allowed = fakeDeps();
    await withApiGuard(request(), { ...OPTIONS, onRateLimited }, handler, allowed);
    expect(onRateLimited).toHaveBeenCalledTimes(1);
  });

  it('passes the verified user and request id to the handler and stamps its response', async () => {
    const deps = fakeDeps();
    const handler = vi.fn(async ({ user, requestId }: { user: { id: string }; requestId: string }) =>
      NextResponse.json({ ok: true, userId: user.id, requestId })
    );
    const res = await withApiGuard(request(), OPTIONS, handler, deps);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, userId: 'user-1', requestId: 'req-test-id' });
    expect(res.headers.get('x-request-id')).toBe('req-test-id');
  });

  it('mints a UUID request id when no generator is injected', async () => {
    const deps = fakeDeps();
    delete deps.newRequestId;
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const res = await withApiGuard(request(), OPTIONS, handler, deps);
    expect(res.headers.get('x-request-id')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    );
  });

  it('honors a valid incoming x-request-id, normalized to canonical lowercase', async () => {
    const deps = fakeDeps();
    delete deps.newRequestId;
    const req = new NextRequest('http://localhost/api/connectors/github/disconnect', {
      method: 'POST',
      headers: { 'x-request-id': 'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE' },
    });
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const res = await withApiGuard(req, OPTIONS, handler, deps);
    expect(res.headers.get('x-request-id')).toBe('aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
    expect(handler).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' })
    );
  });

  it('mints a fresh UUID when the incoming x-request-id is malformed', async () => {
    const deps = fakeDeps();
    delete deps.newRequestId;
    const req = new NextRequest('http://localhost/api/connectors/github/disconnect', {
      method: 'POST',
      headers: { 'x-request-id': 'not a uuid; DROP TABLE logs; --' },
    });
    const handler = vi.fn(async () => NextResponse.json({ ok: true }));
    const res = await withApiGuard(req, OPTIONS, handler, deps);
    expect(res.headers.get('x-request-id')).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    );
  });
});
