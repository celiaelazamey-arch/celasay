#!/usr/bin/env python3
"""Self-tests for the real system-capability layer (tools/system_tools.py).

These tests distinguish an actual executable from a declared name: no test ever
marks a missing binary as available, and the exec paths run real binaries when
present (honestly skipped when a CI runner does not ship them).
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import system_tools as st  # noqa: E402


class SystemToolsTests(unittest.TestCase):
    def test_probe_classifies_every_declared_tool_honestly(self) -> None:
        report = st.probe()
        self.assertEqual(set(report), set(st.TOOLS))
        for name, info in report.items():
            self.assertIn(info["status"], {"available", "broken", "missing"})
            if shutil.which(name) is None:
                self.assertEqual(info["status"], "missing", f"{name} must never be faked")
            elif info["status"] == "available":
                self.assertTrue(info["path"])
                self.assertTrue(info["version"])

    def test_check_can_fail_on_missing_required_tool(self) -> None:
        report = st.probe()
        absent = [name for name, info in report.items() if info["status"] != "available"]
        if absent:
            self.assertEqual(st.main(["check", "--require", absent[0]]), 1)

    def test_never_invokes_a_shell(self) -> None:
        source = (ROOT / "tools" / "system_tools.py").read_text(encoding="utf-8")
        self.assertNotIn("shell=True", source)

    def test_real_sqlite_query(self) -> None:
        if shutil.which("sqlite3") is None:
            self.skipTest("sqlite3 CLI not installed in this runtime")
        with tempfile.TemporaryDirectory() as tmp:
            db = str(Path(tmp) / "test.db")
            subprocess.run(["sqlite3", db, "CREATE TABLE t(id INTEGER, name TEXT);"
                            "INSERT INTO t VALUES (7, 'celasay');"], check=True)
            result = subprocess.run(
                [sys.executable, str(ROOT / "tools" / "system_tools.py"),
                 "sqlite-query", db, "SELECT id, name FROM t;"],
                capture_output=True, text=True, check=True,
            )
            self.assertEqual(json.loads(result.stdout), [{"id": 7, "name": "celasay"}])

    def test_real_media_probe_and_thumbnail(self) -> None:
        if shutil.which("ffmpeg") is None:
            self.skipTest("ffmpeg binary not installed in this runtime")
        with tempfile.TemporaryDirectory() as tmp:
            clip = str(Path(tmp) / "clip.mp4")
            frame = str(Path(tmp) / "frame.png")
            subprocess.run(
                ["ffmpeg", "-hide_banner", "-loglevel", "error",
                 "-f", "lavfi", "-i", "color=c=blue:s=32x32:d=1",
                 "-pix_fmt", "yuv420p", clip],
                check=True,
            )
            info = subprocess.run(
                [sys.executable, str(ROOT / "tools" / "system_tools.py"), "media-info", clip],
                capture_output=True, text=True, check=True,
            )
            self.assertIn("Stream #", info.stdout)
            thumb = subprocess.run(
                [sys.executable, str(ROOT / "tools" / "system_tools.py"),
                 "media-thumb", clip, frame],
                capture_output=True, text=True, check=True,
            )
            self.assertEqual(thumb.returncode, 0)
            self.assertGreater(Path(frame).stat().st_size, 0)


if __name__ == "__main__":
    unittest.main()
