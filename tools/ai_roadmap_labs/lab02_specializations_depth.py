#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 02 — التخصصات والعمق (02:37 التخصصات · 03:32 الشبكات والعميق).

جزآن من فصلين متجاورين في الحلقة:
  1. موجّه التخصصات: قدرة بشرية (من نص 01:33/02:37) ← التخصص الذي
     يحاكيها. القاموس من كلام المتحدث حرفيًّا في اللقطة.
  2. عدّاد العمق: الشبكة العصبية تمرر المعلومات عبر طبقات، وكل طبقة
     تستخرج جزءًا، وحين كبرت وتعمت ظهر التعلم العميق. المختبر يشغّل
     تمريرًا حقيقيًّا بطبقة خفية واحدة مقابل ثلاث، ويُظهر أن العمق
     يغيّر مسار التمثيل نفسه — ويُسمّيه بقاعدة معلنة (ليست معيارًا
     في الحلقة: الفيديو يقول «كبرت وتعمت» ولا يعطي رقمًا).

(علامة التحقق: AI_ROADMAP_LAB02_SPECIALIZATIONS_DEPTH)
(اختبارات unittest: tests/test_ai_roadmap_labs.py)
"""

from __future__ import annotations

import math

# قدرة ← تخصصها كما قالها المتحدث (02:37) — ستة تخصصات مسمّاة.
ROUTER: dict[str, str] = {
    "يرى ويفهم الصور": "Computer Vision",
    "يفهم اللغة ويكتب ويرد": "NLP",
    "يتعلم من البيانات": "Machine Learning",
    "يحل مشاكل أصعب ببيانات ضخمة": "Deep Learning",
    "ينشئ محتوى جديد": "Generative AI",
    "يتحرك ويتفاعل مع العالم": "Robotics",
}

# قاعدة تسمية توضيحية معلنة (لا رقم في الحلقة): طبقتان خفيتان فأكثر = أعمق.
DEEP_MIN_HIDDEN_LAYERS = 2


def route(ability_phrase: str) -> str | None:
    return ROUTER.get(ability_phrase)


def depth_label(hidden_layers: int) -> str:
    if hidden_layers < 0:
        raise ValueError("hidden_layers cannot be negative")
    if hidden_layers >= DEEP_MIN_HIDDEN_LAYERS:
        return "أعمق (منطقة التعلم العميق بقاعدتنا المعلنة)"
    return "شبكة بطبقة أو بلا خفية"


def _sigmoid(value: float) -> float:
    return 1.0 / (1.0 + math.exp(-value))


def forward(inputs: list[float], hidden_layers: list[list[list[float]]], output_weights: list[list[float]]) -> dict[str, object]:
    """تمرير أمامي بطبقات خفية معلنة الأوزان — كل طبقة تستخرج جزءًا."""
    current = list(inputs)
    trace: list[list[float]] = [list(current)]
    for weights in hidden_layers:
        nxt = [
            _sigmoid(sum(weight * value for weight, value in zip(row, current)))
            for row in weights
        ]
        trace.append(nxt)
        current = nxt
    scores = [
        sum(weight * value for weight, value in zip(row, current)) for row in output_weights
    ]
    top = max(scores)
    exps = [math.exp(score - top) for score in scores]
    total = sum(exps)
    probs = [value / total for value in exps]
    classes = ("شكل دائري", "شكل حاد")[: len(probs)] if len(probs) == 2 else tuple(f"فئة {i}" for i in range(len(probs)))
    return {
        "trace": trace,
        "probabilities": probs,
        "decision": classes[probs.index(max(probs))],
        "depth_label": depth_label(len(hidden_layers)),
    }


# أوزان يدوية معلنة: مدخلان ← خفية ← مخرجان.
ONE_HIDDEN = [[[1.5, -0.5], [-1.0, 2.0]]]
THREE_HIDDEN = [
    [[1.5, -0.5], [-1.0, 2.0]],
    [[2.0, 0.5], [0.0, 1.5]],
    [[1.0, 2.0], [1.5, -0.5]],
]
OUTPUT = [[2.0, -1.0], [-1.0, 2.0]]


def main() -> None:
    print("المختبر 02 — التخصصات والعمق (02:37 · 03:32)")
    print("  موجّه التخصصات (نص الحلقة):")
    for ability, specialty in ROUTER.items():
        print(f"    {ability} ← {specialty}")
    sample = [0.9, 0.2]
    for label, layers in (("طبقة خفية واحدة", ONE_HIDDEN), ("ثلاث طبقات خفية", THREE_HIDDEN)):
        result = forward(sample, layers, OUTPUT)
        probs = ", ".join(f"{p:.3f}" for p in result["probabilities"])
        print(f"  {label}: قرار={result['decision']} احتمالات=[{probs}] — {result['depth_label']}")
    print("الدرس: الطبقات تستخرج أجزاءً متتابعة؛ والعمق يغيّر الطريق لا الاسم فحسب.")


if __name__ == "__main__":
    main()
