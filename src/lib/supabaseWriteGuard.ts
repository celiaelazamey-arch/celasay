import { NextRequest, NextResponse } from 'next/server';
import { hasSupabaseAuthCookie } from '@/lib/supabaseServerAuth';
import { checkSameOrigin } from '@/lib/csrfGuard';

/**
 * الحارس الأمامي لـ`POST /api/supabase` — قابل للاختبار بلا شبكة.
 *
 * يُفصل عن المسار كي تُختبر الحالات الأربع (كوكي/توكين × أصل/لا أصل) في وحدة
 * مستقلة، بدل أن تُدفن داخل دالة طويلة لا تُختبر إلا بنداء شبكي.
 */

export interface WriteGuardDeps {
  verifyUser: (req: NextRequest) => Promise<
    | { ok: true; userId: string; applyCookies?: <T extends Response>(res: T) => T }
    | { ok: false; response: NextResponse }
  >;
  rateLimit: (
    key: string,
    limit: number,
    windowMs: number
  ) => Promise<{ ok: boolean; retryAfterSec?: number }>;
}

export interface WriteGuardOk {
  ok: true;
  userId: string;
  applyCookies: <T extends Response>(res: T) => T;
}

export type WriteGuardResult = WriteGuardOk | { ok: false; response: NextResponse };

const CSRF_MESSAGES = {
  'origin-mismatch': {
    error: 'csrf-origin-mismatch',
    hint: 'أصل الطلب لا يطابق التطبيق. لا يُنفَّذ حذف من أصل آخر، ولو كان الحساب صحيحًا.',
  },
  'origin-null-with-cookie-session': {
    error: 'csrf-origin-forbidden',
    hint: 'طلب بجلسة كوكي أصلُه «null» — أي سياق معزول. لا يُنفَّذ من هناك؛ افتح التطبيق مباشرة.',
  },
  'missing-origin-with-cookie-session': {
    error: 'csrf-origin-required',
    hint: 'طلب بجلسة كوكي بلا ترويسة Origin. أرسل الطلب من الواجهة أو استخدم توكن Authorization.',
  },
} as const;

/**
 * ترتيب الفحوص مقصود ولا يُعاد ترتيبه:
 * هوية ← نفس-الأصل ← حدّ معدّل.
 *
 * - الهوية أولًا حتى لا يُستهلك مخزن الحدّ لهوية مجهولة (نفس قاعدة `/api/agent`).
 * - نفس-الأصل **قبل** الحدّ: طلب منتحل يجب ألا يستنزف حصة المستخدم الحقيقية،
 *   ولا أن يُعيد 429 يُوهم المهاجم أن طلبه «محسوب» أصلًا.
 */
export async function guardWriteRequest(
  req: NextRequest,
  deps: WriteGuardDeps,
  options: {
    rateLimit: number;
    windowMs: number;
    allowedOrigins?: string[];
    /** بادئة مفتاح الحدّ. الافتراضي `supabase-write`؛ الحذف يستخدم سلّة خاصة. */
    rateKeyPrefix?: string;
    /** شرح عربي يُرفَق بردّ 429 (الرسالة الافتراضية عامّة). */
    rateLimitedHint?: string;
  }
): Promise<WriteGuardResult> {
  const auth = await deps.verifyUser(req);
  if (!auth.ok) return { ok: false, response: auth.response };
  const userId = auth.userId;

  const csrf = checkSameOrigin(req, {
    cookieSession: hasSupabaseAuthCookie(req),
    allowedOrigins: options.allowedOrigins,
  });
  if (!csrf.ok) {
    const message = CSRF_MESSAGES[csrf.reason];
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: message.error, hint: message.hint },
        { status: 403, headers: { 'Cache-Control': 'private, no-store' } }
      ),
    };
  }

  const prefix = options.rateKeyPrefix ?? 'supabase-write';
  const limit = await deps.rateLimit(`${prefix}:${userId}`, options.rateLimit, options.windowMs);
  if (!limit.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: 'rate-limited',
          retryAfterSec: limit.retryAfterSec ?? 60,
          ...(options.rateLimitedHint ? { hint: options.rateLimitedHint } : {}),
        },
        {
          status: 429,
          headers: {
            'Cache-Control': 'private, no-store',
            'Retry-After': String(limit.retryAfterSec ?? 60),
          },
        }
      ),
    };
  }

  const applyCookies =
    auth.applyCookies ?? (<T extends Response>(res: T): T => res);
  return { ok: true, userId, applyCookies };
}
