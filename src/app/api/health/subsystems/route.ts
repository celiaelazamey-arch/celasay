import { NextRequest, NextResponse } from 'next/server';

import { safeEquals } from '@/lib/connectorAuth';
import { enforceRateLimit } from '@/lib/rateLimit';
import { requireUser } from '@/lib/requireAuth';
import {
  getSubsystemDiagnostics,
  getSubsystemReport,
  type SubsystemDiagnostics,
} from '@/lib/subsystemStatus';

/**
 * لقطة أنظمة الوكيل الفرعية — المسار الذي يقرأه Sentinel.
 *
 * لماذا مسار مستقل عن `?deep=true`؟ لأن العميق محصور بمستخدم مسؤول
 * (ADMIN_USER_IDS) بينما Sentinel يعمل من GitHub Actions بلا هوية مستخدم.
 * هنا هويتان صريحتان:
 * 1) `Authorization: Bearer $CRON_SECRET` (أو `x-cron-secret`) — مقارنة ثابتة
 *    الزمن عبر safeEquals، للتصريف والمراقبة المجدولة.
 * 2) مستخدم مسؤول عبر requireUser — للفحص اليدوي من المتصفح/الطرفية.
 *
 * المحتوى: أعداد وحالات وتصنيفات فقط. لا نصوص أخطاء، ولا معرّفات مستخدمين،
 * ولا أي قيمة بيئة. وعدم التهيئة (`unconfigured`/`pending-migration`) ليس
 * فشلاً — يُعلن بصدق ولا يولّد تنبيهاً.
 */

export const dynamic = 'force-dynamic';

const REPORT_RATE_LIMIT = 30; // قراءات / دقيقة / مسؤول
const REPORT_RATE_WINDOW_MS = 60_000;

function isAdminUser(userId: string): boolean {
  const raw = (process.env.ADMIN_USER_IDS || '').trim();
  if (!raw) return false;
  return raw
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .includes(userId);
}

/** السر المُقدَّم: ترويسة Authorization (Bearer) أو x-cron-secret. */
function presentedSecret(req: NextRequest): string {
  return (
    (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim() ||
    (req.headers.get('x-cron-secret') || '').trim()
  );
}

export async function GET(req: NextRequest) {
  const cronSecret = (process.env.CRON_SECRET || process.env.SENTINEL_SECRET || '').trim();
  const presented = presentedSecret(req);

  let scope: 'sentinel' | 'admin';
  let applyCookies = <T extends Response>(res: T): T => res;

  if (cronSecret && presented && safeEquals(presented, cronSecret)) {
    scope = 'sentinel';
  } else {
    const auth = await requireUser(req);
    if (!auth.ok) return auth.response;
    applyCookies = auth.applyCookies ?? applyCookies;

    const limit = await enforceRateLimit(
      `health:subsystems:${auth.user.id}`,
      REPORT_RATE_LIMIT,
      REPORT_RATE_WINDOW_MS
    );
    if (!limit.ok) {
      return applyCookies(
        NextResponse.json(
          { ok: false, error: 'rate-limited', retryAfterSec: limit.retryAfterSec },
          { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
        )
      );
    }
    if (!isAdminUser(auth.user.id)) {
      return applyCookies(
        NextResponse.json(
          {
            ok: false,
            error: 'forbidden',
            detail: 'Admin privileges (ADMIN_USER_IDS) are required for the subsystems report.',
          },
          { status: 403 }
        )
      );
    }
    scope = 'admin';
  }

  const report = await getSubsystemReport();

  /**
   * التشخيص لمالك السر أو للمسؤول — أي **لحدّ الثقة نفسه** الذي يقرأ التقرير.
   *
   * لماذا ليس أوسع ولا أضيق:
   * - ليس أوسع: المسار كله محمي سلفاً (`CRON_SECRET` أو مستخدم مسؤول)، فالتشخيص
   *   لا يُتاح مجهولاً ولا في `/api/health` العام.
   * - ليس أضيق: Sentinel يعمل بالسر بلا هوية مستخدم، وهو **المستهلك المقصود**.
   *   وحصره بالمسؤول كان سيجعل الميزة غير قابلة للاستخدام في المراقبة أصلاً.
   *
   * وما يعود ليس نص استجابة: تصنيف مغلق + رمز HTTP + رمز PostgREST + بصمة
   * 6 أحرف من المشروع. لا جسم، ولا مفتاح، ولا رابط، ولا رمز مستخدم.
   */
  const wantsDiagnostics = req.nextUrl.searchParams.get('diagnostics') === '1';
  let diagnostics: SubsystemDiagnostics | undefined;
  if (wantsDiagnostics) {
    diagnostics = await getSubsystemDiagnostics();
  }

  return applyCookies(
    NextResponse.json(
      {
        ok: true,
        scope,
        timestamp: new Date().toISOString(),
        subsystems: report.states,
        ...(diagnostics ? { diagnostics } : {}),
        metrics: {
          cache: report.cache,
          queue: report.queue,
          connectors: report.connectors,
        },
        alerts: report.alerts,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    )
  );
}
