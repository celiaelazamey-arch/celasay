#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
lab06_content.py — هوس المثالية خطأ جدولة: عتبة الجودة تحكم عدد الإصدارات.

سحر البرمجة هنا: فصل «تحديات صناعة المحتوى والتغلب على هوس
المثالية» يُنمذج كقاعدة بوابة نشر (publish gate) على قائمة مهام
بجودات قابلة للتحقيق معلنة: من يضع العتبة 0.95 لا ينشر إلا النادر،
ومن يخفضها إلى 0.70 ينشر بانتظام وبياناته تتراكم — القناة التعليمية
التي بدأت (فصل 13) لا تُبنى بالانتظار بل بالإصدار.

الأساس: «استنتاج» — عنوانا الفصلين 13 و19 يعلنان المحورين وتفاصيل
تجربة الزيرو غير مُستَرجَعة. قائمة الجودات جدول أمثلة معلن لتشغيل
النموذج لا سجل قناته الحقيقي.

التشغيل: python3 tools/elzero_journey_labs/lab06_content.py
"""

ELZERO_LAB06_CONTENT = "ELZERO_LAB06_CONTENT"

# جودة قابلة للتحقيق أسبوعيًّا — جدول مثال معلن للنموذج (0..1).
ACHIEVABLE_QUALITY = [0.72, 0.88, 0.65, 0.91, 0.70, 0.83, 0.95, 0.68, 0.87, 0.74, 0.90, 0.78]


def publishes(threshold: float, qualities: list[float] = ACHIEVABLE_QUALITY) -> list[int]:
    """أسابيع النشر عند عتبة جودة معطاة — بوابة النشر كقاعدة واحدة."""
    return [i + 1 for i, q in enumerate(qualities) if q >= threshold]


def cadence_report(thresholds: tuple[float, ...] = (0.95, 0.85, 0.70)) -> dict[float, int]:
    """أعداد الإصدارات عند عتبات مقارنة — أثر العتبة على الانتظام."""
    return {t: len(publishes(t)) for t in thresholds}


def main() -> None:
    print("== lab06: عتبة الجودة × انتظام النشر ==")
    report = cadence_report()
    for threshold, count in report.items():
        print(f"- عتبة {threshold:.2f}: {count} إصدارات في 12 أسبوعًا (أسابيع {publishes(threshold)})")
    print("المفاضلة معلنة: الهوس الكمالي يشتري جودة نادرة بصفر بيانات؛ العتبة العملية تشتري بيانات متراكمة")

    assert report[0.95] == 1
    assert report[0.85] == 5
    assert report[0.70] == 10
    assert publishes(0.99) == []
    assert len(publishes(0.0)) == 12
    print("lab06 OK — العتبة وحدها تحكم الانتظام: 1 مقابل 10 إصدارات في المثال المعلن")


if __name__ == "__main__":
    main()
