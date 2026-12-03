import type { Metadata } from 'next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Celasay · Arena Agent Mode | Autonomous AI Workspace',
  description:
    'Complete autonomous AI coding & productivity agent platform synced with celiaelazamey-arch/celasay.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" className="dark" suppressHydrationWarning>
      <body className="antialiased overflow-hidden">
        {children}
        <SpeedInsights />
      </body>
    </html>
  );
}
