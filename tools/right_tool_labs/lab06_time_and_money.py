#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
lab06_time_and_money.py — حساب التوفير المعلن وإطار الربح وكاشف الأخطاء.

سحر البرمجة هنا: ثلاثة أشياء من خاتمة الحلقة تُحسب لا تُوعَد:
1) نسبة التوفير المنقولة عن دراسة ستانفورد (40–50%) تتحول إلى ساعات
   محسوبة على جهدك المعلن — مع وسام أساس صريح أن الرقم نُقل عن
   المتحدث بلا اسم دراسة في النص المُسترجَع، فلا يتحول ادعاءً خاصًّا بنا.
2) ادعاء «إنتاجيتي خمسة أضعاف» يُعرض كمضاعف مُعلن لا قياس.
3) «الربح من الذكاء»: النقطة الخامسة معلنة في الوصف مع إخلاء صريح
   (لا ضمان ربح ولا نصيحة مالية) — تُنمذج كسلسلة عوائل معلنة
   (مهارة × ملاءمة أداة × جمهور) قاعدة بيت صريحة، لا من الحلقة.
وأخيرًا كاشف «أخطاء مضيعة الوقت» الوعدُ الوصفي: مهمة تُسند لأداة
بمصفوفة lab01 المصغّرة هنا تُرفض بسبب قبل أن تضيّع وقتك.

التشغيل: python3 tools/right_tool_labs/lab06_time_and_money.py
"""

RIGHT_TOOL_LAB06_TIME_AND_MONEY = "RIGHT_TOOL_LAB06_TIME_AND_MONEY"

STANFORD_CLAIM = {"low": 0.40, "high": 0.50, "basis": "نسبة كما نقلها المتحدث عن دراسة لجامعة ستانفورد — بلا اسم دراسة ولا سنة في النص المفرّغ المُسترجَع"}
PRODUCTIVITY_CLAIM = {"multiplier": 5, "basis": "تجربة المتحدث الشخصية المعلنة («نحو خمسة أضعاف») لا قياس مستقل"}


def saved_hours(effort_hours: float) -> dict[str, object]:
    """ساعات موفّرة متوقعة ضمن مدى الادعاء المنقول، بوسام أساسه."""
    return {
        "low": effort_hours * STANFORD_CLAIM["low"],
        "high": effort_hours * STANFORD_CLAIM["high"],
        "basis": STANFORD_CLAIM["basis"],
    }


def earn_frame(skill: float, tool_fit: float, audience: float) -> dict[str, object]:
    """إطار بيت معلن: الربح سلسلة عوائل — أي صفر يصفّر الكل (لا وعد، لا رقم عملة)."""
    factors = {"مهارة": skill, "ملاءمة_الأداة": tool_fit, "جمهور": audience}
    zeroed = [name for name, value in factors.items() if value <= 0]
    return {
        "factors": factors,
        "zeroed_by": zeroed,
        "index": 0.0 if zeroed else skill * tool_fit * audience,
        "basis": "نموذج بيت معلن لتفكيك نقطة الحلقة الخامسة؛ وصف الفيديو يخلي مسؤوليته: لا ضمان ربح ولا نصيحة مالية",
    }


# مصغّرة lab01 (نفس حقول النص) لكشف الأداة الغلط قبل إضاعة الوقت.
MINI_MATRIX = {
    "chatgpt": {"الكاميرا_في_المجاني": False, "تكامل_google": False},
    "gemini": {"الكاميرا_في_المجاني": True, "تكامل_google": True},
}


def mistake_check(task: dict[str, object], chosen: str) -> str | None:
    """يرفض إسنادًا خاطئًا بسبب معلن من مصفوفة النص؛ يعيد None عند الصواب."""
    if task.get("needs_camera") and task.get("free_only"):
        if not MINI_MATRIX[chosen]["الكاميرا_في_المجاني"]:
            return f"{chosen} بلا كاميرا مجانية (من النص) — خطأ مضيعة وقت نموذجي"
    if task.get("needs_google_context"):
        if not MINI_MATRIX[chosen]["تكامل_google"]:
            return f"{chosen} بلا سياق Google مربوط — مهمة التلخيص تحتاج Gemini (من النص)"
    return None


def main() -> None:
    print("== lab06: حساب التوفير المعلن + إطار الربح + كاشف الأخطاء ==")
    توفير = saved_hours(20)
    print(f"- جهد 20 ساعة/أسبوع ← توفير متوقع {توفير['low']:.0f}–{توفير['high']:.0f} ساعة")
    print(f"  الأساس: {توفير['basis']}")
    print(f"- مضاعف الإنتاجية المعلن: ×{PRODUCTIVITY_CLAIM['multiplier']} — {PRODUCTIVITY_CLAIM['basis']}")

    كامل = earn_frame(0.8, 0.9, 0.7)
    مكسور = earn_frame(0.8, 0.0, 0.7)
    print(f"- إطار ربح كامل العوامل: مؤشر {كامل['index']:.2f}")
    print(f"- بلا ملاءمة أداة: مؤشر {مكسور['index']:.1f} مصفَّر بـ{مكسور['zeroed_by']}")

    خطأ = mistake_check({"needs_camera": True, "free_only": True}, "chatgpt")
    صواب = mistake_check({"needs_google_context": True}, "gemini")
    print(f"- كشف خطأ: {خطأ}")
    print(f"- إسناد سليم: {صواب}")

    assert توفير["low"] == 8.0 and توفير["high"] == 10.0
    assert كامل["index"] > 0 and مكسور["index"] == 0.0 and مكسور["zeroed_by"] == ["ملاءمة_الأداة"]
    assert خطأ is not None and صواب is None
    print("lab06 OK — الأرقام محسوبة بوسوم أساسها والخطأ مكشوف قبل الوقت")


if __name__ == "__main__":
    main()
