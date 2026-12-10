const isDev = process.env.NODE_ENV === 'development';

/**
 * Baseline security headers applied to all responses.
 * Page-level Content-Security-Policy with a per-request cryptographic nonce is
 * emitted dynamically by `src/proxy.ts`. API routes receive a strict `none` CSP.
 */
// X-Frame-Options يُصدَر من src/proxy.ts وقت الطلب، لا من هنا:
// قيمته تعتمد على allowlist التأطير (PREVIEW_FRAME_ANCESTORS)، وترويسات
// next.config تُخبَز في routes-manifest أثناء البناء فلا تصلح لقرار وقت التشغيل.
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  },
  { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
  // Allows OAuth redirects & same-origin /preview-tab handoff while isolating
  // cross-origin openers from accessing window handles.
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  { key: 'X-DNS-Prefetch-Control', value: 'off' },
  ...(isDev
    ? []
    : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]),
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ['*.e2b.app', 'localhost', '127.0.0.1'],
  async headers() {
    return [
      {
        // Same-origin app & API only — never emit Access-Control-Allow-Origin: *.
        source: '/:path*',
        headers: securityHeaders,
      },
      {
        source: '/api/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "default-src 'none'; frame-ancestors 'none'" },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Permitted-Cross-Domain-Policies', value: 'none' },
          { key: 'Cache-Control', value: 'private, no-store' },
        ],
      },
      {
        // ملف المستند المرفق: يُعرض/يُنزَّل كانعكاس لمحتواه، مع منع أي
        // تفسير للصفحة نفسها (content sniffing) داخل أصل التطبيق.
        source: '/docs/manus-interface-tour-2026-12-07.pdf',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ];
  },
};

export default nextConfig;
