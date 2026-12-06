#!/usr/bin/env python3
"""Mirror tests for tools/arabic_normalizer.py (stdlib unittest, zero deps).

Same golden cases as tests/arabicNormalizer.test.ts so the TypeScript and
Python implementations cannot silently drift apart.
"""

from __future__ import annotations

import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from arabic_normalizer import matches, normalize_arabic, parse_arabic_number  # noqa: E402

GOLDEN: list[tuple[str, str]] = [
    ("أحمد", "احمد"),
    ("إسلام", "اسلام"),
    ("آمنة", "امنه"),
    ("مُحَمَّد", "محمد"),
    ("مـــحمد", "محمد"),
    ("مدرسة", "مدرسه"),
    ("على", "علي"),
    ("مصر ٢٠٢٧", "مصر 2027"),
    ("۱۲۳", "123"),
    ("  كلمة   وكلمة ", "كلمه وكلمه"),
    ("كيف؟", "كيف?"),
    ("ﷲ", "الله"),
    ("Mohamed محمد", "Mohamed محمد"),
]


class NormalizeArabicTests(unittest.TestCase):
    def test_golden_cases(self) -> None:
        for raw, expected in GOLDEN:
            with self.subTest(raw=raw):
                self.assertEqual(normalize_arabic(raw), expected)

    def test_idempotent(self) -> None:
        samples = [raw for raw, _ in GOLDEN] + ["أَهْلًا بِالعالَم ١٢٣", "ﷲ أكبر"]
        for sample in samples:
            with self.subTest(sample=sample):
                once = normalize_arabic(sample)
                self.assertEqual(normalize_arabic(once), once)

    def test_no_arabic_indic_digits_remain(self) -> None:
        for raw, _ in GOLDEN:
            self.assertIsNone(__import__("re").search(r"[٠-٩۰-۹]", normalize_arabic(raw)))


class MatchesAndNumbersTests(unittest.TestCase):
    def test_diacritics_insensitive_search(self) -> None:
        self.assertTrue(matches("مُحَمَّد علي", "محمد"))

    def test_hamza_insensitive_search(self) -> None:
        self.assertTrue(matches("أحمد", "احمد"))

    def test_parses_amounts(self) -> None:
        self.assertEqual(parse_arabic_number("١٢٬٣٤٥٫٥٠"), 12345.5)
        self.assertEqual(parse_arabic_number("12,345.50"), 12345.5)
        self.assertIsNone(parse_arabic_number("abc"))


if __name__ == "__main__":
    unittest.main()
