#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 06 (الحلقة 3، 19:57) — البيانات والدقة: منحنى التعلم المتناقص.

الفيديو (الفصل الختامي في الوصف الرسمي): البيانات والتعلم — كيف يصبح
النموذج أكثر دقة؟ الخلفية القياسية: دقة الاختبار تصعد مع حجم التدريب
ثم تهبط عوائدها نحو هضبة — والبيانات المكررة بلا تنوع لا تضيف معلومة
مهما كبر العدد.

المختبر بمصنّف أقرب مركز (nearest centroid) على كتلتين غاوسيتين
ببذرة مثبتة:
  1. منحنى تعلم: دقة الاختبار عند أحجام تدريب 2/10/50/200/1000 —
     تصعد ثم تستقر قريبًا من السقف الذي تفرضه طبيعة الفئات نفسها.
  2. العدد بلا تنوع: 1000 نسخة مكررة من أربع نقاط تعطي مراكز مطابقة
     للأربع، فدقتها دقة الصغير لا دقة الألف — الكمية بلا تنوع وهم.

السر هنا: فضيلة البيانات متناقصة العوائد، والقيمة في التنوع الصحيح
الموسوم جيدًا لا في العدد وحده. لهذا تقاس المنحنيات قبل جمع المزيد.

التشغيل: python3 tools/neural_network_labs/lab06_data_curve.py
الحدود: عالم اصطناعي بسقف دقة أقل من 100% بطبيعة تداخل الكتلتين؛
نماذج الإنتاج منحنياتها أغنى (تمثيلات متعلمة) — الاتجاه هو الدرس.
"""

from __future__ import annotations

import random

# NEURAL_LAB06_DATA_CURVE — مرساة بوابة neural_network_engine (لا تحذف العلامة)
MARKER = "NEURAL_LAB06_DATA_CURVE"

CENTERS = {0: (-0.7, -0.7), 1: (0.7, 0.7)}
SIGMA = 1.1
TEST_SIZE = 400


def make_data(n_per_class: int, rng: random.Random):
    data = []
    for label, (cx, cy) in CENTERS.items():
        for _ in range(n_per_class):
            data.append(((rng.gauss(cx, SIGMA), rng.gauss(cy, SIGMA)), label))
    return data


TEST_DATA = make_data(TEST_SIZE // 2, random.Random(999))


def train_centroids(train):
    centroids = {}
    for label in CENTERS:
        members = [point for point, y in train if y == label]
        centroids[label] = (
            sum(p[0] for p in members) / len(members),
            sum(p[1] for p in members) / len(members),
        )
    return centroids


def accuracy(centroids, data=TEST_DATA) -> float:
    correct = 0
    for point, label in data:
        distances = {
            candidate: (point[0] - c[0]) ** 2 + (point[1] - c[1]) ** 2
            for candidate, c in centroids.items()
        }
        if min(distances, key=distances.get) == label:
            correct += 1
    return correct / len(data)


def learning_curve(sizes=(1, 5, 25, 100, 500)):
    """دقة الاختبار مقابل حجم التدريب (لكل فئة) ببذرة منفصلة لكل حجم."""
    rows = []
    for per_class in sizes:
        train = make_data(per_class, random.Random(42 + per_class))
        rows.append({"per_class": per_class, "accuracy": accuracy(train_centroids(train))})
    return rows


def repetition_trap():
    """1000 نسخة من 4 نقاط مقابل 1000 نقطة مميزة: التكرار لا يضيف معلومة."""
    base = make_data(2, random.Random(3))  # أربع نقاط مميزة فقط، 2 لكل فئة (بذرة ثابتة موثقة)
    repeated = base * 250  # 1000 سجل مكرر بلا معلومة جديدة
    unique_big = make_data(500, random.Random(8))
    repeated_acc = accuracy(train_centroids(repeated))
    unique_acc = accuracy(train_centroids(unique_big))
    return {"repeated_size": len(repeated), "repeated_accuracy": repeated_acc, "unique_size": len(unique_big), "unique_accuracy": unique_acc}


def demo():
    print("المختبر 06 — البيانات والدقة (19:57) منحنى التعلم وفخ التكرار")
    for row in learning_curve():
        print(f"  per_class={row['per_class']:>4}: test_accuracy={row['accuracy']:.3f}")
    trap = repetition_trap()
    print(f"  تكرار {trap['repeated_size']} سجلًا من نقاط قليلة: accuracy={trap['repeated_accuracy']:.3f}")
    print(f"  {trap['unique_size']} نقطة مميزة: accuracy={trap['unique_accuracy']:.3f}")
    print("الدرس: الدقة تصعد بالتنوع المفيد ثم تستقر — والنسخ المكررة عددٌ بلا معلومة.")


if __name__ == "__main__":
    demo()
