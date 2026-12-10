import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { buildAppCsp, parseFrameAncestors, proxy } from '@/proxy';

/**
 * تأطير المعاينة: الصفحة لا تُؤطَّر من أصلٍ آخر افتراضياً.
 * التوسيع يحدث فقط بمتغيّر بيئة صريح، ويُرفض أي شيء ليس https origin.
 */
describe('preview frame-ancestors (opt-in only)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('default CSP keeps frame-ancestors to self only', () => {
    const csp = buildAppCsp('nonce-1', { isDev: false });
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).not.toContain('e2b.app');
  });

  it('explicit origins are appended after self', () => {
    const csp = buildAppCsp('nonce-1', {
      isDev: false,
      frameAncestors: ['https://*.e2b.app'],
    });
    expect(csp).toContain("frame-ancestors 'self' https://*.e2b.app");
  });

  it('parser rejects non-https and injectable values', () => {
    expect(parseFrameAncestors(undefined)).toEqual([]);
    expect(parseFrameAncestors('')).toEqual([]);
    expect(
      parseFrameAncestors(
        'http://evil.example, javascript:alert(1), https://*.e2b.app, , https://app.example:8443'
      )
    ).toEqual(['https://*.e2b.app', 'https://app.example:8443']);
  });

  it('parser de-duplicates while keeping order', () => {
    expect(parseFrameAncestors('https://a.example, https://a.example, https://b.example')).toEqual([
      'https://a.example',
      'https://b.example',
    ]);
  });

  it('proxy applies the env allowlist per request and drops X-Frame-Options', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PREVIEW_FRAME_ANCESTORS', 'https://3000-abc.e2b.app');

    const res = await proxy(new NextRequest('https://celasay.vercel.app/'));
    const csp = res.headers.get('content-security-policy') || '';
    expect(csp).toContain("frame-ancestors 'self' https://3000-abc.e2b.app");
    // X-Frame-Options لا يعبّر عن أصول؛ وجوده كان سيُبطل frame-ancestors.
    expect(res.headers.get('x-frame-options')).toBeNull();
  });

  it('proxy stays strict when env is absent', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PREVIEW_FRAME_ANCESTORS', '');

    const res = await proxy(new NextRequest('https://celasay.vercel.app/'));
    const csp = res.headers.get('content-security-policy') || '';
    expect(csp).toContain("frame-ancestors 'self'");
    expect(csp).not.toContain('e2b.app');
    expect(res.headers.get('x-frame-options')).toBe('SAMEORIGIN');
  });
});
