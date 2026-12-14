#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
lab02_search_skill.py — مهارة البحث كسلسلة حل: سؤال ← كلمات ← نتائج ← تجربة.

سحر البرمجة هنا: الفصل يعلن «قوة مهارة البحث» والوصف يجعلها سر تفوق
الزيرو بلا شهادة. المهارة تُبنى كودًا: قاعدة معرفة صغيرة (مشكلة ←
كلمات مفتاحية ← خطوات حل)، ودالة بحث تُدرِّج النتائج بتداخل الكلمات،
ودالة حل تُعيد أول نتيجة واثقة أو تعلن العجز بصراحة. البحث الجيد
ليس سحرًا: إنه ترتيب أفضل مرشح أولًا.

الأساس: «استنتاج» — الفصل والوصف يعلنان المركزية لا أمثلتها؛ قاعدة
المعرفة هنا أمثلة لعب معلنة (لا سجل بحث الزيرو الحقيقي)، والميكانيك
(تدريج بالتداخل، عجز معلن عند الغياب) هو المُبرهَن.

التشغيل: python3 tools/elzero_journey_labs/lab02_search_skill.py
"""

ELZERO_LAB02_SEARCH_SKILL = "ELZERO_LAB02_SEARCH_SKILL"

KNOWLEDGE_BASE: list[dict[str, object]] = [
    {
        "المشكلة": "منتدى vBulletin بطيء بعد إضافة إعلانات كثيرة",
        "الكلمات": ["منتدى", "بطيء", "vbulletin", "إعلانات"],
        "الحل": ["قلّل صفوف البنرات", "فعّل كاش المنتدى", "قِس زمن التحميل قبل/بعد"],
    },
    {
        "المشكلة": "دفع تكاليف سيرفر من الخارج بلا فيزا",
        "الكلمات": ["دفع", "سيرفر", "خارج", "تحويل"],
        "الحل": ["ابحث عن بوابات دفع دولية", "وثّق عمولات التحويل في دفتر التكاليف", "قارن البدائل شهريًّا"],
    },
    {
        "المشكلة": "خطأ 404 بعد نقل موقع",
        "الكلمات": ["404", "نقل", "روابط", "موقع"],
        "الحل": ["التقط الروابط القديمة من السجلات", "أعد توجيهها 301", "اختبر أهم عشر صفحات"],
    },
]


def search(query: str) -> list[tuple[int, dict[str, object]]]:
    """يدرّج مداخل القاعدة بمطابقة احتواء (كلمة داخل كلمة) احترامًا للصرف العربي.

    درجة المدخل = عدد كلماته التي تحتويها كلمة من الاستعلام أو تحتويها.
    يعيد (الدرجة، المدخل) مرتبة تنازليًّا، والغياب الكلي = قائمة فارغة.
    """
    tokens = {t.strip("،.؟?") for t in query.split() if t.strip("،.؟?")}
    scored = []
    for entry in KNOWLEDGE_BASE:
        words = {str(w).lower() for w in entry["الكلمات"]}  # type: ignore[union-attr]
        matched = sum(
            1 for w in words
            if any(w in token or token in w for token in tokens)
        )
        if matched:
            scored.append((matched, entry))
    return sorted(scored, key=lambda item: -item[0])


def solve(query: str) -> dict[str, object]:
    """أفضل حل مرشح أو عجز معلن — لا حل مُخترع عند غياب النتيجة."""
    hits = search(query)
    if not hits:
        return {"solved": False, "reason": "لا نتيجة مطابقة — وسّع الكلمات أو بدّل صياغة المشكلة (العجز المعلن جزء من المهارة)"}
    score, entry = hits[0]
    return {"solved": True, "score": score, "problem": entry["المشكلة"], "steps": entry["الحل"]}  # type: ignore[index]


def main() -> None:
    print("== lab02: البحث مهارة سلسلة ==")
    for query in ("المنتدى بطيء جدًّا", "كيف أدفع للسيرفر من الخارج", "مشكلة طقس الغد في القاهرة"):
        result = solve(query)
        if result["solved"]:
            print(f"- «{query}» ← {result['problem']} (درجة {result['score']}) خطوات: {result['steps']}")
        else:
            print(f"- «{query}» ← {result['reason']}")

    assert solve("المنتدى بطيء")["solved"] is True
    assert solve("طقس الغد")["solved"] is False  # عجز معلن لا ارتجال
    assert search("سيرفر خارج دفع")[0][1]["المشكلة"].startswith("دفع تكاليف")
    print("lab02 OK — تدريج بالتداخل وحل مرشح وعجز معلن عند الغياب")


if __name__ == "__main__":
    main()
