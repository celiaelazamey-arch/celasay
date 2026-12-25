import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import { SpeedInsights } from '@vercel/speed-insights/next';
import './globals.css';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://celasay.vercel.app';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'celasay.pro · AI Workspace | Chat, Code & Preview',
  description:
    'A private AI workspace for chat, coding, sandboxed previews, and cloud session sync.',
  applicationName: 'celasay.pro',
  openGraph: {
    title: 'celasay.pro · AI Workspace',
    description: 'Private AI workspace for chat, coding, and model comparisons.',
    type: 'website',
  },
  verification: {
    google:
      process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION ||
      'google-site-verification: googled557a5e51bf19b56.html',
    other: {
      'google-site-verification': [
        'googled557a5e51bf19b56',
        'google-site-verification: googled557a5e51bf19b56.html',
      ],
    },
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0c0e13' },
    { media: '(prefers-color-scheme: light)', color: '#fafafa' },
  ],
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Dynamic rendering per request so Next.js attaches the proxy-generated CSP
  // nonce to framework/hydration scripts on every HTML response.
  await connection();
  return (
    <html lang="ar" dir="rtl" className="dark" suppressHydrationWarning>
      {/* Keep the app shell viewport-bound, while allowing public pages to scroll. */}
      <body className="antialiased min-h-dvh overflow-x-clip">
        {children}
        <SpeedInsights />
      </body>
    </html>
  );
}
