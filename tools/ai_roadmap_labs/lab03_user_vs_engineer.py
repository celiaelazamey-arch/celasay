#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 03 — تستخدمه أم تبنيه؟ (04:11 الفرق بين AI User وAI Engineer).

سؤال الفصل الحاسم قبل أي درس: هل تريد استخدام الذكاء الاصطناعي أم
بناءه؟ هنا ينقسم الطريق. هذا المختبر محرك قرار مصغّر يحوّل إجابتك
إلى مسار:

  - بنّاء (يريد بناء نماذج): خريطة الحلقة الكاملة — الخطوات الخمس
    مرتبة (رياضيات، Python، بيانات وSQL، ML، DL) ثم بورتفوليو.
  - مستخدم فقط: أدوات جاهزة في مجاله (هذا الطريق استنتاج من سؤال
    الفصل وبنيته، إذ ينقطع النص المفرّغ عند عرض المستخدم ولا يفصّل
    خطواته — يُعلن ذلك في رأس المخرجات لا يُخفى).
  - بلا إجابة: «غير محسوم» مع السؤال التوضيحي نفسه.

(علامة التحقق: AI_ROADMAP_LAB03_USER_VS_ENGINEER)
(اختبارات unittest: tests/test_ai_roadmap_labs.py)
"""

from __future__ import annotations

# خطوات المهندس الخمس بترتيب الحلقة الحرفي (عناوين الفصول 05:11–09:56).
ENGINEER_STEPS: list[str] = [
    "الرياضيات (جبر خطي وتفاضل واحتمالات)",
    "Python",
    "Data Analysis وSQL",
    "Machine Learning",
    "Deep Learning",
    "بناء Portfolio والاستعداد لسوق العمل",
]

# طريق المستخدم: استنتاج معلن من بنية سؤال الفصل (النص منقطع عند عرضه).
USER_STEPS: list[str] = [
    "اختر أدوات ذكاء جاهزة لمجالك (استنتاج من سؤال الفصل)",
    "تعلّم صياغة الطلبات والتحقق من المخرجات (استنتاج معلن)",
    "ابنِ سير عملك فوق الأدوات لا النماذج (استنتاج معلن)",
]


def route(answers: dict[str, bool | None]) -> dict[str, object]:
    """إجابات {build_models, use_tools} ← مسار + خطواته بالترتيب."""
    build = answers.get("build_models")
    use = answers.get("use_tools")
    if build is True:
        reason = "أجبت: أبنيه — البناء يشمل الاستخدام، فالمسار الكامل لك"
        return {"track": "AI Engineer", "next_steps": list(ENGINEER_STEPS), "reason_ar": reason}
    if use is True:
        return {
            "track": "AI User",
            "next_steps": list(USER_STEPS),
            "reason_ar": "أجبت: أستخدمه — أدوات جاهزة في مجالك؛ خطواته استنتاج معلن من بنية الفصل",
        }
    return {
        "track": "غير محسوم",
        "next_steps": [],
        "reason_ar": "بلا إجابة على السؤال الحاسم: هل تريد استخدام الذكاء الاصطناعي أم بناءه؟",
    }


def main() -> None:
    print("المختبر 03 — تستخدمه أم تبنيه؟ (04:11)")
    cases = [
        ("بنّاء صريح", {"build_models": True, "use_tools": True}),
        ("مستخدم فقط", {"build_models": False, "use_tools": True}),
        ("بلا إجابة", {"build_models": None, "use_tools": None}),
    ]
    for label, answers in cases:
        verdict = route(answers)
        print(f"  {label} ← {verdict['track']}")
        for step in verdict["next_steps"]:  # type: ignore[union-attr]
            print(f"      • {step}")
        print(f"      السبب: {verdict['reason_ar']}")
    print("الدرس: سؤال واحد قبل أول درس يوفّر شهور تيه بين مسارين.")


if __name__ == "__main__":
    main()
