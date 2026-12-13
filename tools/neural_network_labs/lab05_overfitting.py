#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 05 (الحلقة 3، 18:29) — لماذا تخطئ النماذج؟ الإفراط في التلاؤم.

الفيديو (فصل 18:29 في الوصف الرسمي): لماذا تخطئ نماذج الذكاء الاصطناعي؟
السبب المركزي القابل للمختبر: النموذج يحفظ بيانات تدريبه (overfitting)
فيصغر خطأ التدريب ويكبر خطأ العالم الحقيقي. ومثاله في قصة الافتتاح:
نظام تعلّم «المشاة في الممر» فانهار أمام مشاة بعجلة خارج الممر — حدود
محفوظة لا مفهوم مفهوم. والعلاج القياسي: قِس على مجموعة اختبار لم
يتدرب عليها أحد، ولا تكافئ الحفظ.

المختبر: ملاءمة كثيرات حدود بدرجات 1 و3 و9 على عينات من sin(x) مع
ضجيج حتمي، ثم القياس على عينات عالمٍ منفصلة (إزاحة ربعية). التوقع
المبرهن بالمخرجات: الثانية (overfit) تدربها الأفضل واختبارها الأسوأ.

التشغيل: python3 tools/neural_network_labs/lab05_overfitting.py
الحدود: عالم اصطناعي أحادي البعد بلا تعقيد بيانات حقيقية؛ أسباب
الأخطاء أوسع من التلاؤم المفرط (توسيم وهندسة حساسات وبشر) وهذا
المختبر يثبّت سببه المركزي لا كل الأسباب.
"""

from __future__ import annotations

import math
import random

# NEURAL_LAB05_OVERFITTING — مرساة بوابة neural_network_engine (لا تحذف العلامة)
MARKER = "NEURAL_LAB05_OVERFITTING"


def _sample(xs, seed: int):
    """عينات من sin(x) بضجيج غاوسي مستقل لكل مجموعة (بذرة مثبتة).

    الاستقلال جوهري: لو كان الضجيج دالة مشتركة في x لتعلمته الدرجة
    العالية بصدقٍ هذه المرة؛ والضجيج المستقل في الاختبار هو ما يكشف
    الحفظ: ما حُفظ من تدريبٍ لا يعيش في عالمٍ آخر.
    """
    rng = random.Random(seed)
    return [(x, math.sin(x) + rng.gauss(0.0, 0.35)) for x in xs]


TRAIN_XS = [-3.0 + 0.5 * i for i in range(13)]
TEST_XS = [-2.75 + 0.5 * i for i in range(12)]  # عالم منفصل: مواضع وضجيج لم يُدرَّبا
TRAIN = _sample(TRAIN_XS, seed=5)
TEST = _sample(TEST_XS, seed=6)


def _solve(matrix, vector):
    """حل نظام خطي بحذف غاوس مع محاور جزئية (معادلات طبيعية)."""
    n = len(vector)
    aug = [row[:] + [vector[i]] for i, row in enumerate(matrix)]
    for col in range(n):
        pivot = max(range(col, n), key=lambda r: abs(aug[r][col]))
        if abs(aug[pivot][col]) < 1e-12:
            raise ValueError("singular system")
        aug[col], aug[pivot] = aug[pivot], aug[col]
        for row in range(col + 1, n):
            factor = aug[row][col] / aug[col][col]
            for c in range(col, n + 1):
                aug[row][c] -= factor * aug[col][c]
    solution = [0.0] * n
    for i in range(n - 1, -1, -1):
        known = sum(aug[i][j] * solution[j] for j in range(i + 1, n))
        solution[i] = (aug[i][n] - known) / aug[i][i]
    return solution


def fit_poly(data, degree: int):
    """ملاءمة كثير حدود بالمعادلات الطبيعية؛ يعيد المعاملات."""
    size = degree + 1
    normal = [[0.0] * size for _ in range(size)]
    rhs = [0.0] * size
    for x, y in data:
        powers = [x**p for p in range(size)]
        for i in range(size):
            rhs[i] += powers[i] * y
            for j in range(size):
                normal[i][j] += powers[i] * powers[j]
    return _solve(normal, rhs)


def predict_poly(coeffs, x: float) -> float:
    return sum(c * x**p for p, c in enumerate(coeffs))


def rmse(coeffs, data) -> float:
    return math.sqrt(sum((predict_poly(coeffs, x) - y) ** 2 for x, y in data) / len(data))


def compare_degrees(degrees=(1, 3, 9)):
    """جدول الدرجات: خطأ تدريب وخطأ اختبار — انعكاس التلاؤم المفرط بالأرقام."""
    rows = []
    for degree in degrees:
        coeffs = fit_poly(TRAIN, degree)
        rows.append(
            {
                "degree": degree,
                "train_rmse": rmse(coeffs, TRAIN),
                "test_rmse": rmse(coeffs, TEST),
            }
        )
    return rows


def demo():
    print("المختبر 05 — لماذا تخطئ النماذج؟ (18:29) الإفراط في التلاؤم بالأرقام")
    rows = compare_degrees()
    for row in rows:
        print(f"  degree={row['degree']}: train_rmse={row['train_rmse']:.3f} test_rmse={row['test_rmse']:.3f}")
    print("الدرس: الأعلى درجة يحفظ التدريب ويخسر العالم — قِس حيث سيعيش النموذج لا حيث تدرب.")


if __name__ == "__main__":
    demo()
