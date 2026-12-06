#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""arabic_normalizer.py — مرآة بايثون (المكتبة القياسية فقط) لمهيّئ العربية
في ``src/lib/cells/arabicNormalizer.ts``: نفس القواعد، نفس الحالات الذهبية،
ونفس الضمانات (نقي، حتمي، ثابت عند إعادة التطبيق — idempotent).

الاستخدام كأداة:
  python3 tools/arabic_normalizer.py "مُحَمَّد"   # → محمد

وكوحدة:
  from arabic_normalizer import normalize_arabic, parse_arabic_number
"""

from __future__ import annotations

import re
import sys
import unicodedata

# Tashkeel ranges mirror the TS source: U+064B–U+065F, U+0670, U+06D6–U+06ED.
_TASHKEEL = re.compile("[ً-ٰٟۖ-ۭ]")
_TATWEEL = "ـ"  # U+0640
_MAP = str.maketrans(
    {
        "أ": "ا",  # U+0623 → U+0627
        "إ": "ا",  # U+0625 → U+0627
        "آ": "ا",  # U+0622 → U+0627
        "ٱ": "ا",  # U+0671 → U+0627
        "ى": "ي",  # U+0649 → U+064A
        "ی": "ي",  # U+06CC (Farsi yeh) → U+064A
        "ې": "ي",  # U+06D0 → U+064A
        "ة": "ه",  # U+0629 → U+0647
        "ک": "ك",  # U+06A9 (keheh) → U+0643
        "،": ",",  # U+060C
        "؛": ";",  # U+061B
        "؟": "?",  # U+061F
        "٫": ".",  # U+066B Arabic decimal separator
        "٬": ",",  # U+066C Arabic thousands separator
    }
)
_DIGITS = str.maketrans(
    {chr(0x0660 + i): str(i) for i in range(10)}
    | {chr(0x06F0 + i): str(i) for i in range(10)}
)
_NUMBER = re.compile(r"^-?\d+(\.\d+)?$")
_WHITESPACE = re.compile(r"\s+")


def to_western_digits(text: str) -> str:
    """Arabic-Indic (U+0660–U+0669) and Extended (U+06F0–U+06F9) digits → 0-9."""
    return text.translate(_DIGITS)


def normalize_arabic(input_text: str) -> str:
    """Text normalization for search/matching. Keep the original for display."""
    normalized = unicodedata.normalize("NFKC", input_text)
    normalized = _TASHKEEL.sub("", normalized).replace(_TATWEEL, "")
    normalized = to_western_digits(normalized.translate(_MAP))
    return _WHITESPACE.sub(" ", normalized).strip()


def search_key(input_text: str) -> str:
    """Dual-index key: normalized + case-folded."""
    return normalize_arabic(input_text).lower()


def matches(original: str, query: str) -> bool:
    key = search_key(query)
    return key == "" or key in search_key(original)


def parse_arabic_number(input_text: str) -> float | None:
    """Parses Arabic/Western amounts → float. None if invalid."""
    text = to_western_digits(unicodedata.normalize("NFKC", input_text))
    text = re.sub(r"[٬\s,]", "", text).replace("٫", ".")  # U+066C sep, U+066B decimal
    if not _NUMBER.match(text):
        return None
    return float(text)


if __name__ == "__main__":
    for arg in sys.argv[1:]:
        number = parse_arabic_number(arg)
        print(number if number is not None else normalize_arabic(arg))
