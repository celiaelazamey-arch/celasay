#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 06 — الخريطة تُقاس والبورتفوليو يُبنى (09:56 الخطوة الخامسة · 10:37 · 11:37 الاستبدال).

ثلاث محطات ختامية في الحلقة:
  1. الخطوة الخامسة (Deep Learning) خاتمة الخطوات الخمس.
  2. Portfolio: ترجمة الخريطة إلى مشاريع معروضة.
  3. «هل الذكاء الاصطناعي هيستبدلنا؟» — سؤال العنوان الأخير.

هذا المختبر متعقّب خريطة حتمي: خطوات الحلقة الخمس بترتيب عناوينها،
تقدمٌ محسوب، وقاعدة جاهزية تعليمية معلنة (كل الخطوات + مشروعان في
البورتفوليو على الأقل) لإصدار حكم «جاهز للعرض» — قاعدة المختبر لا
معيار سوق (الحلقة لا تدّعي معايير توظيف). وإطار سؤال الاستبدال
يُبنى من بنية الحلقة (سؤال المستخدم/المهندس 04:11) ويُعلن أنه
إطار لا نص مُستَرجَع للفصل الأخير.

(علامة التحقق: AI_ROADMAP_LAB06_ROADMAP_PORTFOLIO)
(اختبارات unittest: tests/test_ai_roadmap_labs.py)
"""

from __future__ import annotations

# خطوات الحلقة الخمس بترتيب عناوين فصولها الحرفي.
ROADMAP_STEPS: list[str] = [
    "الرياضيات",
    "Python",
    "تحليل البيانات وSQL",
    "Machine Learning",
    "Deep Learning",
]

MIN_PORTFOLIO_PROJECTS = 2


def progress(completed: list[str]) -> dict[str, object]:
    unknown = [step for step in completed if step not in ROADMAP_STEPS]
    if unknown:
        raise ValueError(f"unknown roadmap steps: {unknown}")
    done = [step for step in ROADMAP_STEPS if step in completed]
    remaining = [step for step in ROADMAP_STEPS if step not in completed]
    return {
        "completed": done,
        "done_count": len(done),
        "next_step": remaining[0] if remaining else None,
        "remaining": remaining,
    }


def portfolio_ready(completed: list[str], projects: int) -> dict[str, object]:
    state = progress(completed)
    missing = list(state["remaining"])  # type: ignore[arg-type]
    needed = max(0, MIN_PORTFOLIO_PROJECTS - projects)
    return {
        "ready": not missing and needed == 0,
        "missing_steps": missing,
        "projects": projects,
        "projects_needed": needed,
    }


def replacement_frame() -> dict[str, str]:
    return {
        "question_ar": "هل الذكاء الاصطناعي هيستبدلنا؟",
        "frame_ar": (
            "الجواب يُبنى من سؤال الحلقة المركزي (04:11): من يبني الأنظمة ويحلل البيانات "
            "ويتحقق من المخرجات يشغل الأدوار الأصعب على الاستبدال الآلي؛ ومن يكتفي "
            "باستخدام أدوات غيره ينافس كل يوم أدوات أرخص وأسرع."
        ),
        "basis_ar": "إطار من عناوين الفصول وبنية الحلقة — نص جواب فصل 11:37 غير مُستَرجَع في اللقطة",
    }


def main() -> None:
    print("المختبر 06 — الخريطة والبورتفوليو وسؤال الاستبدال (09:56 · 10:37 · 11:37)")
    partial = progress(["الرياضيات", "Python"])
    print(f"  أكمل خطوتين ← التالي: {partial['next_step']} (المتبقي: {len(partial['remaining'])})")  # type: ignore[arg-type]
    full = ROADMAP_STEPS
    print(f"  خمس خطوات + مشروع واحد ← جاهز؟ {portfolio_ready(full, 1)['ready']} (يحتاج {portfolio_ready(full, 1)['projects_needed']} آخر)")
    print(f"  خمس خطوات + مشروعان ← جاهز؟ {portfolio_ready(full, 2)['ready']}")
    frame = replacement_frame()
    print(f"  {frame['question_ar']}: {frame['frame_ar']}")
    print(f"  أساس الإطار: {frame['basis_ar']}")
    print("الدرس: الخريطة تُقاس خطوة بخطوة، والاستبدال سؤالُ موضعٍ في الخريطة لا نبوءة.")


if __name__ == "__main__":
    main()
