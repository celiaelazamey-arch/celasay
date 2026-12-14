"""حراسة سلامة الترخيص: «استفدنا من الفكرة» يجب أن تبقى قابلة للإثبات.

القاعدة الأهم: **مصدر AGPL لا يجوز أن يتحوّل إلى كود داخل مستودع خاص**،
و«انتهت مدة المراجعة» لا تُقرأ «ما زال ساريًا».
"""
import contextlib
import io
import json
import sys
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))
import externalSourceGuard as guard  # noqa: E402

TODAY = date(2026, 12, 14)


def source(**over):
    base = {
        "id": "example/source",
        "url": "https://github.com/example/source",
        "license": "MIT",
        "licenseScope": "source code",
        "snapshot": "abc1234 / 2026-12-14",
        "reviewedAt": "2026-12-14",
        "reviewBy": "2027-01-14",
        "codeCopied": False,
        "assetsCopied": False,
        "taken": "concepts only",
        "commercialUse": "permissive",
        "risk": "low",
        "notes": "read-only",
    }
    base.update(over)
    return base


def register(sources=None, watch=None, **over):
    base = {
        "schema": 1,
        "purpose": "unit-test fixture",
        "selfSlug": "celiaelazamey-arch/celasay",
        "selfLicense": "Proprietary — All Rights Reserved (LICENSE.md)",
        "reviewCycleDays": 31,
        "watch": list(watch) if watch is not None else ["example/source"],
        "sources": list(sources) if sources is not None else [source()],
    }
    base.update(over)
    return base


def write_temp(obj) -> Path:
    tmp = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8")
    json.dump(obj, tmp, ensure_ascii=False)
    tmp.close()
    return Path(tmp.name)


class ExternalSourceGuardTests(unittest.TestCase):
    def test_real_register_is_valid(self):
        reg = guard.load_register(guard.DEFAULT_REGISTER)
        guard.validate_register(reg, today=TODAY)
        self.assertEqual(len(reg["sources"]), 2)

    def test_real_repo_passes_the_check_gate(self):
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            self.assertEqual(guard.check(guard.DEFAULT_REGISTER, today=TODAY), 0)
        self.assertIn('"status": "PASS"', out.getvalue())

    def test_missing_register_file_fails(self):
        # الفشل متعمَّد؛ يُكتم خرج stderr كي لا يختلط بفشل حقيقي في سجلّ الاختبارات.
        with contextlib.redirect_stderr(io.StringIO()):
            self.assertEqual(guard.check("/tmp/definitely-missing-register.json", today=TODAY), 1)

    def test_copyleft_source_with_copied_code_is_rejected(self):
        reg = register([source(license="AGPL-3.0-only", codeCopied=True)])
        with self.assertRaises(guard.RegisterError):
            guard.validate_register(reg, today=TODAY)

    def test_copyleft_source_with_copied_assets_is_rejected(self):
        reg = register([source(license="AGPL-3.0-only", assetsCopied=True)])
        with self.assertRaises(guard.RegisterError):
            guard.validate_register(reg, today=TODAY)

    def test_expired_review_is_rejected_not_silently_accepted(self):
        reg = register([source(reviewBy="2026-12-13")])
        with self.assertRaises(guard.RegisterError):
            guard.validate_register(reg, today=TODAY)

    def test_watched_source_without_entry_is_rejected(self):
        reg = register(watch=["example/source", "unknown/other"])
        with self.assertRaises(guard.RegisterError):
            guard.validate_register(reg, today=TODAY)

    def test_missing_required_field_is_rejected(self):
        bad = source()
        del bad["commercialUse"]
        with self.assertRaises(guard.RegisterError):
            guard.validate_register(register([bad]), today=TODAY)

    def test_self_license_must_stay_proprietary(self):
        reg = register(selfLicense="MIT")
        with self.assertRaises(guard.RegisterError):
            guard.validate_register(reg, today=TODAY)

    def test_contamination_marker_inside_src_is_detected(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "src").mkdir()
            (root / "src" / "infected.ts").write_text("// GNU AFFERO GENERAL PUBLIC LICENSE\n", encoding="utf-8")
            with patch.object(guard, "ROOT", root):
                findings = guard.contamination_findings()
            self.assertTrue(any("restricted license marker" in f for f in findings))

    def test_denylisted_dependency_is_detected(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "package.json").write_text(
                json.dumps({"dependencies": {"@mediapipe/tasks-vision": "^0.10.22"}}), encoding="utf-8")
            with patch.object(guard, "ROOT", root):
                findings = guard.contamination_findings()
            self.assertTrue(any("denylisted dependency" in f for f in findings))

    def test_unregistered_slugs_are_informational_not_a_false_failure(self):
        out = io.StringIO()
        with patch.object(guard, "find_slugs", return_value={"torvalds/linux": ["docs/x.md"]}):
            with contextlib.redirect_stdout(out):
                rc = guard.check(guard.DEFAULT_REGISTER, today=TODAY)
        self.assertEqual(rc, 0)
        self.assertIn("torvalds/linux", out.getvalue())
        self.assertIn("informationalOnly", out.getvalue())

    def test_slug_regex_and_cleanup_do_not_mangle_repo_names(self):
        text = "see github.com/hindsightai/hindsight and github.com/example/source.git"
        slugs = [s.removesuffix(".git") for s in guard.SLUG_RE.findall(text)]
        self.assertEqual(slugs, ["hindsightai/hindsight", "example/source"])

    def test_module_is_stdlib_only_and_network_free(self):
        src = (ROOT / "tools" / "externalSourceGuard.py").read_text(encoding="utf-8")
        for forbidden in ("requests", "urllib", "httpx", "subprocess", "socket", "openai"):
            self.assertNotIn(f"import {forbidden}", src)

    def test_check_is_deterministic(self):
        a = io.StringIO()
        b = io.StringIO()
        with contextlib.redirect_stdout(a):
            guard.check(guard.DEFAULT_REGISTER, today=TODAY)
        with contextlib.redirect_stdout(b):
            guard.check(guard.DEFAULT_REGISTER, today=TODAY)
        self.assertEqual(a.getvalue(), b.getvalue())


if __name__ == "__main__":
    unittest.main()
