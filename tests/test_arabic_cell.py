#!/usr/bin/env python3
"""Mirror tests for tools/arabic_cell.py (stdlib unittest, zero deps).

Same behaviours as tests/arabicOpsCell.test.ts: the atomic cell dispatch and
the MCP-shaped tool surface cannot silently drift from the TypeScript side.
"""

from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from arabic_cell import SERVER_INFO, TOOLS, arabic_cell_health, arabic_cell_run, call_tool  # noqa: E402


class ArabicCellTests(unittest.TestCase):
    def test_normalize_and_search_key(self) -> None:
        self.assertEqual(
            arabic_cell_run({"op": "normalize", "text": "أحمد"}),
            {"op": "normalize", "value": "احمد"},
        )
        self.assertEqual(
            arabic_cell_run({"op": "searchKey", "text": "Mohamed محمد"}),
            {"op": "searchKey", "value": "mohamed محمد"},
        )

    def test_intent_with_pack_attribution(self) -> None:
        result = arabic_cell_run({"op": "intent", "text": "ازيك"})
        self.assertEqual(result["value"]["intent"], "greeting")
        self.assertEqual(result["value"]["pack"], "egyptian")

    def test_number_and_amount(self) -> None:
        self.assertEqual(arabic_cell_run({"op": "number", "text": "ميتين وخمسين"})["value"], 250)
        self.assertEqual(arabic_cell_run({"op": "amount", "text": "دفعت ميتين جنيه"})["value"], 200)
        self.assertIsNone(arabic_cell_run({"op": "amount", "text": "ست البيت"})["value"])

    def test_rank_and_health(self) -> None:
        result = arabic_cell_run({"op": "rank", "items": ["مطعم الفردوس", "مدرسة النور"], "query": "مدرسة"})
        self.assertEqual(result["value"][0]["index"], 1)
        self.assertEqual(arabic_cell_health(), {"ok": True})


class McpSurfaceTests(unittest.TestCase):
    def test_tools_advertised_read_only(self) -> None:
        self.assertEqual(SERVER_INFO, {"name": "arabic-normalizer", "version": "0.2.0"})
        self.assertEqual(
            [tool["name"] for tool in TOOLS],
            ["arabic_normalize", "arabic_intent", "arabic_number", "arabic_amount", "arabic_rank"],
        )
        for tool in TOOLS:
            self.assertEqual(
                tool["annotations"],
                {"readOnlyHint": True, "idempotentHint": True, "openWorldHint": False},
            )

    def test_dispatch(self) -> None:
        result = call_tool("arabic_normalize", {"text": "أحمد"})
        self.assertNotIn("isError", result)
        self.assertEqual(json.loads(result["content"][0]["text"]), "احمد")

    def test_rejects_unknown_and_invalid(self) -> None:
        self.assertTrue(call_tool("arabic_nope", {"text": "x"})["isError"])
        self.assertTrue(call_tool("arabic_normalize", {"text": 42})["isError"])
        self.assertTrue(call_tool("arabic_rank", {"items": "x", "query": "y"})["isError"])


if __name__ == "__main__":
    unittest.main()
