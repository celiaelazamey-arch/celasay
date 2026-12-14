#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 03 (الحلقة 3، 08:46) — كيف تعمل الشبكة: أمامًا طبقة بعد طبقة.

الفيديو (فصل 08:46 في الوصف الرسمي): كيف تعمل الشبكات العصبية
الاصطناعية؟ الخلفية القياسية: مدخل يمر بطبقات من وحدات بأوزان وانحيازات
وتنشيط (sigmoid)، فتتشكل تمثيلات وسيطة، ثم مخرجات احتمالية. هذا المختبر
يفتح صندوق التمرير الأمامي (forward pass) طبقة طبقة على شبكة 3–3–3
بأوزان يدوية معلنة، لنفس مصنّفات الحلقة الافتتاحية.

السر هنا: لا «سحر» في أي طبقة مفردة — كل وحدة تحسب مجموعًا موزونًا
وتنشّطه، والعجب في التسلسل: كاشف عجلات وكاشف أرجل وكاشف سرعة في الخفية،
ثم قرار يجمع كشوفها. قارن مدخلين يختلفان في سمة واحدة لترى الخفية تقلب
القرار — التمثيل الوسيط هو «الفهم» الهندسي الوحيد هنا.

التشغيل: python3 tools/neural_network_labs/lab03_forward_pass.py
المتطلبات: مختبرا الجزء الأول lab01 (العصبونة) وlab05 (شبكة متعلمة).
الحدود: أوزان مكتوبة يدويًا لغرض تتبع الحساب؛ الشبكات الحقيقية تتعلم
أوزانها وطبقاتها أعمق بكثير.
"""

from __future__ import annotations

import math

# NEURAL_LAB03_FORWARD_PASS — مرساة بوابة neural_network_engine (لا تحذف العلامة)
MARKER = "NEURAL_LAB03_FORWARD_PASS"

FEATURES = ("wheels", "legs", "speed")
HIDDEN_UNITS = ("wheel_detector", "legs_detector", "speed_detector")
CLASSES = ("pedestrian", "cyclist", "person_with_bike")

# أوزان يدوية معلنة: [مدخل(عجلات، أرجل، سرعة)] لكل وحدة خفية
W1 = [
    [2.0, 0.0, 0.0],   # wheel_detector
    [0.0, 2.0, 0.0],   # legs_detector
    [0.0, 0.0, 2.0],   # speed_detector
]
B1 = [-1.0, -1.0, -1.0]
# مخرجات: [pedestrian, cyclist, person_with_bike] فوق (عجلة/أرجل/سرعة)
W2 = [
    [-1.0, 2.0, 0.0],   # pedestrian: أرجل بلا عجلات
    [2.0, -1.0, 0.5],   # cyclist: عجلات وسرعة ضد الأرجل الواقفة
    [1.8, 1.8, -1.0],   # both: العلامتان معًا ولا سرعة انزلاق
]
B2 = [0.0, 0.0, -0.8]


def sigmoid(z: float) -> float:
    if z >= 0:
        return 1.0 / (1.0 + math.exp(-z))
    e = math.exp(z)
    return e / (1.0 + e)


def softmax(logits):
    peak = max(logits)
    exps = [math.exp(v - peak) for v in logits]
    total = sum(exps)
    return [v / total for v in exps]


def forward_pass(inputs):
    """تمريرة أمامية كاملة مع كشف الطبقات: مدخل، خفية، لوجيتات، احتمالات، قرار."""
    if len(inputs) != 3:
        raise ValueError("expected 3 features: wheels, legs, speed")
    hidden_pre = [sum(w * x for w, x in zip(W1[j], inputs)) + B1[j] for j in range(3)]
    hidden = [sigmoid(z) for z in hidden_pre]
    logits = [sum(w * h for w, h in zip(W2[c], hidden)) + B2[c] for c in range(3)]
    probs = softmax(logits)
    decision = CLASSES[max(range(3), key=lambda c: probs[c])]
    return {
        "input": tuple(inputs),
        "hidden_pre_activation": hidden_pre,
        "hidden": hidden,
        "logits": logits,
        "probabilities": probs,
        "decision": decision,
    }


CASES = {
    "pedestrian-like": (0.1, 0.9, 0.2),
    "cyclist-like": (0.9, 0.3, 0.9),
    "person-with-bike": (0.6, 0.7, 0.3),
}


def demo():
    print("المختبر 03 — التمرير الأمامي طبقة طبقة (08:46 كيف تعمل الشبكات)")
    for name, inputs in CASES.items():
        result = forward_pass(inputs)
        hidden = {u: round(v, 2) for u, v in zip(HIDDEN_UNITS, result["hidden"])}
        probs = {c: round(p, 2) for c, p in zip(CLASSES, result["probabilities"])}
        print(f"  {name} {inputs}")
        print(f"    hidden={hidden}")
        print(f"    probs={probs} ⟹ decision={result['decision']}")
        assert abs(sum(result["probabilities"]) - 1.0) < 1e-9
    print("الدرس: كل طبقة حساب تافه؛ العجب تسلسلها — والتمثيلات الوسيطة هي موضع القرار كله.")


if __name__ == "__main__":
    demo()
