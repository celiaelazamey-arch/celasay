#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 04 — الرياضيات الثلاث في بايثون (05:11 الخطوة الأولى · 06:07 Python).

الحلقة تضع الرياضيات أولًا (جبر خطي، تفاضل وتكامل، إحصاء واحتمالات)
ثم Python ثانيًا. هذا المختبر يدمجهما كما يفعل المتعلم: كل فرع
رياضي دالة بايثون صغيرة محسوبة بأرقام مُتحقق منها:

  1. الجبر الخطي: ضرب نقطي ومصفوفة×متجه — وهي بالضبط عملية العصبونة
     (مجموع موزون) التي بناها المسار الأول في هذا النظام.
  2. التفاضل: مشتقة عددية ونزول تدرج على (x−3)² يقترب من 3 —
     قلبُ «كيف تتعلم الشبكة» في المسار الثاني.
  3. الاحتمالات: توقع (expected value) وقاعدة بايز بمثال سمعي معروف.

(علامة التحقق: AI_ROADMAP_LAB04_MATH_TOOLKIT)
(اختبارات unittest: tests/test_ai_roadmap_labs.py)
"""

from __future__ import annotations

from typing import Callable


def dot(left: list[float], right: list[float]) -> float:
    if len(left) != len(right):
        raise ValueError("dot operands must share a length")
    return sum(a * b for a, b in zip(left, right))


def matvec(matrix: list[list[float]], vector: list[float]) -> list[float]:
    return [dot(row, vector) for row in matrix]


def neuron_sum(weights: list[float], inputs: list[float], bias: float = 0.0) -> float:
    """عملية العصبونة الواحدة: مجموع موزون + انحياز (جبر خطي في ثوب شبكة)."""
    return dot(weights, inputs) + bias


def numeric_derivative(func: Callable[[float], float], x: float, h: float = 1e-6) -> float:
    return (func(x + h) - func(x)) / h


def gradient_descent_quadratic(steps: int = 40, lr: float = 0.1, start: float = 0.0) -> float:
    """نزول على f(x)=(x−3)² من start: يصل حيث المشتقة صفر."""
    x = start
    for _ in range(steps):
        x -= lr * 2.0 * (x - 3.0)
    return x


def expected_value(distribution: dict[float, float]) -> float:
    return sum(value * prob for value, prob in distribution.items())


def bayes(prior: float, likelihood: float, evidence_rate: float) -> float:
    """P(A|B) = P(B|A)·P(A) / P(B)"""
    if evidence_rate <= 0:
        raise ValueError("evidence rate must be positive")
    return likelihood * prior / evidence_rate


def main() -> None:
    print("المختبر 04 — الرياضيات الثلاث (05:11 · 06:07)")
    print(f"  جبر خطي: dot([1,2,3],[4,5,6]) = {dot([1, 2, 3], [4, 5, 6]):.0f}")
    print(f"  جبر خطي: matvec([[1,2],[3,4]],[5,6]) = {matvec([[1, 2], [3, 4]], [5, 6])}")
    print(f"  عصبونة: neuron_sum([2,-1],[3,4],0.5) = {neuron_sum([2, -1], [3, 4], 0.5):.1f}")
    quad = lambda x: x * x  # noqa: E731
    print(f"  تفاضل: مشتقة x² عند 2 ≈ {numeric_derivative(quad, 2.0):.5f} (النظرية: 4)")
    print(f"  تفاضل: نزول التدرج على (x−3)² بعد 40 خطوة من 0 ← {gradient_descent_quadratic():.4f} (الهدف: 3)")
    print(f"  احتمال: توقع {expected_value({200.0: 0.9, -50.0: 0.1}):.0f} لقيمة 200 باحتمال .9 و−50 بعشر")
    posterior = bayes(prior=0.5, likelihood=0.9, evidence_rate=0.5)
    print(f"  احتمال: بايز (أولية .5، إصابة .9، انتشار .5) ← {posterior:.2f}")
    print("الدرس: ثلاث أدوات رياضية، كلٌّ منها أسطر بايثون — ليست بوابة غامضة بل عدة عمل.")


if __name__ == "__main__":
    main()
