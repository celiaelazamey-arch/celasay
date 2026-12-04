import type { Metadata, Viewport } from 'next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import './globals.css';

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://celasay.vercel.app';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: 'Celasay · Arena Agent Mode | Autonomous AI Workspace',
  description:
    'Complete autonomous AI coding & productivity agent platform synced with celiaelazamey-arch/celasay.',
  applicationName: 'Celasay Arena',
  openGraph: {
    title: 'Celasay · Arena Agent Mode',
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

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" className="dark" suppressHydrationWarning>
      <body className="antialiased overflow-hidden">
        {children}
        <SpeedInsights />
      </body>
    </html>
  );
}
