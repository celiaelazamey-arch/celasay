#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 05 — التدقيق الجنائي بالأرقام (12:55 هل يكذب علينا؟).

التدقيق كما مارسته الحلقة طبقتان: مطابقة الاقتباس بالطابع الزمني،
ثم فحص سياقه. هذا المختبر يعيد حساب كل ما هو قابل لإعادة الحساب
من وصف الفيديو وحده:

  1. توقيتات المقاطع الافتتاحية الأربعة: معامل الرابط ?t= يجب أن
     يساوي الطابع المعلن في الوصف (16:51، 1:30:17، 31:13، 1:28:03).
  2. أعداد التجربة المعلنة (37 فيديو عبر سجل المختبر 02).
  3. قاعدة السياق: اقتباس بلا سياقه حكمٌ مرفوض آليًا هنا، ونفس
     الاقتباس بسياقين مختلفين يقرأ قراءتين متعاكستين (درس قصة
     Carmack وRomero كما يلخصها الوصف: السياق قد يقلب المعنى).

وحدود المختبر معلنة: لا يفتح يوتيوب ولا يدّعي سماع المقاطع؛ يتحقق
من اتساق أرقام الوصف نفسه ومنطق قاعدة السياق. فحص الإفصاح عن
الرعاية شكلي: عناصر معلنة في الوصف (رعاية مسماة، امتيازات مذكورة).

(علامة التحقق: LEGEND_LAW_LAB05_FORENSIC_AUDIT)
(اختبارات unittest: tests/test_legend_laws_labs.py)
"""

from __future__ import annotations

try:  # الاستيراد الثنائي: حزمة tests أو سكربت مباشر
    from tools.legend_laws_labs.lab02_corpus_registry import legend_entries, total_videos
except ImportError:  # pragma: no cover - مسار التشغيل المباشر
    from lab02_corpus_registry import legend_entries, total_videos  # type: ignore

# (الأسطورة، قيمة ?t= بالثواني في رابط الوصف، الطابع المعلن نصًا)
INTRO_CLIPS: list[tuple[str, int, str]] = [
    ("Boris Cherny", 1011, "16:51"),
    ("DHH", 5417, "1:30:17"),
    ("Linus Torvalds", 1873, "31:13"),
    ("John Carmack", 5283, "1:28:03"),
]

# اقتباسٌ واحد وسياقان — قلبُ دلالة السياق كما في درس الحلقة.
SAMPLE_QUOTE_AR = "الكود يُكتب الآن وحده وبسرعة مذهلة"
CONTEXT_READINGS: dict[str, str] = {
    "جلسة بناء نموذج أولي ليوم واحد": "إعجاب بسرعة الوصول إلى فكرة قابلة للعرض",
    "مراجعة حادثة إنتاج انهارت ليلة أمس": "تحذير من كود لم يقرأه إنسان قبل التسليم",
}

# عناصر إفصاح ظاهرة في وصف الفيديو عند اللقطة (فحص شكلي لا تجاري).
DISCLOSURE_ELEMENTS: list[str] = [
    "برعاية YouMind معلَنة في المحتوى والوصف",
    "رابط الإحالة معلن بامتيازاته (500 رصيد مجاني)",
    "خصومات الترقية مذكورة صراحة (50% شهري / 20% سنوي)",
]


def format_timestamp(seconds: int) -> str:
    """ثوانٍ ← طابع يوتيوب: m:ss تحت الساعة، h:mm:ss فوقها."""
    if seconds < 0:
        raise ValueError("timestamp cannot be negative")
    hours, remainder = divmod(seconds, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours:
        return f"{hours}:{minutes:02d}:{secs:02d}"
    return f"{minutes}:{secs:02d}"


def audit_intro_clips() -> list[dict[str, object]]:
    rows = []
    for legend, t_value, claimed in INTRO_CLIPS:
        recomputed = format_timestamp(t_value)
        rows.append(
            {
                "legend": legend,
                "claimed": claimed,
                "recomputed": recomputed,
                "holds": recomputed == claimed,
            }
        )
    return rows


def audit_experience_numbers() -> list[dict[str, object]]:
    return [
        {
            "claim_ar": "37 فيديو (سجل المختبر 02)",
            "recomputed": total_videos(),
            "holds": total_videos() == 37,
        },
        {
            "claim_ar": "أكثر من 20 أسطورة (مداخل السجل)",
            "recomputed": legend_entries(),
            "holds": legend_entries() > 20,
        },
        {
            "claim_ar": "4 مقاطع افتتاحية موقوتة في الوصف",
            "recomputed": len(INTRO_CLIPS),
            "holds": len(INTRO_CLIPS) == 4,
        },
    ]


def verdict_for_quote(quote: str, context: str | None) -> dict[str, object]:
    """الاقتباس وحده لا يُحكم له؛ السياق شرط القبول كما في التدقيق."""
    if context is None or not context.strip():
        return {"accepted": False, "reading_ar": "", "reason_ar": "بلا سياق: الاقتباس وحده لا يكفي للحكم"}
    return {"accepted": True, "reading_ar": CONTEXT_READINGS.get(context, "قراءة بحسب سياقها"), "reason_ar": ""}


def disclosure_audit(elements: list[str] = DISCLOSURE_ELEMENTS) -> dict[str, object]:
    return {
        "elements_found": len(elements),
        "elements": list(elements),
        "complete": len(elements) >= 3,
    }


def main() -> None:
    print("المختبر 05 — التدقيق الجنائي (12:55) وإفصاح الرعاية (21:01)")
    print("  توقيتات المقاطع الافتتاحية (معامل ?t= مقابل الطابع المعلن):")
    for row in audit_intro_clips():
        mark = "✓" if row["holds"] else "✗"
        print(f"    [{mark}] {row['legend']}: معلن {row['claimed']} ← معاد {row['recomputed']}")
    print("  أعداد التجربة المعلنة:")
    for row in audit_experience_numbers():
        mark = "✓" if row["holds"] else "✗"
        print(f"    [{mark}] {row['claim_ar']} ← {row['recomputed']}")
    bare = verdict_for_quote(SAMPLE_QUOTE_AR, None)
    print(f"  الاقتباس بلا سياق: مقبول={bare['accepted']} ({bare['reason_ar']})")
    readings = {verdict_for_quote(SAMPLE_QUOTE_AR, ctx)["reading_ar"] for ctx in CONTEXT_READINGS}
    print(f"  نفس الاقتباس بسياقين ← {len(readings)} قراءتين مختلفتين")
    audit = disclosure_audit()
    print(f"  إفصاح الرعاية: {audit['elements_found']} عناصر معلنة (كامل={audit['complete']})")
    print("الدرس: دقّق الرقم بإعادته، ودقّق الاقتباس بسياقه — وإلا فأنت تردد ولا تدقق.")


if __name__ == "__main__":
    main()
