import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import { SpeedInsights } from '@vercel/speed-insights/next';
import './globals.css';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://celasay.vercel.app';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'celasay.pro · Arena Agent Mode | Autonomous AI Workspace',
  description:
    'Complete autonomous AI coding & productivity agent platform synced with celiaelazamey-arch/celasay.',
  applicationName: 'celasay.pro',
  openGraph: {
    title: 'celasay.pro · Arena Agent Mode',
    description: 'Autonomous 2027 AI coding & model-battle workspace.',
    type: 'website',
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
      <body className="antialiased overflow-hidden">
        {children}
        <SpeedInsights />
      </body>
    </html>
  );
}
