#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 02 — اختبار تورينغ (1950) ووهم ELIZA (1966).

الفيديو: تورينغ بدّل سؤال «هل تفكر الآلة؟» باختبار سلوكي خلف شاشة —
طلبٌ قابل للملاحظة لا إثباتُ وعي. بعد ست عشرة سنة أظهرت ELIZA لفايزنباوم
الوجه الآخر: قواعد مطابقة أنماط وإعادة صياغة بلا فهم، مجردةً محادثةً
«ذكية» الشكل مع المعالج النفسي: «أشعر بالحزن» → «لماذا تشعر بالحزن؟»

السر هنا: القالب السطحي يكفي لخداع المحاور لحظات — ولذلك اختبار تورينغ
يُقرأ أداةَ قياس سلوك لا شهادةَ فهم. هذا المختبر يبني ELIZA مصغرة بأمانة:
مطابقة + عكس ضمائر + إعادة صياغة، بلا أي نموذج للعالم.

التشغيل: python3 tools/ai_history_labs/lab02_turing_eliza.py
الحدود: قواعد إنجليزية وعربية قليلة اليدوية؛ لا ذاكرة عبر الجلسات (عدّاد
احتياطي فقط)، ولا فهم — إظهار غياب الفهم هو الدرس نفسه لا عيب مخفي.
"""

from __future__ import annotations

import re

# AIHIST_LAB02_TURING_ELIZA — مرساة بوابة ai_history_engine (لا تحذف العلامة)
MARKER = "AIHIST_LAB02_TURING_ELIZA"

# عكس الضمائر: كيف تعيد ELIZA كلامك مقلوبًا نحوك
_REFLECT = {
    "i": "you",
    "me": "you",
    "my": "your",
    "mine": "yours",
    "am": "are",
    "you": "I",
    "your": "my",
    "yours": "mine",
    "myself": "yourself",
    "yourself": "myself",
}


def reflect(fragment: str) -> str:
    """انعكاس الضمير كلمةً كلمة (آلية ELIZA الأصلية مبسطة).

    العربية تمر كما هي: عكس ضمائرها يحتاج تحليلًا لغويًا لا تملكه القوالب،
    وإخفاء ذلك كان سيكسر الكلمة حرفًا حرفًا — حدٌّ معلن لا رقعة صامتة.
    """
    if re.search(r"[\u0600-\u06FF]", fragment):
        return fragment
    words = re.findall(r"[A-Za-z']+|[^A-Za-z'\s]", fragment)
    out = []
    for w in words:
        out.append(_REFLECT.get(w.lower(), w))
    return " ".join(out).strip()


# (نمط regex، قالب رد بالـ{1} للجزء الملتقط) — الترتيب هو الأولوية كما في ELIZA
RULES = [
    (r".*\bI feel (?:so |really )?(.+)", "Why do you feel {0}?"),
    (r"(.*)\bI am (?:so |really )?(.+)", "How long have you been {0}?"),
    (r".*\bI think (.*)", "Do you really think {0}?"),
    (r".*\bmy (mother|father|family)\b(.*)", "Tell me more about your {0}."),
    (r".*\bhello\b(.*)", "Hello. What is on your mind?"),
    # قاعدة عربية للمتعلم العربي: نفس الآلية، قالب عربي («أشعر بالقلق» ⟹ «قلق»)
    (r".*أشعر بال(.+)", "لماذا تشعر بال{0}؟"),
    (r".*أنا (.+)", "منذ متى وأنت {0}؟"),
]

FALLBACKS = [
    "Tell me more about that.",
    "What does that mean to you?",
    "How does that make you feel?",
    "Can you elaborate on that?",
]


class Eliza:
    """ELIZA مصغرة حتمية: نفس المدخل يعطي نفس الرد لنفس عدد النداءات."""

    def __init__(self) -> None:
        self._fallback_index = 0

    def respond(self, text: str) -> str:
        cleaned = text.strip().rstrip(".!?")
        for pattern, template in RULES:
            match = re.search(pattern, cleaned, flags=re.IGNORECASE)
            if match:
                groups = [g for g in match.groups() if g]
                fragment = reflect(groups[-1]) if groups else ""
                return template.format(fragment)
        reply = FALLBACKS[self._fallback_index % len(FALLBACKS)]
        self._fallback_index += 1
        return reply


def imitation_game(machine, human_label_unused, questions):
    """لعبة المحاكاة كما وصفها الفيديو: محاوِر خلف شاشة، نص فقط.

    يُرجع النص الكامل (سؤال/جواب) دون اسم الطرف — نقطة تورينغ كلها:
    الحكم على السلوك المرئي وحده. المعامل الثاني مقصودًا غير مستخدم.
    """
    transcript = []
    for q in questions:
        transcript.append(("interrogator", q))
        transcript.append(("machine", machine.respond(q)))
    return transcript


DEMO_QUESTIONS = [
    "Hello",
    "I feel sad today",
    "I think my mother does not understand me",
    "I am tired of everything",
    "أشعر بالقلق",
    "The weather is nice",
]


def demo():
    eliza = Eliza()
    print("المختبر 02 — ELIZA (1966): محادثة بلا فهم، واختبار تورينغ (1950) خلف الشاشة")
    for speaker, line in imitation_game(eliza, "human-behind-screen", DEMO_QUESTIONS):
        ar = "المحاوِر" if speaker == "interrogator" else "الآلة  "
        print(f"{ar}: {line}")
    print("الدرس: ردود «مفهومة الشكل» خرجت من مطابقة أنماط — السلوك وحده لا يثبت الفهم.")


if __name__ == "__main__":
    demo()
