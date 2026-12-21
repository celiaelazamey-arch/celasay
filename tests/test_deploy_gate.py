#!/usr/bin/env python3
"""Self-tests for tools/deploy_gate.py (stdlib unittest, zero deps, no network)."""

from __future__ import annotations

import datetime as dt
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import deploy_gate as dg  # noqa: E402


def _healthy_payload(sha: str = "1be808a92cb34e7a5b14d8931ac4e81c6096b4e9") -> dict:
    return {
        "ok": True,
        "status": "healthy",
        "commitSha": sha,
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
        "subsystems": {
            "piiGuard": "active",
            "semanticMemory": "active",
            "offlineQueue": "active",
            "metrics": "memory",
        },
    }


def _mock_fetcher(
    sha: str = "1be808a92cb34e7a5b14d8931ac4e81c6096b4e9",
    *,
    overrides: dict[tuple[str, str], tuple[int, dict[str, str], str]] | None = None,
    same_nonce: bool = False,
):
    counter = {"n": 0}
    overrides = overrides or {}

    def _fetch(url: str, method: str = "GET", headers=None, body=None, timeout: int = 12):
        path = "/" + url.split("://", 1)[1].split("/", 1)[1] if "/" in url.split("://", 1)[1] else "/"
        if (method, path) in overrides:
            return overrides[(method, path)]
        if method == "GET" and path == "/api/health":
            return 200, {"content-type": "application/json"}, json.dumps(_healthy_payload(sha))
        if method == "GET" and path == "/api/vercel":
            return 405, {}, ""
        if method == "POST" and path == "/api/vercel":
            return 401, {}, ""
        if method == "GET" and path == "/api/agent/queue/drain":
            return 405, {}, ""
        if method == "POST" and path == "/api/agent/queue/drain":
            return 401, {}, ""
        if method == "GET" and path == "/api/health/subsystems":
            if headers and headers.get("Authorization") == "Bearer test-sentinel-value":
                return 200, {"content-type": "application/json"}, json.dumps({"ok": True, "alerts": {"level": "ok", "alerts": []}})
            return 401, {}, ""
        if method == "GET" and path == "/manus-tour":
            return 200, {}, "<html>ok</html>"
        if method == "HEAD" and path == dg.PDF_PATH:
            return 200, {"x-content-type-options": "nosniff"}, ""
        if method == "GET" and path == "/":
            counter["n"] += 1
            nonce = "AAAAAAAAAAAAAAAAAAAAAA==" if same_nonce else f"NONCE0000000000000{counter['n']:02d}=="
            return 200, {"content-security-policy": f"default-src 'self'; script-src 'nonce-{nonce}'"}, ""
        return 404, {}, ""

    return _fetch


class DeployGateTests(unittest.TestCase):
    def test_validate_base_url_blocks_insecure_or_file_schemes(self) -> None:
        self.assertEqual(dg.validate_base_url("https://celasay.vercel.app/"), "https://celasay.vercel.app")
        self.assertEqual(dg.validate_base_url("http://127.0.0.1:3000/"), "http://127.0.0.1:3000")
        with self.assertRaises(ValueError):
            dg.validate_base_url("http://celasay.vercel.app")
        with self.assertRaises(ValueError):
            dg.validate_base_url("file:///etc/passwd")

    def test_evaluate_vercel_config_matches_repo_and_catches_drift(self) -> None:
        repo_cfg = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
        self.assertEqual(dg.evaluate_vercel_config(repo_cfg), [])

        bad_cfg = {
            "framework": "nextjs",
            "buildCommand": "npm run build",
            "installCommand": "npm ci",
            "crons": [],
            "git": {"deploymentEnabled": {"**": False, "main": True}},
        }
        errs = dg.evaluate_vercel_config(bad_cfg)
        self.assertTrue(any("crons" in e for e in errs))
        self.assertTrue(any("ignoreCommand" in e for e in errs))
        self.assertTrue(any("forbidden-catchall:**" in e for e in errs))
        self.assertTrue(any("missing-prefix:arena/**" in e for e in errs))
        self.assertTrue(any("deploymentEnabled-main-not-false" in e for e in errs))

    def test_evaluate_vercel_config_requires_explicit_main_false(self) -> None:
        # يجب أن يفشل الباب إن عاد `main: true`، أو حُذف المفتاح (لأن افتراض Vercel
        # للفروع غير المذكورة هو true كما تنص وثائقه)، أو تحول إلى قيمة غير False.
        repo_cfg = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
        self.assertIs(repo_cfg["git"]["deploymentEnabled"]["main"], False)
        self.assertEqual(dg.evaluate_vercel_config(repo_cfg), [])

        base = json.loads(json.dumps(repo_cfg))

        main_true = json.loads(json.dumps(base))
        main_true["git"]["deploymentEnabled"]["main"] = True
        self.assertIn(
            "deploymentEnabled-main-not-false:True",
            dg.evaluate_vercel_config(main_true),
        )

        main_missing = json.loads(json.dumps(base))
        del main_missing["git"]["deploymentEnabled"]["main"]
        self.assertIn(
            "deploymentEnabled-main-not-false:None",
            dg.evaluate_vercel_config(main_missing),
        )

        main_none = json.loads(json.dumps(base))
        main_none["git"]["deploymentEnabled"]["main"] = None
        self.assertTrue(
            any(e.startswith("deploymentEnabled-main-not-false") for e in dg.evaluate_vercel_config(main_none))
        )

        # رفض catch-all حتى مع main=false (حماية من القاعدة الكاسحة التي أسقطت main في 7 ديسمبر).
        catchall = json.loads(json.dumps(base))
        catchall["git"]["deploymentEnabled"]["**"] = False
        self.assertIn("deploymentEnabled-forbidden-catchall:**", dg.evaluate_vercel_config(catchall))

    def test_compute_quota_window_go_and_wait(self) -> None:
        now = dt.datetime(2026, 12, 7, 17, 15, 0, tzinfo=dt.timezone.utc)
        records = [
            # Freed since last rate-limit (15:25Z - 24h = 2026-12-06T15:25Z)
            {"sha": "aaaa1111", "context": dg.PRIMARY_CTX, "state": "success", "description": "ok", "updated_at": "2026-12-06T16:00:00Z"},
            {"sha": "bbbb2222", "context": dg.DUP_CTX, "state": "success", "description": "ok", "updated_at": "2026-12-06T17:05:00Z"},
            # Still inside 24h window
            {"sha": "cccc3333", "context": dg.PRIMARY_CTX, "state": "success", "description": "ok", "updated_at": "2026-12-06T17:47:00Z"},
            # Rate-limit failure today
            {"sha": "dddd4444", "context": dg.PRIMARY_CTX, "state": "failure", "description": "Deployment rate limited — retry in 24 hours.", "updated_at": "2026-12-07T15:25:00Z"},
        ]
        code, verdict, data = dg.compute_quota_window(records, now=now, min_freed=2)
        self.assertEqual((code, verdict), (dg.EXIT_GO, "GO"))
        self.assertEqual(data["freed_since_last_rate_limit"], 2)
        self.assertEqual(data["active_24h_main_success"], 1)
        self.assertEqual(data["quiet_minutes_since_last_rate_limit"], 110)
        self.assertEqual(data["next_slots_to_free"][0]["frees_utc"], "2026-12-07T17:47:00Z")

        code_w, verdict_w, _ = dg.compute_quota_window(records, now=now, min_freed=3)
        self.assertEqual((code_w, verdict_w), (dg.EXIT_WAIT_QUOTA, "WAIT_QUOTA"))

    def test_evaluate_pr_gate_states(self) -> None:
        sha = "1be808a92cb34e7a5b14d8931ac4e81c6096b4e9"
        ok_runs = [
            {"name": "verify (24)", "status": "completed", "conclusion": "success"},
            {"name": "e2e", "status": "completed", "conclusion": "success"},
        ]
        code, verdict, _ = dg.evaluate_pr_gate(pr_number=125, head_sha=sha, check_runs=ok_runs, statuses=[])
        self.assertEqual((code, verdict), (dg.EXIT_GO, "GO"))

        # Unexpected Vercel preview blocks merge
        code_p, verdict_p, data_p = dg.evaluate_pr_gate(
            pr_number=125,
            head_sha=sha,
            check_runs=ok_runs,
            statuses=[{"context": dg.PRIMARY_CTX, "state": "success"}],
        )
        self.assertEqual((code_p, verdict_p), (dg.EXIT_FAIL, "FAIL"))
        self.assertEqual(data_p["reason"], "unexpected-vercel-preview-on-pr")

        # Pending run returns EXIT_PENDING (3)
        code_wait, _, _ = dg.evaluate_pr_gate(
            pr_number=125,
            head_sha=sha,
            check_runs=[{"name": "e2e", "status": "in_progress", "conclusion": None}],
            statuses=[],
        )
        self.assertEqual(code_wait, dg.EXIT_PENDING)

        # Failed run returns EXIT_FAIL (1)
        code_fail, _, _ = dg.evaluate_pr_gate(
            pr_number=125,
            head_sha=sha,
            check_runs=[{"name": "verify (24)", "status": "completed", "conclusion": "failure"}],
            statuses=[],
        )
        self.assertEqual(code_fail, dg.EXIT_FAIL)

    def test_verify_live_go_and_fail_closed_cases(self) -> None:
        sha = "1be808a92cb34e7a5b14d8931ac4e81c6096b4e9"
        gh_ok = lambda _ep: {"statuses": [{"context": dg.PRIMARY_CTX, "state": "success"}]}
        cmd_ok = lambda _argv: {"ok": True, "rc": 0, "tail": []}

        code, verdict, data = dg.run_verify_live_once(
            expected_sha=sha,
            base_url="https://celasay.vercel.app",
            advisory_duplicate=False,
            secret_value="test-sentinel-value",
            fetcher=_mock_fetcher(sha),
            gh_reader=gh_ok,
            cmd_runner=cmd_ok,
        )
        self.assertEqual((code, verdict), (dg.EXIT_GO, "GO"))
        self.assertTrue(data["sentinel_checked"])
        self.assertNotIn("test-sentinel-value", json.dumps(data))

        # Duplicate project triggered: FAIL by default, GO+warning with advisory_duplicate
        gh_dup = lambda _ep: {
            "statuses": [
                {"context": dg.PRIMARY_CTX, "state": "success"},
                {"context": dg.DUP_CTX, "state": "success"},
            ]
        }
        code_d, _, data_d = dg.run_verify_live_once(
            expected_sha=sha,
            base_url="https://celasay.vercel.app",
            advisory_duplicate=False,
            secret_value="",
            fetcher=_mock_fetcher(sha),
            gh_reader=gh_dup,
        )
        self.assertEqual(code_d, dg.EXIT_FAIL)
        self.assertTrue(any("duplicate-triggered" in f for f in data_d["failures"]))

        code_adv, _, data_adv = dg.run_verify_live_once(
            expected_sha=sha,
            base_url="https://celasay.vercel.app",
            advisory_duplicate=True,
            secret_value="",
            fetcher=_mock_fetcher(sha),
            gh_reader=gh_dup,
        )
        self.assertEqual(code_adv, dg.EXIT_GO)
        self.assertTrue(any("duplicate-triggered" in w for w in data_adv["warnings"]))

        # Reused CSP nonce must fail
        code_n, _, data_n = dg.run_verify_live_once(
            expected_sha=sha,
            base_url="https://celasay.vercel.app",
            advisory_duplicate=False,
            secret_value="",
            fetcher=_mock_fetcher(sha, same_nonce=True),
            gh_reader=gh_ok,
        )
        self.assertEqual(code_n, dg.EXIT_FAIL)
        self.assertIn("csp-nonce-reused", data_n["failures"])

        # Invalid JSON from /api/health fails cleanly without raising
        code_j, _, data_j = dg.run_verify_live_once(
            expected_sha=sha,
            base_url="https://celasay.vercel.app",
            advisory_duplicate=False,
            secret_value="",
            fetcher=_mock_fetcher(sha, overrides={("GET", "/api/health"): (200, {}, "<html>err</html>")}),
            gh_reader=gh_ok,
        )
        self.assertEqual(code_j, dg.EXIT_FAIL)
        self.assertIn("health-invalid-json", data_j["failures"])

        # SHA mismatch fails
        code_s, _, data_s = dg.run_verify_live_once(
            expected_sha="c5a0ff61",
            base_url="https://celasay.vercel.app",
            advisory_duplicate=False,
            secret_value="",
            fetcher=_mock_fetcher(sha),
            gh_reader=gh_ok,
        )
        self.assertEqual(code_s, dg.EXIT_FAIL)
        self.assertTrue(any("sha-mismatch" in f for f in data_s["failures"]))


if __name__ == "__main__":
    unittest.main()
