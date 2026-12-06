import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET as callbackGet } from '../src/app/api/auth/callback/route';
import { GET as oauthGet } from '../src/app/api/auth/oauth/route';
import { GET as sessionGet } from '../src/app/api/auth/session/route';
import { POST as signoutPost } from '../src/app/api/auth/signout/route';

/**
 * Auth-surface rate-limit & Cache-Control parity:
 * Every route under /api/auth/* must enforce a per-IP sliding window limit and
 * emit `Cache-Control: private, no-store` so shared proxies never cache auth
 * responses or redirects.
 */
describe('Auth surface rate-limit & Cache-Control parity', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://test-project.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('GET /api/auth/callback emits private, no-store and enforces 30/min limit', async () => {
    let last: Response | null = null;
    for (let i = 0; i < 31; i += 1) {
      last = await callbackGet(
        new NextRequest('https://celasay.vercel.app/api/auth/callback', {
          headers: { 'x-forwarded-for': '10.88.0.1' },
        })
      );
      if (i === 0) {
        expect(last.status).toBe(307);
        expect(last.headers.get('cache-control')).toBe('private, no-store');
      }
      if (last.status === 429) break;
    }
    expect(last?.status).toBe(429);
    expect(last?.headers.get('retry-after')).toBeTruthy();
    expect(last?.headers.get('cache-control')).toBe('private, no-store');
  });

  it('GET /api/auth/oauth emits private, no-store and enforces 30/min limit', async () => {
    let last: Response | null = null;
    for (let i = 0; i < 31; i += 1) {
      last = await oauthGet(
        new NextRequest('https://celasay.vercel.app/api/auth/oauth?provider=invalid', {
          headers: { 'x-forwarded-for': '10.88.0.2' },
        })
      );
      if (i === 0) {
        expect(last.status).toBe(307);
        expect(last.headers.get('cache-control')).toBe('private, no-store');
      }
      if (last.status === 429) break;
    }
    expect(last?.status).toBe(429);
    expect(last?.headers.get('retry-after')).toBeTruthy();
    expect(last?.headers.get('cache-control')).toBe('private, no-store');
  });

  it('POST /api/auth/signout emits private, no-store and enforces 30/min limit', async () => {
    let last: Response | null = null;
    for (let i = 0; i < 31; i += 1) {
      last = await signoutPost(
        new NextRequest('https://celasay.vercel.app/api/auth/signout', {
          method: 'POST',
          headers: { 'x-forwarded-for': '10.88.0.3' },
        })
      );
      if (i === 0) {
        expect(last.status).toBe(200);
        const cc = last.headers.get('cache-control') || '';
        expect(cc).toContain('private');
        expect(cc).toContain('no-store');
      }
      if (last.status === 429) break;
    }
    expect(last?.status).toBe(429);
    expect(last?.headers.get('retry-after')).toBeTruthy();
    expect(last?.headers.get('cache-control')).toBe('private, no-store');
  });

  it('GET /api/auth/session enforces 120/min limit with Retry-After and private, no-store', async () => {
    let last: Response | null = null;
    for (let i = 0; i < 121; i += 1) {
      last = await sessionGet(
        new NextRequest('https://celasay.vercel.app/api/auth/session', {
          headers: { 'x-forwarded-for': '10.88.0.4' },
        })
      );
      if (last.status === 429) break;
    }
    expect(last?.status).toBe(429);
    expect(last?.headers.get('retry-after')).toBeTruthy();
    expect(last?.headers.get('cache-control')).toBe('private, no-store');
  });
});
