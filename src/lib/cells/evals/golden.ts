// SYNTHETIC seed set (written by hand). Replace/extend with real messages from your own logs.
import type { Intent } from "../lexicon";

export const intentCases: [string, Intent][] = [
  ["عايز ابني صفحة تسجيل دخول", "build"], ["اعمللي زرار للدفع", "build"], ["اكتب لي دالة للتحقق من الايميل", "build"],
  ["أريد إنشاء جدول للمبيعات", "build"], ["انشئ مشروع جديد", "build"], ["create a landing page", "build"],
  ["الموقع مش شغال", "fix"], ["فيه ايرور في الصفحة", "fix"], ["الزرار بايظ", "fix"], ["في خطأ في الحسابات", "fix"],
  ["صلح المشكلة دي", "fix"], ["التطبيق عمل كراش", "fix"],
  ["اشرح لي الفرق بين جدولين", "explain"], ["ازاي اعمل زرار", "explain"], ["ليه الكود ده بطيء", "explain"],
  ["يعني ايه RLS", "explain"], ["فهمني الكلام ده", "explain"], ["كيف يعمل التشفير", "explain"],
  ["انشر التعديلات", "deploy"], ["ارفع النسخة الجديدة", "deploy"], ["deploy to production", "deploy"],
  ["راجع الكود ده", "review"], ["افحص الملف", "review"], ["review my pull request", "review"],
  ["لخص المقال", "summarize"], ["اختصر الفقرة دي", "summarize"], ["summarize this", "summarize"],
  ["ترجم الفقرة", "translate"], ["translate to english", "translate"],
  ["اهلا", "greeting"], ["السلام عليكم", "greeting"], ["ازيك", "greeting"], ["صباح الخير", "greeting"],
  ["طقس اليوم", "unknown"], ["٣ + ٤", "unknown"],
  // hard cases — no keyword, rules are expected to miss (honest gaps)
  ["الصفحة بتفتح فاضية", "fix"], ["محتاج تقرير بالمبيعات", "build"], ["مش فاهم الجزء ده", "explain"],
  ["حط التغييرات على السيرفر", "deploy"], ["بص على الكود ده", "review"],
];

export const numberCases: [string, number | null][] = [
  ["ميتين وخمسين", 250], ["الف وخمسميه", 1500], ["تلات تلاف", 3000], ["خمسة وعشرين الف", 25000],
  ["مية وخمسة", 105], ["الفين", 2000], ["مليون", 1e6], ["احداشر", 11], ["الف ونص", 1500],
  ["خمسة ونص", 5.5], ["مليون ونص", 1.5e6], ["نص", 0.5], ["سلام", null],
  ["دفعت ميتين جنيه", 200], ["دفعت 5 الاف جنيه", 5000], ["المبلغ ١٢٣٫٥ جنيه", 123.5],
  ["اشتريت بـ ١٢٬٥٠٠ جنيه", 12500], ["ست البيت", null], ["اكتب النص", null], ["مفيش مبلغ", null],
].map(([t, v]) => [t, v] as [string, number | null]);

// number cases whose text is a free sentence use extractAmount; the rest use parseSpokenNumber
export const amountTexts = new Set(["دفعت ميتين جنيه", "دفعت 5 الاف جنيه", "المبلغ ١٢٣٫٥ جنيه", "اشتريت بـ ١٢٬٥٠٠ جنيه", "ست البيت", "اكتب النص", "مفيش مبلغ"]);

export const normalizeCases: [string, string][] = [
  ["أحمد", "احمد"], ["إسلام", "اسلام"], ["آمنة", "امنه"], ["مُحَمَّد", "محمد"], ["مـــحمد", "محمد"],
  ["مدرسة", "مدرسه"], ["على", "علي"], ["مصر ٢٠٢٧", "مصر 2027"], ["۱۲۳", "123"], ["  كلمة   وكلمة ", "كلمه وكلمه"],
  ["كيف؟", "كيف?"], ["ﷲ", "الله"], ["Mohamed محمد", "Mohamed محمد"], ["١٢٫٥", "12.5"], ["٣٬٠٠٠", "3,000"], ["کتاب", "كتاب"],
];
