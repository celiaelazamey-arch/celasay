#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
lab01_tool_choice.py — «الأداة الصح في المكان الصح» كدالة توجيه (routing).

سحر البرمجة هنا: أطروحة الحلقة المركزية تُكتب كودًا — لكل مهمة متطلبات،
ولكل أداة قدرات مُوثّقة من النص المفرّغ، والاختيار دالة مطابقة حتمية:
من يملك القدرة المطلوبة يفوز، ومن لا يملكها يُرفض بسبب معلن. «الأداة
الغلط للمهمة الغلط» تصبح إذن خطأً قابلًا للكشف قبل أن يضيّع ساعة.

الأساس: «من النص» — قدرات ChatGPT وGemini كما قالها المتحدث في
المقطع المُسترجَع: ChatGPT متوازن في كل شيء لكن الكاميرا مدفوعة فقط
و«لا يقول لا أبدًا»؛ Gemini متكامل مع Google (تلخيص يوتيوب بلا
تفاصيل كثيرة) والكاميرا تعمل في المجاني لكنه يبالغ أحيانًا في
التلخيص ويتجاهل خطوات. الحقول غير المذكورة في النص تبقى None
(غير مُدّعاة) لا تُخترع.

التشغيل: python3 tools/right_tool_labs/lab01_tool_choice.py
"""

RIGHT_TOOL_LAB01_TOOL_CHOICE = "RIGHT_TOOL_LAB01_TOOL_CHOICE"

# مصفوفة القدرات — True/False مما قاله النص حرفيًّا، وNone لما لم يُذكَ.
TOOLS: dict[str, dict[str, object]] = {
    "chatgpt": {
        "الاسم": "ChatGPT",
        "متوازن_في_كل_شيء": True,          # «متوازن في كل شيء»
        "لا_يقول_لا_أبدًا": True,           # «مشكلته الواحدة أنه لا يقول لا أبدًا»
        "الكاميرا_في_المجاني": False,       # السؤال بالكاميرا في المدفوعة فقط
        "الكاميرا_في_المدفوعة": True,
        "تكامل_google": None,               # لم يُذكر في المقطع
        "يبالغ_في_التلخيص": None,
    },
    "gemini": {
        "الاسم": "Gemini",
        "متوازن_في_كل_شيء": None,           # لم يُقارَن هكذا في المقطع
        "لا_يقول_لا_أبدًا": None,
        "الكاميرا_في_المجاني": True,        # «في Gemini الكاميرا تعمل في النسخة المجانية»
        "الكاميرا_في_المدفوعة": None,
        "تكامل_google": True,               # كل منتجات Google معًا (تلخيص يوتيوب)
        "يبالغ_في_التلخيص": True,           # «يبالغ أحيانًا في التلخيص ويتجاهل خطوات»
    },
}


def route(task: dict[str, object]) -> dict[str, object]:
    """يوجّه مهمة إلى أداة تملك قدرتها المطلوبة، أو يعلن التعذّر بسبب.

    مفاتيح المهمة (كلها اختيارية): needs_camera, free_only,
    needs_google_context, needs_balanced. الترتيب معلن: أضيق قيد أولًا
    (كاميرا مجانية / سياق Google)، ثم التوازن العام.
    """
    needs_camera = bool(task.get("needs_camera"))
    free_only = bool(task.get("free_only"))
    needs_google = bool(task.get("needs_google_context"))
    needs_balanced = bool(task.get("needs_balanced"))

    if needs_camera and free_only:
        if TOOLS["gemini"]["الكاميرا_في_المجاني"] is True:
            return {"tool": "gemini", "reason": "كاميرا في النسخة المجانية — من النص: تعمل في Gemini المجاني لا ChatGPT المجاني"}
        return {"tool": None, "reason": "لا أداة موثّقة بكاميرا مجانية في المقطع المسترجَع"}
    if needs_google:
        return {"tool": "gemini", "reason": "سياق Google مربوط (تلخيص يوتيوب بلا تفاصيل) — من النص"}
    if needs_camera:
        return {"tool": "chatgpt", "reason": "كاميرا مدفوعة متاحة في ChatGPT — من النص (المدفوعة فقط)"}
    if needs_balanced:
        return {"tool": "chatgpt", "reason": "متوازن في كل شيء — من النص؛ بشرط برومبت واضح لأنه لا يقول لا أبدًا"}
    return {"tool": None, "reason": "مهمة بلا قيد قدرة معلن — حدّد المتطلب قبل اختيار الأداة (أطروحة الحلقة نفسها)"}


def wrong_tool_check(task: dict[str, object], chosen: str) -> str | None:
    """يكشف «الأداة الغلط للمهمة الغلط»: يعيد سبب الرفض أو None عند الصواب."""
    verdict = route(task)
    if verdict["tool"] == chosen:
        return None
    if verdict["tool"] is None:
        return f"لا توجيه ممكن: {verdict['reason']}"
    return f"اخترت {chosen} والمهمة تحتاج {verdict['tool']}: {verdict['reason']}"


def main() -> None:
    print("== lab01: اختيار الأداة كدالة توجيه ==")
    مهام = [
        ("اسأل بالكاميرا عن منتج وأنت على المجاني", {"needs_camera": True, "free_only": True}),
        ("لخّص فيديو يوتيوب طويل", {"needs_google_context": True}),
        ("سؤال كاميرا والمدفوعة متاحة", {"needs_camera": True}),
        ("كتابة وتحليل عام متوازن", {"needs_balanced": True}),
        ("مهمة عائمة بلا قيد", {}),
    ]
    for label, task in مهام:
        v = route(task)
        print(f"- {label} ← {v['tool']}: {v['reason']}")

    خطأ = wrong_tool_check({"needs_camera": True, "free_only": True}, "chatgpt")
    print(f"\nفحص الأداة الغلط (كاميرا مجانية على ChatGPT): {خطأ}")
    صواب = wrong_tool_check({"needs_camera": True, "free_only": True}, "gemini")
    print(f"فحص الاختيار الصحيح (نفس المهمة على Gemini): {صواب}")
    assert خطأ is not None and "gemini" in str(خطأ)
    assert صواب is None
    print("lab01 OK — التوجيه والأداة الغلط مثبتان من النص")


if __name__ == "__main__":
    main()
