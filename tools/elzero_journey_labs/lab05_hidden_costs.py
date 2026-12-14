#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
lab05_hidden_costs.py — التكلفة الحقيقية لأداة ذكاء قائمةٌ لا رقم.

سحر البرمجة هنا: فصل «التكاليف الخفية لأدوات الذكاء الاصطناعي» يُكتب
دفتر فواتير — اشتراك مُعلن + استهلاك رموز/طلبات + ساعات إصلاح
مخرجات خاطئة بسعر ساعتك + ساعات تعلّم الأداة. الأداة «الأرخص»
اشتراكًا تنقلب الأغلى حين تُجمع القائمة كلها؛ والخفية منها (الإصلاح
والتعلم) هي التي لا تظهر في صفحة التسعير.

الأساس: «استنتاج» — عنوان الفصل الرسمي يعلن المحور وبنوده التفصيلية
غير مُستَرجَعة. كل الأرقام هنا أمثلة حسابية معلنة لتشغيل النموذج،
لا أسعار أدوات حقيقية ولا نقل عن الحلقة.

التشغيل: python3 tools/elzero_journey_labs/lab05_hidden_costs.py
"""

ELZERO_LAB05_HIDDEN_COSTS = "ELZERO_LAB05_HIDDEN_COSTS"


def true_cost(subscription: float, usage: float, rework_hours: float, learn_hours: float, hour_value: float) -> dict[str, object]:
    """التكلفة الحقيقية الكاملة مع حصة الخفي منها."""
    rework = rework_hours * hour_value
    learning = learn_hours * hour_value
    total = subscription + usage + rework + learning
    hidden = rework + learning
    return {
        "total": total,
        "sticker": subscription,
        "hidden": hidden,
        "hidden_share": (hidden / total) if total > 0 else 0.0,
        "breakdown": {"اشتراك": subscription, "استهلاك": usage, "إصلاح مخرجات": rework, "تعلم أداة": learning},
    }


def cheapest_true(candidates: list[dict[str, object]]) -> str:
    """الأرخص حقيقةً لا الأرخص اشتراكًا — المقارنة على المجموع الكلي."""
    scored = []
    for c in candidates:
        cost = true_cost(
            float(c["اشتراك"]), float(c["استهلاك"]), float(c["إصلاح_ساعات"]),
            float(c["تعلم_ساعات"]), float(c["قيمة_الساعة"]),
        )
        scored.append((cost["total"], str(c["الاسم"])))
    return min(scored)[1]


def main() -> None:
    print("== lab05: دفتر التكلفة الخفية ==")
    قيمة_الساعة = 10.0  # مثال معلن للتشغيل لا من الحلقة
    أداة_أ = {"الاسم": "أداة أ (اشتراك رخيص)", "اشتراك": 10.0, "استهلاك": 5.0, "إصلاح_ساعات": 8.0, "تعلم_ساعات": 2.0, "قيمة_الساعة": قيمة_الساعة}
    أداة_ب = {"الاسم": "أداة ب (اشتراك أغلظ)", "اشتراك": 25.0, "استهلاك": 5.0, "إصلاح_ساعات": 1.0, "تعلم_ساعات": 1.0, "قيمة_الساعة": قيمة_الساعة}
    for tool in (أداة_أ, أداة_ب):
        r = true_cost(tool["اشتراك"], tool["استهلاك"], tool["إصلاح_ساعات"], tool["تعلم_ساعات"], قيمة_الساعة)
        print(f"- {tool['الاسم']}: المجموع {r['total']:.0f} (الاشتراك وحده {r['sticker']:.0f}، الخفي {r['hidden']:.0f} = {r['hidden_share']:.0%})")
    winner = cheapest_true([أداة_أ, أداة_ب])
    print(f"الأرخص حقيقةً: {winner} — بينما الأرخص اشتراكًا: {أداة_أ['الاسم']}")

    assert true_cost(10, 5, 8, 2, 10)["total"] == 115.0
    assert true_cost(10, 5, 8, 2, 10)["hidden"] == 100.0
    assert winner == أداة_ب["الاسم"]
    print("lab05 OK — القائمة الكاملة تنقلب بالترتيب: الخفي لا يظهر في التسعير")


if __name__ == "__main__":
    main()
