// Run standalone: npx tsx examples.ts — inside celasay its printed outputs are
// pinned by tests/arabicExamples.test.ts instead (no tsx dependency here).
import { normalizeArabic, rank, detectIntent, parseSpokenNumber, extractAmount, createIntentDetector, ALL_PACKS } from "./index";

console.log("تطبيع   :", normalizeArabic("مُحَمَّد أحمد ٢٠٢٧"));
console.log("بحث     :", rank(["مدرسة النور", "المدرسين الجدد", "مطعم الفردوس"], "مدرسة").map((h) => h.index));
console.log("نية     :", detectIntent("الموقع مش شغال"));
console.log("نية (خليجي):", createIntentDetector(ALL_PACKS)("ابغى صفحة جديدة"));
console.log("رقم     :", parseSpokenNumber("ميتين وخمسين"));
console.log("رقم     :", parseSpokenNumber("الف ونص"));
console.log("مبلغ    :", extractAmount("دفعت ٥ الاف جنيه"));
console.log("مبلغ    :", extractAmount("ست البيت"));
