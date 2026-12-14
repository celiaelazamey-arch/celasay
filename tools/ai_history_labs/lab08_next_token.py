#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 08 — توقع الكلمة التالية: أبسط سلف لعصر ChatGPT.

الفيديو: من آلة 1958 العاجزة عن محادثة بسيطة إلى أنظمة تكتب برامج بلغات
بشرية — والخلفية القياسية أن قلب العصر الحالي هدفٌ واحد ساذج الصياغة:
توقع الرمز التالي (next-token prediction) مدرَّبًا على نصوص عملاقة داخل
بنية محوّل. هذا المختبر يبني السلف الإحصائي الأبسط (نموذج bigram) على
مدونة عربية صغيرة عن عصور الفيديو نفسها، بلا أي شبكة عصبية.

السر هنا: التوليد = سلسلة قرارات «ما التالي؟» متكررة. لاحظ ثلاث حقائق
مُبرهنة بالمخرجات: (1) داخل المدونة المدروسة الدقة عالية لأن الانتقالات
محفوظة، (2) التوليد الجشع يقع في دورات تكرارية، (3) كلمة لم تُرَ تعيد
«لا أعرف» بدل الاختراع. المقارنة بالمحول معلنة في رأس المختبر 07.

التشغيل: python3 tools/ai_history_labs/lab08_next_token.py
الحدود: bigram يحفظ انتقالات ولا يمثّل معنى ولا سياقًا بعيدًا؛ دقة «على
المدونة نفسها» ليست تعميمًا. هذا مختبر مبدأ لا نموذج لغة.
"""

from __future__ import annotations

from collections import Counter, defaultdict

# AIHIST_LAB08_NEXT_TOKEN — مرساة بوابة ai_history_engine (لا تحذف العلامة)
MARKER = "AIHIST_LAB08_NEXT_TOKEN"

CORPUS = [
    "تعلمت الآلة من الأمثلة وليس من القواعد المكتوبة",
    "الوزن يتغير بمقدار الخطأ ثم تتغير الآلة معه",
    "تورينغ سأل هل تستطيع الآلة أن تفكر",
    "أن تفكر الآلة هو سؤال تورينغ الأصلي",
    "الآلة التي لا تفهم تردد الكلام مثل الببغاء",
    "الشبكة العصبية تحول المدخل إلى تمثيل ثم إلى قرار",
    "البحث في الشطرنج يولد البدائل ثم التقييم يختار بينها",
    "الانتباه يحسب الصلة بين الرموز في السياق نفسه",
    "الكلمة التالية هي أبسط سؤال وأعمق سؤال",
    "الآلة تتعلم من الأمثلة وتخطئ ثم تتعلم من الخطأ",
]


def tokenize(sentence: str):
    return sentence.split()


class BigramModel:
    """عدّادات انتقالات: P(التالي | الحالي) من تكرارات المدونة حرفيًا."""

    def __init__(self) -> None:
        self.counts = defaultdict(Counter)

    def train(self, sentences):
        for sentence in sentences:
            tokens = tokenize(sentence)
            for current, nxt in zip(tokens, tokens[1:]):
                self.counts[current][nxt] += 1
        return self

    def predict_next(self, current: str):
        """الأكثر تكرارًا بعد الحالي؛ تعادل ⟹ أبجديًا أول (حتمي). لا تخمين خارج المدونة."""
        options = self.counts.get(current)
        if not options:
            return None
        return sorted(options.items(), key=lambda kv: (-kv[1], kv[0]))[0][0]

    def generate(self, seed_word: str, max_words: int = 12):
        """توليد جشع؛ يعيد (الكلمات، دورة مكتشفة؟). التكرار كاشف للحد لا عارض."""
        words = [seed_word]
        seen_at = {seed_word: 0}
        current = seed_word
        has_cycle = False
        for _ in range(max_words - 1):
            nxt = self.predict_next(current)
            if nxt is None:
                break
            if nxt in seen_at:
                has_cycle = True
            seen_at.setdefault(nxt, len(words))
            words.append(nxt)
            current = nxt
        return words, has_cycle

    def corpus_accuracy(self, sentences):
        """نسبة توقع الانتقال الصحيح داخل مدونة التدريب نفسها (ليست تعميمًا)."""
        right = total = 0
        for sentence in sentences:
            tokens = tokenize(sentence)
            for current, nxt in zip(tokens, tokens[1:]):
                total += 1
                if self.predict_next(current) == nxt:
                    right += 1
        return right / total if total else 0.0


def demo():
    model = BigramModel().train(CORPUS)
    accuracy = model.corpus_accuracy(CORPUS)
    print("المختبر 08 — توقع الكلمة التالية بنموذج bigram على مدونة عصور الفيديو")
    print(f"دقة الانتقال داخل مدونة التدريب نفسها: {accuracy:.2f} (حفظ انتقالات، لا فهم)")
    words, cycle = model.generate("الآلة", max_words=8)
    print(f"توليد جشع من «الآلة»: {' '.join(words)} | دورة تكرار: {cycle}")
    unknown = model.predict_next("كلمة-لم-تظهر")
    print(f"كلمة خارج المدونة: predict_next ⟹ {unknown} (لا أعرف بدل الاختراع)")
    assert unknown is None and accuracy > 0.5
    print("الدرس: «ما التالي؟» وحده حين يُدرَّب على نطاق ضخم يصير واجهة عصر كامل — والفهم سؤال آخر.")


if __name__ == "__main__":
    demo()
