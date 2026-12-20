import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { createSupabaseRouteClient, hasSupabaseAuthCookie } from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';
import { checkCookieSameOrigin } from '@/lib/csrfGuard';
import { mfaFlagState } from '@/lib/mfaFlag';
import { isRecoveryCode, isSessionRecent, isTotpCode, RECENT_AUTH_WINDOW_MS } from '@/lib/mfaPolicy';
import { AUTH_MAX_BODY_BYTES, payloadTooLargeResponse, readJsonBodyWithLimit, requestBodyTimeoutResponse } from '@/lib/bodyGuard';

const NO_STORE = { 'Cache-Control': 'private, no-store' };
type MfaAction = 'enroll' | 'verify' | 'recovery-verify' | 'recovery-generate' | 'recovery-regenerate' | 'disable' | 'cancel-enrollment';

async function context(req: NextRequest, action: string) {
  if (!hasSupabaseAuthCookie(req)) {
    return { response: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401, headers: NO_STORE }) } as const;
  }
  const auth = await requireUser(req, { enforceAal2: false });
  if (!auth.ok) return { response: auth.response } as const;
  const limit = await enforceRateLimit(
    `mfa:${action}:${auth.user.id}:${clientKey(req)}`,
    action.includes('verify') || action === 'disable' ? 8 : 12,
    action.includes('verify') || action === 'disable' ? 15 * 60_000 : 60_000
  );
  if (!limit.ok) {
    return {
      response: NextResponse.json(
        { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
        { status: 429, headers: { ...NO_STORE, 'Retry-After': String(limit.retryAfterSec) } }
      ),
    } as const;
  }
  const client = createSupabaseRouteClient(req);
  const { data, error } = await client.supabase.auth.getUser();
  if (error || !data.user?.id || data.user.id !== auth.user.id) {
    return { response: NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401, headers: NO_STORE }) } as const;
  }
  const { data: sessionData } = await client.supabase.auth.getSession();
  return {
    ...client,
    userId: data.user.id,
    accessToken: sessionData.session?.access_token ?? null,
  } as const;
}

function respond(ctx: Awaited<ReturnType<typeof context>>, body: Record<string, unknown>, status = 200) {
  if ('response' in ctx) return ctx.response;
  return ctx.applyCookies(NextResponse.json({ ok: status < 400, ...body }, { status, headers: NO_STORE }));
}

function recoveryErrorDetails(error: unknown): { code: string; status: number | null; message: string } {
  if (!error || typeof error !== 'object') return { code: '', status: null, message: String(error ?? '') };
  const candidate = error as { code?: unknown; status?: unknown; message?: unknown };
  return {
    code: typeof candidate.code === 'string' ? candidate.code.toLowerCase() : '',
    status: typeof candidate.status === 'number' ? candidate.status : null,
    message: typeof candidate.message === 'string' ? candidate.message.toLowerCase() : '',
  };
}

function isRecoveryFactorAbsent(error: unknown): boolean {
  return recoveryErrorDetails(error).code === 'mfa_factor_not_found';
}

function isRecoveryUnsupported(error: unknown): boolean {
  if (isRecoveryFactorAbsent(error)) return false;
  if (error instanceof TypeError) return true;
  const { code, status, message } = recoveryErrorDetails(error);
  return status === 400 || status === 404 || status === 501 ||
    /not[_ -]?enabled|unsupported|not[_ -]?supported/.test(code) ||
    ((status === 400 || status === null) && /not enabled|unsupported|not supported|not available/.test(message));
}

function parseAction(value: unknown): value is MfaAction {
  return value === 'enroll' || value === 'verify' || value === 'recovery-verify' ||
    value === 'recovery-generate' || value === 'recovery-regenerate' ||
    value === 'disable' || value === 'cancel-enrollment';
}

export async function GET(req: NextRequest) {
  const ctx = await context(req, 'status');
  if ('response' in ctx) return ctx.response;
  try {
    const [{ data: factors, error: factorError }, { data: assurance, error: assuranceError }] = await Promise.all([
      ctx.supabase.auth.mfa.listFactors(),
      ctx.supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    ]);
    if (factorError || assuranceError) {
      return respond(ctx, { error: 'auth-unavailable' }, 503);
    }
    let recoveryCodesCapability: 'supported' | 'unsupported' | 'unavailable' = 'supported';
    let recoveryCodesRemaining: number | null = null;
    try {
      const recovery = await ctx.supabase.auth.mfa.recoveryCodes.getStatus();
      if (recovery.error) {
        if (isRecoveryUnsupported(recovery.error)) recoveryCodesCapability = 'unsupported';
        else if (!isRecoveryFactorAbsent(recovery.error)) recoveryCodesCapability = 'unavailable';
      }
      recoveryCodesRemaining = recovery.data?.remaining ?? null;
    } catch (error) {
      recoveryCodesCapability = isRecoveryUnsupported(error) ? 'unsupported' : 'unavailable';
    }
    const totp = factors.totp.map((factor) => ({ id: factor.id, status: factor.status, friendlyName: factor.friendly_name ?? null }));
    return respond(ctx, {
      factors: totp,
      enabled: totp.some((factor) => factor.status === 'verified'),
      currentLevel: assurance.currentLevel,
      nextLevel: assurance.nextLevel,
      recoveryCodesAvailable: recoveryCodesCapability === 'supported',
      recoveryCodesCapability,
      recoveryCodesRemaining,
    });
  } catch {
    return respond(ctx, { error: 'auth-unavailable' }, 503);
  }
}

export async function POST(req: NextRequest) {
  // Same guard as every other mutating route in this app: enroll/verify/disable
  // change an account's second factor, and the session that authorises them is
  // a cookie the browser attaches on its own.
  const csrf = checkCookieSameOrigin(req);
  if (!csrf.ok) {
    return NextResponse.json(
      { ok: false, error: `csrf-${csrf.reason}` },
      { status: 403, headers: NO_STORE }
    );
  }

  const flag = await mfaFlagState();
  if (!flag.enabled) {
    return NextResponse.json(
      { ok: false, error: 'mfa-disabled', source: flag.source },
      { status: 503, headers: NO_STORE }
    );
  }

  const bodyRead = await readJsonBodyWithLimit(req, AUTH_MAX_BODY_BYTES);
  if (!bodyRead.ok) {
    if (bodyRead.reason === 'payload-too-large') {
      return payloadTooLargeResponse(bodyRead.maxBytes);
    }
    if (bodyRead.reason === 'timeout') {
      return requestBodyTimeoutResponse();
    }
    return NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400, headers: NO_STORE });
  }
  const parsed = bodyRead.body;
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400, headers: NO_STORE });
  }
  const body = parsed as { action?: unknown; factorId?: unknown; code?: unknown };
  if (!parseAction(body.action)) {
    return NextResponse.json({ ok: false, error: 'invalid-action' }, { status: 400, headers: NO_STORE });
  }
  const action = body.action;
  const ctx = await context(req, action);
  if ('response' in ctx) return ctx.response;

  try {
    if (action === 'enroll') {
      // Enrolling is the step that binds a NEW authenticator to the account.
      // An attacker holding a stolen session would otherwise register a factor
      // they own, and every later sign-in would demand a code only they have —
      // locking the owner out while keeping the attacker in. A cookie alone is
      // therefore not enough: the human must have authenticated recently.
      // Bound to THIS session, not to the user: a fresh sign-in on another
      // device must not renew a stolen cookie. The token read here is the one
      // getUser() just verified.
      if (!isSessionRecent(ctx.accessToken)) {
        return respond(ctx, { error: 'reauth-required', windowMinutes: RECENT_AUTH_WINDOW_MS / 60_000 }, 403);
      }
      const { data: factors, error } = await ctx.supabase.auth.mfa.listFactors();
      if (error) return respond(ctx, { error: 'auth-unavailable' }, 503);
      if (factors.totp.some((factor) => factor.status === 'verified')) {
        return respond(ctx, { error: 'mfa-already-enabled' }, 409);
      }
      const { data, error: enrollError } = await ctx.supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: 'celasay authenticator',
      });
      if (enrollError || data.type !== 'totp' || !data.totp.qr_code.startsWith('data:image/svg+xml')) {
        return respond(ctx, { error: 'mfa-enrollment-unavailable' }, 503);
      }
      return respond(ctx, {
        factorId: data.id,
        qrCode: data.totp.qr_code,
        secret: data.totp.secret,
        uri: data.totp.uri,
      });
    }

    if (action === 'verify') {
      if (typeof body.factorId !== 'string' || body.factorId.length < 8 || !isTotpCode(body.code)) {
        return respond(ctx, { error: 'invalid-mfa-code' }, 400);
      }
      const { error } = await ctx.supabase.auth.mfa.challengeAndVerify({ factorId: body.factorId, code: body.code });
      if (error) return respond(ctx, { error: 'invalid-mfa-code' }, 401);
      return respond(ctx, { verified: true, aal: 'aal2' });
    }

    if (action === 'recovery-verify') {
      if (!isRecoveryCode(body.code)) return respond(ctx, { error: 'invalid-recovery-code' }, 400);
      const { error } = await ctx.supabase.auth.mfa.recoveryCodes.verify({ code: body.code.trim() });
      if (error) return respond(ctx, { error: 'invalid-recovery-code' }, 401);
      return respond(ctx, { verified: true, aal: 'aal2' });
    }

    if (action === 'recovery-generate' || action === 'recovery-regenerate') {
      const { data: assurance, error: assuranceError } = await ctx.supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (assuranceError) return respond(ctx, { error: 'auth-unavailable' }, 503);
      if (assurance.currentLevel !== 'aal2') return respond(ctx, { error: 'mfa-required' }, 403);
      try {
        const result = action === 'recovery-generate'
          ? await ctx.supabase.auth.mfa.recoveryCodes.generate({ friendlyName: 'celasay recovery codes' })
          : await ctx.supabase.auth.mfa.recoveryCodes.regenerate();
        if (result.error) {
          return isRecoveryUnsupported(result.error)
            ? respond(ctx, { error: 'recovery-codes-unsupported' }, 501)
            : respond(ctx, { error: 'recovery-codes-unavailable' }, 409);
        }
        return respond(ctx, { codes: result.data.codes, total: result.data.total });
      } catch (error) {
        return isRecoveryUnsupported(error)
          ? respond(ctx, { error: 'recovery-codes-unsupported' }, 501)
          : respond(ctx, { error: 'recovery-codes-unavailable' }, 503);
      }
    }

    if (action === 'disable') {
      if (typeof body.factorId !== 'string' || body.factorId.length < 8 || !isTotpCode(body.code)) {
        return respond(ctx, { error: 'invalid-mfa-code' }, 400);
      }
      const verified = await ctx.supabase.auth.mfa.challengeAndVerify({ factorId: body.factorId, code: body.code });
      if (verified.error) return respond(ctx, { error: 'invalid-mfa-code' }, 401);

      // Remove recovery codes first. A transient failure must leave TOTP active;
      // a server that does not support the experimental API is reported honestly.
      let recoveryCodesRemoved = false;
      let recoveryCodesSupported = true;
      try {
        const { error: recoveryError } = await ctx.supabase.auth.mfa.recoveryCodes.unenroll();
        if (recoveryError) {
          if (isRecoveryUnsupported(recoveryError)) recoveryCodesSupported = false;
          else if (isRecoveryFactorAbsent(recoveryError)) recoveryCodesRemoved = true;
          else return respond(ctx, { error: 'recovery-codes-remove-failed', disabled: false, totpRemoved: false, recoveryCodesRemoved: false }, 502);
        } else {
          recoveryCodesRemoved = true;
        }
      } catch (error) {
        if (isRecoveryUnsupported(error)) recoveryCodesSupported = false;
        else if (isRecoveryFactorAbsent(error)) recoveryCodesRemoved = true;
        else return respond(ctx, { error: 'recovery-codes-remove-failed', disabled: false, totpRemoved: false, recoveryCodesRemoved: false }, 502);
      }

      let factorError: unknown = null;
      try {
        const result = await ctx.supabase.auth.mfa.unenroll({ factorId: body.factorId });
        factorError = result.error;
      } catch (error) {
        factorError = error;
      }
      if (factorError) {
        return respond(ctx, {
          disabled: false,
          totpRemoved: false,
          recoveryCodesRemoved,
          recoveryCodesSupported,
          partial: recoveryCodesRemoved,
        });
      }
      return respond(ctx, {
        disabled: true,
        totpRemoved: true,
        recoveryCodesRemoved,
        recoveryCodesSupported,
      });
    }

    if (typeof body.factorId !== 'string' || body.factorId.length < 8) {
      return respond(ctx, { error: 'invalid-factor' }, 400);
    }
    const { error } = await ctx.supabase.auth.mfa.unenroll({ factorId: body.factorId });
    if (error) return respond(ctx, { error: 'mfa-cancel-failed' }, 409);
    return respond(ctx, { canceled: true });
  } catch {
    return respond(ctx, { error: 'auth-unavailable' }, 503);
  }
}
