#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""حرّاس «سحر بايثون × Supabase» (`tools/supabase_magic.py`).

القيمة في بوابة تقارن الشجرة بلقطة حيّة ليست أن تمرّ اليوم، بل أن تسقط
عند أول انحراف صامت: جدول جديد بلا RLS، دالة بلا سحب، علامة درس محذوفة،
أو ملف أدلة لا يطابق إعادة الحساب. اختبار بوابة لا يسقط عند الكسر ليس
بوابة — لذلك نصف الاختبارات هنا يصنع الكسر عمدًا في جذر مؤقت.
"""

from __future__ import annotations

import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOL = ROOT / "tools" / "supabase_magic.py"

sys.path.insert(0, str(ROOT / "tools"))
import supabase_magic as magic  # noqa: E402


class RealTreePassesTests(unittest.TestCase):
    """الشجرة الحقيقية: كل الثوابت خضراء والدروس العشرة بعلاماتها."""

    def test_gate_passes_and_all_invariants_hold(self) -> None:
        report = magic.evaluate()
        self.assertEqual(report["summary"]["gate"], "pass")
        broken = [i["id"] for i in report["invariants"] if not i["ok"]]
        self.assertEqual(broken, [], f"ثوابت مكسورة على الشجرة الحقيقية: {broken}")
        self.assertEqual(report["summary"]["invariants_total"], 11)

    def test_lessons_are_anchored_to_specific_markers(self) -> None:
        report = magic.evaluate()
        self.assertEqual(report["summary"]["lessons_total"], 10)
        for lesson in report["lessons"]:
            with self.subTest(lesson=lesson["n"]):
                self.assertEqual(lesson["state"], magic.STATE_APPLIED)
                self.assertGreaterEqual(len(lesson["marker"].strip()), 8)

    def test_local_and_live_tables_are_the_same_eight(self) -> None:
        report = magic.evaluate()
        self.assertEqual(len(report["local"]["tables_created"]), 8)
        self.assertEqual(report["diff"]["tables_local_only"], [])
        self.assertEqual(report["diff"]["tables_live_only"], [])
        for t in magic.LIVE_SNAPSHOT["tables"]:  # type: ignore[union-attr]
            self.assertTrue(t["rls_enabled"])
            self.assertFalse(t["anon_select"])
            self.assertFalse(t["anon_insert"])

    def test_function_diff_is_exactly_the_two_documented_names(self) -> None:
        """محليٌّ فقط: ensure_personal_workspace · حيٌّ فقط: sync_agent_session."""
        report = magic.evaluate()
        self.assertEqual(report["diff"]["functions_local_only"], ["ensure_personal_workspace"])
        self.assertEqual(report["diff"]["functions_live_only"], ["sync_agent_session"])
        self.assertEqual(report["local"]["functions_without_explicit_revoke"], [])

    def test_migration_diff_is_pinned_to_personal_workspace(self) -> None:
        report = magic.evaluate()
        match = report["diff"]["migration_match"]
        self.assertEqual(match["local_only_files"], list(magic.EXPECTED_LOCAL_ONLY_MIGRATIONS))
        self.assertEqual(match["live_unmatched_names"], [])
        self.assertEqual(match["live_rows_total"], 18)
        # atomic_session_sync مطبّق مرتين حيًّا: صفّان لملفٍ محليٍّ واحد.
        atomic = next(
            m for m in match["mapping"] if m["local_file"] == "20261204000000_atomic_session_sync.sql"
        )
        self.assertEqual(len(atomic["live_rows"]), 2)


class GateFailsWhenBrokenTests(unittest.TestCase):
    """البوابة تسقط فعلًا: جذر فارغ، ودالة بلا سحب، وأدلة مُتلاعب بها."""

    def test_empty_root_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            report = magic.evaluate(Path(tmp))
        self.assertEqual(report["summary"]["gate"], "fail")
        self.assertTrue(report["invariants"])

    def test_function_without_revoke_is_named(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            mig = root / "supabase" / "migrations"
            mig.mkdir(parents=True)
            (mig / "20261201000000_demo.sql").write_text(
                "create table public.demo (id int);\n"
                "alter table public.demo enable row level security;\n"
                "create function public.unrevoked_demo() returns int language sql as 'select 1';\n",
                encoding="utf-8",
            )
            report = magic.evaluate(root)
        self.assertEqual(
            report["local"]["functions_without_explicit_revoke"], ["unrevoked_demo"]
        )
        broken_ids = {i["id"] for i in report["invariants"] if not i["ok"]}
        self.assertIn("every_function_revoked_from_anon_authenticated", broken_ids)

    def test_tampered_evidence_is_detected(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            evidence = root / magic.EVIDENCE_PATH
            evidence.parent.mkdir(parents=True)
            evidence.write_text('{"tampered": true}\n', encoding="utf-8")
            errors = magic.check_evidence(root, magic.evaluate())
        self.assertTrue(any("انحرف" in e for e in errors), errors)

    def test_missing_evidence_is_named_not_silent(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            errors = magic.check_evidence(Path(tmp), magic.evaluate())
        self.assertTrue(any("غائب" in e for e in errors), errors)


class EvidenceIsReproducibleTests(unittest.TestCase):
    """الملف الملتزم بايتاتُ إعادة الحساب — لا نسخة بشرية منه."""

    def test_committed_evidence_matches_recomputation(self) -> None:
        report = magic.evaluate()
        errors = magic.check_evidence(ROOT, report)
        self.assertEqual(errors, [], "; ".join(errors))

    def test_check_cli_exits_zero_on_real_tree(self) -> None:
        proc = subprocess.run(
            [sys.executable, str(TOOL), "--check"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stderr)

    def test_json_cli_is_parseable_and_matches_evaluate(self) -> None:
        import json

        proc = subprocess.run(
            [sys.executable, str(TOOL), "--json"],
            cwd=ROOT,
            capture_output=True,
            text=True,
            check=True,
        )
        parsed = json.loads(proc.stdout)
        self.assertEqual(parsed["summary"], magic.evaluate()["summary"])
        self.assertEqual(parsed["live_snapshot"]["project"]["ref"], "yqzhgogmtscoqejuxplv")
        # لا أسرار في اللقطة المنشورة: لا قيم مفاتيح بأي شكل.
        blob = proc.stdout
        for rx in magic.SECRET_SHAPE_RES:
            self.assertIsNone(rx.search(blob))


class SnapshotHonestyTests(unittest.TestCase):
    """اللقطة تعلن حدودها: تاريخ قياس، وخدمة realtime كما قِيسَت لا كما تُراد."""

    def test_snapshot_carries_its_measurement_date(self) -> None:
        self.assertEqual(magic.LIVE_SNAPSHOT["measured_on"], "2026-12-13")  # type: ignore[index]

    def test_realtime_discrepancy_is_recorded_not_hidden(self) -> None:
        info = magic.LIVE_SNAPSHOT["services"]["realtime"]["info"]  # type: ignore[index]
        self.assertIn("db_connected=false", info)

    def test_dashboard_org_is_operator_supplied_not_connector_claimed(self) -> None:
        self.assertIn("ftypomuzlunvebnmhdqr", magic.DASHBOARD_ORG_URL)
        connector_slug = magic.LIVE_SNAPSHOT["project"]["organization_slug"]  # type: ignore[index]
        self.assertNotIn("ftypomuzlunvebnmhdqr", connector_slug)


if __name__ == "__main__":
    unittest.main()
