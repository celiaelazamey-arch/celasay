import { describe, it, expect } from "vitest";
import { detectIntent } from "@/lib/cells/intent";
import { extractAmount, parseSpokenNumber } from "@/lib/cells/numbers";
import { normalizeArabic } from "@/lib/cells/arabicNormalizer";
import { amountTexts, intentCases, normalizeCases, numberCases } from "@/lib/cells/evals/golden";
import { BASELINE } from "@/lib/cells/evals/baseline";

const acc = (ok: number, n: number) => Math.round((ok / n) * 1000) / 1000;

describe("golden eval — baseline gate", () => {
  it("intent", () => {
    const miss = intentCases.filter(([t, e]) => detectIntent(t).intent !== e);
    const a = acc(intentCases.length - miss.length, intentCases.length);
    console.log("INTENT", a, "misses:", miss.map(([t]) => t));
    expect(a).toBeGreaterThanOrEqual(BASELINE.intent);
  });
  it("numbers", () => {
    const miss = numberCases.filter(([t, e]) =>
      (amountTexts.has(t) ? extractAmount(t) : parseSpokenNumber(t)) !== e);
    const a = acc(numberCases.length - miss.length, numberCases.length);
    console.log("NUMBERS", a, "misses:", miss.map(([t]) => t));
    expect(a).toBeGreaterThanOrEqual(BASELINE.numbers);
  });
  it("normalize", () => {
    const miss = normalizeCases.filter(([t, e]) => normalizeArabic(t) !== e);
    const a = acc(normalizeCases.length - miss.length, normalizeCases.length);
    console.log("NORMALIZE", a, "misses:", miss.map(([t]) => t));
    expect(a).toBeGreaterThanOrEqual(BASELINE.normalize);
  });
});
