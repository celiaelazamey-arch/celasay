import { describe, it, expect } from "vitest";
import {
  normalizeArabic,
  rank,
  detectIntent,
  createIntentDetector,
  ALL_PACKS,
  parseSpokenNumber,
  extractAmount,
} from "@/lib/cells";

// examples.ts and cells/README.md print these outputs as documentation;
// this suite pins them so the docs can never drift from the code.
describe("examples.ts — documented outputs stay true", () => {
  it("normalization and ranked search", () => {
    expect(normalizeArabic("مُحَمَّد أحمد ٢٠٢٧")).toBe("محمد احمد 2027");
    expect(
      rank(["مدرسة النور", "المدرسين الجدد", "مطعم الفردوس"], "مدرسة").map((h) => h.index),
    ).toEqual([0, 1]);
  });

  it("intent, including the Gulf-pack detector", () => {
    expect(detectIntent("الموقع مش شغال")).toMatchObject({ intent: "fix", pack: "egyptian" });
    expect(createIntentDetector(ALL_PACKS)("ابغى صفحة جديدة")).toMatchObject({ intent: "build", pack: "gulf" });
  });

  it("spoken numbers", () => {
    expect(parseSpokenNumber("ميتين وخمسين")).toBe(250);
    expect(parseSpokenNumber("الف ونص")).toBe(1500);
  });

  it("amounts, including the honest null", () => {
    expect(extractAmount("دفعت ٥ الاف جنيه")).toBe(5000);
    expect(extractAmount("ست البيت")).toBeNull();
  });
});
