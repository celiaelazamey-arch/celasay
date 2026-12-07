#!/usr/bin/env python3
"""Guards for tools/arabicBatch.py — the only thing standing between a client's
file and a report about it.

The batch tool is the part a paying customer actually sees, so its two promises
get a test each: the output is the same on every run (determinism), and the
report names why lines changed instead of hiding it behind a count.
"""

from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

from arabicBatch import diff_kinds  # noqa: E402

TOOL = ROOT / "tools" / "arabicBatch.py"

SAMPLE = "  أَحْمَدُ  علي  \nمحمد ٢٠٢٥\nمُحَمَّد\nمرحبا\n"


def run_tool(source: Path, out: Path | None) -> str:
    cmd = [sys.executable, str(TOOL), str(source)]
    if out is not None:
        cmd += ["--out", str(out)]
    return subprocess.run(cmd, capture_output=True, text=True, check=True).stdout


class ArabicBatchTest(unittest.TestCase):
    def test_output_is_identical_across_runs(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "in.txt"
            src.write_text(SAMPLE, encoding="utf-8")
            a, b = Path(tmp) / "a.txt", Path(tmp) / "b.txt"
            run_tool(src, a)
            run_tool(src, b)
            self.assertEqual(a.read_text(encoding="utf-8"), b.read_text(encoding="utf-8"))

    def test_output_is_normalized_further_runs_change_nothing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "in.txt"
            src.write_text(SAMPLE, encoding="utf-8")
            once, twice = Path(tmp) / "1.txt", Path(tmp) / "2.txt"
            run_tool(src, once)
            run_tool(once, twice)
            self.assertEqual(once.read_text(encoding="utf-8"), twice.read_text(encoding="utf-8"))

    def test_digits_become_western_and_diacritics_drop(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "in.txt"
            src.write_text(SAMPLE, encoding="utf-8")
            out = Path(tmp) / "o.txt"
            run_tool(src, out)
            text = out.read_text(encoding="utf-8")
            self.assertIn("2025", text)
            self.assertNotIn("\u064b", text)
            self.assertNotIn("٢٠٢٥", text)

    def test_report_counts_and_names_causes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "in.txt"
            src.write_text(SAMPLE, encoding="utf-8")
            report = run_tool(src, None)
            self.assertIn("lines      : 4", report)
            # Three changed; 'مرحبا' was already clean and must not be counted.
            self.assertIn("changed    : 3", report)
            self.assertIn("whitespace", report)
            self.assertIn("digits", report)
            self.assertIn("diacritics/tatweel", report)

    def test_report_never_writes_a_file_unless_asked(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "in.txt"
            src.write_text(SAMPLE, encoding="utf-8")
            report = run_tool(src, None)
            self.assertIn("(not written)", report)
            self.assertEqual([p.name for p in Path(tmp).iterdir()], ["in.txt"])

    def test_missing_file_is_an_error_not_a_silent_empty_report(self) -> None:
        result = subprocess.run(
            [sys.executable, str(TOOL), "/nonexistent/client.txt"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(result.returncode, 2)
        self.assertIn("missing file", result.stderr)

    def test_causes_do_not_double_count_letters(self) -> None:
        # 'letters' must appear at most once per line, whatever else changed.
        self.assertEqual(diff_kinds("مُحَمَّد", "محمد").count("letters"), 1)
        self.assertEqual(diff_kinds("abc", "abc"), [])
        self.assertIn("digits", diff_kinds("٢٥", "25"))


if __name__ == "__main__":
    unittest.main()
