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

  it('preserves the request origin in preview and local development', () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://celasay.vercel.app');
    const req = new NextRequest('https://arena-preview.example/api/auth/oauth');
    expect(getAuthRedirectOrigin(req)).toBe('https://arena-preview.example');
  });

  it('does not use an unsafe or malformed production site URL or request host', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'http://localhost:3000https://celasay.vercel.app');
    const req = new NextRequest('http://lohttps//celasay.vercel.appcalhost:3000/api/auth/oauth');
    expect(getAuthRedirectOrigin(req)).toBe('https://celasay.vercel.app');
  });
});
