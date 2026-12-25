import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getAuthRedirectOrigin } from '@/lib/authRedirectOrigin';

afterEach(() => vi.unstubAllEnvs());

describe('getAuthRedirectOrigin', () => {
  it('uses the canonical HTTPS production URL rather than a malformed proxy host', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://celasay.vercel.app');
    const req = new NextRequest('http://lohttps//celasay.vercel.appcalhost:3000/api/auth/oauth');
    expect(getAuthRedirectOrigin(req)).toBe('https://celasay.vercel.app');
  });

  it('preserves valid Vercel, E2B, custom-preview, and local origins', () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://celasay.vercel.app');
    const previewOrigins = [
      'https://celasay-git-feature.vercel.app',
      'https://3000-example.e2b.app',
      'https://celasay.pro',
      'https://arena-preview.example',
    ];
    for (const origin of previewOrigins) {
      expect(getAuthRedirectOrigin(new NextRequest(`${origin}/api/auth/oauth`))).toBe(origin);
    }

    vi.stubEnv('VERCEL_ENV', 'development');
    const localOrigins = [
      ['http://localhost:3000', 'http://localhost:3000'],
      ['http://127.0.0.1:3000', 'http://localhost:3000'],
      ['http://0.0.0.0:3000', 'http://0.0.0.0:3000'],
    ];
    for (const [input, expected] of localOrigins) {
      expect(getAuthRedirectOrigin(new NextRequest(`${input}/api/auth/oauth`))).toBe(expected);
    }
  });

  it('rejects malformed request, host-header, and configured origins', () => {
    const malformedRequest =
      'http://lohttps//celasay.vercel.appcalhost:3000/api/auth/oauth';

    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://localhost:3000https://celasay.vercel.app');
    expect(getAuthRedirectOrigin(new NextRequest(malformedRequest))).toBe(
      'https://celasay.vercel.app'
    );

    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://celasay.vercel.app');
    expect(getAuthRedirectOrigin(new NextRequest(malformedRequest))).toBe(
      'https://celasay.vercel.app'
    );
    expect(
      getAuthRedirectOrigin(
        new NextRequest('https://arena-preview.example/api/auth/oauth', {
          headers: { host: 'lohttps' },
        })
      )
    ).toBe('https://celasay.vercel.app');

    vi.stubEnv('VERCEL_ENV', 'development');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', '');
    expect(getAuthRedirectOrigin(new NextRequest(malformedRequest))).toBe(
      'http://localhost:3000'
    );

    const malformedAuthority = 'lohttps//celasay.vercel.appcalhost:3000';
    expect(
      getAuthRedirectOrigin(
        new NextRequest('http://0.0.0.0:3000/api/auth/oauth', {
          headers: { host: malformedAuthority },
        })
      )
    ).toBe('http://localhost:3000');
    expect(
      getAuthRedirectOrigin(
        new NextRequest('http://0.0.0.0:3000/api/auth/oauth', {
          headers: { 'x-forwarded-host': malformedAuthority },
        })
      )
    ).toBe('http://localhost:3000');

    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://lohttps');
    expect(getAuthRedirectOrigin(new NextRequest(malformedRequest))).toBe(
      'https://celasay.vercel.app'
    );
  });
});
