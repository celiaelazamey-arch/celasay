#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
deploy_gate.py — حارس نشر حتمي (Fail-Closed) لمستودع celasay.

مبني على المكتبة القياسية لبايثون فقط (Python 3.10+، صفر اعتماديات خارجية)،
قراءة فقط، لا يطبع أي سر، ويغلق عند أول انحراف أو خطأ.

رموز الخروج القياسية:
  0 = GO          كل بوابات المرحلة خضراء
  1 = FAIL        فشل فحص أو انحراف عقد (أوقف النشر أو نفّذ Instant Rollback)
  2 = WAIT_QUOTA  نافذة Vercel 24h المتحركة لم تحرر هامشاً كافياً بعد
  3 = PENDING     فحوصات CI أو انتشار الإنتاج ما زالت قيد التشغيل

الاستخدام:
  python3 tools/deploy_gate.py preflight [--full] [--allow-dirty] [--out FILE]
  python3 tools/deploy_gate.py quota [--lookback-hours 28] [--min-freed 2] [--out FILE]
  python3 tools/deploy_gate.py pr-gate --pr <N> [--out FILE]
  python3 tools/deploy_gate.py verify-live --sha <SHA> [--url URL]
      [--secret-env SENTINEL_SECRET] [--advisory-duplicate] [--out FILE]
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parent.parent
REPO = "celiaelazamey-arch/celasay"
PROD_BASE = "https://celasay.vercel.app"
PRIMARY_CTX = "Vercel – celasay"
DUP_CTX = "Vercel – celasay-m63k"

REQUIRED_TRUE_BITS: tuple[str, ...] = (
    "authConfigured",
    "supabaseSyncConfigured",
    "distributedRateLimit",
    "vercelApiConfigured",
    "googleDriveConnectorConfigured",
)
# العقد مقلوب: exit 0 = تخطَّ، exit 1 = ابنِ. فالصياغة القديمة كانت تتخطّى
# عند *غياب* VERCEL_GIT_COMMIT_REF (`"" = "main"` خاطئة ⇒ else ⇒ 0)، أي تخطّياً
# صامتاً لبناء واجب. القاعدة الآن: لا تخطَّ إلا عند إثبات أنك لست main.
EXPECTED_IGNORE_COMMAND = (
    'if [ -n "$VERCEL_GIT_COMMIT_REF" ] && [ "$VERCEL_GIT_COMMIT_REF" != "main" ]; then exit 0; else exit 1; fi'
)
REQUIRED_DISABLED_PREFIXES: tuple[str, ...] = (
    "arena/**",
    "feat/**",
    "fix/**",
    "chore/**",
    "docs/**",
    "dependabot/**",
)
FORBIDDEN_CATCHALL_KEYS: tuple[str, ...] = ("**", "*", "!main")
LIVE_PROBES: tuple[tuple[str, str, int], ...] = (
    ("GET", "/api/vercel", 405),
    ("POST", "/api/vercel", 401),
    ("GET", "/api/agent/queue/drain", 405),
    ("POST", "/api/agent/queue/drain", 401),
    ("GET", "/api/health/subsystems", 401),
    ("GET", "/manus-tour", 200),
)
PDF_PATH = "/docs/manus-interface-tour-2026-12-07.pdf"
SHA_RE = re.compile(r"^[0-9a-f]{7,40}$")
NONCE_RE = re.compile(r"nonce-([A-Za-z0-9+/=_-]{16,})")

EXIT_GO = 0
EXIT_FAIL = 1
EXIT_WAIT_QUOTA = 2
EXIT_PENDING = 3


class _NoRedirectHandler(urllib.request.HTTPRedirectHandler):
    """يمنع التحويلات الصامتة حفاظاً على صدق فحوصات الحالة والأمان."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        return None


_OPENER = urllib.request.build_opener(_NoRedirectHandler)


def validate_base_url(url: str) -> str:
    """يقبل https:// فقط (أو http:// لـ loopback المحلي حصراً)."""
    cleaned = url.strip().rstrip("/")
    parsed = urllib.parse.urlparse(cleaned)
    if parsed.scheme == "https" and parsed.netloc:
        return cleaned
    if parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost"):
        return cleaned
    raise ValueError(f"unsupported-url-scheme-or-host:{url}")


def utc_iso(ts: dt.datetime) -> str:
    return ts.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_iso(raw: str) -> dt.datetime:
    return dt.datetime.fromisoformat(raw.replace("Z", "+00:00")).astimezone(dt.timezone.utc)


def run_cmd(argv: list[str], *, cwd: Path = ROOT, timeout: int = 300) -> dict[str, Any]:
    """يشغّل أمراً بـ shell=False ويعيد خلاصة مقتضبة وآمنة."""
    try:
        proc = subprocess.run(
            argv,
            cwd=str(cwd),
            capture_output=True,
            text=True,
            timeout=timeout,
            shell=False,
        )
        combined = (proc.stdout + "\n" + proc.stderr).strip().splitlines()
        return {
            "cmd": " ".join(argv),
            "rc": proc.returncode,
            "ok": proc.returncode == 0,
            "tail": combined[-6:],
        }
    except (subprocess.TimeoutExpired, FileNotFoundError, OSError) as err:
        return {
            "cmd": " ".join(argv),
            "rc": -1,
            "ok": False,
            "tail": [f"{type(err).__name__}: {err}"],
        }


def gh_json(endpoint: str, *, timeout: int = 30) -> Any:
    """يستدعي `gh api` (قراءة فقط) ويعيد JSON مفكوكاً."""
    proc = subprocess.run(
        ["gh", "api", endpoint],
        capture_output=True,
        text=True,
        timeout=timeout,
        shell=False,
    )
    if proc.returncode != 0:
        msg = (proc.stderr or proc.stdout).strip().splitlines()[:2]
        raise RuntimeError(f"gh-api-failed({proc.returncode}): {' | '.join(msg)}")
    return json.loads(proc.stdout)


def http_req(
    url: str,
    method: str = "GET",
    headers: dict[str, str] | None = None,
    body: bytes | None = None,
    timeout: int = 12,
) -> tuple[int, dict[str, str], str]:
    """طلب HTTP بمُهلة صريحة ومنع تحويل تلقائي."""
    hdrs = {"User-Agent": "celasay-deploy-gate/1.0"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=body, headers=hdrs, method=method)
    try:
        with _OPENER.open(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace") if method != "HEAD" else ""
            return resp.status, {k.lower(): v for k, v in resp.headers.items()}, raw
    except urllib.error.HTTPError as err:
        raw = err.read().decode("utf-8", errors="replace") if method != "HEAD" else ""
        return err.code, {k.lower(): v for k, v in err.headers.items()}, raw
    except (urllib.error.URLError, TimeoutError, OSError) as err:
        return 0, {}, str(err)


# ---------------------------------------------------------------------------
# دوال تقييم نقية قابلة للاختبار بلا شبكة
# ---------------------------------------------------------------------------


def evaluate_vercel_config(cfg: Any) -> list[str]:
    """يتحقق من ثوابت vercel.json: main=false صراحةً (الافتراضي عند Vercel true للفروع غير المذكورة)
    ليبقى النشر الإنتاجي من مسار CI وحده، مع منع معاينات الفروع وحروف البدل الكاسحة."""
    if not isinstance(cfg, dict):
        return ["vercel-json-not-an-object"]
    errors: list[str] = []
    if cfg.get("framework") != "nextjs":
        errors.append(f"framework-mismatch:{cfg.get('framework')}")
    if cfg.get("buildCommand") != "npm run build":
        errors.append(f"buildCommand-mismatch:{cfg.get('buildCommand')}")
    if cfg.get("installCommand") != "npm ci":
        errors.append(f"installCommand-mismatch:{cfg.get('installCommand')}")
    if cfg.get("ignoreCommand") != EXPECTED_IGNORE_COMMAND:
        errors.append("ignoreCommand-mismatch")
    if "crons" in cfg:
        errors.append("crons-must-not-be-present-on-hobby")
    git_cfg = cfg.get("git")
    dep_map = git_cfg.get("deploymentEnabled") if isinstance(git_cfg, dict) else None
    if not isinstance(dep_map, dict):
        errors.append("deploymentEnabled-missing")
        return errors
    if dep_map.get("main") is not False:
        errors.append(f"deploymentEnabled-main-not-false:{dep_map.get('main')}")
    for bad_key in FORBIDDEN_CATCHALL_KEYS:
        if bad_key in dep_map:
            errors.append(f"deploymentEnabled-forbidden-catchall:{bad_key}")
    for prefix in REQUIRED_DISABLED_PREFIXES:
        if dep_map.get(prefix) is not False:
            errors.append(f"deploymentEnabled-missing-prefix:{prefix}")
    for key, val in dep_map.items():
        if key == "main":
            continue
        if val is not False or not key.endswith("/**"):
            errors.append(f"deploymentEnabled-invalid-rule:{key}={val}")
    return errors


def compute_quota_window(
    records: list[dict[str, Any]],
    *,
    now: dt.datetime,
    min_freed: int = 2,
) -> tuple[int, str, dict[str, Any]]:
    """يحسب نافذة Vercel المتحركة (24h) تحفظياً من حالات التزامات main."""
    cutoff_24h = now - dt.timedelta(hours=24)
    last_rl: dt.datetime | None = None
    active_ok: list[tuple[dt.datetime, str, str]] = []
    older_ok: list[tuple[dt.datetime, str, str]] = []
    active_rl = 0
    by_context: dict[str, dict[str, int]] = {}

    for rec in records:
        ctx = str(rec.get("context") or "")
        if "vercel" not in ctx.lower():
            continue
        state = str(rec.get("state") or "").lower()
        desc = str(rec.get("description") or "").lower()
        sha = str(rec.get("sha") or "")[:8]
        ts = parse_iso(str(rec["updated_at"]))

        if ts >= cutoff_24h:
            bucket = by_context.setdefault(ctx, {"success": 0, "rate_limited": 0, "other": 0})
            if state == "success":
                bucket["success"] += 1
            elif state == "failure" and "rate" in desc:
                bucket["rate_limited"] += 1
            else:
                bucket["other"] += 1

        if state == "failure" and "rate" in desc:
            if ts >= cutoff_24h:
                active_rl += 1
            if last_rl is None or ts > last_rl:
                last_rl = ts
        elif state == "success":
            (active_ok if ts >= cutoff_24h else older_ok).append((ts, ctx, sha))

    freed = 0
    quiet_min: int | None = None
    if last_rl is not None:
        rl_floor = last_rl - dt.timedelta(hours=24)
        freed = sum(1 for ts, _, _ in older_ok if rl_floor <= ts < cutoff_24h)
        quiet_min = max(0, int((now - last_rl).total_seconds() // 60))

    active_ok.sort(key=lambda x: x[0])
    next_slots = [
        {
            "sha": sha,
            "context": ctx,
            "frees_utc": utc_iso(ts + dt.timedelta(hours=24)),
            "in_min": max(0, int(((ts + dt.timedelta(hours=24)) - now).total_seconds() // 60)),
        }
        for ts, ctx, sha in active_ok[:6]
    ]

    go = (last_rl is None) or (freed >= min_freed)
    verdict = "GO" if go else "WAIT_QUOTA"
    code = EXIT_GO if go else EXIT_WAIT_QUOTA
    return (
        code,
        verdict,
        {
            "caveat": (
                "Lower bound from main GitHub commit statuses; unmerged/deleted preview "
                "commits or other team projects require an un-limited Vercel API token."
            ),
            "active_24h_main_success": len(active_ok),
            "active_24h_rate_limited": active_rl,
            "by_context": by_context,
            "last_rate_limit_utc": utc_iso(last_rl) if last_rl else None,
            "quiet_minutes_since_last_rate_limit": quiet_min,
            "freed_since_last_rate_limit": freed,
            "min_freed_required": min_freed,
            "next_slots_to_free": next_slots,
        },
    )


def evaluate_pr_gate(
    *,
    pr_number: int,
    head_sha: str,
    check_runs: list[dict[str, Any]],
    statuses: list[dict[str, Any]],
) -> tuple[int, str, dict[str, Any]]:
    """يقيّم جاهزية PR للدمج مع منع أي معاينة Vercel غير متوقعة."""
    previews = [
        str(s.get("context"))
        for s in statuses
        if "vercel" in str(s.get("context") or "").lower()
    ]
    pending = [str(r.get("name")) for r in check_runs if r.get("status") != "completed"]
    failed = [
        {"name": str(r.get("name")), "conclusion": r.get("conclusion")}
        for r in check_runs
        if r.get("status") == "completed"
        and r.get("conclusion") not in ("success", "skipped", "neutral")
    ]
    base_data = {
        "pr": pr_number,
        "sha": head_sha[:8],
        "total_checks": len(check_runs),
        "vercel_previews": previews,
    }
    if previews:
        return EXIT_FAIL, "FAIL", {**base_data, "reason": "unexpected-vercel-preview-on-pr"}
    if failed:
        return EXIT_FAIL, "FAIL", {**base_data, "failed": failed}
    if pending or not check_runs:
        return EXIT_PENDING, "PENDING", {**base_data, "pending": pending}
    passed = [str(r.get("name")) for r in check_runs if r.get("conclusion") == "success"]
    skipped = [str(r.get("name")) for r in check_runs if r.get("conclusion") == "skipped"]
    return EXIT_GO, "GO", {**base_data, "passed": passed, "skipped": skipped}


def evaluate_live_health(health: Any, *, expected_sha: str) -> tuple[list[str], str]:
    """يتحقق من عقد /api/health وتطابق commitSha ووجود subsystems."""
    expected = expected_sha.strip().lower()
    if not SHA_RE.match(expected):
        return ["invalid-expected-sha"], ""
    if not isinstance(health, dict):
        return ["health-not-an-object"], ""

    failures: list[str] = []
    if health.get("ok") is not True or health.get("status") != "healthy":
        failures.append("health-not-healthy")

    actual_sha = str(health.get("commitSha") or "").strip().lower()
    if not actual_sha or not SHA_RE.match(actual_sha):
        failures.append("commit-sha-missing-or-invalid")
    elif not (actual_sha.startswith(expected) or expected.startswith(actual_sha)):
        failures.append(f"sha-mismatch:{actual_sha[:8]}!={expected[:8]}")

    checks = health.get("checks")
    if not isinstance(checks, dict):
        failures.append("checks-missing")
    else:
        for bit in REQUIRED_TRUE_BITS:
            if checks.get(bit) is not True:
                failures.append(f"bit-not-true:{bit}={checks.get(bit)}")
        providers = checks.get("liveLlmProviders")
        if (
            not isinstance(providers, list)
            or not providers
            or any(not isinstance(p, str) or not p.strip() for p in providers)
        ):
            failures.append("liveLlmProviders-empty-or-invalid")

    if not isinstance(health.get("subsystems"), dict):
        failures.append("subsystems-missing")

    return failures, actual_sha[:8]


def evaluate_csp_nonces(
    code1: int,
    csp1: str,
    code2: int,
    csp2: str,
) -> list[str]:
    """يتحقق أن طلبين متتاليين لـ `/` يعيدان 200 مع CSP nonce فريد لكل طلب."""
    if code1 != 200 or code2 != 200:
        return [f"home-http-bad:{code1},{code2}"]
    m1 = NONCE_RE.search(csp1 or "")
    m2 = NONCE_RE.search(csp2 or "")
    if not m1 or not m2:
        return ["csp-nonce-missing"]
    if m1.group(1) == m2.group(1):
        return ["csp-nonce-reused"]
    return []


# ---------------------------------------------------------------------------
# أوامر CLI
# ---------------------------------------------------------------------------


def emit(stage: str, verdict: str, data: dict[str, Any], out_path: str = "") -> None:
    payload = {
        "tool": "tools/deploy_gate.py",
        "stage": stage,
        "verdict": verdict,
        "at_utc": utc_iso(dt.datetime.now(dt.timezone.utc)),
        "data": data,
    }
    text = json.dumps(payload, ensure_ascii=False, indent=2)
    if out_path:
        dest = Path(out_path)
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(text + "\n", encoding="utf-8")
    print(text)


def cmd_preflight(args: argparse.Namespace) -> int:
    vpath = ROOT / "vercel.json"
    try:
        vcfg = json.loads(vpath.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as err:
        emit("preflight", "FAIL", {"reason": f"vercel-json-unreadable:{err}"}, args.out)
        return EXIT_FAIL

    cfg_errors = evaluate_vercel_config(vcfg)
    if cfg_errors:
        emit("preflight", "FAIL", {"vercel_json_errors": cfg_errors}, args.out)
        return EXIT_FAIL

    steps: list[list[str]] = []
    if not args.allow_dirty:
        steps.extend(
            [
                ["git", "diff", "--quiet"],
                ["git", "diff", "--cached", "--quiet"],
            ]
        )
    steps.extend(
        [
            [sys.executable, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py"],
            [sys.executable, "tools/verify_real.py", "--static-only", "--no-write"],
            ["node", "tools/nodeTestSuite.mjs"],
            [sys.executable, "tools/agent_system_review.py", "--no-write"],
        ]
    )
    if args.full:
        steps.append([sys.executable, "tools/verify_real.py", "--probe-local", "--no-write"])

    results = [run_cmd(step, timeout=600) for step in steps]
    ok = all(r["ok"] for r in results)
    emit(
        "preflight",
        "GO" if ok else "FAIL",
        {"vercel_json": "ok", "allow_dirty": bool(args.allow_dirty), "steps": results},
        args.out,
    )
    return EXIT_GO if ok else EXIT_FAIL


def cmd_quota(args: argparse.Namespace) -> int:
    now = dt.datetime.now(dt.timezone.utc)
    since = utc_iso(now - dt.timedelta(hours=args.lookback_hours))
    try:
        commits: list[dict[str, Any]] = []
        for page in range(1, 5):
            chunk = gh_json(f"repos/{REPO}/commits?sha=main&since={since}&per_page=100&page={page}")
            if not isinstance(chunk, list) or not chunk:
                break
            commits.extend(chunk)
            if len(chunk) < 100:
                break

        records: list[dict[str, Any]] = []
        for c in commits:
            sha = str(c["sha"])
            st = gh_json(f"repos/{REPO}/commits/{sha}/status")
            for s in st.get("statuses", []):
                records.append(
                    {
                        "sha": sha,
                        "context": s.get("context", ""),
                        "state": s.get("state", ""),
                        "description": s.get("description", ""),
                        "updated_at": s["updated_at"],
                    }
                )
    except (RuntimeError, KeyError, ValueError, json.JSONDecodeError) as err:
        emit("quota", "FAIL", {"reason": str(err)}, args.out)
        return EXIT_FAIL

    code, verdict, data = compute_quota_window(records, now=now, min_freed=args.min_freed)
    data["commits_scanned"] = len(commits)
    data["lookback_hours"] = args.lookback_hours
    emit("quota", verdict, data, args.out)
    return code


def cmd_pr_gate(args: argparse.Namespace) -> int:
    try:
        pr = gh_json(f"repos/{REPO}/pulls/{args.pr}")
        head_sha = str(pr["head"]["sha"])
        runs = gh_json(f"repos/{REPO}/commits/{head_sha}/check-runs")["check_runs"]
        statuses = gh_json(f"repos/{REPO}/commits/{head_sha}/status")["statuses"]
    except (RuntimeError, KeyError, TypeError, json.JSONDecodeError) as err:
        emit("pr-gate", "FAIL", {"pr": args.pr, "reason": str(err)}, args.out)
        return EXIT_FAIL

    code, verdict, data = evaluate_pr_gate(
        pr_number=args.pr,
        head_sha=head_sha,
        check_runs=runs,
        statuses=statuses,
    )
    emit("pr-gate", verdict, data, args.out)
    return code


def run_verify_live_once(
    *,
    expected_sha: str,
    base_url: str,
    advisory_duplicate: bool,
    secret_value: str,
    fetcher: Callable[..., tuple[int, dict[str, str], str]] = http_req,
    gh_reader: Callable[[str], Any] = gh_json,
    cmd_runner: Callable[..., dict[str, Any]] = run_cmd,
    skip_github: bool = False,
) -> tuple[int, str, dict[str, Any]]:
    expected = expected_sha.strip().lower()
    if not SHA_RE.match(expected):
        return EXIT_FAIL, "FAIL", {"failures": ["invalid-expected-sha"]}

    failures: list[str] = []
    warnings: list[str] = []
    ctxs: dict[str, str] = {}

    if not skip_github:
        try:
            st = gh_reader(f"repos/{REPO}/commits/{expected}/status")
            ctxs = {str(s["context"]): str(s["state"]) for s in st.get("statuses", [])}
        except (RuntimeError, KeyError, TypeError, json.JSONDecodeError) as err:
            failures.append(f"github-status-error:{err}")
        if DUP_CTX in ctxs:
            msg = f"duplicate-triggered:{DUP_CTX}={ctxs[DUP_CTX]}"
            (warnings if advisory_duplicate else failures).append(msg)

    code, _, raw = fetcher(f"{base_url}/api/health")
    actual_sha = ""
    if code != 200:
        failures.append(f"health-http:{code}")
    else:
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            failures.append("health-invalid-json")
        else:
            hf, actual_sha = evaluate_live_health(parsed, expected_sha=expected)
            failures.extend(hf)

    probe_map: dict[str, int] = {}
    for method, path, want in LIVE_PROBES:
        c, _, _ = fetcher(
            f"{base_url}{path}",
            method=method,
            body=b"{}" if method == "POST" else None,
            headers={"Content-Type": "application/json"} if method == "POST" else None,
        )
        probe_map[f"{method} {path}"] = c
        if c != want:
            failures.append(f"probe:{method}:{path}:got={c}:want={want}")

    c1, h1, _ = fetcher(f"{base_url}/")
    c2, h2, _ = fetcher(f"{base_url}/")
    failures.extend(
        evaluate_csp_nonces(
            c1,
            h1.get("content-security-policy", ""),
            c2,
            h2.get("content-security-policy", ""),
        )
    )

    cpdf, hpdf, _ = fetcher(f"{base_url}{PDF_PATH}", method="HEAD")
    if cpdf != 200 or hpdf.get("x-content-type-options", "").lower() != "nosniff":
        failures.append(f"pdf-header-bad:http={cpdf}")

    sentinel_checked = False
    if secret_value:
        cs, _, raws = fetcher(
            f"{base_url}/api/health/subsystems",
            headers={"Authorization": f"Bearer {secret_value}"},
        )
        if cs != 200:
            failures.append(f"sentinel-http:{cs}")
        else:
            with tempfile.TemporaryDirectory(prefix="celasay-gate-") as tmpdir:
                snap = Path(tmpdir) / "subsystems.json"
                snap.write_text(raws, encoding="utf-8")
                ev = cmd_runner(["node", "tools/sentinelSubsystems.mjs", "--file", str(snap)])
            sentinel_checked = True
            if not ev["ok"]:
                failures.append("sentinel-evaluator-failed")

    ok = not failures
    return (
        EXIT_GO if ok else EXIT_FAIL,
        "GO" if ok else "FAIL",
        {
            "expected_sha": expected[:8],
            "actual_sha": actual_sha,
            "primary_ctx": ctxs.get(PRIMARY_CTX),
            "duplicate_triggered": DUP_CTX in ctxs,
            "probes": probe_map,
            "sentinel_checked": sentinel_checked,
            "warnings": warnings,
            "failures": failures,
        },
    )


def cmd_verify_live(args: argparse.Namespace) -> int:
    try:
        base_url = validate_base_url(args.url)
    except ValueError as err:
        emit("verify-live", "FAIL", {"reason": str(err)}, args.out)
        return EXIT_FAIL

    secret_val = os.environ.get(args.secret_env, "").strip() if args.secret_env else ""
    attempts = max(1, int(args.attempts))
    delay_sec = max(0, int(args.delay_sec))

    last_code = EXIT_FAIL
    last_verdict = "FAIL"
    last_data: dict[str, Any] = {}
    for attempt in range(1, attempts + 1):
        last_code, last_verdict, last_data = run_verify_live_once(
            expected_sha=args.sha,
            base_url=base_url,
            advisory_duplicate=bool(args.advisory_duplicate),
            secret_value=secret_val,
            skip_github=bool(args.skip_github),
        )
        last_data["attempt"] = attempt
        last_data["attempts"] = attempts
        if last_code == EXIT_GO:
            break
        if attempt < attempts and delay_sec > 0:
            time.sleep(delay_sec)

    emit("verify-live", last_verdict, last_data, args.out)
    return last_code


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Fail-closed deployment gate for celasay")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p0 = sub.add_parser("preflight", help="فحص جاهزية محلي شامل بلا تعديل")
    p0.add_argument("--full", action="store_true", help="يضيف verify_real.py --probe-local")
    p0.add_argument("--allow-dirty", action="store_true", help="تجاوز فحص نظافة git diff")
    p0.add_argument("--out", default="", help="مسار اختياري لحفظ دليل JSON")

    p1 = sub.add_parser("quota", help="حساب نافذة Vercel 24h المتحركة من حالات main")
    p1.add_argument("--lookback-hours", type=int, default=28)
    p1.add_argument("--min-freed", type=int, default=2)
    p1.add_argument("--out", default="")

    p2 = sub.add_parser("pr-gate", help="التحقق من نجاح كل فحوصات PR وصفر معاينات Vercel")
    p2.add_argument("--pr", type=int, required=True)
    p2.add_argument("--out", default="")

    p3 = sub.add_parser("verify-live", help="فحص عقد الإنتاج الحي بعد النشر")
    p3.add_argument("--sha", required=True)
    p3.add_argument("--url", default=PROD_BASE)
    p3.add_argument("--secret-env", default="", help="اسم متغير البيئة للسر (CRON_SECRET / SENTINEL_SECRET)")
    p3.add_argument("--advisory-duplicate", action="store_true", help="تسجيل تشغيل المكرر كتحذير صريح بدل الفشل")
    p3.add_argument("--skip-github", action="store_true", help="تخطي قراءة حالات GitHub (للفحص المحلي)")
    p3.add_argument("--attempts", type=int, default=1)
    p3.add_argument("--delay-sec", type=int, default=20)
    p3.add_argument("--out", default="")

    args = ap.parse_args(argv)
    return {
        "preflight": cmd_preflight,
        "quota": cmd_quota,
        "pr-gate": cmd_pr_gate,
        "verify-live": cmd_verify_live,
    }[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())
