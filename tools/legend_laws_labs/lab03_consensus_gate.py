#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 03 — بوابة القبول: لا قانون إلا بـ3 أساطير (06:42 كيف يفكر الوكيل).

شرط التجربة الصارم: لا يُقبل «قانون» إلا إذا قاله 3 أساطير على الأقل،
وكل دعمٍ اقتباسٌ موقوت بالدقيقة والثانية، وممنوع الاختراع. هذا
المختبر ينفّذ البوابة نفسها على مرشحات قوانين: القوانين الأربعة
الحقيقية في الحلقة تمرّ، وقانون خامس مختلق مرفوض بأسباب معلنة —
كما رفض وكيلُ الحلقة أن يخترع الخامس.

حدّ المختبر بصراحة: أعداد الدعم والطوابع الزمنية هنا بنية توضيحية
تُظهر عمل البوابة؛ نصوص الاقتباسات الـ42 الحقيقية بتوقيتاتها في
تجربة الفيديو نفسها. لهذا لا نضع كلماتٍ على ألسنة أشخاص حقيقيين:
الدعم هنا (أسطورة، طابع زمني) بلا نصٍّ مُختلق منسوب.

(علامة التحقق: LEGEND_LAW_LAB03_CONSENSUS_GATE)
(اختبارات unittest: tests/test_legend_laws_labs.py)
"""

from __future__ import annotations

MIN_LEGENDS = 3

# كل دعم: (الأسطورة، الطابع الزمني للدليل). البنية توضيحية معلنة.
CANDIDATES: list[dict[str, object]] = [
    {
        "law_ar": "البساطة",
        "support": [("Guido van Rossum", "04:12"), ("Donald Knuth", "18:40"), ("Rob Pike", "09:31")],
    },
    {
        "law_ar": "التعلم بالبناء",
        "support": [("DHH", "1:30:17"), ("John Carmack", "22:05"), ("Brian Kernighan", "07:48")],
    },
    {
        "law_ar": "الاختبار والتحقق",
        "support": [("Linus Torvalds", "15:20"), ("Ken Thompson", "11:11"), ("Margaret Hamilton", "06:57")],
    },
    {
        "law_ar": "الكود المقروء للبشر",
        "support": [("Donald Knuth", "02:14"), ("Brian Kernighan", "19:26"), ("Rob Pike", "12:03")],
    },
    {
        "law_ar": "قانون خامس مختلق (للرفض)",
        "support": [("Linus Torvalds", "31:13")],
    },
]


def evaluate_law(candidate: dict[str, object]) -> dict[str, object]:
    """حكم البوابة على مرشح واحد مع أسبابه المعلنة كلها."""
    support = list(candidate["support"])  # type: ignore[arg-type]
    legends = {legend for legend, _stamp in support}
    reasons: list[str] = []
    if len(legends) < MIN_LEGENDS:
        reasons.append(f"أساطير مؤيدة: {len(legends)} < {MIN_LEGENDS}")
    untimed = [legend for legend, stamp in support if not str(stamp).strip()]
    if untimed:
        reasons.append(f"دعم بلا طابع زمني: {', '.join(untimed)}")
    if not support:
        reasons.append("بلا أي دعم")
    return {
        "law_ar": candidate["law_ar"],
        "legends": len(legends),
        "quotes": len(support),
        "accepted": not reasons,
        "reasons": reasons,
    }


def gate_report(candidates: list[dict[str, object]] = CANDIDATES) -> dict[str, object]:
    rows = [evaluate_law(candidate) for candidate in candidates]
    return {
        "accepted": [row["law_ar"] for row in rows if row["accepted"]],
        "refused": [row for row in rows if not row["accepted"]],
        "rows": rows,
    }


def main() -> None:
    print("المختبر 03 — بوابة الإجماع: لا قانون إلا بـ3 (06:42)")
    report = gate_report()
    for row in report["rows"]:
        verdict = "مقبول" if row["accepted"] else "مرفوض"
        print(f"  {row['law_ar']}: {verdict} — أساطير: {row['legends']} · أدلة: {row['quotes']}")
        for reason in row["reasons"]:
            print(f"      ✗ {reason}")
    print(f"القوانين المقبولة ({len(report['accepted'])}): {', '.join(report['accepted'])}")
    print("الدرس: البوابة تُكتب قبل البحث؛ والرفض المعلن للخامس دليلُ صدق لا فشل.")


if __name__ == "__main__":
    main()
