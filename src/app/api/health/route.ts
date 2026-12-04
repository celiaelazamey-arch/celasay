import { NextResponse } from 'next/server';
import { isDistributedRateLimitConfigured } from '@/lib/rateLimit';
import { isGoogleDriveConfigured } from '@/lib/googleDriveConnector';

export const dynamic = 'force-dynamic';

/**
 * Unauthenticated liveness + configuration-readiness probe.
 * Returns booleans / provider names ONLY — never env values or hostnames of
 * private infrastructure.
 */
export async function GET() {
  const providers: string[] = [];
  if ((process.env.OPENAI_API_KEY || '').trim()) providers.push('openai');
  if ((process.env.GEMINI_API_KEY || '').trim()) providers.push('gemini');
  if ((process.env.OPENROUTER_API_KEY || '').trim()) providers.push('openrouter');

  return NextResponse.json(
    {
      ok: true,
      status: 'healthy',
      timestamp: new Date().toISOString(),
      checks: {
        authConfigured: Boolean(
          (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
            '').trim()
        ),
        supabaseSyncConfigured: Boolean((process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()),
        distributedRateLimit: isDistributedRateLimitConfigured(),
        vercelApiConfigured: Boolean((process.env.VERCEL_TOKEN || '').trim()),
        googleDriveConnectorConfigured: isGoogleDriveConfigured(),
        liveLlmProviders: providers,
      },
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
