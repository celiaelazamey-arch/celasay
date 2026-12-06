#!/usr/bin/env python3
"""Mirror tests for tools/arabic_suite.py (stdlib unittest, zero deps).

Same golden cases as tests/arabicSuite.test.ts so the TypeScript and Python
implementations of the Arabic suite cannot silently drift apart.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from arabic_normalizer import normalize_arabic  # noqa: E402
from arabic_suite import detect_intent, extract_amount, parse_spoken_number, rank, stem  # noqa: E402


class StemTests(unittest.TestCase):
    def test_golden_cases(self) -> None:
        golden = [("المدرسة", "مدرس"), ("المدرسين", "مدرس"), ("كتاب", "كتاب"), ("بيت", "بيت")]
        for raw, expected in golden:
            with self.subTest(raw=raw):
                self.assertEqual(stem(normalize_arabic(raw)), expected)

    def test_leaves_latin_untouched(self) -> None:
        self.assertEqual(stem("hello"), "hello")


class RankTests(unittest.TestCase):
    ITEMS = ["مدرسة النور", "المدرسين الجدد", "مطعم الفردوس", "Mohamed Ali"]

    def test_substring_first_stems_next(self) -> None:
        result = rank(self.ITEMS, "مدرسة")
        self.assertEqual(result[0]["index"], 0)
        indices = [hit["index"] for hit in result]
        self.assertIn(1, indices)
        self.assertNotIn(2, indices)

    def test_empty_query_keeps_order(self) -> None:
        self.assertEqual(len(rank(self.ITEMS, "")), 4)

    def test_case_insensitive_latin(self) -> None:
        self.assertEqual(rank(self.ITEMS, "mohamed")[0]["index"], 3)


class IntentTests(unittest.TestCase):
    def test_golden_cases(self) -> None:
        golden = [
            ("عايز ابني صفحة تسجيل دخول", "build"),
            ("الموقع مش شغال", "fix"),
            ("فيه ايرور في الصفحة", "fix"),
            ("اشرح لي الفرق بين جدولين", "explain"),
            ("ازاي اعمل زرار", "explain"),
            ("انشر التعديلات", "deploy"),
            ("راجع الكود ده", "review"),
            ("لخص المقال", "summarize"),
            ("ترجم الفقرة", "translate"),
            ("اهلا", "greeting"),
            ("السلام عليكم", "greeting"),
            ("طقس اليوم", "unknown"),
        ]
        for text, expected in golden:
            with self.subTest(text=text):
                self.assertEqual(detect_intent(text)["intent"], expected)

    def test_fix_outranks_build(self) -> None:
        self.assertEqual(detect_intent("عايز اصلح الخطأ")["intent"], "fix")

    def test_pack_attribution(self) -> None:
        self.assertEqual(detect_intent("ازيك")["pack"], "egyptian")
        self.assertEqual(detect_intent("انشر التعديلات")["pack"], "msa")
        self.assertIsNone(detect_intent("طقس اليوم")["pack"])


class SpokenNumberTests(unittest.TestCase):
    def test_golden_cases(self) -> None:
        golden = [
            ("ميتين وخمسين", 250), ("الف وخمسميه", 1500), ("تلات تلاف", 3000),
            ("خمسة وعشرين الف", 25000), ("مية وخمسة", 105), ("الفين", 2000),
            ("مليون", 1e6), ("احداشر", 11),
        ]
        for text, expected in golden:
            with self.subTest(text=text):
                self.assertEqual(parse_spoken_number(text), expected)

    def test_non_number_is_none(self) -> None:
        self.assertIsNone(parse_spoken_number("سلام"))

    def test_halves(self) -> None:
        self.assertEqual(parse_spoken_number("الف ونص"), 1500)
        self.assertEqual(parse_spoken_number("خمسة ونص"), 5.5)
        self.assertEqual(parse_spoken_number("مليون ونص"), 1.5e6)
        self.assertEqual(parse_spoken_number("نص"), 0.5)


class ExtractAmountTests(unittest.TestCase):
    def test_golden_cases(self) -> None:
        golden = [
            ("دفعت ميتين جنيه", 200), ("دفعت 5 الاف جنيه", 5000),
            ("المبلغ ١٢٣٫٥ جنيه", 123.5), ("اشتريت بـ ١٢٬٥٠٠ جنيه", 12500),
            ("مفيش مبلغ", None),
        ]
        for text, expected in golden:
            with self.subTest(text=text):
                self.assertEqual(extract_amount(text), expected)

    def test_currency_guard(self) -> None:
        # Spoken runs without a following currency word are not amounts.
        self.assertIsNone(extract_amount("ست البيت"))
        self.assertIsNone(extract_amount("اكتب النص"))
        self.assertEqual(extract_amount("ست البيت", require_currency=False), 6)


if __name__ == "__main__":
    unittest.main()
