#!/usr/bin/env python3
"""Golden-eval mirror for tools/arabic_golden.py (stdlib unittest).

Same seed set and regression floor as tests/arabicGolden.test.ts: intent
must stay at or above BASELINE, numbers and normalize must stay perfect.
"""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from arabic_golden import AMOUNT_TEXTS, BASELINE, INTENT_CASES, NORMALIZE_CASES, NUMBER_CASES  # noqa: E402
from arabic_normalizer import normalize_arabic  # noqa: E402
from arabic_suite import detect_intent, extract_amount, parse_spoken_number  # noqa: E402


def _accuracy(ok: int, total: int) -> float:
    return round(ok / total * 1000) / 1000


class GoldenEvalTests(unittest.TestCase):
    def test_intent_at_or_above_baseline(self) -> None:
        misses = [text for text, expected in INTENT_CASES if detect_intent(text)["intent"] != expected]
        accuracy = _accuracy(len(INTENT_CASES) - len(misses), len(INTENT_CASES))
        self.assertGreaterEqual(accuracy, BASELINE["intent"], f"misses: {misses}")

    def test_numbers_perfect(self) -> None:
        misses = [
            text
            for text, expected in NUMBER_CASES
            if (extract_amount(text) if text in AMOUNT_TEXTS else parse_spoken_number(text)) != expected
        ]
        self.assertEqual(misses, [])

    def test_normalize_perfect(self) -> None:
        misses = [text for text, expected in NORMALIZE_CASES if normalize_arabic(text) != expected]
        self.assertEqual(misses, [])


if __name__ == "__main__":
    unittest.main()
