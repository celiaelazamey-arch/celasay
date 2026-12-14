#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
lab03_automation.py — الأتمتة تُقاس بساعات، والاستهلاك يُقاس بعدّاد.

سحر البرمجة هنا: ثلاث حلقات مهنية من الحلقة في نموذج حسابي واحد:
أتمتة المهام المعقدة (الدعم الليلي وسيرفرات)، ونظام أتمتة إنشاء
السيرفرات، وزيادة أرباح الشركة عبر حساب استهلاك البيانات. الفكرة
الواحدة: عمل متكرر بلا عدّاد خسارة صامتة — الأتمتة بعدّاد ساعات
تُبنى حين تكسب، والاستهلاك بعدّاد وحدات يُفوتر حين يُقاس.

الأساس: «استنتاج» — عناوين فصول الحلقة (09، 10، 11، 12) تعلن
المحاور وتقنياتها التفصيلية غير مُستَرجَعة. أرقام الدقائق والأسعار
دقائقُ مثال معلنة لتشغيل الحساب، لا قياسات من الحلقة.

التشغيل: python3 tools/elzero_journey_labs/lab03_automation.py
"""

ELZERO_LAB03_AUTOMATION = "ELZERO_LAB03_AUTOMATION"


def manual_cost(step_minutes: list[int], runs: int) -> int:
    """كلفة يدوية إجمالية: مجموع دقائق الخطوات × عدد مرات التنفيذ."""
    return sum(step_minutes) * runs


def automated_cost(build_minutes: int, run_minutes: int, runs: int) -> int:
    """كلفة مؤتمتة إجمالية: بناء مرة + تشغيل خفيف كل مرة."""
    return build_minutes + run_minutes * runs


def break_even_runs(step_minutes: list[int], build_minutes: int, run_minutes: int) -> int | None:
    """أول عدد مرات تتفوق فيه الأتمتة على اليدوي، أو None إن لم تتفوق أبدًا."""
    per_run_saving = sum(step_minutes) - run_minutes
    if per_run_saving <= 0:
        return None
    runs = 1
    while automated_cost(build_minutes, run_minutes, runs) >= manual_cost(step_minutes, runs):
        runs += 1
        if runs > 10_000:
            return None
    return runs


def usage_bill(consumption: dict[str, float], rate_per_unit: float) -> float:
    """فاتورة استهلاك: مجموع الوحدات × السعر — «حساب استهلاك البيانات» كودًا."""
    return sum(consumption.values()) * rate_per_unit


def main() -> None:
    print("== lab03: أتمتة بعدّاد ساعات + استهلاك بعدّاد وحدات ==")
    خطوات_سيرفر = [20, 15, 25, 10, 30]  # دقائق مثال معلنة لخطوات إنشاء سيرفر يدويًّا
    بناء = 240
    تشغيل = 10
    for runs in (1, 5, 10):
        يدوي = manual_cost(خطوات_سيرفر, runs)
        آلي = automated_cost(بناء, تشغيل, runs)
        print(f"- {runs} سيرفرات: يدوي {يدوي} دقيقة مقابل مؤتمت {آلي} دقيقة (توفير {يدوي - آلي})")
    نقطة = break_even_runs(خطوات_سيرفر, بناء, تشغيل)
    print(f"نقطة التعادل: من التنفيذ رقم {نقطة} تكسب الأتمتة")

    استهلاك = {"عميل أ": 120.0, "عميل ب": 80.0, "عميل ج": 45.0}  # وحدات مثال معلنة
    فاتورة = usage_bill(استهلاك, 2.0)
    print(f"فاتورة استهلاك {sum(استهلاك.values()):.0f} وحدة × 2.0 = {فاتورة:.0f} (إيراد كان هبة بلا عدّاد)")

    assert manual_cost(خطوات_سيرفر, 2) == 200
    assert automated_cost(بناء, تشغيل, 2) == 260
    assert نقطة == 3
    assert break_even_runs([5], 1000, 10) is None
    assert فاتورة == 490.0
    print("lab03 OK — التعادل محسوب والأتمتة مشروطة بالتكرار والفوترة بالقياس")


if __name__ == "__main__":
    main()
