#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 02 — سجل الـ37 فيديو (02:50 معضلة الـ80 ساعة وبناء المختبر).

قبل أي سؤال للوكيل، بنى صاحب التجربة مخزنًا واحدًا من 37 فيديو
(79.5 ساعة). هذا المختبر هو ذلك السجل مصغّرًا: أسطورة ← عدد فيديوهاته
في قائمة وصف الفيديو، ثم يفحص اتساق الأرقام المعلنة نفسها حسابيًا:

  - المجموع 37 فيديو؟
  - أكثر من 20 أسطورة (مداخل القائمة)؟
  - 79.5 ساعة تعني أكثر من 3 أيام مشاهدة متواصلة (72 ساعة) فعلًا؟

حدّ المختبر بصراحة: المدد الفردية للفيديوهات معلنة من صاحب التجربة
ولا تُعاد قياستها من هنا؛ المفحوص اتساق الأرقام المعلنة فيما بينها
وقابليتها للعدّ من قائمة الوصف نفسها. القائمة الكاملة بمعرّفات
الفيديو في وصف الحلقة؛ سجلنا يحتفظ بالأعداد القابلة للتدقيق.

(علامة التحقق: LEGEND_LAW_LAB02_CORPUS_REGISTRY)
(اختبارات unittest: tests/test_legend_laws_labs.py)
"""

from __future__ import annotations

# أسطورة ← عدد مقاطعه في قائمة وصف الفيديو (كما وردت، بترتيب الوصف).
REGISTRY: dict[str, int] = {
    "Linus Torvalds": 3,
    "Guido van Rossum": 3,
    "Bjarne Stroustrup": 1,
    "Donald Knuth": 2,
    "Brian Kernighan": 1,
    "Ken Thompson": 2,
    "John Carmack": 1,
    "Chris Lattner": 2,
    "Andrej Karpathy": 3,
    "DHH": 1,
    "Brendan Eich": 1,
    "James Gosling": 1,
    "Anders Hejlsberg": 1,
    "Rob Pike": 2,
    "Grace Hopper": 2,
    "Jeff Dean & Noam Shazeer": 1,
    "D. Richard Hipp": 2,
    "antirez": 2,
    "ThePrimeagen": 1,
    "Pieter Levels": 1,
    "Cursor team": 1,
    "Boris Cherny": 2,
    "Margaret Hamilton": 1,
}

# أرقام التجربة المعلنة في وصف الفيديو — موضع الفحص لا مسلّمات.
CLAIMED_VIDEOS = 37
CLAIMED_HOURS = 79.5


def total_videos(registry: dict[str, int] = REGISTRY) -> int:
    return sum(registry.values())


def legend_entries(registry: dict[str, int] = REGISTRY) -> int:
    return len(registry)


def average_hours(total_hours: float = CLAIMED_HOURS, videos: int = CLAIMED_VIDEOS) -> float:
    return total_hours / videos


def watch_days(total_hours: float = CLAIMED_HOURS) -> float:
    return total_hours / 24.0


def consistency_report() -> list[dict[str, object]]:
    """كل ادعاء رقمي معلن ← إعادة حسابه من السجل/الأرقام نفسها."""
    return [
        {
            "claim_ar": "37 فيديو في القائمة",
            "recomputed": total_videos(),
            "holds": total_videos() == CLAIMED_VIDEOS,
        },
        {
            "claim_ar": "أكثر من 20 أسطورة",
            "recomputed": legend_entries(),
            "holds": legend_entries() > 20,
        },
        {
            "claim_ar": "79.5 ساعة = أكثر من 3 أيام مشاهدة متواصلة",
            "recomputed": round(watch_days(), 3),
            "holds": CLAIMED_HOURS > 72.0,
        },
        {
            "claim_ar": "كل مدخل أسطورة له فيديو واحد على الأقل",
            "recomputed": min(REGISTRY.values()),
            "holds": all(count >= 1 for count in REGISTRY.values()),
        },
    ]


def main() -> None:
    print("المختبر 02 — سجل مختبر الـ80 ساعة (02:50)")
    print(f"  مداخل أساطير: {legend_entries()} · مجموع الفيديوهات: {total_videos()}")
    print(f"  متوسط مدة الفيديو المعلن: {average_hours():.3f} ساعة · أيام المشاهدة: {watch_days():.3f}")
    for row in consistency_report():
        mark = "✓" if row["holds"] else "✗"
        print(f"  [{mark}] {row['claim_ar']} ← أعدنا حسابه: {row['recomputed']}")
    print("الدرس: سجلٌّ واحد منظّم قبل السؤال — والأرقام المعلنة تُفحص اتساقًا لا تُسلَّم.")


if __name__ == "__main__":
    main()
