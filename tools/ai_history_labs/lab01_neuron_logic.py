#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 01 — العصبونة الرياضية (ماكولوك–بيتس، 1943).

الفيديو: الخلية العصبية تستقبل إشارات فتتأثر بها وقد ترسل إشارة جديدة؛
حاول الباحثان بناء نموذج رياضي مبسّط لهذه العملية، وربط الوحدات يؤدي
عمليات منطقية — حجر أساس نظري للشبكات العصبية.

السر هنا: عصبونة واحدة بعتبة ثابتة هي بوابة منطقية متنكرة. الوزن يقرر
قوة كل إشارة، والعتبة تقرر كم إشارة تلزم للانطلاق. لاحظ الحدّ الفاصل:
عصبونة واحدة لا تستطيع XOR، لكن شبكة من ثلاث عصبونات تستطيع — وهذه
بذرة فكرة «الطبقات» كلها.

التشغيل: python3 tools/ai_history_labs/lab01_neuron_logic.py
الحدود: أوزان مكتوبة يدويًا (لا تعلم)، ثنائي المنطق فقط، لا تمثيل للدماغ.
"""

from __future__ import annotations

# AIHIST_LAB01_NEURON_LOGIC — مرساة بوابة ai_history_engine (لا تحذف العلامة)
MARKER = "AIHIST_LAB01_NEURON_LOGIC"


def neuron_output(weights, threshold, inputs):
    """عصبونة ماكولوك–بيتس: 1 إذا بلغ مجموع الأوزان×المدخلات العتبة، وإلا 0."""
    if len(weights) != len(inputs):
        raise ValueError("weights and inputs must have the same length")
    total = sum(w * x for w, x in zip(weights, inputs))
    return 1 if total >= threshold else 0


# بوابات تُبنى يدويًا بالعتبة — نفس الآلة، أوزان مختلفة:
GATES = {
    # AND: إشارتان لازمتان للانطلاق
    "AND": ((1, 1), 2),
    # OR: إشارة واحدة تكفي
    "OR": ((1, 1), 1),
    # NOT: وزن سالب يعكس الإشارة (عتبة 0 على مدخل واحد)
    "NOT": ((-1,), 0),
}


def gate(name, inputs):
    weights, threshold = GATES[name]
    return neuron_output(weights, threshold, inputs)


def xor_network(a, b):
    """XOR بشبكة من 3 عصبونات: h1=OR وh2=AND ثم h1−h2.

    العصبونة الواحدة تعجز عن XOR لأن (1,1) يجب أن تفشل بينما (1,0) تنجح —
    لا خط مستقيم واحد يفصل النقاط. الشبكة تحلها بتمثيل وسيط: «أيٌّ منهما؟»
    و«كلاهما؟» ثم الطرح. هذا هو «السر» الذي سيعود في المختبر 05.
    """
    h_any = gate("OR", (a, b))
    h_both = gate("AND", (a, b))
    return neuron_output((1, -1), 1, (h_any, h_both))


def truth_tables():
    rows = []
    for a in (0, 1):
        for b in (0, 1):
            rows.append(
                {
                    "a": a,
                    "b": b,
                    "AND": gate("AND", (a, b)),
                    "OR": gate("OR", (a, b)),
                    "XOR_single_threshold_possible": a ^ b,
                    "XOR_network": xor_network(a, b),
                }
            )
    return rows


def demo():
    print("المختبر 01 — عصبونة ماكولوك–بيتس (1943): المنطق نفسه يصبح أوزانًا وعتبة")
    print(" a b | AND OR | XOR(حقيقة) XOR(شبكة 3 عصبونات)")
    for r in truth_tables():
        print(
            f" {r['a']} {r['b']} |  {r['AND']}   {r['OR']}  |     {r['XOR_single_threshold_possible']}          {r['XOR_network']}"
        )
    assert all(r["XOR_network"] == r["XOR_single_threshold_possible"] for r in truth_tables())
    print("النتيجة: الشبكة تطابق XOR في الجدول كاملًا — والطبقة الوسيطة هي الفرق كله.")


if __name__ == "__main__":
    demo()
