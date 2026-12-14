#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
lab04_presentations.py — العرض التقديمي كبيانات: مخطط ← شرائح ← فحص تغطية.

سحر البرمجة هنا: النقطة الثانية المعلنة في الحلقة (صناعة العروض
التقديمية بالذكاء) تُبنى كخط بيانات لا كسحر أداة: مخطط عناوين أولًا،
ثم شريحة لكل عنوان، ثم فحص تغطية يثبت أن كل عنوان في المخطط وجد
شريحته — وهو فحص التغطية نفسه الذي يمنع فشل «تجاهل الخطوات» الذي
وصفه المتحدث في التلخيص (المختبر lab03).

الأساس: «استنتاج» — وصف الفيديو والنص المفرّغ يعلنان المحور فقط
(«سنستخدم الذكاء لصنع عروض تقديمية»)؛ لا أداة مسماة ولا خطوات
مُسترجَعة لهذا المحور. المختبر يثبّت الميكانيك لا توصية أداة.

التشغيل: python3 tools/right_tool_labs/lab04_presentations.py
"""

RIGHT_TOOL_LAB04_PRESENTATIONS = "RIGHT_TOOL_LAB04_PRESENTATIONS"


def build_slides(outline: list[str]) -> list[dict[str, object]]:
    """شريحة لكل عنوان في المخطط، بترتيبه وبلا حذف أو إضافة."""
    return [
        {"index": i + 1, "title": section, "bullets": [f"نقطة عن: {section}"]}
        for i, section in enumerate(outline)
    ]


def coverage(outline: list[str], slides: list[dict[str, object]]) -> dict[str, object]:
    """فحص التغطية: عناوين المخطط الغائبة عن الشرائح (يجب أن تكون فارغة)."""
    slide_titles = {str(slide.get("title", "")) for slide in slides}
    missing = [section for section in outline if section not in slide_titles]
    return {"covered": len(outline) - len(missing), "total": len(outline), "missing": missing}


def main() -> None:
    print("== lab04: مخطط عرض تقديمي ← شرائح ← فحص تغطية ==")
    مخطط = [
        "المشكلة: فوضى الأدوات",
        "القاعدة: الأداة الصح في المكان الصح",
        "النماذج الخمسة ومقارنتها",
        "العروض والفيديو والصور",
        "الربح من الذكاء الاصطناعي",
        "الخلاصة وخطة البدء",
    ]
    شرائح = build_slides(مخطط)
    for slide in شرائح:
        print(f"  شريحة {slide['index']}: {slide['title']}")
    النتيجة = coverage(مخطط, شرائح)
    print(f"التغطية: {النتيجة['covered']}/{النتيجة['total']} — الغائب: {النتيجة['missing']}")

    ناقص = coverage(مخطط, شرائح[:-1])
    print(f"لو سقطت شريحة أخيرة: الغائب = {ناقص['missing']} (الفحص يصطاد الحذف الصامت)")

    assert النتيجة["missing"] == [] and النتيجة["covered"] == 6
    assert ناقص["missing"] == ["الخلاصة وخطة البدء"]
    assert [s["title"] for s in شرائح] == مخطط
    print("lab04 OK — بناء الشرائح وفحص التغطية مثبتان (أساس: استنتاج من إعلان المحور)")


if __name__ == "__main__":
    main()
