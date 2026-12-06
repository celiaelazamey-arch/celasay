#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""arabic_examples.py — مرآة بايثون لـ ``src/lib/cells/examples.ts``: نفس
الأمثلة، نفس المخرجات (مثبتة في tests/test_arabic_examples.py).

التشغيل: python3 tools/arabic_examples.py
"""

from __future__ import annotations

from arabic_lexicon import ALL_PACKS
from arabic_normalizer import normalize_arabic
from arabic_suite import create_intent_detector, detect_intent, extract_amount, parse_spoken_number, rank


def _fmt(value: float | None) -> str:
    if value is None:
        return "None"
    return str(int(value)) if float(value).is_integer() else str(value)


def main() -> None:
    print("تطبيع   :", normalize_arabic("مُحَمَّد أحمد ٢٠٢٧"))
    print("بحث     :", [hit["index"] for hit in rank(["مدرسة النور", "المدرسين الجدد", "مطعم الفردوس"], "مدرسة")])
    print("نية     :", detect_intent("الموقع مش شغال"))
    print("نية (خليجي):", create_intent_detector(ALL_PACKS)("ابغى صفحة جديدة"))
    print("رقم     :", _fmt(parse_spoken_number("ميتين وخمسين")))
    print("رقم     :", _fmt(parse_spoken_number("الف ونص")))
    print("مبلغ    :", _fmt(extract_amount("دفعت ٥ الاف جنيه")))
    print("مبلغ    :", _fmt(extract_amount("ست البيت")))


if __name__ == "__main__":
    main()
