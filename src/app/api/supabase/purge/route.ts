import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/requireAuth';
import { signPurgeToken, verifyPurgeToken, PURGE_TOKEN_TTL_MS } from '@/lib/purgeToken';
import { guardWriteRequest } from '@/lib/supabaseWriteGuard';
import { enforceRateLimit } from '@/lib/rateLimit';
import { DEFAULT_SUPABASE_URL, getSupabaseProjectRef } from '@/lib/supabaseConfig';

/**
 * `POST /api/supabase/purge` — حذف بيانات المستخدم الموثّق فقط، بخطوتين.
 *
 * مسار مستقل لا فرعٌ داخل `/api/supabase`: الحذف يختلف عن المزامنة في الحصّة
 * (2 في الساعة لا 60 في الدقيقة) وفي السلوك (خطوتان لا طلب واحد). جمعُهما خلف
 * حدٍّ واحد يجعل عملية تافهة وعملية لا رجعة فيها تتقاسمان نفس السقف.
 *
 * ثلاث ضمانات لا تُفكَّك:
 * 1. **الهوية أولًا، ثم الأصل، ثم الحدّ** (بالترتيب في `guardWriteRequest`).
 * 2. **`p_user_id` لا يأتي من المدخل أبدًا**: يُشتق من التوكن الموثّق وحده.
 * 3. **لا حذف بلا رمز تأكيد صادر من الخادم**، مقيَّد بالمستخدم وبمهلة دقيقة.
 */
export const PURGE_RATE_LIMIT = 2;
export const PURGE_RATE_WINDOW_MS = 60 * 60_000;
const PURGE_PHRASE = /^(احذف|delete)$/i;
const UPSTREAM_TIMEOUT_MS = 4500;

const NO_STORE = { 'Cache-Control': 'private, no-store' } as const;

function getConfig() {
  const url = (process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, serviceKey, configured: Boolean(serviceKey), projectRef: getSupabaseProjectRef(url) };
}

function buildHeaders(serviceKey: string): Record<string, string> {
  const headers: Record<string, string> = { apikey: serviceKey, 'Content-Type': 'application/json' };
  if (!serviceKey.startsWith('sb_')) headers.Authorization = `Bearer ${serviceKey}`;
  return headers;
}

export async function POST(req: NextRequest) {
  const guard = await guardWriteRequest(
    req,
    {
      verifyUser: async (r) => {
        const auth = await requireUser(r);
        return auth.ok
          ? { ok: true as const, userId: auth.user.id, applyCookies: auth.applyCookies }
          : { ok: false as const, response: auth.response };
      },
      rateLimit: (key, limit, windowMs) => enforceRateLimit(key, limit, windowMs),
    },
    {
      rateLimit: PURGE_RATE_LIMIT,
      windowMs: PURGE_RATE_WINDOW_MS,
      // الحارس يُسمّي مفتاحه `supabase-write:` لأن حدّه الأعلى لكل كتابة؛ الحذف
      // يحتاج سلّة مستقلة، وإلا شارك المزامنةَ حصّتها (60/دقيقة) أو حرمها منها.
      rateKeyPrefix: 'supabase-purge',
      rateLimitedHint: `الحذف محدود بـ${PURGE_RATE_LIMIT} محاولات في الساعة لكل مستخدم.`,
    }
  );
  if (!guard.ok) return guard.response;
  const { userId, applyCookies } = guard;
  const apply = <T extends Response>(res: T): T => applyCookies(res);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid-json' }, { status: 400, headers: NO_STORE });
  }

  const cfg = getConfig();
  if (!cfg.configured) {
    return NextResponse.json(
      { ok: false, error: 'supabase-not-configured', projectRef: cfg.projectRef },
      { status: 503, headers: NO_STORE }
    );
  }

  const phrase = typeof body?.confirm === 'string' ? body.confirm.trim() : '';
  if (!PURGE_PHRASE.test(phrase)) {
    return apply(
      NextResponse.json(
        {
          ok: false,
          error: 'purge-confirmation-required',
          hint: 'اكتب كلمة التأكيد حرفيًا: «احذف» أو «delete».',
        },
        { status: 400, headers: NO_STORE }
      )
    );
  }

  // الخطوة الأولى: رمز تأكيد. لا يُلمس أي صفّ في قاعدة البيانات هنا.
  if (body?.step !== 'commit') {
    try {
      const confirmToken = await signPurgeToken(userId, PURGE_TOKEN_TTL_MS);
      return apply(
        NextResponse.json(
          {
            ok: true,
            step: 'confirm',
            confirmToken,
            expiresInSec: Math.floor(PURGE_TOKEN_TTL_MS / 1000),
            warning: 'الحذف نهائي: الجلسات والرسائل والملفات ورموز الموصّلات. لا رجعة.',
          },
          { headers: NO_STORE }
        )
      );
    } catch {
      return NextResponse.json(
        { ok: false, error: 'purge-not-configured', hint: 'اضبط PURGE_TOKEN_SECRET أو TOKEN_ENCRYPTION_KEY.' },
        { status: 503, headers: NO_STORE }
      );
    }
  }

  // الخطوة الثانية: الرمز يُتحقَّق قبل أي استدعاء خارجي.
  const token = typeof body?.confirmToken === 'string' ? body.confirmToken : '';
  const verified = await verifyPurgeToken(token, userId);
  if (!verified.ok) {
    return apply(
      NextResponse.json({ ok: false, error: verified.reason }, { status: 403, headers: NO_STORE })
    );
  }

  try {
    const res = await fetch(`${cfg.url}/rest/v1/rpc/purge_user_data`, {
      method: 'POST',
      redirect: 'error',
      headers: buildHeaders(cfg.serviceKey),
      body: JSON.stringify({ p_user_id: userId }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!res.ok) {
      return NextResponse.json(
        {
          ok: false,
          error: 'purge-failed',
          hint: 'تأكد من تطبيق supabase/migrations/20261209000000_purge_user_data.sql.',
        },
        { status: 502, headers: NO_STORE }
      );
    }
    const counts = (await res.json()) as Record<string, number>;
    // سجل بلا محتوى: أعداد فقط، لتُثبت وقوع الحذف دون تخزين أي نصّ للمستخدم.
    console.info(
      `[purge] purgedSessions=${counts?.deletedSessions ?? 0} ` +
        `purgedConnectors=${counts?.deletedConnectors ?? 0} ` +
        `purgedIdempotencyRows=${counts?.deletedIdempotencyRows ?? 0}`
    );
    return apply(NextResponse.json({ ok: true, step: 'done', deleted: counts }, { headers: NO_STORE }));
  } catch {
    return NextResponse.json({ ok: false, error: 'supabase-unreachable' }, { status: 502, headers: NO_STORE });
  }
}
