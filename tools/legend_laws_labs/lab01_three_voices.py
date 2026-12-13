#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
المختبر 01 — ثلاثة أصوات، سؤال واحد (00:00 مقدمة الحلقة).

الفيديو يفتح بثلاثة مواقف متصارعة لأساطير حقيقيين حول من يكتب الكود
في عصر الذكاء الاصطناعي. هذا المختبر يحوّل المواقف الثلاثة إلى سجل
منظم قابل للفحص، ويُبرهن أن التصادم حقيقي على طبقة «الكتابة»، وأن
فصل طبقات السؤال (توليد؟ تحقق؟ معايير إنتاج؟) هو أول خطوة استخراج
إجماع — وهو عمل الحلقة كلها بعد ذلك.

المواقف كما وردت في لقطة الفيديو (نص مفرّغ للمقدمة + روابط وصفها):
  1. Boris Cherny (رئيس فريق Claude Code كما نسبه الوصف): الذكاء
     الاصطناعي يكتب 100% من كوده؛ منذ نوفمبر 2025 لم يحرر سطرًا بيده.
  2. DHH (صانع Ruby on Rails): الذكاء للبحث والمسودة، والكود يكتبه
     بنفسه — «تتعلم بأصابعك».
  3. Linus Torvalds (صانع Linux): النماذج سريعة نحو النموذج الأولي؛
     نحو كود إنتاج حقيقي غير مقتنع أنها أسرع أصلًا.

حدّ المختبر: موقف Linus عن «الكتابة باليد» غير مُعلن في اللقطة،
فلا يُحسب في محور التصادم؛ والنص المفرّغ الآلي يشوّه اسم المتحدث
الأول صوتيًا ونسبناه كما نسبه وصف الفيديو (انظر اللقطة).

(علامة التحقق: LEGEND_LAW_LAB01_THREE_VOICES)
(اختبارات unittest: tests/test_legend_laws_labs.py)
"""

from __future__ import annotations

# السجل كما ورد — لا أضفنا موقفًا ولا حذفنا اسمًا.
STANCES: list[dict[str, object]] = [
    {
        "legend": "Boris Cherny",
        "role_ar": "رئيس فريق Claude Code (نسبة وصف الفيديو)",
        "writes_by_hand": False,
        "ai_role_ar": "يكتب 100% من كوده بالذكاء الاصطناعي",
        "since_ar": "منذ نوفمبر 2025 لم يحرّر سطرًا واحدًا بيده",
        "source_ar": "Lenny's Podcast — مقطع 16:51 في وصف الفيديو",
    },
    {
        "legend": "DHH",
        "role_ar": "صانع Ruby on Rails",
        "writes_by_hand": True,
        "ai_role_ar": "بحث ومسودة فقط",
        "motto_ar": "تتعلّم بأصابعك",
        "source_ar": "Lex Fridman #474 — مقطع 1:30:17 في وصف الفيديو",
    },
    {
        "legend": "Linus Torvalds",
        "role_ar": "صانع Linux",
        "writes_by_hand": None,  # غير مُعلن في اللقطة — لا يُختلق
        "prototype_ar": "سريعون من صفر إلى نموذج أولي",
        "production_ar": "من صفر إلى كود إنتاج حقيقي: غير مقتنع أنه أسرع",
        "source_ar": "مقابلة مع Dirk Hohndel — مقطع 31:13 في وصف الفيديو",
    },
]


def stance_table() -> list[dict[str, object]]:
    """نسخة من السجل كما هو — المرجع الذي تُقارن به أي إعادة صياغة."""
    return [dict(row) for row in STANCES]


def writing_disagreements() -> list[tuple[str, str]]:
    """أزواج تتصادم مباشرة على محور «من يكتب الكود؟».

    التصادم = موقفان معلنان على المحور نفسه بقيمتين متعاكستين.
    موقف Linus (None) لا يدخل: غير مُعلن فلا يُستنتج.
    """
    declared = [row for row in STANCES if row["writes_by_hand"] is not None]
    clashes: list[tuple[str, str]] = []
    for i, left in enumerate(declared):
        for right in declared[i + 1:]:
            if left["writes_by_hand"] != right["writes_by_hand"]:
                clashes.append((str(left["legend"]), str(right["legend"])))
    return clashes


def question_layers() -> dict[str, list[str]]:
    """تفكيك السؤال الواحد إلى طبقاته — قلب منهج الحلقة.

    عند كل طبقة: من أعلن موقفه في اللقطة. ما لم يُعلَن يُكتب صراحة
    «غير معلن» لا يُملأ بتخمين المحرر.
    """
    by_legend = {str(row["legend"]): row for row in STANCES}
    return {
        "التوليد (من يكتب الكود؟)": [
            f"{name}: {'بيده' if row['writes_by_hand'] else 'بالذكاء وحده'}"
            if row["writes_by_hand"] is not None else f"{name}: غير معلن في اللقطة"
            for name, row in by_legend.items()
        ],
        "معيار الإنتاج (ما يكفي ليُسلَّم؟)": [
            "Linus Torvalds: النموذج الأولي ≠ كود إنتاج — السرعة وحدها لا تكفي",
            "Boris Cherny: غير معلن في اللقطة",
            "DHH: غير معلن في اللقطة",
        ],
    }


def main() -> None:
    print("المختبر 01 — ثلاثة أصوات متصارعة (00:00)")
    for row in stance_table():
        hand = row["writes_by_hand"]
        hand_ar = "غير معلن" if hand is None else ("يكتبه بنفسه" if hand else "لا يكتبه بيده")
        print(f"  {row['legend']} — {row['role_ar']}: الكتابة اليدوية: {hand_ar}")
    print(f"تصادم مباشر على «من يكتب؟»: {writing_disagreements()}")
    for layer, lines in question_layers().items():
        print(f"طبقة {layer}:")
        for line in lines:
            print(f"    - {line}")
    print("الدرس: التصادم على طبقة التوليد حقيقي، ولا يُحسم برأي — يُحسم بمنهج (المختبرات التالية).")


if __name__ == "__main__":
    main()
