import { blockProjectTraffic } from '@/lib/tenantPolicy';
import { NextRequest, NextResponse } from 'next/server';
import { checkLoginOrigin } from '@/lib/csrfGuard';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import { createSupabaseRouteClient } from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';
import { safeAuthCode } from '@/lib/authErrorCodes';
import { getAuthRedirectOrigin } from '@/lib/authRedirectOrigin';
import { AUTH_MAX_BODY_BYTES, payloadTooLargeResponse, readJsonBodyWithLimit, requestBodyTimeoutResponse } from '@/lib/bodyGuard';

export async function POST(req: NextRequest) {
  // Sign-up also creates a session; a foreign origin is the same login-CSRF
  // shape as sign-in (see src/lib/csrfGuard.ts → checkLoginOrigin).
  const csrf = checkLoginOrigin(req);
  if (!csrf.ok) {
    return NextResponse.json(
      { ok: false, error: `csrf-${csrf.reason}` },
      { status: 403, headers: { 'Cache-Control': 'private, no-store' } }
    );
  }
  if (blockProjectTraffic()) return NextResponse.json({ ok: false, error: 'project-not-approved' },
    { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
  const { configured } = getPublicSupabaseConfig();
  if (!configured) {
    return NextResponse.json(
      { ok: false, error: 'auth-not-configured' },
      { status: 503 }
    );
  }

  const limit = await enforceRateLimit(`auth-signup:${clientKey(req)}`, 10, 60_000);
  if (!limit.ok) {
    return NextResponse.json(
      { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  const bodyRead = await readJsonBodyWithLimit(req, AUTH_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    if (bodyRead.reason === 'payload-too-large') return payloadTooLargeResponse(bodyRead.maxBytes);
    if (bodyRead.reason === 'timeout') return requestBodyTimeoutResponse();
    return NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 });
  }
  const parsed = bodyRead.body;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 });
  }
  const body = parsed as { email?: unknown; password?: unknown };

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || password.length < 6) {
    return NextResponse.json(
      { ok: false, error: 'weak-password' },
      { status: 400 }
    );
  }

  try {
    const { supabase, applyCookies } = createSupabaseRouteClient(req);
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        // Same canonical-origin rule as the OAuth initiation route: a raw
        // request origin can carry a malformed proxy Host into the
        // confirmation email's redirect target.
        emailRedirectTo: `${getAuthRedirectOrigin(req)}/api/auth/callback`,
      },
    });
    if (error) {
      // Fail securely: رمز ثابت واحد لكل حالات فشل التسجيل.
      // «User already registered» كانت تُسرَّب حرفيًا، وهي تعداد حسابات مباشر:
      // يُجرّب المهاجم بريدًا ويقرأ من الرد هل هو مسجّل أصلًا.
      const code = safeAuthCode(error as { status?: number; message?: string }, 'signup');
      return NextResponse.json(
        { ok: false, error: code },
        { status: code === 'auth-unavailable' ? 503 : 400 }
      );
    }

    if (data.session && data.user) {
      const res = NextResponse.json(
        {
          ok: true,
          user: { id: data.user.id, email: data.user.email },
          confirmationRequired: false,
        },
        { status: 200, headers: { 'Cache-Control': 'private, no-store' } }
      );
      return applyCookies(res);
    }

    return NextResponse.json(
      {
        ok: true,
        user: null,
        confirmationRequired: true,
      },
      { status: 200, headers: { 'Cache-Control': 'private, no-store' } }
    );
  } catch {
    return NextResponse.json({ ok: false, error: 'auth-unavailable' }, { status: 503 });
  }
}
