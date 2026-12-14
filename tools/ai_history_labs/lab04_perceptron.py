#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 04 — البيرسيبترون (روزنبلات، 1957) وحدّ الطبقة الواحدة.

الفيديو: افتتح بتقرير يوليو 1958 عن آلة يُتوقّع لها المشي والكلام والوعي
وهي تتعلم تمييز أنماط بصرية بسيطة — ثم شرح روزنبلات: أخطئ فعدّل الأوزان
بمقدار الخطأ وكرّر، فتتعلم الآلة أنماطًا لم تُكتب لها قواعدها. لكن الفيديو
يشدّد: مشكلات تبدو بسيطة تعجز عنها الطبقة الواحدة.

السر هنا: التحديث بالخطأ (error-driven update) — البرنامج لا يُكتب بل
يُدرَّب. والمختبر يُظهر الوجهين بأمانة: AND وOR يتقاربان بسرعة، بينما XOR
يدور في خطأ لا ينتهي مهما طال التدريب، لأن نقاطه غير قابلة للفصل بخط.

التشغيل: python3 tools/ai_history_labs/lab04_perceptron.py
الحدود: بيانات ثنائية مصغرة وترتيب ثابت (حتمي بلا عشوائية). فشل XOR هنا
نتيجة بنيوية للطبقة الواحدة لا نقص تدريب — ولهذا بذرة المختبر التالي.
"""

from __future__ import annotations

# AIHIST_LAB04_PERCEPTRON — مرساة بوابة ai_history_engine (لا تحذف العلامة)
MARKER = "AIHIST_LAB04_PERCEPTRON"

AND_DATA = [((0, 0), 0), ((0, 1), 0), ((1, 0), 0), ((1, 1), 1)]
OR_DATA = [((0, 0), 0), ((0, 1), 1), ((1, 0), 1), ((1, 1), 1)]
XOR_DATA = [((0, 0), 0), ((0, 1), 1), ((1, 0), 1), ((1, 1), 0)]


class Perceptron:
    """بيرسيبترون كلاسيكي: أوزان صفرية البدء، تحديث بالخطأ فقط."""

    def __init__(self, n_inputs: int, learning_rate: float = 1.0) -> None:
        self.weights = [0.0] * n_inputs
        self.bias = 0.0
        self.learning_rate = learning_rate

    def predict(self, inputs) -> int:
        score = sum(w * x for w, x in zip(self.weights, inputs)) + self.bias
        return 1 if score >= 0 else 0

    def train(self, data, max_epochs: int = 100):
        """يدرّب حتى صفر خطأ أو نفاد الدورات؛ يعيد (تقارب؟، دورات، أخطاء/دورة)."""
        errors_per_epoch = []
        for epoch in range(1, max_epochs + 1):
            errors = 0
            for inputs, target in data:
                guess = self.predict(inputs)
                if guess != target:
                    errors += 1
                    delta = self.learning_rate * (target - guess)
                    self.weights = [w + delta * x for w, x in zip(self.weights, inputs)]
                    self.bias += delta
            errors_per_epoch.append(errors)
            if errors == 0:
                return True, epoch, errors_per_epoch
        return False, max_epochs, errors_per_epoch

    def accuracy(self, data) -> float:
        correct = sum(1 for inputs, target in data if self.predict(inputs) == target)
        return correct / len(data)


def demo():
    print("المختبر 04 — البيرسيبترون يتعلم من الخطأ… حتى جداره البنيوي (XOR)")
    for name, data in (("AND", AND_DATA), ("OR", OR_DATA)):
        model = Perceptron(2)
        converged, epochs, history = model.train(data)
        print(f"{name}: converged={converged} epochs={epochs} weights={model.weights} bias={model.bias}")
        assert converged
    stubborn = Perceptron(2)
    converged, epochs, history = stubborn.train(XOR_DATA, max_epochs=200)
    print(
        f"XOR: converged={converged} epochs={epochs} final-accuracy={stubborn.accuracy(XOR_DATA):.2f} "
        f"first-errors={history[:6]} last-errors={history[-3:]}"
    )
    assert not converged
    print("الدرس: لا مزيد من الدورات ينقذ طبقة واحدة أمام XOR — المشكلة تمثيل لا صبر.")


if __name__ == "__main__":
    demo()
