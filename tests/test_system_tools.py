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
            # pwsh دون provenance Microsoft يُسجّل missing بصدق — ليس انتحالاً
            if name == "pwsh" and info["status"] == "missing":
                continue
            if name == "zsh":
                # Apple build في build/tools/zsh-apple-118 يغلب PATH — صادق
                if info["status"] == "available":
                    self.assertTrue(info["path"])
                    self.assertTrue(info["version"])
                continue
            if shutil.which(name) is None:
                self.assertEqual(info["status"], "missing", f"{name} must never be faked")
            elif info["status"] == "available":
                self.assertTrue(info["path"])
                self.assertTrue(info["version"])

    def test_zsh_apple_build_evidence_when_present(self) -> None:
        ev = st.ROOT / "docs" / "evidence" / "zsh-apple-build.json"
        if not ev.is_file():
            self.skipTest("Apple zsh build evidence not present in this checkout")
        data = json.loads(ev.read_text(encoding="utf-8"))
        self.assertEqual(data["commit"], "666e91a595af505ef61d5f9b87df7a014a4937c6")
        self.assertEqual(data["archiveSha256"], "4d409f39637c91bbecc0fdb43acea73c41e4b20b89517b6c19f99234c036d077")
        self.assertEqual(data["executionTest"]["observed"], "shell-ok:42")
        self.assertTrue(data["executionTest"]["passed"])
        self.assertIn("apple", data["source"].lower())
        # binary path must be under ignored /build (no committed binaries)
        self.assertIn("build/tools/zsh-apple", data["binaryPath"])
        # Runner path is /home/runner/... while committed file is /home/user/...
        # both under ignored /build; check the actual build output rather than
        # the absolute string in the evidence so the test is stable across envs.
        build_zsh = st.ROOT / "build/tools/zsh-apple-118/bin/zsh"
        self.assertTrue(build_zsh.is_file() or Path(data["binaryPath"]).is_file(),
                        f"zsh binary not found at {build_zsh} nor at {data['binaryPath']}")

    def test_pwsh_never_uses_npm_shim(self) -> None:
        source = (st.ROOT / "tools" / "system_tools.py").read_text(encoding="utf-8")
        self.assertIn("_is_official_pwsh", source)
        self.assertNotIn("shell=True", source)
        report = st.probe(["pwsh"])
        # إن كان موجودًا على PATH لكن دون provenance، يجب أن يبقى missing بصدق
        if shutil.which("pwsh") is not None and report["pwsh"]["status"] == "missing":
            self.assertEqual(report["pwsh"]["path"], "")
            self.assertEqual(report["pwsh"]["version"], "")

    def test_build_script_pins_apple_source_and_sha(self) -> None:
        script = (st.ROOT / "tools" / "build-zsh.sh").read_text(encoding="utf-8")
        self.assertIn("666e91a595af505ef61d5f9b87df7a014a4937c6", script)
        self.assertIn("4d409f39637c91bbecc0fdb43acea73c41e4b20b89517b6c19f99234c036d077", script)
        self.assertIn("apple-oss-distributions/zsh", script)
        self.assertIn("./Util/preconfig", script)
        self.assertIn("configure", script)
        self.assertIn("SHA-256", script)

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

    def test_real_shell_json_and_search_commands(self) -> None:
        """The newly exposed commands execute real programs, not look-alike files."""
        with tempfile.TemporaryDirectory() as tmp:
            work = Path(tmp)
            zsh_script = work / "proof.zsh"
            zsh_script.write_text('print -r -- "shell-ok:$((6 * 7))"\n', encoding="utf-8")
            pwsh_script = work / "proof.ps1"
            pwsh_script.write_text(
                "$answer = 6 * 7\n"
                "[PSCustomObject]@{ Tool = 'pwsh'; Answer = $answer } | ConvertTo-Json -Compress\n",
                encoding="utf-8",
            )
            json_file = work / "proof.json"
            json_file.write_text('{"values":[6,7]}\n', encoding="utf-8")
            text_file = work / "proof.txt"
            text_file.write_text("CELASAY_RUNTIME_PROOF\n", encoding="utf-8")
            cases = [
                ("zsh", ["shell-script", "zsh", str(zsh_script)], "shell-ok:42"),
                ("pwsh", ["shell-script", "pwsh", str(pwsh_script)], '"Answer":42'),
                ("jq", ["jq-filter", str(json_file), '{answer: (.values[0] * .values[1])}'], '"answer":42'),
                ("rg", ["rg-search", "CELASAY_RUNTIME_PROOF", str(text_file)], "CELASAY_RUNTIME_PROOF"),
            ]
            for name, args, expected in cases:
                with self.subTest(tool=name):
                    # zsh يحسم عبر build/tools/zsh-apple-118 إن وُجد، pwsh عبر provenance فقط
                    if name == "zsh":
                        if st._resolve_zsh_binary() is None:
                            continue
                    elif name == "pwsh":
                        if st.probe(["pwsh"])["pwsh"]["status"] != "available":
                            continue
                    else:
                        if shutil.which(name) is None:
                            continue
                    result = subprocess.run(
                        [sys.executable, str(ROOT / "tools" / "system_tools.py"), *args],
                        capture_output=True, text=True, timeout=60,
                    )
                    self.assertEqual(result.returncode, 0, result.stderr)
                    self.assertIn(expected, result.stdout)

    def test_selftest_marks_only_observed_execution_as_passed(self) -> None:
        report = st.runtime_report()
        self.assertEqual(report["summary"]["total"], 6)
        rows = {row["tool"]: row for row in report["results"]}
        self.assertEqual(set(rows), set(st.TOOLS))
        for name, row in rows.items():
            with self.subTest(tool=name):
                self.assertIn(row["status"], {"passed", "missing", "broken"})
                if name == "pwsh" and st.probe(["pwsh"])["pwsh"]["status"] == "missing":
                    # honest missing when Microsoft provenance absent — never faked
                    self.assertEqual(row["status"], "missing")
                    continue
                if name == "zsh":
                    # Apple build path is provenance-audited
                    if st.probe(["zsh"])["zsh"]["status"] == "available":
                        self.assertEqual(row["status"], "passed", row["observed"])
                        self.assertIn("build/tools/zsh-apple", row["proof"])
                    continue
                if shutil.which(name) is None:
                    self.assertEqual(row["status"], "missing")
                elif st.probe([name])[name]["status"] == "available":
                    self.assertEqual(row["status"], "passed", row["observed"])
                    self.assertTrue(row["proof"])


if __name__ == "__main__":
    unittest.main()
