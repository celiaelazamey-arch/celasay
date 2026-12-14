#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
lab05_media_pipeline.py — توليد الصور والفيديو والكورس كسلسلة معاملات وفحوص.

سحر البرمجة هنا: النقطتان الثالثة (فيديو وكورسات ومواد تدريبية) والرابعة
(توليد صور) المعلنتان في الحلقة تُنمذجان كسلسلة بيانات واحدة:
برومبت بمعاملات مكتملة (موضوع/أسلوب/مقاس) يمرّ، وناقص المعاملات يُرفض
بقائمة نواقص؛ وخطة كورس كل وحدة فيها تستلزم أصلًا (سكربت/صورة/فيديو)
يتحقق منه فحص تغطية — فشل أي حلقة يظهر كقائمة لا كإحساس.

الأساس: «استنتاج» — الوصف والنص يعلنان المحورين فقط بلا أسماء أدوات
ولا معايير مقارنة مُسترجَعة. المختبر يثبّت ميكانيك المعاملات والتغطية
لا توصية أداة توليد.

التشغيل: python3 tools/right_tool_labs/lab05_media_pipeline.py
"""

RIGHT_TOOL_LAB05_MEDIA_PIPELINE = "RIGHT_TOOL_LAB05_MEDIA_PIPELINE"

IMAGE_REQUIRED = ("الموضوع", "الأسلوب", "المقاس")
ASPECTS = ("1:1", "16:9", "9:16", "4:3")


def image_spec(prompt: dict[str, str]) -> dict[str, object]:
    """يتحقق من اكتمال معاملات توليد الصورة ويعيد المواصفة أو قائمة النواقص."""
    missing = [key for key in IMAGE_REQUIRED if not str(prompt.get(key, "")).strip()]
    aspect_ok = prompt.get("المقاس") in ASPECTS if "المقاس" in prompt else False
    if missing:
        return {"ok": False, "missing": missing, "spec": None}
    if not aspect_ok:
        return {"ok": False, "missing": ["المقاس (قيمة غير مدعومة: اختر من " + "/".join(ASPECTS) + ")"], "spec": None}
    return {"ok": True, "missing": [], "spec": dict(prompt)}


def course_assets(modules: list[str]) -> list[dict[str, object]]:
    """لكل وحدة في خطة الكورس أصلٌ مطلوب: سكربت وصورة وفيديو."""
    return [
        {"module": module, "assets": ["سكربت", "صورة مصغرة", "مقطع فيديو"]}
        for module in modules
    ]


def assets_coverage(modules: list[str], assets: list[dict[str, object]]) -> dict[str, object]:
    """يفحص أن كل وحدة لها أصل كامل (الثلاثة) لا ناقص."""
    by_module = {str(item.get("module", "")): item.get("assets", []) for item in assets}
    required = {"سكربت", "صورة مصغرة", "مقطع فيديو"}
    incomplete = [m for m in modules if set(by_module.get(m, [])) != required]
    return {"total": len(modules), "incomplete": incomplete}


def main() -> None:
    print("== lab05: مواصفة صورة ومعاملاتها + تغطية أصول كورس ==")
    كاملة = image_spec({"الموضوع": "لوح تدريس على مكتب", "الأسلوب": "تصوير واقعي", "المقاس": "16:9"})
    ناقصة = image_spec({"الموضوع": "لوح تدريس على مكتب"})
    print(f"- مواصفة كاملة: {كاملة}")
    print(f"- مواصفة ناقصة: مرفوضة، النواقص = {ناقصة['missing']}")

    وحدات = ["أساسيات الأدوات", "برومبتات احترافية", "إنتاج الفيديو", "مشروع ختامي"]
    أصول = course_assets(وحدات)
    تغطية = assets_coverage(وحدات, أصول)
    print(f"- خطة كورس {تغطية['total']} وحدات × 3 أصول — الناقص: {تغطية['incomplete']}")
    مكسورة = assets_coverage(وحدات, أصول[:-1])
    print(f"- لو سقطت وحدة أخيرة: الناقص = {مكسورة['incomplete']}")

    assert كاملة["ok"] is True and ناقصة["ok"] is False
    assert ناقصة["missing"] == ["الأسلوب", "المقاس"]
    assert تغطية["incomplete"] == [] and مكسورة["incomplete"] == ["مشروع ختامي"]
    print("lab05 OK — المعاملات والتغطية مثبتان (أساس: استنتاج من إعلان المحورين)")


if __name__ == "__main__":
    main()
