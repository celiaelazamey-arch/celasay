#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Guard for tools/nexus_check.py — the gate that was measuring itself.

Why this file exists
--------------------
`nexus_check.py` is documented as the gate that protects the post-deploy
identity contract and Drive naming. On 2026-12-12 it was found to pass on
evidence it never read:

  * `precommit.mjs` ran it with `watch: []`, so its exit code was discarded.
  * Inside the tool, `git ls-files` failed silently in a tree without git,
    the file list came back empty, and "no full SHA in the map" therefore
    reported success over an empty string. The gate was green because it had
    nothing to look at.
  * The map's path set was never compared to git, so an unreferenced test file
    or a not-yet-generated map passed unnoticed.

These tests pin the coverage contract instead of the message text: a path the
gate cannot see must produce a gap, and a path the map invents must too. They
also prove the real, committed tree has zero gaps — the check that would have
caught `tools/nodeTestSuite.mjs` on the day it was added.
"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import nexus_check  # noqa: E402


class CoverageGapTests(unittest.TestCase):
    """فجوة واحدة = فشل. أداة فحص تقبل «لا شيء» ليست فحصًا."""

    def test_unreferenced_file_in_the_tree_is_a_gap(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "tests").mkdir()
            (root / "tests" / "orphan.test.ts").write_text("// unreferenced\n", encoding="utf-8")
            subprocess.run(["git", "init", "-q"], cwd=root, check=True)
            subprocess.run(["git", "add", "-A"], cwd=root, check=True)
            gaps = nexus_check.coverage_gaps(set(), root)
        self.assertEqual(len(gaps), 1)
        self.assertIn("orphan.test.ts", gaps[0])
        self.assertIn("ليست في الخريطة", gaps[0])

    def test_map_path_missing_from_the_tree_is_a_gap(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            subprocess.run(["git", "init", "-q"], cwd=root, check=True)
            gaps = nexus_check.coverage_gaps({"docs/GONE.md"}, root)
        self.assertEqual(len(gaps), 1)
        self.assertIn("docs/GONE.md", gaps[0])
        self.assertIn("ليست في الشجرة", gaps[0])

    def test_matching_sets_produce_no_gap(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "a.md").write_text("x\n", encoding="utf-8")
            subprocess.run(["git", "init", "-q"], cwd=root, check=True)
            subprocess.run(["git", "add", "-A"], cwd=root, check=True)
            self.assertEqual(nexus_check.coverage_gaps({"a.md"}, root), [])

    def test_gitless_tree_is_checked_for_existence_and_says_so(self) -> None:
        """بلا git لا يمكن مقارنة «لا شيء خارج الخريطة»، لكن الوجود يُفحص ويُعلَن الحدّ."""
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "present.md").write_text("x\n", encoding="utf-8")
            self.assertEqual(nexus_check.coverage_gaps({"present.md"}, root), [])
            gaps = nexus_check.coverage_gaps({"absent.md"}, root)
        self.assertEqual(len(gaps), 1)
        self.assertIn("absent.md", gaps[0])


class RealTreeTests(unittest.TestCase):
    """الشجرة الملتزمة نفسها: صفر فجوة. هذا ما كان سيُسقط الملف الجديد يوم إضافته."""

    def test_committed_map_covers_exactly_the_git_visible_tree(self) -> None:
        data = json.loads((ROOT / "src" / "data" / "nexusMap.json").read_text(encoding="utf-8"))
        gaps = nexus_check.coverage_gaps({e["path"] for e in data["entries"]}, ROOT)
        self.assertEqual(gaps, [], "الخريطة لا تساوي الشجرة — أعد `tools/nexus_map.py --write`")

    def test_the_gate_itself_is_green_on_the_committed_tree(self) -> None:
        result = subprocess.run(
            [sys.executable, "tools/nexus_check.py"],
            cwd=ROOT, capture_output=True, text=True, timeout=180,
        )
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
