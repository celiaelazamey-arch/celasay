#!/usr/bin/env python3
"""Self-tests for tools/verify_real.py (stdlib unittest, zero deps, no network).

Guards against the exact silent-pass bugs discovered during the 2026-12-06 audit:
a failing typecheck, build, or npm audit MUST flip the verdict to NO-GO.
"""

from __future__ import annotations

import json
import re
import shutil
import tempfile
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import verify_real as vr  # noqa: E402


def _healthy_suite() -> dict:
    return {
        "lint": {"ok": True},
        "typecheck": {"ok": True},
        "vitest": {"ok": True, "files_passed": 36, "tests_passed": 376},
        "readiness_tests": {"ok": True},
        "precommit_tests": {"ok": True},
        "build": {"ok": True},
        "npm_audit": {"ok": True, "summary": "found 0 vulnerabilities"},
    }


def _healthy_live() -> dict:
    return {
        "reachable": False,
        "health": {
            "ok": True,
            "status": "healthy",
            "checks": {
                "authConfigured": True,
                "supabaseSyncConfigured": True,
                "distributedRateLimit": True,
                "vercelApiConfigured": True,
                "googleDriveConnectorConfigured": True,
                "githubConnectorConfigured": False,
                "notionConnectorConfigured": False,
                "linearConnectorConfigured": False,
                "dropboxConnectorConfigured": False,
                "liveLlmProviders": ["openai", "gemini", "openrouter"],
            },
        },
    }


class GateContractTests(unittest.TestCase):
    """The gate fingerprint must fail on behaviour loss, not on copy changes."""

    def _mutate(self, old: str, new: str) -> bool:
        """Apply an edit to the real AuthModal source and re-run the check."""
        source = (ROOT / "src/components/AuthModal.tsx").read_text(encoding="utf-8")
        self.assertIn(old, source, "mutation target must still exist")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "next.config.mjs").touch()
            (root / "src/components").mkdir(parents=True, exist_ok=True)
            (root / "src/app/api/supabase").mkdir(parents=True, exist_ok=True)
            (root / "src/app/api/health").mkdir(parents=True, exist_ok=True)
            (root / "src/components/AuthModal.tsx").write_text(
                source.replace(old, new, 1), encoding="utf-8"
            )
            # The other fingerprints read unrelated files; only the gate is
            # under test here, so copy them through unchanged.
            for rel in ("src/app/layout.tsx", "src/app/api/supabase/route.ts",
                        "src/app/api/health/route.ts", "next.config.mjs"):
                shutil.copyfile(ROOT / rel, root / rel)
            return vr.check_fingerprints(root)["gate_in_authmodal"]

    def test_copy_change_does_not_break_the_fingerprint(self) -> None:
        # Re-wording the promise is allowed: same behaviour, new sentence.
        self.assertTrue(
            self._mutate(
                "مساحة عمل خاصة: المحادثة والملفات والمعاينة تُحفظ في حسابك وحده.",
                "مساحتك وحدك: كل محادثة وملف يبقيان في حسابك.",
            )
        )

    def test_removing_the_sign_in_guard_fails_the_fingerprint(self) -> None:
        self.assertFalse(self._mutate("if (!open) return null;", ""))

    def test_removing_the_configured_gate_fails_the_fingerprint(self) -> None:
        self.assertFalse(self._mutate("disabled={loading || !configured}", ""))

    def test_removing_the_auth_call_fails_the_fingerprint(self) -> None:
        source = (ROOT / "src/components/AuthModal.tsx").read_text(encoding="utf-8")
        # Drop every sign-in/sign-up helper reference.
        mutated = re.sub(
            r"signInWithEmailCookie|signUpWithEmailCookie|signInWithPassword",
            "noop",
            source,
        )
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / "next.config.mjs").touch()
            (root / "src/components").mkdir(parents=True, exist_ok=True)
            (root / "src/app/api/supabase").mkdir(parents=True, exist_ok=True)
            (root / "src/app/api/health").mkdir(parents=True, exist_ok=True)
            (root / "src/components/AuthModal.tsx").write_text(mutated, encoding="utf-8")
            for rel in ("src/app/layout.tsx", "src/app/api/supabase/route.ts",
                        "src/app/api/health/route.ts", "next.config.mjs"):
                shutil.copyfile(ROOT / rel, root / rel)
            self.assertFalse(vr.check_fingerprints(root)["gate_in_authmodal"])


class VerifyRealNoSilentPassTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.evidence = json.loads(vr.EVIDENCE_PATH.read_text(encoding="utf-8"))
        cls.static_audit = vr.run_static_audit(cls.evidence, ROOT)
        cls.fps = vr.check_fingerprints(ROOT)

    def test_real_tree_static_audit_is_clean(self) -> None:
        self.assertTrue(self.static_audit["ok"], f"Static audit failed: {self.static_audit}")
        self.assertEqual(self.static_audit["api_routes"]["missing_auth"], [])
        self.assertEqual(self.static_audit["api_routes"]["missing_rate_limit"], [])
        self.assertEqual(self.static_audit["api_routes"]["unsafe_fetch"], [])
        self.assertEqual(self.static_audit["workflows"]["unpinned"], [])
        self.assertEqual(self.static_audit["workflows"]["missing_timeout"], [])
        self.assertEqual(self.static_audit["workflows"]["unsafe_run_exprs"], [])
        self.assertTrue(all(self.fps.values()), f"Fingerprints mismatch: {self.fps}")

    def test_typecheck_failure_forces_no_go(self) -> None:
        suite = _healthy_suite()
        suite["typecheck"] = {"ok": False}
        claims = vr.build_claims(self.evidence, _healthy_live(), suite, self.fps, self.static_audit)
        score, verdict = vr.compute_verdict(claims)
        self.assertIn("L1", score["failed"])
        self.assertTrue(verdict.startswith("NO-GO"))

    def test_build_failure_forces_no_go(self) -> None:
        suite = _healthy_suite()
        suite["build"] = {"ok": False}
        claims = vr.build_claims(self.evidence, _healthy_live(), suite, self.fps, self.static_audit)
        score, verdict = vr.compute_verdict(claims)
        self.assertIn("L1", score["failed"])
        self.assertTrue(verdict.startswith("NO-GO"))

    def test_npm_audit_failure_forces_no_go(self) -> None:
        suite = _healthy_suite()
        suite["npm_audit"] = {"ok": False}
        claims = vr.build_claims(self.evidence, _healthy_live(), suite, self.fps, self.static_audit)
        score, verdict = vr.compute_verdict(claims)
        self.assertIn("L1", score["failed"])
        self.assertTrue(verdict.startswith("NO-GO"))

    def test_quick_mode_is_never_labeled_full_go(self) -> None:
        suite = _healthy_suite()
        suite["build"] = {"ok": None, "skipped": "--quick"}
        suite["npm_audit"] = {"ok": None, "skipped": "--quick"}
        claims = vr.build_claims(self.evidence, _healthy_live(), suite, self.fps, self.static_audit)
        score, verdict = vr.compute_verdict(claims, quick=True)
        self.assertEqual(score["failed"], [])
        self.assertIn("L1", score["bounded"])
        self.assertTrue(verdict.startswith("QUICK-PASS"))

    def test_workflow_scanner_catches_unpinned_and_shell_injection(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            troot = Path(tmp)
            wf_dir = troot / ".github" / "workflows"
            wf_dir.mkdir(parents=True)
            (wf_dir / "bad.yml").write_text(
                "name: bad\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n"
                "      - uses: actions/checkout@v4\n"
                "      - run: echo \"${{ steps.probe.outputs.failures }}\"\n",
                encoding="utf-8",
            )
            res = vr.scan_workflows(troot)
            self.assertFalse(res["ok"])
            self.assertEqual(len(res["unpinned"]), 1)
            self.assertEqual(len(res["missing_timeout"]), 1)
            self.assertEqual(len(res["unsafe_run_exprs"]), 1)

    def test_secret_scanner_flags_leaked_token_prefix(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            troot = Path(tmp)
            fake_token = "ghp_" + "A1b2C3d4E5f6G7h8I9j0K1"
            (troot / "leak.txt").write_text(f"token={fake_token}\n", encoding="utf-8")
            res = vr.scan_hardcoded_secrets(troot, allowlist=set())
            self.assertFalse(res["ok"])
            self.assertEqual(res["findings"][0]["kind"], "github_pat")

    def test_migration_parity_detects_unapplied_sql(self) -> None:
        stale_ev = json.loads(json.dumps(self.evidence))
        stale_ev["supabase_live"]["applied_repo_migrations"] = 7
        res = vr.check_migrations_parity(stale_ev, ROOT)
        self.assertFalse(res["ok"])

    def test_migration_parity_accepts_only_declared_pending_migrations(self) -> None:
        """ترحيل جديد غير مطبّق حيًا يُقبل فقط إن أُعلن بالاسم في حزمة الأدلة."""
        names = sorted(p.name for p in (ROOT / "supabase" / "migrations").glob("*.sql"))
        ev = json.loads(json.dumps(self.evidence))
        ev["supabase_live"]["applied_repo_migrations"] = len(names) - 1
        ev["supabase_live"]["pending_repo_migrations"] = [names[-1]]
        declared = vr.check_migrations_parity(ev, ROOT)
        self.assertTrue(declared["ok"])
        self.assertFalse(declared["pending_not_declared"])

        ev["supabase_live"]["pending_repo_migrations"] = []
        undeclared = vr.check_migrations_parity(ev, ROOT)
        self.assertFalse(undeclared["ok"])
        self.assertTrue(undeclared["pending_not_declared"])

    def test_migration_parity_rejects_declaration_of_unknown_file(self) -> None:
        """إعلان اسم ترحيل غير موجود في المستودع = انحراف مموّه، ويجب أن يفشل."""
        names = sorted(p.name for p in (ROOT / "supabase" / "migrations").glob("*.sql"))
        ev = json.loads(json.dumps(self.evidence))
        ev["supabase_live"]["applied_repo_migrations"] = len(names) - 1
        ev["supabase_live"]["pending_repo_migrations"] = ["99999999999999_not_in_repo.sql"]
        res = vr.check_migrations_parity(ev, ROOT)
        self.assertFalse(res["ok"])


if __name__ == "__main__":
    unittest.main()


class VerifyRealWorktreeIsolationTests(unittest.TestCase):
    """A local worktree is a second copy of this repo, not new content.

    `wt-b3/` held the same allowlisted test fixture under another path, so the
    secret scan reported a finding this repository had already cleared. The
    scan must ignore worktrees — otherwise a developer with one checkout open
    sees a gate that fails only on their machine.
    """

    def test_local_worktrees_are_not_scanned(self):
        import tempfile
        from pathlib import Path
        import verify_real

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "clean.ts").write_text("export const a = 1;\n", encoding="utf-8")
            worktree = root / "wt-b3" / "tests"
            worktree.mkdir(parents=True)
            (worktree / "fixture.ts").write_text(
                'const token = "ghp_' + "a" * 36 + '";\n', encoding="utf-8"
            )
            result = verify_real.scan_hardcoded_secrets(root, allowlist=set())
            self.assertTrue(result["ok"], f"worktree content must not be scanned: {result['findings']}")


class ClaimCardHonestyTests(unittest.TestCase):
    """The report must not hard-code a number the measured field contradicts.

    Found on 2026-12-12: claim C5 read "8/8 ترحيلات" while its own evidence
    field printed migrations=16/17, and G2's bound note said "33 مسار API" while
    the static audit in the same run counted 40. Both were snapshots of an older
    tree, published as current facts. These tests pin the prose to the data, so
    a future migration or route cannot leave the sentence behind.
    """

    @classmethod
    def setUpClass(cls) -> None:
        cls.claims = vr.build_claims(
            {}, _healthy_live() | {"reachable": True}, _healthy_suite(),
            {k: True for k in ("title_in_layout", "gate_in_authmodal",
                                "gateway_calls_sync_owned_only",
                                "health_exposes_commit_sha", "api_default_no_store")},
            {
                "api_routes": {"total_routes": 40, "missing_auth": [], "missing_rate_limit": []},
                "dangerous_patterns": {"total_pattern_hits": 0},
                "hardcoded_secrets": {"findings": []},
                "workflows": {"total_uses": 17, "unpinned": []},
                "migrations": {"ok": True, "repo_migrations": 17, "live_applied_migrations": 16},
                "retry_proof": {"ok": True, "sha_match": True},
            },
        )
        cls.by_id = {c["id"]: c for c in cls.claims}

    def test_c5_claim_states_the_measured_migration_ratio(self) -> None:
        claim = self.by_id["C5"]
        self.assertIn("16/17", claim["claim"])
        self.assertNotIn("8/8", claim["claim"])

    def test_g2_bound_note_states_the_measured_route_count(self) -> None:
        note = self.by_id["G2"]["bound_note"]
        self.assertIn("40", note)
        self.assertNotIn("33", note)

    def test_every_claim_has_an_evidence_field(self) -> None:
        for claim in self.claims:
            self.assertTrue(claim.get("evidence"), f"{claim['id']} has no evidence")
