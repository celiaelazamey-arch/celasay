#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 02 (الحلقة 3، 00:00 + 14:18) — الرؤية تصنيفًا والقرار احتمالًا.

الفيديو يفتتح بحادثة 18 مارس 2018: سيارة أوبر رصدت عابرة بعجلة لكنها لم
تعرف أهي مشاة أم دراجة أم دراجة تشد إنسانًا، فترددت بين الفئات ولم
تحسم — والفصل 14:18 يشرح كيف تتخذ الشبكة قرارها: احتمالات فوق الفئات
ثم اختيار الأعلى (argmax).

السر هنا: القرار اسم واحد يختبئ خلفه توزيع كامل. إن قرأت التوزيع رأيت
التردد: مدخل في منتصف الفئات (إنسان بعجلته خارج الممر) يوزع احتمالاته
فيختلط الحكم. والعلاج الهندسي الأول أن تعلن المنظومة «لا أعرف» حين
يُهبط أعلى احتمال تحت عتبة أمان — الامتناع قرار أيضًا.

التشغيل: python3 tools/neural_network_labs/lab02_seeing_classifier.py
الحدود: مصنّف مراكز مصغّر بسمتين تعليميتين (أدلة العجلات والأرجل)؛ لا
خصائص بصر حقيقية ولا إعادة بناء لمنطق سيارة أوبر الفعلي. درسُه الاحتمال
والعتبة لا الحادثة نفسها.
"""

from __future__ import annotations

import math

# NEURAL_LAB02_SEEING_CLASSIFIER — مرساة بوابة neural_network_engine (لا تحذف العلامة)
MARKER = "NEURAL_LAB02_SEEING_CLASSIFIER"

CLASSES = ("pedestrian", "cyclist", "person_with_bike")
# (دليل العجلات، دليل الأرجل) — مراكز الفئات في فضاء السمتين
PROTOTYPES = {
    "pedestrian": (0.10, 0.90),
    "cyclist": (0.90, 0.25),
    "person_with_bike": (0.50, 0.50),
}
TEMPERATURE = 0.15
DEFAULT_THRESHOLD = 0.55


def probabilities(features):
    """احتمالات الفئات: softmax على سالب مربع المسافة إلى كل مركز/حرارة."""
    scores = {
        label: -((features[0] - px) ** 2 + (features[1] - py) ** 2) / TEMPERATURE
        for label, (px, py) in PROTOTYPES.items()
    }
    peak = max(scores.values())
    exps = {label: math.exp(score - peak) for label, score in scores.items()}
    total = sum(exps.values())
    return {label: value / total for label, value in exps.items()}


def classify(features, threshold=DEFAULT_THRESHOLD):
    """(قرار، احتمالات): القرار أعلى احتمال، أو None (امتناع) دون العتبة."""
    probs = probabilities(features)
    best = max(probs, key=lambda label: probs[label])
    if probs[best] < threshold:
        return None, probs
    return best, probs


# مجموعة اختبار معنونة يدويًا حول المراكز (سمات، حقيقة)
LABELED = [
    ((0.12, 0.88), "pedestrian"),
    ((0.05, 0.95), "pedestrian"),
    ((0.18, 0.80), "pedestrian"),
    ((0.88, 0.22), "cyclist"),
    ((0.95, 0.30), "cyclist"),
    ((0.80, 0.28), "cyclist"),
    ((0.50, 0.52), "person_with_bike"),
    ((0.46, 0.48), "person_with_bike"),
    ((0.55, 0.45), "person_with_bike"),
]


def confusion_report(samples=LABELED, threshold=DEFAULT_THRESHOLD):
    """مصفوفة التباس: الصف حقيقة والعمود قرار (None = امتناع)."""
    matrix = {true: {pred: 0 for pred in (*CLASSES, None)} for true in CLASSES}
    correct = 0
    for features, true_label in samples:
        decision, _ = classify(features, threshold)
        matrix[true_label][decision] += 1
        if decision == true_label:
            correct += 1
    return matrix, correct / len(samples)


def boundary_flip_demo():
    """نقطتان قريبتان على جانبي حد القرار: قراران مختلفان (هشاشة الحدود)."""
    left, _ = classify((0.30, 0.80))
    right, _ = classify((0.42, 0.68))
    return left, right


def demo():
    print("المختبر 02 — يرى لكنه لا يفهم؟ (00:00) والقرار احتمالًا (14:18)")
    cases = {
        "مشاة واضحة": (0.10, 0.85),
        "دراجة واضحة": (0.85, 0.25),
        "إنسان بدارجته (مركز فئته)": (0.50, 0.50),
        "على حد الفئات (تردد)": (0.35, 0.75),
    }
    for name, features in cases.items():
        decision, probs = classify(features)
        pretty = {k: round(v, 2) for k, v in probs.items()}
        print(f"  {name}: decision={decision} probs={pretty}")
    matrix, accuracy = confusion_report()
    print(f"مصفوفة الالتباس ({len(LABELED)} عينات اختبار موسومة): accuracy={accuracy:.2f}")
    for true_label, row in matrix.items():
        print(f"  true={true_label}: {row}")
    left, right = boundary_flip_demo()
    print(f"نقطتان متقاربتان: (0.30,0.80)⟹{left} مقابل (0.42,0.68)⟹{right}")
    print("الدرس: القرار argmax فوق توزيع؛ وعتبة الامتناع تحوّل التردد إلى سلوك آمن معلن.")


if __name__ == "__main__":
    demo()
