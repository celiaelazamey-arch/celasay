#!/usr/bin/env python3
"""Mirror tests for tools/arabic_examples.py (stdlib unittest, zero deps).

Pins the same documented outputs as tests/arabicExamples.test.ts so the
examples printed in src/lib/cells/README.md stay true on both sides.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from arabic_lexicon import ALL_PACKS  # noqa: E402
from arabic_normalizer import normalize_arabic  # noqa: E402
from arabic_suite import create_intent_detector, detect_intent, extract_amount, parse_spoken_number, rank  # noqa: E402


class ArabicExamplesTests(unittest.TestCase):
    def test_documented_outputs(self) -> None:
        self.assertEqual(normalize_arabic("مُحَمَّد أحمد ٢٠٢٧"), "محمد احمد 2027")
        items = ["مدرسة النور", "المدرسين الجدد", "مطعم الفردوس"]
        self.assertEqual([hit["index"] for hit in rank(items, "مدرسة")], [0, 1])
        result = detect_intent("الموقع مش شغال")
        self.assertEqual((result["intent"], result["pack"]), ("fix", "egyptian"))
        self.assertEqual(parse_spoken_number("ميتين وخمسين"), 250)
        self.assertEqual(parse_spoken_number("الف ونص"), 1500)
        self.assertEqual(extract_amount("دفعت ٥ الاف جنيه"), 5000)
        self.assertIsNone(extract_amount("ست البيت"))

    def test_gulf_pack_example(self) -> None:
        result = create_intent_detector(ALL_PACKS)("ابغى صفحة جديدة")
        self.assertEqual((result["intent"], result["pack"]), ("build", "gulf"))


if __name__ == "__main__":
    unittest.main()
