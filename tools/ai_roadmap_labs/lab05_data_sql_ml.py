#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 05 — بيانات تُسأل قبل أن تُعلَّم (07:00 الخطوة الثالثة · 08:19 الرابعة).

خطوتا الخريطة: تحليل البيانات وSQL، ثم Machine Learning. هذا
المختبر ينفّذهما مصغّرين على جدول واحد حقيقي:

  1. جدول متعلمين في sqlite3 قياسية (بلا خادم): ساعات Python ورياضيات
     ونتيجة اجتياز — ثم استعلامات مجابة فعليًّا: متوسط، شرط مركّب،
     تجميع حسب النتيجة.
  2. نموذج مصغّر (بيرسيبترون بلا اعتماديات) يتعلم من الجدول نفسه:
     من مثالين (ساعات) إلى توقع اجتياز — نقطة التحول المعلنة في
     الحلقة: من قواعد مكتوبة يدويًّا إلى تعلم من أمثلة موسومة.

(علامة التحقق: AI_ROADMAP_LAB05_DATA_SQL_ML)
(اختبارات unittest: tests/test_ai_roadmap_labs.py)
"""

from __future__ import annotations

import sqlite3

# (الاسم، ساعات Python، ساعات رياضيات، اجتاز؟) — بيانات تعليمية قابلة للفصل.
ROWS: list[tuple[str, int, int, int]] = [
    ("أحمد", 30, 25, 1),
    ("منى", 5, 5, 0),
    ("كريم", 40, 20, 1),
    ("سارة", 15, 5, 0),
    ("عمر", 25, 30, 1),
    ("لينا", 5, 15, 0),
    ("يوسف", 35, 15, 1),
    ("هدى", 25, 5, 0),
]


def build_db(rows: list[tuple[str, int, int, int]] = ROWS) -> sqlite3.Connection:
    conn = sqlite3.connect(":memory:")
    conn.execute(
        "CREATE TABLE learners (name TEXT, python_hours INTEGER, math_hours INTEGER, passed INTEGER)"
    )
    conn.executemany("INSERT INTO learners VALUES (?, ?, ?, ?)", rows)
    conn.commit()
    return conn


def average_python_hours(conn: sqlite3.Connection) -> float:
    row = conn.execute("SELECT AVG(python_hours) FROM learners").fetchone()
    return float(row[0])


def ready_learners(conn: sqlite3.Connection) -> int:
    """متعلمون جاهزون لخطوة النماذج بشرط مركّب: بايثون ورياضيات معًا."""
    row = conn.execute(
        "SELECT COUNT(*) FROM learners WHERE python_hours >= 20 AND math_hours >= 10"
    ).fetchone()
    return int(row[0])


def group_counts(conn: sqlite3.Connection) -> dict[int, int]:
    return {
        int(passed): int(count)
        for passed, count in conn.execute(
            "SELECT passed, COUNT(*) FROM learners GROUP BY passed"
        )
    }


def train_perceptron(rows: list[tuple[str, int, int, int]] = ROWS, epochs: int = 200, lr: float = 0.1) -> dict[str, object]:
    """بيرسيبترون على (python_hours, math_hours) بعد تطبيع بقسمة 50."""
    weights = [0.0, 0.0]
    bias = 0.0
    data = [((p / 50.0, m / 50.0), y) for _name, p, m, y in rows]
    for _ in range(epochs):
        for (x1, x2), target in data:
            score = weights[0] * x1 + weights[1] * x2 + bias
            predicted = 1 if score >= 0 else 0
            if predicted != target:
                delta = lr * (target - predicted)
                weights[0] += delta * x1
                weights[1] += delta * x2
                bias += delta
    correct = 0
    for (x1, x2), target in data:
        predicted = 1 if weights[0] * x1 + weights[1] * x2 + bias >= 0 else 0
        correct += int(predicted == target)
    return {
        "weights": weights,
        "bias": bias,
        "accuracy": correct / len(data),
        "train_size": len(data),
    }


def main() -> None:
    print("المختبر 05 — بيانات وSQL ونموذج (07:00 · 08:19)")
    conn = build_db()
    print(f"  صفوف الجدول: {conn.execute('SELECT COUNT(*) FROM learners').fetchone()[0]}")
    print(f"  متوسط ساعات Python (AVG): {average_python_hours(conn):.1f}")
    print(f"  جاهزون للنماذج (Python≥20 ورياضيات≥10): {ready_learners(conn)}")
    print(f"  التجميع حسب الاجتياز: {group_counts(conn)}")
    model = train_perceptron()
    weights = model["weights"]
    print(f"  بيرسيبترون: أوزان={[round(w, 3) for w in weights]} انحياز={model['bias']:.3f} دقة تدريب={model['accuracy']:.2f}")
    print("الدرس: اسأل جدولك أولًا بـSELECT، ثم علّم نموذجك من الأمثلة — الترتيب هو الخريطة.")


if __name__ == "__main__":
    main()
