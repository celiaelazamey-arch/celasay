#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""المختبر 01 (الحلقة 3، 02:50 + 03:43) — النطاق: ضيق وعام وفائق.

الفيديو: الذكاء «مصطنع» لا «مصنوع»: الآلة تتصنع الذكاء فتبدو فاهمة وهي
تبين ذلك سلوكيًا. والأنواع ثلاثة على قدرته: ضيق يتقن مهمة (Google
Translate مثالًا) ويعجز ما سواها، وعام نظري كالإنسان يخطئ أحيانًا،
وفائق أقوى من البشري بمراحل — فرضية. وحيرة ChatGPT بين الضيق والعام
معلنة في الحلقة نفسها.

السر هنا: النطاق قرار تصميم يُقاس بسؤال بسيط: ما الذي صُمم النموذج
لأجله، وماذا يفعل بسؤال خارجه؟ الضيق الصادق يقول «خارج نطاقي»، والعام
يجيب عبر المجالات بثقة متفاوتة. المختبر يبني الاثنين مصغّرين بقاموس
ترجمة حرفي وبموجه عام بقواعد مجالات، ويعلن الفائق ما هو عليه: وصفًا
افتراضيًا لا نموذجًا قائمًا.

التشغيل: python3 tools/neural_network_labs/lab01_scope_types.py
الحدود: قواميس وقواعد يدوية مصغرة، لا نماذج لغوية؛ تصنيف النماذج
الحقيقية (وخصوصًا LLMs) بين الضيق والعام نقاش مفتوح لا يحسمه مختبر.
"""

from __future__ import annotations

# NEURAL_LAB01_SCOPE_TYPES — مرساة بوابة neural_network_engine (لا تحذف العلامة)
MARKER = "NEURAL_LAB01_SCOPE_TYPES"

GLOSSARY = {
    "hello": "مرحبا",
    "thank you": "شكرا لك",
    "machine": "آلة",
    "learning": "تعلم",
    "network": "شبكة",
}

_DOMAIN_KEYWORDS = {
    "translation": ("translate", "ترجم", "ترجمة"),
    "chess": ("chess", "شطرنج"),
    "code": ("code", "python", "برمج", "اكتب كود"),
    "navigation": ("route", "طريق", "اتجاه", "maps"),
}


def classify_task(text: str) -> str:
    """مجال الطلب من كلمات مفتاحية؛ «unknown» إن لم يُعرف (صدق لا تخمين)."""
    lowered = text.lower()
    for domain, keywords in _DOMAIN_KEYWORDS.items():
        if any(k in lowered for k in keywords):
            return domain
    return "unknown"


def narrow_translate(text: str) -> str:
    """نموذج ضيق: يترجم من قاموسه فقط، ويرفض ما عداه صراحةً."""
    domain = classify_task(text)
    if domain != "translation":
        return "خارج نطاق النموذج الضيق: أترجم فقط ولا ألعب الشطرنج ولا أبرمج"
    payload = text.lower().replace("translate", "").strip()
    return GLOSSARY.get(payload, "كلمة خارج قاموسي الضيق")


def general_assistant(text: str) -> dict:
    """مساعد عام مصغّر: يجيب عبر المجالات المعروفة، ويعلن جهله بغيرها."""
    domain = classify_task(text)
    answers = {
        "translation": "أترجم لك النص إلى العربية بحسب سياقه",
        "chess": "أفكر في اللوح كله: أوزّن النقلات ولست مختصًا بها وحدها",
        "code": "أساعدك في الكتابة والتصحيح في مجالات متعددة",
        "navigation": "أقارن لك الطرق وأسأل عن تفضيلك قبل أن أقرر",
    }
    if domain == "unknown":
        return {"domain": domain, "confidence": "low", "reply": "لا أعرف بثقة في هذا المجال"}
    return {"domain": domain, "confidence": "medium", "reply": answers[domain]}


def describe_super() -> dict:
    """الذكاء الفائق كما تقدّمه الحلقة: فرضية نظرية، لا وصف لنموذج قائم."""
    return {
        "exceeds_human_in_all_domains": True,
        "self_aware": "مفترض في الوصف الشعبي",
        "exists_as_deployed_system": False,
        "status": "فرضية علمية نظرية — لا مقياس متفق عليه ولا نموذج مُثبت",
    }


DEMO_TASKS = [
    "translate hello",
    "translate machine learning",
    "play chess please",
    "write python code",
    "أعطني أسرع طريق",
    "ما معنى الوعي؟",
]


def demo():
    print("المختبر 01 — النطاق (02:50 المصطنع لا المصنوع · 03:43 الأنواع الثلاثة)")
    for task in DEMO_TASKS:
        print(f"  {task!r}")
        print(f"    ضيق: {narrow_translate(task)}")
        print(f"    عام: {general_assistant(task)}")
    print(f"فائق: {describe_super()}")
    print("الدرس: الضيق الصادق يرفض بحدوده، والفائق بقيةُ فرضية — والعمومية المقاسة درجات لا شعار.")


if __name__ == "__main__":
    demo()
