#!/usr/bin/env node
/**
 * semanticProbeReport.mjs — تقرير عينات الكاش الدلالي من القاعدة الحيّة.
 *
 * يقرأ عرض `semantic_probe_daily` (المعرَّف في ترحيل `semantic_probe_samples`)
 * ويعرض قرار الإنذار الثلاثي: ≥100 استعلاماً مخدوماً **و** ≥5 حالات فخّ
 * **و** ≥3% نسبة إصابة — في نافذة **24 ساعة**.
 *
 * ملاحظة صريحة: العرض نافذته 24 ساعة ثابتة في SQL، لا يقبل `--days`.
 * الإدلاء بمدى أطول يعني اختراع رقم لم يُحسب؛ من يريد نافذة أطول يستعلم
 * `semantic_probe_samples` مباشرة (الاحتفاظ 30 يوماً).
 *
 * يقرأ فقط: SELECT على العرض. لا كتابة، لا حذف، لا نداء دوال.
 *
 * الاستخدام:
 *   node tools/semanticProbeReport.mjs            # ملخّص نصي
 *   node tools/semanticProbeReport.mjs --json     # للآلة
 *
 * env: NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
 * بلا متغيرات: يخرج بحالة «غير مهيأ» وكود 2 — لا يخمّن ولا يعرض صفراً كأنه حقيقة.
 *
 * أكواد الخروج: 0 = لا إنذار · 1 = إنذار · 2 = غير مهيأ أو فشل قراءة.
 */

function parseArgs(argv) {
  return { json: argv.includes("--json") };
}

const ARGS = parseArgs(process.argv.slice(2));

/**
 * نفس أرضية القرار في الترحيل. مصدر الحقيقة للحدود هو SQL؛ هذه نسخة
 * للتشخيص، وأي تعارض بينها وبين `alert_threshold_reached` القادم من القاعدة
 * يُبلَّغ عنه كخطأ لا كتفصيل.
 */
export const TRIGGER = { minServed: 100, minTraps: 5, minSpotRate: 0.03 };

/**
 * @param {Record<string, string | undefined>} env
 */
export function config(env = process.env) {
  // env قد يكون كائن اختبار جزئياً؛ نقرأ المفتاحين فقط ولا نفترض غيرهما.
  const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return { url, key, ready: Boolean(url && key) };
}

/** يحوّل صف العرض إلى قرار. مُصدَّر للاختبار: القرار يُقاس بلا شبكة. */
export function decide(row, trigger = TRIGGER) {
  const served = Number(row?.served_pairs ?? 0);
  const traps = Number(row?.trap_pairs ?? 0);
  const total = Number(row?.total_pairs ?? 0);
  const spotRate = served > 0 ? traps / served : 0;
  const enoughData = served >= trigger.minServed;
  const expected =
    enoughData && spotRate >= trigger.minSpotRate && traps >= trigger.minTraps;
  const dbSays = row?.alert_threshold_reached;

  return {
    totalPairs: total,
    served,
    traps,
    spotRate,
    enoughData,
    alert: expected,
    // إن أعطت القاعدة حكماً مختلفاً فالخلل في أحد الطرفين — نُظهره بدل تجاهله.
    dbAgrees: typeof dbSays === "boolean" ? dbSays === expected : null,
    reason: !enoughData
      ? "below-minimum-sample"
      : expected
        ? "triggered"
        : traps < trigger.minTraps
          ? "too-few-traps"
          : "below-spot-rate",
  };
}

export async function fetchDaily(env, fetchImpl = fetch) {
  const endpoint = `${env.url}/rest/v1/semantic_probe_daily?select=*`;
  const res = await fetchImpl(endpoint, {
    method: "GET",
    cache: "no-store",
    redirect: "error",
    headers: {
      apikey: env.key,
      authorization: `Bearer ${env.key}`,
      accept: "application/json",
    },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new Error(
      `view read failed: HTTP ${res.status} ${body.slice(0, 200)}`,
    );
  }
  const rows = await res.json();
  // العرض تجميعي: صف واحد. صفر صفوف = لا EXISTS، وهو ما يعنيه غياب البيانات.
  return Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
}

function printHuman(row, verdict) {
  const pct = (verdict.spotRate * 100).toFixed(2);
  console.log("semantic probe — آخر 24 ساعة");
  if (!row) {
    console.log(
      "  (لا صفوف: إما المفتاح مغلق، أو الترحيل غير مطبّق، أو لا عينات بعد)",
    );
    return;
  }
  console.log(`  أزواج مسجّلة:     ${verdict.totalPairs}`);
  console.log(`  استعلامات مخدومة: ${verdict.served}`);
  console.log(`  حالات فخّ:        ${verdict.traps}`);
  console.log(`  نسبة الإصابة:     ${pct}%`);
  console.log(
    `  القرار:           ${verdict.alert ? "إنذار — أوقف الكاش الدلالي الآن" : `لا إنذار (${verdict.reason})`}`,
  );
  if (verdict.dbAgrees === false) {
    console.log(
      "  ⚠ تعارض: العرض في القاعدة يحكم خلافاً لهذا الحساب — راجع `semantic_probe_daily`.",
    );
  }
  if (!verdict.enoughData) {
    console.log(
      `  ملاحظة: العتبة تتطلب ${TRIGGER.minServed} مخدوماً على الأقل؛ ما دونها = إنذار كاذب محتمل.`,
    );
  }
}

async function main() {
  const env = config();
  if (!env.ready) {
    const msg =
      "غير مهيأ: يتطلب NEXT_PUBLIC_SUPABASE_URL و SUPABASE_SERVICE_ROLE_KEY";
    console.log(
      ARGS.json ? JSON.stringify({ ready: false, reason: msg }) : msg,
    );
    return 2;
  }
  try {
    const row = await fetchDaily(env);
    const verdict = decide(row ?? {});
    if (ARGS.json) {
      console.log(JSON.stringify({ ready: true, row, verdict }, null, 2));
    } else {
      printHuman(row, verdict);
    }
    return verdict.alert ? 1 : 0;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.log(
      ARGS.json
        ? JSON.stringify({ ready: false, reason: msg })
        : `فشل القراءة: ${msg}`,
    );
    return 2;
  }
}

// لا يُنفَّذ عند الاستيراد في الاختبارات.
if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  process.exit(await main());
}
