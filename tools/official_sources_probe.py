#!/usr/bin/env python3
"""جرد حيّ للمصادر الرسمية المرشَّحة لسدّ فجوات الإنتاج (قراءة فقط).

يسأل مصدرين رسميين فقط: `registry.npmjs.org` و`api.github.com` (عبر `gh api`
المصادَق عليه)، فيسجّل الترخيص والإصدار وتاريخ آخر نشر/دفع وحالة الإهمال.
لا يُثبِّت أي حزمة، ولا ينقل أي كود، ولا يكتب شيئًا داخل الشجرة.

الاستخدام:
    python3 tools/official_sources_probe.py > /tmp/sources.json

السبب: «اسحب ما تبقّى من المصادر الرسمية» لا يعني ادّعاء ترخيص من الذاكرة؛
كل صف هنا له قراءة حيّة مؤرَّخة.
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import urllib.request

NPM = [
    "@modelcontextprotocol/sdk", "@a2a-js/sdk", "jose", "@simplewebauthn/server",
    "otpauth", "@zxcvbn-ts/core", "@zxcvbn-ts/matcher-pwned", "@zxcvbn-ts/language-common",
    "js-tiktoken", "gpt-tokenizer", "cockatiel", "zod", "ajv", "jsonrepair",
    "@opentelemetry/api", "@vercel/otel", "@sentry/nextjs", "dompurify", "fflate",
    "@upstash/workflow", "arctic", "p-retry",
]

GITHUB = [
    "modelcontextprotocol/modelcontextprotocol", "modelcontextprotocol/typescript-sdk",
    "a2aproject/A2A", "citusdata/pg_cron", "pgvector/pgvector", "supabase/supabase",
    "SWE-bench/SWE-bench", "ethz-spider/AgentDojo", "sierra-research/tau-bench",
    "google-deepmind/frames-dataset", "THUDM/LongBench", "CAMeL-Lab/camel_tools",
    "xadamhx/pyArabic", "OWASP/CheatSheetSeries",
    "public-apis/public-apis", "vercel/next.js",
]

SEARCH = ["farasa arabic", "GAIA benchmark general assistant intelligence", "RULER long context benchmark"]

PYPI = ["camel-tools", "pyarabic", "farasa", "tashkeel", "arabic-reshaper", "python-bidi"]


def npm_view(name: str) -> dict:
    url = f"https://registry.npmjs.org/{name.replace('@', '%40').replace('/', '%2f')}"
    try:
        with urllib.request.urlopen(url, timeout=25) as res:
            doc = json.load(res)
        latest = doc.get("dist-tags", {}).get("latest", "")
        ver = doc.get("versions", {}).get(latest, {})
        return {
            "name": name,
            "latest": latest,
            "license": ver.get("license") or doc.get("license") or "NOASSERTION",
            "dependencies": sorted(ver.get("dependencies", {}).keys()),
            "deprecated": bool(ver.get("deprecated")),
            "unpackedSize": (ver.get("dist", {}) or {}).get("unpackedSize"),
            "lastPublish": (doc.get("time", {}) or {}).get(latest),
        }
    except Exception as exc:  # noqa: BLE001 - الغرض: تسجيل العجز لا إخفاؤه
        return {"name": name, "error": f"{type(exc).__name__}: {exc}"}


def gh_view(slug: str) -> dict:
    """قراءة مستودع رسمي: الترخيص SPDX · آخر دفع · حالة الأرشفة."""
    try:
        out = subprocess.run(
            ["gh", "api", f"repos/{slug}", "--jq",
             '{license: (.license.spdx_id // "NOASSERTION"), stars: .stargazers_count, '
             'pushed: .pushed_at, archived: .archived, branch: .default_branch}'],
            capture_output=True, text=True, timeout=40,
        )
        if out.returncode != 0:
            return {"repo": slug, "error": out.stderr.strip()[:200]}
        return {"repo": slug, **json.loads(out.stdout)}
    except Exception as exc:  # noqa: BLE001 - الغرض: تسجيل العجز لا إخفاؤه
        return {"repo": slug, "error": f"{type(exc).__name__}"}


def gh_search(phrase: str) -> dict:
    """بحث للعثور على المستودع الرسمي عندما لا يُعرف اسمه بدقة."""
    try:
        out = subprocess.run(
            ["gh", "api", "-X", "GET", "search/repositories",
             "-f", f"q={phrase}", "-F", "per_page=4",
             "--jq", '.items[] | [.full_name, (.license.spdx_id // "NOASSERTION"), '
                     '.stargazers_count, .pushed_at] | @tsv'],
            capture_output=True, text=True, timeout=40,
        )
        if out.returncode != 0:
            return {"query": phrase, "error": out.stderr.strip()[:200]}
        hits = [ln.split("\t") for ln in out.stdout.strip().splitlines() if ln]
        return {"query": phrase, "hits": [{"repo": h[0], "license": h[1], "stars": h[2], "pushed": h[3]} for h in hits]}
    except Exception as exc:  # noqa: BLE001
        return {"query": phrase, "error": f"{type(exc).__name__}"}


def pypi_view(name: str) -> dict:
    try:
        with urllib.request.urlopen(f"https://pypi.org/pypi/{name}/json", timeout=25) as res:
            doc = json.load(res)
        info = doc.get("info", {})
        lic = info.get("license") or ""
        expr = ""
        for c in (info.get("classifiers") or []):
            if c.startswith("License ::"):
                expr = c
                break
        return {
            "name": name, "latest": info.get("version"), "stated": lic[:60],
            "classifier": expr,
            "python": (info.get("requires_python") or "")[:20],
            "summary": (info.get("summary") or "")[:90],
        }
    except Exception as exc:  # noqa: BLE001
        return {"name": name, "error": f"{type(exc).__name__}"}


def main() -> int:
    report = {
        "measuredAt": "2026-12-26",
        "hosts": ["registry.npmjs.org", "api.github.com via gh api", "pypi.org"],
        "npm": [npm_view(n) for n in NPM],
        "github": [gh_view(s) for s in GITHUB],
        "search": [gh_search(q) for q in SEARCH],
        "pypi": [pypi_view(p) for p in PYPI],
    }
    json.dump(report, sys.stdout, ensure_ascii=False, indent=1, default=str)
    print()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
