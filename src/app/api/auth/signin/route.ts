import { blockProjectTraffic } from '@/lib/tenantPolicy';
import { NextRequest, NextResponse } from 'next/server';
import { checkLoginOrigin } from '@/lib/csrfGuard';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import { createSupabaseRouteClient } from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';
import { safeAuthCode } from '@/lib/authErrorCodes';
import { requiresAal2, shouldEnforceAal2 } from '@/lib/mfaPolicy';
import { AUTH_MAX_BODY_BYTES, payloadTooLargeResponse, readJsonBodyWithLimit, requestBodyTimeoutResponse } from '@/lib/bodyGuard';

export async function POST(req: NextRequest) {
  // Sign-in creates a session, so a foreign origin here is login CSRF: the
  // attacker's page would sign the victim into the attacker's account and the
  // victim's later work would land there. Guarded before any work is spent.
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

  const limit = await enforceRateLimit(`auth-signin:${clientKey(req)}`, 20, 60_000);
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
  if (!email || !password) {
    return NextResponse.json(
      { ok: false, error: 'email-and-password-required' },
      { status: 400 }
    );
  }

  try {
    const { supabase, applyCookies } = createSupabaseRouteClient(req);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user || !data.session) {
      // Fail securely: يُترجم الخطأ إلى رمز ثابت، ولا يخرج نص المزوّد أبدًا.
      // «Invalid login credentials» تكشف للمهاجم أن البريد مسجّل (تعداد حسابات).
      const code = safeAuthCode(error as { status?: number; message?: string } | null, 'signin');
      return NextResponse.json({ ok: false, error: code }, { status: code === 'auth-unavailable' ? 503 : 401 });
    }

    const [{ data: assurance, error: assuranceError }, { data: factors, error: factorsError }] = await Promise.all([
      supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
      supabase.auth.mfa.listFactors(),
    ]);
    if (assuranceError || factorsError) {
      return NextResponse.json({ ok: false, error: 'auth-unavailable' }, { status: 503, headers: { 'Cache-Control': 'private, no-store' } });
    }
    const mfaFactorId = factors.totp.find((factor) => factor.status === 'verified')?.id ?? null;
    const mfaRequired = Boolean(
      shouldEnforceAal2(data.user.id, req.nextUrl.pathname) &&
      mfaFactorId &&
      requiresAal2(assurance.currentLevel, true)
    );

    const responseBody: Record<string, unknown> = {
      ok: true,
      user: { id: data.user.id, email: data.user.email },
    };
    if (mfaRequired && mfaFactorId) {
      responseBody.mfaRequired = true;
      responseBody.mfaFactorId = mfaFactorId;
    }
    const res = NextResponse.json(
      responseBody,
      { status: 200, headers: { 'Cache-Control': 'private, no-store' } }
    );
    return applyCookies(res);
  } catch {
    return NextResponse.json({ ok: false, error: 'auth-unavailable' }, { status: 503 });
  }
}
