import { buildHeaders } from '@/app/api/supabase/route';
import {
  probeTableState,
  selectRows,
  type TableState,
} from '@/lib/postgrestProbe';
import { resolveServiceEnv, type SupabaseServiceEnv } from '@/lib/supabaseServiceEnv';
import {
  summarizeSpend,
  type SpendEntry,
  type SpendSummary,
} from '@/lib/taskBudget';

/**
 * سجل إنفاق الوكلاء (Supabase، service_role فقط) — الدفتر الذي يثبت
 * ماذا حُجز وماذا سُوّي فعلًا لكل مهمة.
 *
 * الصدق:
 * - جدول `agent_spend_ledger` (ترحيل 20261216000000): قبل تطبيقه تعود
 *   القراءة `null` مع حالة الجدول صراحة — لا صفر كاذب.
 * - كل الكتابات best-effort: فشل الدفتر لا يُسقط عمل المستخدم (الطابور
 *   هو مصدر حقيقة العمل؛ الدفتر مصدر حقيقة الإنفاق، ويُعلَن غيابه).
 * - الوحدات وحدات تخطيط داخلية (انظر taskBudget) لا عملة مزوّد.
 */

export const SPEND_LEDGER_TABLE = 'agent_spend_ledger';

/** سقف صفوف القراءة الواحدة عند التلخيص — يُعلَن التجاوز ولا يُخفى. */
export const MAX_SPEND_SAMPLE = 1_000;

const LEDGER_HTTP_TIMEOUT_MS = 1_500;

export type SpendKind = SpendEntry['kind'];

export interface SpendRecordInput {
  userId: string;
  jobId?: string | null;
  kind: SpendKind;
  units: number;
  estimatedUnits?: number;
  capUnits?: number;
  mode?: string;
  basis: string;
  /** يوم القيد بصيغة YYYY-MM-DD — الافتراضي: اليوم UTC. */
  day?: string;
}

export function spendDayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** حالة جدول الدفتر (retry-free probe كسائر الجداول). */
export async function probeSpendLedgerTable(
  env: SupabaseServiceEnv | null = resolveServiceEnv(),
): Promise<TableState> {
  return probeTableState(env, SPEND_LEDGER_TABLE);
}

/**
 * قيد صف في الدفتر. يعيد true عند القبول الصريح من PostgREST، وfalse
 * عند أي تعذّر (غياب جدول/شبكة/إعداد) — بلا رمي أبدًا.
 */
export async function recordSpendEntry(
  env: SupabaseServiceEnv | null,
  input: SpendRecordInput,
): Promise<boolean> {
  if (!env || !input.userId) return false;
  try {
    const res = await fetch(`${env.url}/rest/v1/${SPEND_LEDGER_TABLE}`, {
      method: 'POST',
      cache: 'no-store',
      redirect: 'error',
      headers: {
        ...buildHeaders(env.serviceKey),
        Prefer: 'return=minimal',
      },
      signal: AbortSignal.timeout(LEDGER_HTTP_TIMEOUT_MS),
      body: JSON.stringify({
        user_id: input.userId,
        job_id: input.jobId ?? null,
        kind: input.kind,
        units: Math.max(0, Math.floor(input.units)),
        estimated_units: input.estimatedUnits ?? null,
        cap_units: input.capUnits ?? null,
        mode: input.mode ?? null,
        day: input.day ?? spendDayUtc(),
        basis: input.basis.slice(0, 120),
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export interface UserSpendTotals extends SpendSummary {
  /** true حين بلغت القراءة سقف العيّنة (الأرقام إذن حدّ أدنى معلن). */
  truncated: boolean;
}

/**
 * مجاميع إنفاق مستخدم في يوم واحد من الدفتر. `null` = تعذّر القياس
 * (لا بيئة، أو جدول غائب بعد) — لا صفر كاذب أبدًا.
 */
export async function readUserSpendTotals(
  env: SupabaseServiceEnv | null,
  userId: string,
  day: string = spendDayUtc(),
): Promise<UserSpendTotals | null> {
  if (!env || !userId) return null;
  // selectRows يعيد [] عند أي فشل — التمييز بين «فارغ» و«غائب» يأتي من
  // حالة الجدول الصريحة، كما يفعل queueStats بعدّاداته القابلة للـnull.
  if ((await probeSpendLedgerTable(env)) !== 'active') return null;
  try {
    const rows = await selectRows<{ kind: string; units: number }>(
      env,
      SPEND_LEDGER_TABLE,
      {
        columns: 'kind,units',
        filters: {
          user_id: `eq.${userId}`,
          day: `eq.${day}`,
        },
        limit: MAX_SPEND_SAMPLE,
      },
    );
    const summary = summarizeSpend(
      rows.map((r) => ({
        kind: (['reserved', 'settled', 'failed'] as const).find((k) => k === r.kind) ?? 'failed',
        units: typeof r.units === 'number' ? r.units : 0,
      })),
    );
    return { ...summary, truncated: rows.length >= MAX_SPEND_SAMPLE };
  } catch {
    return null;
  }
}
