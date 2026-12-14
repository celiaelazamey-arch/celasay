#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
lab04_ai_future.py — «الوسيط السطحي» يُكشف بثلاثة أسئلة، والـVibe من الـNo-Code بسؤالين.

سحر البرمجة هنا: سؤال الحلقة المركزي — «هل يصير في مبرمج ما يعرف
برمجة بس يعرف يبرمج بالـAI؟» وتشويقة الافتتاح «أنت وسيط» وتحذير
الوصف من المبرمج الذي يتحول وسيطًا سطحيًّا سهل الاستبدال — تُجاب
بملف درجات (profile) كودي: هل تقرأ الكود الناتج؟ هل تصلح خطأه؟ هل
تفهم الأساسيات؟ من أجاب «لا» للثلاثة فسلسلة تمرير لا مهارة. وبين
الفايب كودنج والنو كود: سؤالان (أرى الكود؟ أستطيع إصلاحه؟) يصنّفان
أي أداة.

الأساس: «نص مختلط» — الأسئلة والتحذير من النص المفرّغ وسطور الوصف
المُسترجَعة؛ عتبات الملف وقواعد التصنيف قاعدة بيت معلنة لا حكم
منقول عن الزيرو (تفصيل فصول 14–17 غير مُسترجَع).

التشغيل: python3 tools/elzero_journey_labs/lab04_ai_future.py
"""

ELZERO_LAB04_AI_FUTURE = "ELZERO_LAB04_AI_FUTURE"


def programmer_profile(reads_code: bool, can_fix_bugs: bool, knows_basics: bool) -> dict[str, object]:
    """ملف المبرمج في عصر الذكاء: مشرف على الأداة أم وسيط سطحي؟"""
    checks = {"يقرأ_الكود": reads_code, "يصلح_الأخطاء": can_fix_bugs, "يفهم_الأساسيات": knows_basics}
    missing = [name for name, ok in checks.items() if not ok]
    if not missing:
        verdict = "مهندس مشرف على الذكاء — الأداة ترفع إنتاجيته ولا تستبدله"
    elif knows_basics and can_fix_bugs:
        verdict = "قريب من المشرف — الأساسيات والإصلاح يغطيان قراءة الكود جزئيًّا"
    else:
        verdict = "وسيط سطحي سهل الاستبدال — كما حذّر الوصف: تمرير ناتج لا فهم"
    return {"checks": checks, "missing": missing, "verdict": verdict}


def classify_tool(sees_code: bool, can_edit_code: bool, platform_locks_code: bool) -> str:
    """تصنيف أداة بسؤالين: أرى الكود؟ أملك إصلاحه؟ — Vibe مقابل No-Code."""
    if sees_code and can_edit_code:
        return "Vibe Coding — كود الذكاء مرئي وقابل للفحص والإصلاح بأيدي بشرية"
    if platform_locks_code and not sees_code:
        return "No-Code — المنصة تحبس الكود؛ التخصيص داخل حدودها فقط"
    return "هجين ناقص — وضوح جزئي: حدّد أين ينكسر الفحص قبل الاعتماد"


def main() -> None:
    print("== lab04: ملف المبرمج وتصنيف الأداة ==")
    ملفات = [
        ("مشرف كامل", (True, True, True)),
        ("وسيط تمرير (تشويقة الافتتاح)", (False, False, False)),
        ("يعرف الأساسيات ويصلح", (False, True, True)),
    ]
    for label, args in ملفات:
        p = programmer_profile(*args)
        print(f"- {label}: الناقص={p['missing']} ← {p['verdict']}")

    أدوات = [
        ("محرر ذكاء داخل IDE مفتوح", (True, True, False)),
        ("منصة سحب وإفلات مغلقة", (False, False, True)),
        ("أداة غائمة جزئية التصدير", (True, False, False)),
    ]
    for label, args in أدوات:
        print(f"- {label}: {classify_tool(*args)}")

    assert programmer_profile(True, True, True)["missing"] == []
    assert "وسيط سطحي" in programmer_profile(False, False, False)["verdict"]
    assert classify_tool(True, True, False).startswith("Vibe")
    assert classify_tool(False, False, True).startswith("No-Code")
    print("lab04 OK — الوسيط مكشوف بثلاثة أسئلة والأدوات مصنفة بسؤالين")


if __name__ == "__main__":
    main()
