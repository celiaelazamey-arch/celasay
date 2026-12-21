import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { stem, stems } from "@/lib/cells/stem";
import { rank } from "@/lib/cells/search";
import { detectIntent } from "@/lib/cells/intent";
import { parseSpokenNumber, extractAmount } from "@/lib/cells/numbers";
import { normalizeArabic } from "@/lib/cells/arabicNormalizer";

describe("stem", () => {
  it.each([["المدرسة", "مدرس"], ["المدرسين", "مدرس"], ["كتاب", "كتاب"], ["بيت", "بيت"]])(
    "%s → %s", (a, b) => expect(stem(normalizeArabic(a))).toBe(b));
  it("leaves latin untouched", () => expect(stem("hello")).toBe("hello"));
});

describe("rank", () => {
  const items = ["مدرسة النور", "المدرسين الجدد", "مطعم الفردوس", "Mohamed Ali"];
  it("substring first, stems next", () => {
    const r = rank(items, "مدرسة");
    expect(r[0]!.index).toBe(0);
    expect(r.map((h) => h.index)).toContain(1);
    expect(r.map((h) => h.index)).not.toContain(2);
  });
  it("empty query keeps order", () => expect(rank(items, "").length).toBe(4));
  it("case-insensitive latin", () => expect(rank(items, "mohamed")[0]!.index).toBe(3));
});

describe("detectIntent (Egyptian + MSA)", () => {
  it.each([
    ["عايز ابني صفحة تسجيل دخول", "build"],
    ["الموقع مش شغال", "fix"],
    ["فيه ايرور في الصفحة", "fix"],
    ["اشرح لي الفرق بين جدولين", "explain"],
    ["ازاي اعمل زرار", "explain"],
    ["انشر التعديلات", "deploy"],
    ["راجع الكود ده", "review"],
    ["لخص المقال", "summarize"],
    ["ترجم الفقرة", "translate"],
    ["اهلا", "greeting"],
    ["السلام عليكم", "greeting"],
    ["طقس اليوم", "unknown"],
  ])("%s → %s", (t, i) => expect(detectIntent(t).intent).toBe(i));
  it("fix outranks build", () => expect(detectIntent("عايز اصلح الخطأ").intent).toBe("fix"));
});

describe("spoken numbers", () => {
  it.each([
    ["ميتين وخمسين", 250], ["الف وخمسميه", 1500], ["تلات تلاف", 3000],
    ["خمسة وعشرين الف", 25000], ["مية وخمسة", 105], ["الفين", 2000],
    ["مليون", 1e6], ["احداشر", 11],
  ])("%s → %d", (t, v) => expect(parseSpokenNumber(t)).toBe(v));
  it("non-number → null", () => expect(parseSpokenNumber("سلام")).toBeNull());
});

describe("extractAmount", () => {
  it.each([
    ["دفعت ميتين جنيه", 200], ["دفعت 5 الاف جنيه", 5000], ["المبلغ ١٢٣٫٥ جنيه", 123.5],
    ["اشتريت بـ ١٢٬٥٠٠ جنيه", 12500], ["مفيش مبلغ", null],
  ])("%s → %s", (t, v) => expect(extractAmount(t)).toBe(v));
});

describe("properties", () => {
  it("stems never throws and is deterministic", () =>
    fc.assert(fc.property(fc.string(), (s) => JSON.stringify(stems(s)) === JSON.stringify(stems(s)))));
  it("detectIntent never throws", () =>
    fc.assert(fc.property(fc.string(), (s) => typeof detectIntent(s).intent === "string")));
});
