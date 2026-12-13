#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 04 (الحلقة 3، 12:46 + 17:24) — كيف تتعلم، وبأي إشارة؟

الفيديو: فصل كيف تتعلم الشبكات (12:46) ثم أنواع التعلم (17:24). الخلفية
القياسية للثلاثية: خاضع بإشراف (supervised) بأوسمة صحيحة تُقاس عليها
الخسارة، وغير خاضع (unsupervised) بلا أوسمة فيُكتشف البنيان (تجميع)،
ومعزز (reinforcement) بمكافأة من بيئة تتأخر وتتقلب. هذا المختبر يبني
الثلاثة مصغّرة حتمية البذرة:

  1. خاضع: بيرسيبترون على نقاط موسومة حتى الدقة الكاملة.
  2. غير خاضع: k-means على نقاط بلا أوسمة — مجموعتان تنبثقان من البنية.
  3. معزز: عصابة (bandit) بثلاثة أذرع بمكافآت مختلفة الاحتمالات،
     يستكشف ثم يستغل حتى يستقر على الأفضل.

السر هنا: الفرق في إشارة التعلم لا في الشبكة: وسمٌ مسبق، بنيانٌ هامد،
مكافأةٌ متأخرة. النماذج الحديثة تجمع الثلاث (تدريب خاضع ثم ضبط معزز)
وهذا المختبر لا يدّعيه — كل طريقة وحدها مرآة للأخرى.

التشغيل: python3 tools/neural_network_labs/lab04_learning_types.py
المتطلبات: مختبر الجزء الأول lab04/lab05 (الاعتماد على إشارة الخطأ).
الحدود: أمثلة ألعاب مصغّرة؛ بيئات التعزيز الحقيقية متسلسلة القرارات
لا أذرعًا مستقلة، وk-means يفترض البنية التي يبحث عنها جزئيًا.
"""

from __future__ import annotations

import random

# NEURAL_LAB04_LEARNING_TYPES — مرساة بوابة neural_network_engine (لا تحذف العلامة)
MARKER = "NEURAL_LAB04_LEARNING_TYPES"


def train_supervised(points=(((0.0, 0.0), 0), ((0.0, 1.0), 0), ((1.0, 0.0), 1), ((1.0, 1.0), 1)), max_epochs=50):
    """خاضع: بيرسيبترون بأوسمة — خطأ التوقع شعار التدريب حتى الصفر."""
    weights = [0.0, 0.0]
    bias = 0.0
    for epoch in range(1, max_epochs + 1):
        errors = 0
        for (x, y), label in points:
            score = weights[0] * x + weights[1] * y + bias
            guess = 1 if score >= 0 else 0
            if guess != label:
                errors += 1
                delta = label - guess
                weights[0] += delta * x
                weights[1] += delta * y
                bias += delta
        if errors == 0:
            return {"weights": weights, "bias": bias, "epochs": epoch, "accuracy": 1.0}
    return {"weights": weights, "bias": bias, "epochs": max_epochs, "accuracy": 0.0}


def kmeans(points, k=2, iterations=20):
    """غير خاضع: k-means ببذرة أول نقطتين — بلا أي وسم في المدخل."""
    centers = [points[0], points[k - 1]] if k > 1 else [points[0]]
    centers = list(centers)
    assignment = [0] * len(points)
    for _ in range(iterations):
        new_assignment = []
        for point in points:
            distances = [(point[0] - c[0]) ** 2 + (point[1] - c[1]) ** 2 for c in centers]
            new_assignment.append(min(range(k), key=lambda j: distances[j]))
        if new_assignment == assignment and _ > 0:
            assignment = new_assignment
            break
        assignment = new_assignment
        for j in range(k):
            members = [p for p, a in zip(points, assignment) if a == j]
            if members:
                centers[j] = (
                    sum(p[0] for p in members) / len(members),
                    sum(p[1] for p in members) / len(members),
                )
    return centers, assignment


CLUSTER_POINTS = [
    (0.0, 0.0), (0.2, 0.1), (-0.1, 0.2), (0.1, -0.1),
    (3.0, 3.0), (3.2, 2.9), (2.8, 3.1), (3.1, 3.2),
]


class Bandit:
    """معزز مصغّر: ثلاثة أذرع باحتمالات مكافأة (0.2, 0.8, 0.5)، ε-greedy."""

    TRUE_REWARDS = (0.2, 0.8, 0.5)

    def __init__(self, seed=3, epsilon=0.1, lr=0.1):
        self.rng = random.Random(seed)
        self.epsilon = epsilon
        self.lr = lr
        self.q = [0.0, 0.0, 0.0]
        self.pulls = [0, 0, 0]

    def step(self):
        if self.rng.random() < self.epsilon:
            arm = self.rng.randrange(3)
        else:
            arm = max(range(3), key=lambda a: self.q[a])
        reward = 1 if self.rng.random() < self.TRUE_REWARDS[arm] else 0
        self.q[arm] += self.lr * (reward - self.q[arm])
        self.pulls[arm] += 1
        return arm, reward

    def run(self, pulls=300):
        rewards = [self.step()[1] for _ in range(pulls)]
        return {
            "q_values": list(self.q),
            "pulls": list(self.pulls),
            "greedy_arm": max(range(3), key=lambda a: self.q[a]),
            "avg_reward_last_50": sum(rewards[-50:]) / 50,
        }


def demo():
    print("المختبر 04 — ثلاث إشارات تعلم (12:46 كيف تتعلم · 17:24 أنواعها)")
    supervised = train_supervised()
    print(f"  خاضع: accuracy={supervised['accuracy']} epochs={supervised['epochs']} weights={supervised['weights']}")
    centers, assignment = kmeans(CLUSTER_POINTS)
    rounded = [(round(x, 1), round(y, 1)) for x, y in centers]
    print(f"  غير خاضع: centers={rounded} assignment={assignment}")
    bandit = Bandit(seed=3).run()
    print(f"  معزز: q={[round(v, 2) for v in bandit['q_values']]} pulls={bandit['pulls']} greedy={bandit['greedy_arm']}")
    print("الدرس: وسمٌ مسبق، بنيانٌ مكتشف، مكافأةٌ متأخرة — ثلاث إشارات، ثلاث طرق تعلم مختلفة.")


if __name__ == "__main__":
    demo()
