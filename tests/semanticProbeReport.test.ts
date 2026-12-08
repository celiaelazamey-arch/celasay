import { describe, expect, it } from "vitest";
import {
  decide,
  config,
  fetchDaily,
  TRIGGER,
} from "../tools/semanticProbeReport.mjs";

/**
 * قرار الإنذار على عينات القياس — بلا شبكة ولا قاعدة.
 *
 * الشروط الثلاثة معاً (≥100 مخدوم · ≥5 فخّ · ≥3%) شرط واحد لا ثلاثة.
 * إسقاط أي منها يجعل النظام يصيح على 4 صدف في 100 طلب، أو يبقى صامتاً على
 * 50 فخّاً بين 90 استعلاماً. كل حدّ مثبّت على حافته بالضبط أدناه.
 */

/** صف بالشكل الفعلي لعرض `semantic_probe_daily` (11 عموداً، صف واحد تجميعي). */
const row = (
  served_pairs: number,
  trap_pairs: number,
  extra: Record<string, unknown> = {},
) => ({
  total_pairs: served_pairs,
  served_pairs,
  trap_pairs,
  trap_rate: served_pairs ? trap_pairs / served_pairs : 0,
  alert_threshold_reached: false,
  ...extra,
});

describe("decide — حدود الإنذار الثلاثي", () => {
  it("يفعّل عند الحد الأدنى بالضبط: 100 مخدوم · 5 فخّ", () => {
    const v = decide(row(100, 5));
    expect(v).toMatchObject({
      served: 100,
      traps: 5,
      enoughData: true,
      alert: true,
      reason: "triggered",
    });
  });

  it("4 فخّ من 100 = لا إنذار", () => {
    expect(decide(row(100, 4))).toMatchObject({
      alert: false,
      reason: "too-few-traps",
    });
  });

  it("5 فخّ من 101 = إنذار (4.95% فوق 3%)", () => {
    expect(decide(row(101, 5))).toMatchObject({ alert: true });
  });

  it("5 فخّ من 200 = لا إنذار (2.5% تحت 3%)", () => {
    expect(decide(row(200, 5))).toMatchObject({
      alert: false,
      reason: "below-spot-rate",
    });
  });

  it("99 مخدوم و5 فخّ = لا إنذار لأن العينة صغيرة", () => {
    expect(decide(row(99, 5))).toMatchObject({
      enoughData: false,
      alert: false,
      reason: "below-minimum-sample",
    });
  });

  it("50 فخّاً من 90 = لا إنذار: هذه الحالة تحديداً تجعل الحد الأدنى شرطاً لا زينة", () => {
    expect(decide(row(90, 50))).toMatchObject({
      alert: false,
      reason: "below-minimum-sample",
    });
  });

  it("لا يقسم على صفر: يوم بلا عينات", () => {
    expect(decide(row(0, 0))).toMatchObject({
      served: 0,
      traps: 0,
      spotRate: 0,
      alert: false,
    });
  });

  it("يتعامل مع القيم النصية القادمة من REST (عدادات bigint تُسلسل كنص)", () => {
    const v = decide({
      served_pairs: "150",
      trap_pairs: "6",
      total_pairs: "150",
      alert_threshold_reached: true,
    });
    expect(v).toMatchObject({ served: 150, traps: 6, alert: true });
  });

  it("يُبلّغ عن تعارض القاعدة بدل تجاهله", () => {
    // القاعدة تقول إنذار والحساب يقول لا: أحد الطرفين مخطئ ويجب أن يُرى.
    expect(
      decide(row(200, 2, { alert_threshold_reached: true })).dbAgrees,
    ).toBe(false);
    expect(
      decide(row(200, 2, { alert_threshold_reached: false })).dbAgrees,
    ).toBe(true);
    expect(decide({ served_pairs: 10, trap_pairs: 0 }).dbAgrees).toBeNull();
  });

  it("الحدود المعلنة تطابق نص الترحيل", () => {
    expect(TRIGGER).toEqual({ minServed: 100, minTraps: 5, minSpotRate: 0.03 });
  });
});

describe("fetchDaily — القراءة الفعلية للعرض", () => {
  it("يقرأ SELECT فقط على العرض، بلا كتابة", async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const fake = async (url: string, init: RequestInit) => {
      seen.push({ url, init });
      return new Response(JSON.stringify([row(120, 6)]), { status: 200 });
    };
    const out = await fetchDaily(
      { url: "https://p.supabase.co", key: "k" },
      fake as never,
    );
    expect(seen[0]!.url).toBe(
      "https://p.supabase.co/rest/v1/semantic_probe_daily?select=*",
    );
    expect(seen[0]!.init.method).toBe("GET");
    expect(seen[0]!.init.redirect).toBe("error");
    expect(out).toMatchObject({ served_pairs: 120 });
  });

  it("يعيد null لا صفراً عندما يكون العرض فارغاً", async () => {
    const fake = async () => new Response(JSON.stringify([]), { status: 200 });
    expect(
      await fetchDaily(
        { url: "https://p.supabase.co", key: "k" },
        fake as never,
      ),
    ).toBeNull();
  });

  it("يفشل بصوت عالٍ على 404 (الترحيل غير مطبّق) بدل عرض صفر", async () => {
    const fake = async () =>
      new Response("relation does not exist", { status: 404 });
    await expect(
      fetchDaily({ url: "https://p.supabase.co", key: "k" }, fake as never),
    ).rejects.toThrow(/HTTP 404/);
  });
});

describe("config — لا يخمّن بيئة", () => {
  it("غير مهيأ بلا متغيرات", () => {
    expect(config({}).ready).toBe(false);
  });
  it("غير مهيأ بمفتاح وحده", () => {
    expect(config({ SUPABASE_SERVICE_ROLE_KEY: "k" }).ready).toBe(false);
  });
  it("يزيل الشرطة الأخيرة من العنوان", () => {
    expect(
      config({
        NEXT_PUBLIC_SUPABASE_URL: "https://p.supabase.co/",
        SUPABASE_SERVICE_ROLE_KEY: "k",
      }).url,
    ).toBe("https://p.supabase.co");
  });
});
