/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  allowedDevOrigins: ['*.e2b.app', 'localhost', '127.0.0.1'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // NOTE: the previous `Access-Control-Allow-Origin: *` on all routes
          // was removed — the API routes are same-origin for this app and the
          // wildcard let any website call them (incl. /api/vercel deploy).
          // If a deliberate cross-origin consumer is ever needed, add an
          // explicit origin allowlist here instead of a wildcard.
          {
            key: 'X-Content-Type-Options',
            value: 'nosniff',
          },
          {
            key: 'Referrer-Policy',
            value: 'strict-origin-when-cross-origin',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(), payment=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;