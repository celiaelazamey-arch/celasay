import { describe, it, expect } from "vitest";
import * as fc from "fast-check";
import { normalizeArabic, matches, parseArabicNumber } from "@/lib/cells/arabicNormalizer";

const golden: [string, string][] = [
  ["أحمد", "احمد"], ["إسلام", "اسلام"], ["آمنة", "امنه"],
  ["مُحَمَّد", "محمد"], ["مـــحمد", "محمد"], ["مدرسة", "مدرسه"],
  ["على", "علي"], ["مصر ٢٠٢٧", "مصر 2027"], ["۱۲۳", "123"],
  ["  كلمة   وكلمة ", "كلمه وكلمه"], ["كيف؟", "كيف?"], ["ﷲ", "الله"],
  ["Mohamed محمد", "Mohamed محمد"],
];

describe("normalizeArabic golden", () => {
  it.each(golden)("%s → %s", (a, b) => expect(normalizeArabic(a)).toBe(b));
});

describe("properties", () => {
  it("idempotent: f(f(x)) === f(x)", () => {
    fc.assert(fc.property(fc.string({ unit: "grapheme" }), (s) =>
      normalizeArabic(normalizeArabic(s)) === normalizeArabic(s)), { numRuns: 1000 });
  });
  it("no Arabic-Indic digits remain", () => {
    fc.assert(fc.property(fc.string(), (s) => !/[\u0660-\u0669\u06F0-\u06F9]/.test(normalizeArabic(s))));
  });
});

describe("matches / numbers", () => {
  it("diacritics-insensitive search", () => expect(matches("مُحَمَّد علي", "محمد")).toBe(true));
  it("hamza-insensitive search", () => expect(matches("أحمد", "احمد")).toBe(true));
  it("parses amounts", () => {
    expect(parseArabicNumber("١٢٬٣٤٥٫٥٠")).toBe(12345.5);
    expect(parseArabicNumber("12,345.50")).toBe(12345.5);
    expect(parseArabicNumber("abc")).toBeNull();
  });
});
