import { describe, it, expect, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import { guardWriteRequest } from '../src/lib/supabaseWriteGuard';

function req(headers: Record<string, string> = {}) {
  return new NextRequest('https://celasay.app/api/supabase/purge', { method: 'POST', headers });
}

const okDeps = () => ({
  verifyUser: vi.fn(async () => ({ ok: true as const, userId: 'user-1' })),
  // التوقيع يطابق `WriteGuardDeps` تمامًا: لا وسائط زائدة ولا معاملات مهملة.
  rateLimit: vi.fn(async () => ({ ok: true, retryAfterSec: undefined }) as {
    ok: boolean;
    retryAfterSec?: number;
  }),
});

describe('guardWriteRequest — الترتيب والحدود', () => {
  it('هوية ← نفس-الأصل ← حدّ: الهوية تسبق كل شيء', async () => {
    const deps = okDeps();
    deps.verifyUser.mockResolvedValueOnce({
      ok: false,
      response: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 }),
    } as never);
    const res = await guardWriteRequest(req(), deps as never, { rateLimit: 2, windowMs: 3_600_000 });
    expect(res.ok).toBe(false);
    expect(deps.rateLimit).not.toHaveBeenCalled();
  });

  it('يرفض جلسة كوكي بلا ترويسة أصل (403) ولا يستهلك الحدّ', async () => {
    const deps = okDeps();
    const res = await guardWriteRequest(req({ Cookie: 'sb-abc-auth-token=xyz' }), deps as never, {
      rateLimit: 2,
      windowMs: 3_600_000,
    });
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error('unreachable');
    expect(res.response.status).toBe(403);
    const body = await res.response.json();
    expect(body.error).toBe('csrf-origin-required');
    expect(body.hint).toContain('Origin');
    expect(deps.rateLimit).not.toHaveBeenCalled();
  });

  it('يرفض Origin: null مع كوكي بـ403 origin-forbidden', async () => {
    const deps = okDeps();
    const res = await guardWriteRequest(
      req({ origin: 'null', Cookie: 'sb-abc-auth-token=xyz' }),
      deps as never,
      { rateLimit: 2, windowMs: 3_600_000 }
    );
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error('unreachable');
    expect(res.response.status).toBe(403);
    const body = await res.response.json();
    expect(body.error).toBe('csrf-origin-forbidden');
    expect(deps.rateLimit).not.toHaveBeenCalled();
  });

  it('يرفض أصلًا أجنبيًّا ولا يستهلك الحدّ', async () => {
    const deps = okDeps();
    const res = await guardWriteRequest(
      req({ origin: 'https://evil.example', Authorization: 'Bearer t' }),
      deps as never,
      { rateLimit: 2, windowMs: 3_600_000 }
    );
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error('unreachable');
    expect(res.response.status).toBe(403);
    expect((await res.response.json()).error).toBe('csrf-origin-mismatch');
    expect(deps.rateLimit).not.toHaveBeenCalled();
  });

  it('يمرّر مستخدمًا موثّقًا ويضيف Retry-After عند تجاوز الحدّ', async () => {
    const deps = okDeps();
    deps.rateLimit.mockResolvedValueOnce({ ok: false, retryAfterSec: 900 });
    const res = await guardWriteRequest(req({ Authorization: 'Bearer t' }), deps as never, {
      rateLimit: 2,
      windowMs: 3_600_000,
    });
    expect(res.ok).toBe(false);
    if (res.ok) throw new Error('unreachable');
    expect(res.response.status).toBe(429);
    expect(res.response.headers.get('Retry-After')).toBe('900');
    expect(deps.rateLimit).toHaveBeenCalledWith('supabase-write:user-1', 2, 3_600_000);
  });
});
