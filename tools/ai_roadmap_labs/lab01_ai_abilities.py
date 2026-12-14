#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 01 — يعني إيه ذكاء اصطناعي؟ (00:00 حيرة البداية · 01:33 التعريف).

تعريف الحلقة تشغيلي: محاولة جعل الحاسوب يفكر ويتعلم ويعمل بما «يشبه
البشر» في مهام محددة — تقليدٌ لطريقة الإنسان في تنفيذ مهمة معينة.
والعلماء وصلوا له بسؤال: ما الذي يجعل الإنسان ذكيًّا؟ فوجدوا ست
قدرات. هذا المختبر يبني القاموس نفسه:

  1. القدرات الست كما عددها المتحدث في النص المفرّغ.
  2. تخصص كل قدرة من فصل التخصصات (02:37) مع أساس كل ربط:
     «نص مفرّغ» حيث ذكره المتحدث صراحة، و«مستنتج من أمثلة النص»
     حيث الربط مبني على مثال ذكره (كالتعرف على الكلام).
  3. فحص تعريف: أي وصفٍ للذكاء لا يذكر المحاكاة لمهمة محددة يُعلَّم
     كتسويق لا تعريف — معيار الحلقة نفسه مطبقًا آليًّا على نصوص عينة.

(علامة التحقق: AI_ROADMAP_LAB01_AI_ABILITIES)
(اختبارات unittest: tests/test_ai_roadmap_labs.py)
"""

from __future__ import annotations

# القدرات الست كما عُددت في النص المفرّغ (01:33).
ABILITIES: list[str] = [
    "الرؤية وفهم ما أمامك",
    "السمع وتمييز الأصوات",
    "فهم اللغة والتحدث",
    "التعلم من الأخطاء والتجربة",
    "تحليل المعلومات واتخاذ القرار",
    "الإبداع والابتكار",
]

# قدرة ← التخصص الذي يحاكيها (فصل 02:37) مع أساس الربط.
SPECIALTY_FOR: dict[str, dict[str, str]] = {
    "الرؤية وفهم ما أمامك": {
        "specialty": "Computer Vision",
        "basis_ar": "نص مفرّغ: أن يرى ويفهم الصور فظهر Computer Vision",
    },
    "فهم اللغة والتحدث": {
        "specialty": "NLP",
        "basis_ar": "نص مفرّغ: أن يفهم اللغة ويكتب ويرد فظهر NLP",
    },
    "التعلم من الأخطاء والتجربة": {
        "specialty": "Machine Learning",
        "basis_ar": "نص مفرّغ: أن يتعلم من البيانات بدل برمجة كل خطوة فظهر ML",
    },
    "تحليل المعلومات واتخاذ القرار": {
        "specialty": "Machine Learning / Deep Learning",
        "basis_ar": "مستنتج: التعلم من البيانات ومشاكل أصعب بـDL (فصلا 02:37 و03:32)",
    },
    "السمع وتمييز الأصوات": {
        "specialty": "التعرف على الكلام (ضمن أدوات DL)",
        "basis_ar": "مستنتج من مثال النص في 03:32: التعرف على الكلام",
    },
    "الإبداع والابتكار": {
        "specialty": "Generative AI",
        "basis_ar": "نص مفرّغ: إنشاء محتوى جديد نصوص وصور وفيديو فظهر GenAI",
    },
}

# التخصصان المذكوران دون قدرة مقابلة مباشرة في قائمة الست:
EXTRA_SPECIALTIES: dict[str, str] = {
    "Deep Learning": "مشاكل أصعب وبيانات ضخمة بشبكات أعمق (03:32)",
    "Robotics": "أن يتحرك ويتفاعل مع العالم الحقيقي (02:37)",
}


def definition_check(text: str) -> dict[str, object]:
    """فحص تعريف الحلقة على أي نص: محاكاة + مهمة محددة؟"""
    lowered = text.lower()
    mentions_imitation = any(word in lowered for word in ("يشبه", "تقليد", "محاكاة", "يحاكي"))
    return {
        "mentions_imitation": mentions_imitation,
        "verdict_ar": "تعريف تشغيلي (محاكاة قدرة محددة)" if mentions_imitation else "بلا محاكاة معلنة: أقرب لتسويق منه لتعريف",
    }


def ability_table() -> list[dict[str, str]]:
    return [
        {"ability_ar": ability, "specialty": SPECIALTY_FOR[ability]["specialty"], "basis_ar": SPECIALTY_FOR[ability]["basis_ar"]}
        for ability in ABILITIES
    ]


def main() -> None:
    print("المختبر 01 — يعني إيه ذكاء اصطناعي؟ (00:00 · 01:33)")
    for row in ability_table():
        print(f"  {row['ability_ar']} ← {row['specialty']}")
    for name, why in EXTRA_SPECIALTIES.items():
        print(f"  + {name}: {why}")
    sample_good = "يجعل الحاسوب يفكر ويعمل بما يشبه البشر في مهام محددة"
    sample_bad = "عقل خارق يفهم كل شيء ويدرك ذاته"
    print(f"  فحص تعريف الحلقة على صياغته: {definition_check(sample_good)['verdict_ar']}")
    print(f"  فحص تعريف على صياغة تسويقية: {definition_check(sample_bad)['verdict_ar']}")
    print("الدرس: اسأل عن القدرة والمهمة والمحاكاة — ما عداها أسماء رنانة.")


if __name__ == "__main__":
    main()
