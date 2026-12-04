import { NextRequest, NextResponse } from 'next/server';
import { checkSupabaseAccessToken, type VerifiedAuthUser } from '@/lib/supabaseAuth';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';

/**
 * Sign-in is mandatory: every API route calls this first.
 *
 * The browser only hides the app behind a sign-in screen; this is the part
 * that actually protects server resources (LLM keys, the database gateway,
 * the Vercel token) from requests made outside the app.
 *
 * Fails closed: without a Supabase key to verify tokens with, nothing is served.
 */
export type RequireUserResult =
  | { ok: true; user: VerifiedAuthUser }
  | { ok: false; response: NextResponse };

export async function requireUser(req: NextRequest): Promise<RequireUserResult> {
  const { url, anonKey } = getPublicSupabaseConfig();
  // Any project API key works as `apikey` for /auth/v1/user; the caller's own
  // access token is what gets verified.
  const apiKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim() || anonKey;
  if (!apiKey) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: 'auth-not-configured',
          hint: 'Set NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY (or SUPABASE_SERVICE_ROLE_KEY) in the server environment.',
        },
        { status: 503 }
      ),
    };
  }

  const result = await checkSupabaseAccessToken(req.headers.get('authorization'), url, apiKey);
  if (result.status === 'ok') return { ok: true, user: result.user };
  if (result.status === 'unavailable') {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, error: 'auth-unavailable' }, { status: 503 }),
    };
  }
  return {
    ok: false,
    response: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 }),
  };
}
