#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 07 — الانتباه (المحوّل، 2017): الصلة تُحسب لا تُكتب.

الفيديو يختم الرحلة بظهور ChatGPT ويسأل: هل تفهم الآلة؟ الخلفية القياسية
أن بنية المحوّل (Vaswani وآخرون، 2017) استبدلت التسلسل القسري بآلية
الانتباه: كل رمز يستعلم (Q) عما في السياق، ويقارن استعلامه بمفاتيح (K)
الرموز الأخرى، فيأخذ من قيَمها (V) بنسب صدورها من أوجه الشبه — مقسومة
على جذر البعد كي لا تنفجر الأسيّات.

السر هنا: الانتباه = أوزان صلة ديناميكية تُولد في كل طبقة من المحتوى
نفسه. لاحظ في المخرجات أن سطر الاحتمالات لكل رمز مجموعه 1، وأن الرمز
السببي (causal mask) لا يرى المستقبل — وهذان قيدان هندسيان لا زخرفة.

التشغيل: python3 tools/ai_history_labs/lab07_attention.py
الحدود: متجهات تضمين يدوية صغيرة وQ=K=V=التضمين نفسه لقطة تعليمية واحدة؛
المحوّل الحقيقي يتعلم مصفوفات الإسقاط هذه عبر طبقات ورؤوس متعددة.
نحن نشرح الرياضة لا ندّعي النموذج.
"""

from __future__ import annotations

import math

# AIHIST_LAB07_ATTENTION — مرساة بوابة ai_history_engine (لا تحذف العلامة)
MARKER = "AIHIST_LAB07_ATTENTION"


def softmax(scores):
    peak = max(scores)
    exps = [math.exp(s - peak) for s in scores]
    total = sum(exps)
    return [e / total for e in exps]


def attention(queries, keys, values, causal=False):
    """انتباه مصغّر: softmax(QKᵀ/√d)·V. يعيد (المخرجات، مصفوفة الأوزان)."""
    if not queries:
        return [], []
    dim = len(queries[0])
    scale = math.sqrt(dim)
    weights = []
    outputs = []
    for i, q in enumerate(queries):
        scores = []
        for j, k in enumerate(keys):
            if causal and j > i:
                scores.append(float("-inf"))
            else:
                scores.append(sum(a * b for a, b in zip(q, k)) / scale)
        probs = softmax(scores)
        weights.append(probs)
        out_dim = len(values[0])
        outputs.append([sum(probs[j] * values[j][d] for j in range(len(keys))) for d in range(out_dim)])
    return outputs, weights


# تضمينات يدوية مقصودة: البعد الثاني «فعل تعلّم»، الثالث «فاعل آلة» تقريبًا
TOKENS = ["الآلة", "تتعلم", "من", "الأمثلة", "والخطأ"]
EMBEDDINGS = [
    [0.9, 0.1, 1.0],   # الآلة: فاعل
    [0.2, 1.0, 0.3],   # تتعلم: فعل
    [0.1, 0.1, 0.1],   # من: ربط
    [0.3, 0.6, 0.2],   # الأمثلة: مفعول التعلم
    [0.4, 0.5, 0.2],   # والخطأ: شريك التعلم
]


def demo():
    outputs, weights = attention(EMBEDDINGS, EMBEDDINGS, EMBEDDINGS)
    print("المختبر 07 — الانتباه: كل رمز يوزّع وزنه على السياق بحسب الصلة المحسوبة")
    for token, row in zip(TOKENS, weights):
        top = max(range(len(row)), key=lambda j: row[j])
        print(f"  {token}: مجموع الأوزان={sum(row):.3f} أثقل صلة ⟹ {TOKENS[top]} ({row[top]:.2f})")
        assert abs(sum(row) - 1.0) < 1e-9
    _, causal_weights = attention(EMBEDDINGS, EMBEDDINGS, EMBEDDINGS, causal=True)
    assert all(causal_weights[i][j] == 0.0 for i in range(len(TOKENS)) for j in range(i + 1, len(TOKENS)))
    print("النسخة السببية: لا رمز يرى مستقبله (صفريات فوق القطر) — قيد التوليد من اليسار لليمين.")
    print("الدرس: الصلة بين الرموز تُحسب من المحتوى نفسه في كل طبقة؛ هذا قلب المحوّل (2017).")


if __name__ == "__main__":
    demo()
