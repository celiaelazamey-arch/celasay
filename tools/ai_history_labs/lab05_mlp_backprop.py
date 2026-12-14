#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 05 — الانتشار الخلفي (1986): الطبقة الخفية تكسر جدار XOR.

الفيديو يمرّ بـ«الشبكات العصبية» راجعةً بعد الشتاء. الخلفية القياسية أن
روملهارت وهينتون وويليامز (1986) عمّموا قاعدة روزنبلات على طبقات: مرّر
الخطأ عكسيًا (backpropagation) فيعرف كل وزن حصته من الذنب عبر سلسلة
التدرجات، فتتعلم الطبقات الوسيطة تمثيلات غير خطية بنفسها.

السر هنا: في المختبر 04 كان XOR مستحيلًا لأن مستقيمًا واحدًا لا يفصل
نقاطه. هنا أربع وحدات خفية بسigmoid تتعلم تمثيلًا وسيطًا («أيٌّ أو كلاهما؟»)
فيصبح الخرج خطيًا على التمثيل الجديد. لاحظ الأرقام نفسها: الوزن والخطأ
والتحديث — لكن الحصة من الخطأ تُحسب بسلسلة الضرب (قاعدة السلسلة).

التشغيل: python3 tools/ai_history_labs/lab05_mlp_backprop.py
الحدود: شبكة 2–4–1 على أربع نقاط فقط، بذرة عشوائية مثبتة (42)؛ النجاح هنا
إثبات مبدأ لا ادعاء تعميم. الخلفية التاريخية الكبيرة (GPU/بيانات) من العصر 9.
"""

from __future__ import annotations

import math
import random

# AIHIST_LAB05_MLP_BACKPROP — مرساة بوابة ai_history_engine (لا تحذف العلامة)
MARKER = "AIHIST_LAB05_MLP_BACKPROP"

XOR_DATA = [((0.0, 0.0), 0.0), ((0.0, 1.0), 1.0), ((1.0, 0.0), 1.0), ((1.0, 1.0), 0.0)]


def sigmoid(z: float) -> float:
    if z >= 0:
        return 1.0 / (1.0 + math.exp(-z))
    e = math.exp(z)
    return e / (1.0 + e)


class TinyMLP:
    """شبكة 2–h–1 بأوزان عشوائية البذرة، تدريب انتقائي (SGD) بالانتشار الخلفي."""

    def __init__(self, hidden: int = 4, seed: int = 42) -> None:
        rng = random.Random(seed)
        self.w1 = [[rng.uniform(-1.0, 1.0) for _ in range(2)] for _ in range(hidden)]
        self.b1 = [rng.uniform(-1.0, 1.0) for _ in range(hidden)]
        self.w2 = [rng.uniform(-1.0, 1.0) for _ in range(hidden)]
        self.b2 = rng.uniform(-1.0, 1.0)
        self.hidden = hidden

    def forward(self, inputs):
        hidden_out = [
            sigmoid(sum(w * x for w, x in zip(self.w1[j], inputs)) + self.b1[j])
            for j in range(self.hidden)
        ]
        out = sigmoid(sum(w * h for w, h in zip(self.w2, hidden_out)) + self.b2)
        return hidden_out, out

    def predict(self, inputs) -> float:
        return self.forward(inputs)[1]

    def train(self, data=XOR_DATA, epochs: int = 6000, lr: float = 0.8):
        """دورات كاملة على البيانات الأربع؛ تعيد تاريخ متوسط الخطأ التربيعي."""
        history = []
        for _ in range(epochs):
            total_loss = 0.0
            for inputs, target in data:
                hidden_out, out = self.forward(inputs)
                total_loss += (out - target) ** 2
                # دلتا الخرج ثم دلتا الخفية بسلسلة التدرجات (قلب الانتشار)
                delta_out = (out - target) * out * (1.0 - out)
                delta_hidden = [
                    delta_out * self.w2[j] * hidden_out[j] * (1.0 - hidden_out[j])
                    for j in range(self.hidden)
                ]
                for j in range(self.hidden):
                    self.w2[j] -= lr * delta_out * hidden_out[j]
                    for k in range(2):
                        self.w1[j][k] -= lr * delta_hidden[j] * inputs[k]
                    self.b1[j] -= lr * delta_hidden[j]
                self.b2 -= lr * delta_out
            history.append(total_loss / len(data))
        return history

    def loss(self, data=XOR_DATA) -> float:
        return sum((self.predict(x) - y) ** 2 for x, y in data) / len(data)


def demo():
    net = TinyMLP(hidden=4, seed=42)
    before = net.loss()
    history = net.train()
    after = net.loss()
    print("المختبر 05 — انتشار خلفي: نفس XOR الذي هزم الطبقة الواحدة (المختبر 04)")
    print(f"MSE before={before:.4f} after={after:.6f} (epochs={len(history)})")
    for inputs, target in XOR_DATA:
        print(f"  {inputs} target={int(target)} predicted={net.predict(inputs):.3f}")
    assert after < 0.02
    assert all(round(net.predict(x)) == int(y) for x, y in XOR_DATA)
    print("الدرس: الطبقة الخفية لم تُبرمج — تعلّمت تمثيلًا وسيطًا لأن الخطأ وصلها بالتدرجات.")


if __name__ == "__main__":
    demo()
