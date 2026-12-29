import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/pcp/grants/route';
import { requireUser } from '@/lib/requireAuth';
import { getPcpGrantStore, isPcpEnabled, mintGrant, revokeUserGrant } from '@/lib/pcp/grants';
import { enforceRateLimit } from '@/lib/rateLimit';
import { hasSupabaseAuthCookie } from '@/lib/supabaseServerAuth';

vi.mock('@/lib/requireAuth', () => ({ requireUser: vi.fn() }));
vi.mock('@/lib/pcp/grants', () => ({
  getPcpGrantStore: vi.fn(),
  isPcpEnabled: vi.fn(),
  listUserGrants: vi.fn(),
  mintGrant: vi.fn(),
  revokeUserGrant: vi.fn(),
}));
vi.mock('@/lib/rateLimit', () => ({ enforceRateLimit: vi.fn() }));
vi.mock('@/lib/structuredLog', () => ({ logStructuredEvent: vi.fn() }));
vi.mock('@/lib/supabaseServerAuth', () => ({ hasSupabaseAuthCookie: vi.fn() }));

const COOKIE = 'sb-celasay-auth-token=base64-test';

function request(body: Record<string, unknown>, origin = 'https://evil.example') {
  return new NextRequest('https://celasay.example/api/pcp/grants', {
    method: 'POST',
    headers: {
      cookie: COOKIE,
      origin,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
}

describe('/api/pcp/grants cookie-authenticated mutations', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(requireUser).mockResolvedValue({
      ok: true,
      user: { id: 'user-test' },
      applyCookies: <T extends Response>(response: T) => response,
    } as never);
    vi.mocked(hasSupabaseAuthCookie).mockReturnValue(true);
    vi.mocked(isPcpEnabled).mockReturnValue(true);
    vi.mocked(getPcpGrantStore).mockReturnValue({} as never);
    vi.mocked(enforceRateLimit).mockResolvedValue({ ok: true } as never);
    vi.mocked(mintGrant).mockResolvedValue({
      ok: true,
      grant: {
        id: 'grant-test',
        label: 'test',
        modules: ['core.read'],
        expiresAt: '2026-12-28T00:00:00.000Z',
      },
      urlPath: '/api/pcp/0.5/token-test',
    } as never);
    vi.mocked(revokeUserGrant).mockResolvedValue(true);
  });

  it('rejects a cross-origin request that would mint a PCP grant', async () => {
    const response = await POST(request({ label: 'attacker', modules: ['core.read'] }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ ok: false, error: 'csrf-origin-mismatch' });
    expect(mintGrant).not.toHaveBeenCalled();
  });

  it('rejects a cross-origin request that would revoke a PCP grant', async () => {
    const response = await POST(request({ action: 'revoke', grantId: 'grant-test' }));

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ ok: false, error: 'csrf-origin-mismatch' });
    expect(revokeUserGrant).not.toHaveBeenCalled();
  });

  it('allows a same-origin cookie request to mint a PCP grant', async () => {
    const response = await POST(request(
      { label: 'owner', modules: ['core.read'] },
      'https://celasay.example'
    ));

    expect(response.status).toBe(201);
    expect(mintGrant).toHaveBeenCalledOnce();
  });
});
