#!/usr/bin/env python3
"""Self-tests for tools/vercel_deploy_agent.py (stdlib unittest, zero deps, loops only on 127.0.0.1)."""

from __future__ import annotations

import datetime as dt
import http.server
import json
import socket
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import vercel_deploy_agent as vda  # noqa: E402

SHA_NEW = "f7c495ea1d0f9b8b4c7e65885bae4294e0195007"
SHA_OLD = "0b9d352a11111111111111111111111111111111"


def _healthy_payload(sha: str = SHA_NEW) -> dict[str, Any]:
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


def _ok_cmd_runner(argv: list[str], *, cwd: Path = ROOT, timeout: int = 300) -> dict[str, Any]:
    return {"cmd": " ".join(argv), "rc": 0, "ok": True, "tail": ["ok"]}


class VercelDeployAgentPureTests(unittest.TestCase):
    def test_api_base_is_api_vercel_com_not_marketing_site(self) -> None:
        self.assertEqual(vda.API_BASE, "https://api.vercel.com")
        url = vda.build_vercel_url(
            "/v13/deployments",
            team_scope="team_ubevSn7SuqnPhhBKARvtDqtQ",
            params={"forceNew": "1"},
        )
        self.assertTrue(url.startswith("https://api.vercel.com/v13/deployments?"))
        self.assertIn("teamId=team_ubevSn7SuqnPhhBKARvtDqtQ", url)
        self.assertIn("forceNew=1", url)

        slug_url = vda.build_vercel_url("/v9/projects", team_scope="my-team-slug")
        self.assertIn("slug=my-team-slug", slug_url)
        self.assertNotIn("teamId=", slug_url)

    def test_deploy_hook_validation_rejects_bare_host_and_non_vercel(self) -> None:
        ok, reason = vda.validate_deploy_hook_url(
            "https://api.vercel.com/v1/integrations/deploy/prj_abc/secret123"
        )
        self.assertTrue(ok)
        self.assertEqual(reason, "ok")

        # Bare vercel.com returns HTML 200 and must be rejected
        ok2, reason2 = vda.validate_deploy_hook_url("https://vercel.com")
        self.assertFalse(ok2)
        self.assertEqual(reason2, "deploy-hook-not-a-hook-path")

        # Non-Vercel host must never receive deploy hook traffic
        ok3, reason3 = vda.validate_deploy_hook_url(
            "https://evil.example.com/v1/integrations/deploy/prj_abc/secret123"
        )
        self.assertFalse(ok3)
        self.assertEqual(reason3, "deploy-hook-not-vercel-host")

    def test_secret_guard_blocks_tokens_and_deploy_hook_paths(self) -> None:
        clean = vda.build_notification_message(
            status="success",
            stage="deploy",
            sha=SHA_NEW,
            deployment_id="dpl_12345",
            reason="serving",
        )
        self.assertTrue(vda.payload_is_secret_free(clean))

        leaked_bearer = {"reason": "Bearer " + "A" * 24}
        self.assertFalse(vda.payload_is_secret_free(leaked_bearer))

        leaked_hook = {"url": "https://api.vercel.com/v1/integrations/deploy/prj_1/tok_2"}
        self.assertFalse(vda.payload_is_secret_free(leaked_hook))

    def test_operator_halt_honors_exact_truthy_values(self) -> None:
        for truthy in ("1", "true", "TRUE", " yes "):
            self.assertTrue(vda.is_deploy_halted({"VERCEL_DEPLOY_HALTED": truthy}))
        for falsy in ("", "0", "false", "no", "off", "2"):
            self.assertFalse(vda.is_deploy_halted({"VERCEL_DEPLOY_HALTED": falsy}))

    def test_build_deploy_payload_matches_repo_vercel_json(self) -> None:
        repo_cfg = json.loads((ROOT / "vercel.json").read_text(encoding="utf-8"))
        payload = vda.build_deploy_payload(
            sha=SHA_NEW,
            repo_id="1482187308",
            branch="main",
            project_id="prj_test",
        )
        self.assertEqual(payload["target"], "production")
        self.assertEqual(payload["project"], "prj_test")
        self.assertEqual(payload["gitSource"]["sha"], SHA_NEW)
        self.assertEqual(payload["gitSource"]["ref"], "main")
        self.assertEqual(payload["projectSettings"]["framework"], repo_cfg["framework"])
        self.assertEqual(payload["projectSettings"]["buildCommand"], repo_cfg["buildCommand"])
        self.assertEqual(payload["projectSettings"]["installCommand"], repo_cfg["installCommand"])

        with self.assertRaises(ValueError):
            vda.build_deploy_payload(sha="not-a-valid-sha")


class TimeoutsAndRetryTriageTests(unittest.TestCase):
    def test_parse_retry_after_supports_seconds_and_http_date_with_cap(self) -> None:
        ref = dt.datetime(2026, 12, 8, 20, 0, 0, tzinfo=dt.timezone.utc)
        self.assertEqual(vda.parse_retry_after("7", now_utc=ref, max_sec=60.0), 7.0)
        self.assertEqual(vda.parse_retry_after("2.5", now_utc=ref, max_sec=60.0), 2.5)
        self.assertEqual(vda.parse_retry_after("-3", now_utc=ref, max_sec=60.0), 0.0)
        # Capped at max_sec so a misbehaving server cannot hang the runner for hours
        self.assertEqual(vda.parse_retry_after("3600", now_utc=ref, max_sec=45.0), 45.0)
        # RFC-7231 HTTP-date 12 seconds in the future
        self.assertEqual(
            vda.parse_retry_after("Tue, 08 Dec 2026 20:00:12 GMT", now_utc=ref, max_sec=60.0),
            12.0,
        )
        self.assertIsNone(vda.parse_retry_after("not-a-date-or-number", now_utc=ref))
        self.assertIsNone(vda.parse_retry_after("", now_utc=ref))

    def test_idempotent_get_retries_on_429_and_503_honoring_retry_after(self) -> None:
        responses = [
            vda.HttpExchangeResult(status=429, body={"error": "rate_limited"}, headers={"retry-after": "6"}),
            vda.HttpExchangeResult(status=503, body={"error": "unavailable"}, headers={}),
            vda.HttpExchangeResult(status=200, body={"ok": True}, headers={}),
        ]
        calls = {"n": 0}
        slept: list[float] = []

        def _raw_req(url: str, **kwargs: Any) -> vda.HttpExchangeResult:
            res = responses[calls["n"]]
            calls["n"] += 1
            return res

        policy = vda.TimeoutPolicy(read_max_attempts=3, backoff_base_sec=1.5, backoff_max_sec=20.0)
        final = vda.execute_with_retry(
            "https://api.vercel.com/v9/projects/celasay",
            method="GET",
            policy=policy,
            raw_requester=_raw_req,
            sleeper=slept.append,
        )
        self.assertEqual(final.status, 200)
        self.assertEqual(final.attempts, 3)
        self.assertEqual(calls["n"], 3)
        # Attempt 1 saw Retry-After: 6 -> slept 6.0s; Attempt 2 had no header -> exponential 1.5 * 2^(2-1) = 3.0s
        self.assertEqual(slept, [6.0, 3.0])

    def test_non_idempotent_post_never_retries_on_503_or_read_timeout_after_send(self) -> None:
        # Case A: POST receives 503 -> MUST NOT retry (server may have created deployment!)
        post_503_calls = {"n": 0}

        def _post_503(url: str, **kwargs: Any) -> vda.HttpExchangeResult:
            post_503_calls["n"] += 1
            return vda.HttpExchangeResult(status=503, body={"error": "gateway"}, phase="response")

        res_503 = vda.execute_with_retry(
            "https://api.vercel.com/v13/deployments",
            method="POST",
            body={"name": "celasay"},
            policy=vda.TimeoutPolicy(mutation_connect_attempts=3),
            raw_requester=_post_503,
            sleeper=lambda _: None,
        )
        self.assertEqual(res_503.status, 503)
        self.assertEqual(post_503_calls["n"], 1)
        self.assertEqual(res_503.attempts, 1)

        # Case B: POST times out during 'read' phase (bytes already sent) -> MUST NOT retry
        post_read_timeout_calls = {"n": 0}

        def _post_read_to(url: str, **kwargs: Any) -> vda.HttpExchangeResult:
            post_read_timeout_calls["n"] += 1
            return vda.HttpExchangeResult(
                status=0,
                body={"network_error": "TimeoutError", "phase": "read"},
                phase="read",
                error_kind="TimeoutError",
            )

        res_read_to = vda.execute_with_retry(
            "https://api.vercel.com/v13/deployments",
            method="POST",
            body={"name": "celasay"},
            policy=vda.TimeoutPolicy(mutation_connect_attempts=3),
            raw_requester=_post_read_to,
            sleeper=lambda _: None,
        )
        self.assertEqual(res_read_to.status, 0)
        self.assertEqual(post_read_timeout_calls["n"], 1)

        # Case C: POST fails during 'connect' phase (0 application bytes sent) -> SAFE to retry once!
        connect_calls = {"n": 0}

        def _post_connect_then_200(url: str, **kwargs: Any) -> vda.HttpExchangeResult:
            connect_calls["n"] += 1
            if connect_calls["n"] == 1:
                return vda.HttpExchangeResult(
                    status=0,
                    body={"network_error": "ConnectionRefusedError", "phase": "connect"},
                    phase="connect",
                    error_kind="ConnectionRefusedError",
                )
            return vda.HttpExchangeResult(status=200, body={"id": "dpl_safe"}, phase="response")

        res_recovered = vda.execute_with_retry(
            "https://api.vercel.com/v13/deployments",
            method="POST",
            body={"name": "celasay"},
            policy=vda.TimeoutPolicy(mutation_connect_attempts=2, backoff_base_sec=0.5),
            raw_requester=_post_connect_then_200,
            sleeper=lambda _: None,
        )
        self.assertEqual(res_recovered.status, 200)
        self.assertEqual(connect_calls["n"], 2)
        self.assertEqual(res_recovered.attempts, 2)

    def test_retry_aborts_immediately_when_retry_after_exceeds_overall_deadline(self) -> None:
        now = {"t": 50.0}
        slept: list[float] = []
        calls = {"n": 0}

        def _raw(url: str, **kwargs: Any) -> vda.HttpExchangeResult:
            calls["n"] += 1
            # Demands 30s Retry-After, while only 5s remain until deadline (55.0)
            return vda.HttpExchangeResult(
                status=429,
                body={"error": "rate_limited"},
                headers={"retry-after": "30"},
            )

        res = vda.execute_with_retry(
            "https://api.vercel.com/v9/projects/celasay",
            method="GET",
            policy=vda.TimeoutPolicy(read_max_attempts=3),
            deadline_monotonic=55.0,
            raw_requester=_raw,
            sleeper=slept.append,
            clock=lambda: now["t"],
        )
        self.assertEqual(res.status, 429)
        self.assertEqual(calls["n"], 1)
        self.assertEqual(slept, [])

    def test_loopback_socket_separates_read_timeout_and_blocks_3xx_redirect(self) -> None:
        # 1. Slow response triggers read-phase timeout cleanly after fast TCP connect
        srv_sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        srv_sock.bind(("127.0.0.1", 0))
        srv_sock.listen(1)
        port = srv_sock.getsockname()[1]

        def _slow_peer() -> None:
            conn, _ = srv_sock.accept()
            try:
                conn.recv(1024)
                time.sleep(0.35)
            finally:
                conn.close()
                srv_sock.close()

        t = threading.Thread(target=_slow_peer, daemon=True)
        t.start()
        slow_res = vda.http_exchange_once(
            f"http://127.0.0.1:{port}/slow",
            connect_timeout=1.0,
            read_timeout=0.08,
        )
        t.join(timeout=1.0)
        self.assertEqual(slow_res.status, 0)
        self.assertEqual(slow_res.phase, "read")

        # 2. HTTP 302 redirect is refused without following Location
        class _RedirectHandler(http.server.BaseHTTPRequestHandler):
            def do_GET(self) -> None:  # noqa: N802
                self.send_response(302)
                self.send_header("Location", "https://evil.example.com/steal")
                self.end_headers()

            def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
                return

        httpd = http.server.HTTPServer(("127.0.0.1", 0), _RedirectHandler)
        r_port = httpd.server_port
        rt = threading.Thread(target=httpd.handle_request, daemon=True)
        rt.start()
        try:
            redir_res = vda.http_exchange_once(
                f"http://127.0.0.1:{r_port}/api",
                headers={"Authorization": "Bearer secret_tok_12345"},
                connect_timeout=1.0,
                read_timeout=1.0,
            )
            self.assertEqual(redir_res.status, 302)
            self.assertEqual(redir_res.phase, "redirect")
            retry_ok, reason = vda.should_retry_exchange("GET", redir_res)
            self.assertFalse(retry_ok)
            self.assertEqual(reason, "redirect-refused")
        finally:
            httpd.server_close()
            rt.join(timeout=1.0)


class VercelDeployAgentFlowTests(unittest.TestCase):
    def test_plan_mode_never_performs_network_writes_and_reports_halted(self) -> None:
        calls: list[str] = []

        def _requester(url: str, **kwargs: Any) -> tuple[int, Any]:
            calls.append(url)
            return 500, {}

        agent = vda.VercelDeploymentAgent(
            env={"VERCEL_TOKEN": "tok_secret_value", "VERCEL_DEPLOY_HALTED": "0"},
            requester=_requester,
            cmd_runner=_ok_cmd_runner,
        )
        code, verdict, data = agent.plan(sha=SHA_NEW, branch="main")
        self.assertEqual(code, vda.EXIT_OK)
        self.assertEqual(verdict, "PLAN_READY")
        self.assertFalse(data["mutation_performed"])
        self.assertEqual(calls, [])
        self.assertIn("timeout_policy", data)
        self.assertTrue(vda.payload_is_secret_free(data))
        self.assertNotIn("tok_secret_value", json.dumps(data))

        halted_agent = vda.VercelDeploymentAgent(
            env={"VERCEL_DEPLOY_HALTED": "1"},
            requester=_requester,
            cmd_runner=_ok_cmd_runner,
        )
        h_code, h_verdict, _ = halted_agent.plan(sha=SHA_NEW, branch="main")
        self.assertEqual(h_code, vda.EXIT_HALT_OR_TIMEOUT)
        self.assertEqual(h_verdict, "HALTED")

    def test_deploy_refuses_non_main_branch_and_operator_halt(self) -> None:
        agent = vda.VercelDeploymentAgent(
            env={"VERCEL_TOKEN": "tok_test"},
            cmd_runner=_ok_cmd_runner,
        )
        code, verdict, data = agent.deploy(sha=SHA_NEW, branch="arena/feature-branch")
        self.assertEqual(code, vda.EXIT_FAIL)
        self.assertEqual(verdict, "FAIL")
        self.assertIn("refused-non-main-branch", data["reason"])

        halted = vda.VercelDeploymentAgent(
            env={"VERCEL_TOKEN": "tok_test", "VERCEL_DEPLOY_HALTED": "true"},
            cmd_runner=_ok_cmd_runner,
        )
        h_code, h_verdict, h_data = halted.deploy(sha=SHA_NEW, branch="main")
        self.assertEqual(h_code, vda.EXIT_HALT_OR_TIMEOUT)
        self.assertEqual(h_verdict, "HALTED")
        self.assertTrue(h_data["halted"])

    def test_deploy_honest_noop_when_no_credentials(self) -> None:
        agent = vda.VercelDeploymentAgent(env={}, cmd_runner=_ok_cmd_runner)
        code, verdict, data = agent.deploy(sha=SHA_NEW, branch="main")
        self.assertEqual(code, vda.EXIT_OK)
        self.assertEqual(verdict, "SKIPPED_NO_CREDENTIALS")
        self.assertFalse(data["deployed"])

    def test_deploy_skips_when_production_already_serves_target_sha(self) -> None:
        calls: list[tuple[str, str]] = []

        def _requester(url: str, *, method: str = "GET", **kwargs: Any) -> tuple[int, Any]:
            calls.append((method, url))
            if "/api/health" in url:
                return 200, _healthy_payload(SHA_NEW)
            raise AssertionError(f"Unexpected call: {method} {url}")

        agent = vda.VercelDeploymentAgent(
            env={"VERCEL_TOKEN": "tok_test"},
            requester=_requester,
            cmd_runner=_ok_cmd_runner,
        )
        code, verdict, data = agent.deploy(sha=SHA_NEW, branch="main")
        self.assertEqual(code, vda.EXIT_OK)
        self.assertEqual(verdict, "ALREADY_SERVING")
        self.assertTrue(data["deployed"])
        self.assertEqual(len(calls), 1)

    def test_deploy_survives_transient_429_and_503_during_polling_and_health_convergence(self) -> None:
        now = {"t": 100.0}
        slept: list[float] = []
        poll_hits = {"n": 0}
        health_after_ready_hits = {"n": 0}
        is_ready = {"flag": False}
        post_create_hits = {"n": 0}

        def _sleep(sec: float) -> None:
            slept.append(round(sec, 2))
            now["t"] += sec

        def _requester(
            url: str,
            *,
            method: str = "GET",
            headers: dict[str, str] | None = None,
            body: dict[str, Any] | None = None,
            **kwargs: Any,
        ) -> vda.HttpExchangeResult:
            if "/api/health" in url:
                if not is_ready["flag"]:
                    return vda.HttpExchangeResult(status=200, body=_healthy_payload(SHA_OLD))
                health_after_ready_hits["n"] += 1
                # First check right after READY still sees stale CDN SHA, second check converges!
                sha_now = SHA_OLD if health_after_ready_hits["n"] == 1 else SHA_NEW
                return vda.HttpExchangeResult(status=200, body=_healthy_payload(sha_now))

            if "/v9/projects/" in url:
                return vda.HttpExchangeResult(
                    status=200,
                    body={
                        "id": "prj_UDgGto9dV7Fmfv3qNt3V0sbTCwVR",
                        "name": "celasay",
                        "link": {"type": "github", "repoId": 1482187308},
                    },
                )

            if method == "POST" and "/v13/deployments" in url:
                post_create_hits["n"] += 1
                return vda.HttpExchangeResult(
                    status=200,
                    body={"id": "dpl_resilient", "readyState": "QUEUED", "url": "celasay-r.vercel.app"},
                )

            if method == "GET" and "/v13/deployments/dpl_resilient" in url:
                poll_hits["n"] += 1
                # Hit 1: 429 with Retry-After: 4 -> execute_with_retry recovers on Hit 2 (BUILDING)
                if poll_hits["n"] == 1:
                    return vda.HttpExchangeResult(
                        status=429,
                        body={"error": "rate_limited"},
                        headers={"retry-after": "4"},
                    )
                if poll_hits["n"] == 2:
                    return vda.HttpExchangeResult(
                        status=200,
                        body={"id": "dpl_resilient", "readyState": "BUILDING", "url": "celasay-r.vercel.app"},
                    )
                # Hit 3: transient 503 -> Hit 4: READY
                if poll_hits["n"] == 3:
                    return vda.HttpExchangeResult(status=503, body={"error": "bad_gateway"})
                is_ready["flag"] = True
                return vda.HttpExchangeResult(
                    status=200,
                    body={"id": "dpl_resilient", "readyState": "READY", "url": "celasay-r.vercel.app"},
                )

            raise AssertionError(f"Unexpected request: {method} {url}")

        agent = vda.VercelDeploymentAgent(
            env={"VERCEL_TOKEN": "tok_live_secret"},
            requester=_requester,
            cmd_runner=_ok_cmd_runner,
            sleeper=_sleep,
            clock=lambda: now["t"],
            timeout_policy=vda.TimeoutPolicy(read_max_attempts=3, backoff_base_sec=1.0),
        )
        code, verdict, data = agent.deploy(
            sha=SHA_NEW,
            branch="main",
            deadline_sec=120.0,
            poll_sec=10.0,
        )
        self.assertEqual(code, vda.EXIT_OK)
        self.assertEqual(verdict, "SERVING")
        # Deployment creation POST was called ONCE — zero duplicate deployments
        self.assertEqual(post_create_hits["n"], 1)
        # Health convergence took 2 checks after READY
        self.assertEqual(data["health_checks"], 2)
        # Retry-After: 4s was honored in sleep history
        self.assertIn(4.0, slept)

    def test_deploy_enforces_overall_deadline_without_infinite_loop(self) -> None:
        now = {"t": 0.0}

        def _sleep(sec: float) -> None:
            now["t"] += sec

        def _requester(url: str, *, method: str = "GET", **kwargs: Any) -> vda.HttpExchangeResult:
            if "/api/health" in url:
                return vda.HttpExchangeResult(status=200, body=_healthy_payload(SHA_OLD))
            if "/v9/projects/" in url:
                return vda.HttpExchangeResult(
                    status=200,
                    body={"id": "prj_1", "name": "celasay", "link": {"type": "github", "repoId": 1482187308}},
                )
            if method == "POST" and "/v13/deployments" in url:
                return vda.HttpExchangeResult(status=200, body={"id": "dpl_stuck", "readyState": "BUILDING"})
            if method == "GET" and "/v13/deployments/dpl_stuck" in url:
                return vda.HttpExchangeResult(status=200, body={"id": "dpl_stuck", "readyState": "BUILDING"})
            raise AssertionError(f"Unexpected: {method} {url}")

        agent = vda.VercelDeploymentAgent(
            env={"VERCEL_TOKEN": "tok_test"},
            requester=_requester,
            cmd_runner=_ok_cmd_runner,
            sleeper=_sleep,
            clock=lambda: now["t"],
        )
        code, verdict, data = agent.deploy(
            sha=SHA_NEW,
            branch="main",
            deadline_sec=25.0,
            poll_sec=10.0,
        )
        self.assertEqual(code, vda.EXIT_HALT_OR_TIMEOUT)
        self.assertEqual(verdict, "DEADLINE_EXCEEDED")
        self.assertEqual(data["reason"], "deadline")
        # Clock never overshoots the 25.0s budget
        self.assertLessEqual(now["t"], 25.0)

    def test_full_rest_deploy_polls_until_ready_and_verifies_health_and_notifies(self) -> None:
        states = ["QUEUED", "BUILDING", "READY"]
        idx = {"i": 0}
        sent_webhooks: list[dict[str, Any]] = []
        sent_telegram: list[dict[str, Any]] = []
        now = {"t": 100.0}

        def _clock() -> float:
            now["t"] += 0.1
            return now["t"]

        def _requester(
            url: str,
            *,
            method: str = "GET",
            headers: dict[str, str] | None = None,
            body: dict[str, Any] | None = None,
            **kwargs: Any,
        ) -> tuple[int, Any]:
            if "/api/health" in url:
                current_sha = SHA_NEW if idx["i"] >= len(states) - 1 else SHA_OLD
                return 200, _healthy_payload(current_sha)
            if "/v9/projects/" in url:
                self.assertEqual(headers, {"Authorization": "Bearer tok_live_secret"})
                return 200, {
                    "id": "prj_UDgGto9dV7Fmfv3qNt3V0sbTCwVR",
                    "name": "celasay",
                    "link": {"type": "github", "repoId": 1482187308},
                }
            if method == "POST" and "/v13/deployments" in url:
                return 200, {"id": "dpl_abc999", "readyState": states[0], "url": "celasay-abc.vercel.app"}
            if method == "GET" and "/v13/deployments/dpl_abc999" in url:
                idx["i"] = min(idx["i"] + 1, len(states) - 1)
                return 200, {
                    "id": "dpl_abc999",
                    "readyState": states[idx["i"]],
                    "url": "celasay-abc.vercel.app",
                }
            if "hooks.slack.example" in url:
                assert body is not None
                sent_webhooks.append(body)
                return 200, {"ok": True}
            if "api.telegram.org" in url:
                assert body is not None
                sent_telegram.append(body)
                return 200, {"ok": True}
            raise AssertionError(f"Unexpected request: {method} {url}")

        agent = vda.VercelDeploymentAgent(
            env={
                "VERCEL_TOKEN": "tok_live_secret",
                "SLACK_WEBHOOK_URL": "https://hooks.slack.example/services/T1/B1/X1",
                "TELEGRAM_BOT_TOKEN": "123456:ABCDEF_bot_secret",
                "TELEGRAM_CHAT_ID": "-100987654",
            },
            requester=_requester,
            cmd_runner=_ok_cmd_runner,
            sleeper=lambda _: None,
            clock=_clock,
        )
        code, verdict, data = agent.deploy(
            sha=SHA_NEW,
            branch="main",
            poll_sec=0.01,
            notify=True,
        )
        self.assertEqual(code, vda.EXIT_OK)
        self.assertEqual(verdict, "SERVING")
        self.assertEqual(data["deployment_id"], "dpl_abc999")
        self.assertTrue(data["notification"]["ok"])
        self.assertEqual(len(sent_webhooks), 1)
        self.assertEqual(len(sent_telegram), 1)
        serialized = json.dumps(data)
        self.assertNotIn("tok_live_secret", serialized)
        self.assertNotIn("ABCDEF_bot_secret", serialized)

    def test_deploy_falls_back_to_hook_when_token_cannot_resolve_project(self) -> None:
        now = {"t": 10.0}
        hook_called = {"n": 0}

        def _clock() -> float:
            now["t"] += 1.0
            return now["t"]

        def _requester(
            url: str,
            *,
            method: str = "GET",
            headers: dict[str, str] | None = None,
            body: dict[str, Any] | None = None,
            **kwargs: Any,
        ) -> tuple[int, Any]:
            if "/api/health" in url:
                return 200, _healthy_payload(SHA_NEW if hook_called["n"] > 0 else SHA_OLD)
            if "/v9/projects/" in url:
                return 403, {"error": {"message": "Forbidden"}}
            if "/v1/integrations/deploy/" in url and method == "POST":
                hook_called["n"] += 1
                return 201, {"job": {"id": "job_hook_77"}}
            raise AssertionError(f"Unexpected request: {method} {url}")

        agent = vda.VercelDeploymentAgent(
            env={
                "VERCEL_TOKEN": "tok_limited",
                "VERCEL_DEPLOY_HOOK_URL": "https://api.vercel.com/v1/integrations/deploy/prj_1/sec_9",
            },
            requester=_requester,
            cmd_runner=_ok_cmd_runner,
            sleeper=lambda _: None,
            clock=_clock,
        )
        code, verdict, data = agent.deploy(sha=SHA_NEW, branch="main", deadline_sec=30.0, poll_sec=1.0)
        self.assertEqual(code, vda.EXIT_OK)
        self.assertEqual(verdict, "SERVING")
        self.assertEqual(data["reason"], "serving-via-hook")
        self.assertEqual(data["fallback_cause"], "project-http-403")
        self.assertNotIn("sec_9", json.dumps(data))

    def test_cli_plan_writes_clean_json_file_and_rejects_bad_timeouts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            out_file = Path(tmp) / "plan.json"
            rc = vda.main(
                [
                    "plan",
                    "--sha",
                    SHA_NEW,
                    "--branch",
                    "main",
                    "--connect-timeout-sec",
                    "3.5",
                    "--read-timeout-sec",
                    "12.0",
                    "--read-retries",
                    "4",
                    "--allow-dirty",
                    "--skip-tests",
                    "--out",
                    str(out_file),
                ]
            )
            self.assertEqual(rc, vda.EXIT_OK)
            written = json.loads(out_file.read_text(encoding="utf-8"))
            self.assertEqual(written["tool"], "tools/vercel_deploy_agent.py")
            self.assertEqual(written["stage"], "plan")
            self.assertEqual(written["verdict"], "PLAN_READY")
            self.assertEqual(written["data"]["timeout_policy"]["connect_sec"], 3.5)
            self.assertEqual(written["data"]["timeout_policy"]["read_max_attempts"], 4)

            bad_out = Path(tmp) / "bad.json"
            bad_rc = vda.main(
                [
                    "plan",
                    "--sha",
                    SHA_NEW,
                    "--connect-timeout-sec",
                    "0",
                    "--out",
                    str(bad_out),
                ]
            )
            self.assertEqual(bad_rc, vda.EXIT_FAIL)

            gh_out = Path(tmp) / "github_output.txt"
            vda.write_github_output(
                code=vda.EXIT_OK,
                verdict="SERVING",
                data={"reason": "serving", "deployed": True, "deployment_id": "dpl_xyz"},
                github_output_path=str(gh_out),
            )
            gh_lines = gh_out.read_text(encoding="utf-8")
            self.assertIn("agent_verdict=SERVING\n", gh_lines)
            self.assertIn("agent_deployed=true\n", gh_lines)
            self.assertIn("agent_deployment_id=dpl_xyz\n", gh_lines)


if __name__ == "__main__":
    unittest.main()
