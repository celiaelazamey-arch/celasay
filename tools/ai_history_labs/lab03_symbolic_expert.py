#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 03 — الحلم الرمزي: دارتموث (1956) والأنظمة الخبيرة وشتاؤها.

الفيديو: نشأ مسارٌ يكتب قواعد الاستدلال صراحة («علّم الحاسوب المنطق») فبرهن
نظريات وحل ألغازًا. العقود التالية حوّلت الفكرة إلى أنظمة خبيرة تقامل
المعرفة البشرية قاعدةً قاعدة — ثم اصطدمت بحدّها: لا تعرف إلا ما كُتب لها،
واكتساب القواعد من الخبراء أبطأ من الوعد. هذا أحد جذور «شتاء الذكاء
الاصطناعي» الذي يذكره وصف الفيديو.

السر هنا: التسلسل الأمامي (forward chaining) — حقائق + قواعد «إذا… إذن»
تتكرر حتى نقطة الثبات. قوة النظام أنه يشرح طريقه (أي قاعدة أطلقت أي حقيقة)،
وضعفه أنه هش: معلومة ناقصة واحدة فلا استنتاج، وبلا قاعدة للعالم لا جواب.

التشغيل: python3 tools/ai_history_labs/lab03_symbolic_expert.py
الحدود: قواعد حيوانات تعليمية؛ «لا أعرف» الصريحة سلوك مقصود لا فشل مخفي —
القرين الحديث هو الهلوسة، ودرسُ الشتاء أن الصمت الصادق أرخص من الوعد الكاذب.
"""

from __future__ import annotations

# AIHIST_LAB03_SYMBOLIC_EXPERT — مرساة بوابة ai_history_engine (لا تحذف العلامة)
MARKER = "AIHIST_LAB03_SYMBOLIC_EXPERT"

# (مقدمات، نتيجة) — معرفة مكتوبة يدويًا كما في الأنظمة الخبيرة الكلاسيكية
ANIMAL_RULES = [
    (("has_feathers",), "is_bird"),
    (("lays_eggs", "is_bird"), "animal_bird"),
    (("is_bird", "cannot_fly", "swims", "black_and_white"), "is_penguin"),
    (("is_bird", "can_fly", "sings"), "is_songbird"),
    (("is_bird", "can_fly", "hunts_at_night"), "is_owl"),
    (("is_penguin",), "classification:penguin"),
    (("is_songbird",), "classification:songbird"),
    (("is_owl",), "classification:owl"),
]

ANIMALS = {
    "penguin": {"has_feathers", "lays_eggs", "cannot_fly", "swims", "black_and_white"},
    "songbird": {"has_feathers", "lays_eggs", "can_fly", "sings"},
    "owl": {"has_feathers", "lays_eggs", "can_fly", "hunts_at_night"},
}


def forward_chain(facts, rules=ANIMAL_RULES):
    """يغلق الحقائق تحت القواعد حتى الثبات؛ يعيد (الحقائق، سجل الإطلاقات)."""
    known = set(facts)
    fired = []
    changed = True
    while changed:
        changed = False
        for premises, conclusion in rules:
            if conclusion not in known and set(premises) <= known:
                known.add(conclusion)
                fired.append((premises, conclusion))
                changed = True
    return known, fired


def classify(facts):
    """تصنيف صادق: اسم الحيوان إن اشتُق، وإلا None — لا تخمين أبدًا."""
    known, _ = forward_chain(facts)
    prefix = "classification:"
    for item in sorted(known):
        if item.startswith(prefix):
            return item[len(prefix) :]
    return None


def explain(facts):
    """سجل التفسير: لماذا وصلنا إلى هنا — ميزة الرمزي الكبرى على الصندوق الأسود."""
    _, fired = forward_chain(facts)
    return [f"{' + '.join(premises)} ⟹ {conclusion}" for premises, conclusion in fired]


def demo():
    print("المختبر 03 — نظام خبير رمزي: حقائق + قواعد ⟹ استنتاج قابل للشرح")
    for name, facts in ANIMALS.items():
        print(f"{name}: classify ⟹ {classify(facts)}")
    print("سجل تفسير البطريق:")
    for line in explain(ANIMALS["penguin"]):
        print(f"  {line}")
    unknown = classify({"has_scales", "lives_in_water"})
    print(f"حقيقة غريبة بلا قاعدة: classify ⟹ {unknown} (لا أعرف — بلا هلوسة)")
    assert unknown is None
    print("الدرس: القواعد تشفّ وتشرح، لكنها تنكسر صمتًا أمام ما لم يُكتب لها — بذرة الشتاء.")


if __name__ == "__main__":
    demo()
