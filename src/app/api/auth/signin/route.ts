import { NextRequest, NextResponse } from 'next/server';
import { getPublicSupabaseConfig } from '@/lib/supabaseBrowserAuth';
import { createSupabaseRouteClient } from '@/lib/supabaseServerAuth';
import { clientKey, enforceRateLimit } from '@/lib/rateLimit';

export async function POST(req: NextRequest) {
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

  let body: { email?: unknown; password?: unknown };
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 });
    }
    body = parsed as { email?: unknown; password?: unknown };
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400 });
  }

  const email = typeof body.email === 'string' ? body.email.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (!email || !password) {
    return NextResponse.json(
      { ok: false, error: 'Email and password are required.' },
      { status: 400 }
    );
  }

  try {
    const { supabase, applyCookies } = createSupabaseRouteClient(req);
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error || !data.user || !data.session) {
      const status = (error as { status?: number } | null)?.status;
      if (typeof status === 'number' && status >= 500) {
        return NextResponse.json({ ok: false, error: 'auth-unavailable' }, { status: 503 });
      }
      return NextResponse.json(
        { ok: false, error: error?.message || 'Invalid email or password' },
        { status: 401 }
      );
    }

    const res = NextResponse.json(
      {
        ok: true,
        user: { id: data.user.id, email: data.user.email },
      },
      { status: 200, headers: { 'Cache-Control': 'private, no-store' } }
    );
    return applyCookies(res);
  } catch {
    return NextResponse.json({ ok: false, error: 'auth-unavailable' }, { status: 503 });
  }
}
