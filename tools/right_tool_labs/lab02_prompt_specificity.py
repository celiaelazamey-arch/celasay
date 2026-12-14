#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
lab02_prompt_specificity.py — specificity البرومبت: الفرق بين طلب عام وطلب محدد.

سحر البرمجة هنا: مثال المتحدث الحرفي يتحول إلى مُدقِّق (linter) للبرومبت.
«اكتب لي فيديو عن التسويق» مقابل «فيديو عن تسويق منتج محدد (اللوح
الذي أستخدمه) موجّه للجمهور المصري ومهنة التدريس»: الثاني يملأ خانات
(منتج/موضوع محدد، جمهور، غرض أو صيغة) والأول يتركها فارغة — فيجيب
نموذجٌ «لا يقول لا أبدًا» بثقة عن الفراغ.

الأساس: «من النص» — المثال والملاحظة عن ChatGPT من المقطع المُسترجَع.
أوزان الدرجات في المُدقِّق قاعدة بيت معلنة هنا لا من الحلقة.

التشغيل: python3 tools/right_tool_labs/lab02_prompt_specificity.py
"""

RIGHT_TOOL_LAB02_PROMPT_SPECIFICITY = "RIGHT_TOOL_LAB02_PROMPT_SPECIFICITY"

# الخانات التي يعدّها المثال المحدد في النص: منتج/موضوع، جمهور، غرض.
REQUIRED_SLOTS = ("الموضوع_المحدد", "الجمهور", "الغرض_أو_الصيغة")


def score_prompt(prompt: dict[str, str]) -> dict[str, object]:
    """يدرّج البرومبت على الخانات الثلاث؛ يعيد الدرجة والنواقص والحكم."""
    filled = [slot for slot in REQUIRED_SLOTS if str(prompt.get(slot, "")).strip()]
    missing = [slot for slot in REQUIRED_SLOTS if slot not in filled]
    score = len(filled) / len(REQUIRED_SLOTS)
    if score == 1.0:
        verdict = "برومبت محدد — جاهز للإنتاج (نموذج المثال الثاني في النص)"
    elif score == 0.0:
        verdict = "برومبت عام تمامًا — سيجيب نموذج «لا يقول لا» بصيغة عامة واثقة"
    else:
        verdict = "برومبت ناقص خانات — النقص سيُملأ بتخمين النموذج لا بمعرفتك"
    return {"score": score, "filled": filled, "missing": missing, "verdict": verdict}


def clarifications(prompt: dict[str, str]) -> list[str]:
    """أسئلة التحديد التي كان على النموذج (الذي لا يقول لا) أن يطرحها."""
    result = score_prompt(prompt)
    questions = {
        "الموضوع_المحدد": "عن أي منتج أو موضوع محدد بالضبط؟ (لا عن «التسويق» عمومًا)",
        "الجمهور": "لمن بالضبط؟ (بلد/سن/مهنة — مثال النص: الجمهور المصري)",
        "الغرض_أو_الصيغة": "ما الصيغة والغاية؟ (مثال النص: فيديو لمهنة التدريس)",
    }
    return [questions[slot] for slot in result["missing"]]  # type: ignore[index]


def main() -> None:
    print("== lab02: تدقيق خصوصية البرومبت ==")
    عام = {"الموضوع_المحدد": "التسويق"}
    محدد = {
        "الموضوع_المحدد": "تسويق اللوح الذي أستخدمه الآن",
        "الجمهور": "الجمهور المصري",
        "الغرض_أو_الصيغة": "فيديو لمهنة التدريس",
    }
    for label, prompt in (("عام («فيديو عن التسويق»)", عام), ("محدد (مثال النص)", محدد)):
        r = score_prompt(prompt)
        print(f"- {label}: score={r['score']:.2f} النواقص={r['missing']} ← {r['verdict']}")

    print("\nأسئلة التحديد الغائبة عن البرومبت العام:")
    for q in clarifications(عام):
        print(f"  ؟ {q}")

    assert score_prompt(عام)["score"] == 1 / 3
    assert score_prompt(محدد)["score"] == 1.0
    assert score_prompt(محدد)["missing"] == []
    assert len(clarifications(عام)) == 2
    print("lab02 OK — مثال النص يُدرَّج كاملًا والعام ناقصٌ بخانتين")


if __name__ == "__main__":
    main()
