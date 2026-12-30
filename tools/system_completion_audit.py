#!/usr/bin/env python3
"""مقياس اكتمال النظام — يفحص المستودع بالكامل ويلمّس نسبة اكتماله.

السحر هنا ثلاثي الطبقة:

  1. **طبقة ساكنة** (فوري): تمسح الشجرة كما هي — حماية المسارات، الأسرار،
     التوثيق، قاعدة البيانات، نظافة الهيكل، عقود الموصلات.
  2. **طبقة منفَّذة** (دقيقة): تشغيل البوابات الحقيقية — tsc، ESLint، اختبارات
     بايثون، مدقّق الأسرار، انحراف الأدلة. لا ادعاءات: كل عدّاد يقرأ من خرج
     أمر فُعِّل للتو.
  3. **طبقة طويلة** (دقائق): `npm run gate` — نفس خطوات CI حرفاً بحرف
     (28 خطوة: الاختبارات، التغطية، البناء الإنتاجي، التقييمات)، ثم يُعاد
     قراءتها من المخرجات. وضع `--full` فقط.

كل بُعد له وزن، والنسبة الموزونة هي ما يُطبع. البعد غير المقاس لا يُحذَف
صامتاً: يُستثنى من المقام ويُعلَّم «غير مقاس» في التقرير.

الاستخدام:
    python3 tools/system_completion_audit.py              # سريع (~دقيقة)
    python3 tools/system_completion_audit.py --full       # كامل (~5 دقائق)
    python3 tools/system_completion_audit.py --full --write  # ويثبّت الدليل

مخرجات --write: docs/evidence/system-completion-report.json
stdlib فقط — لا يُستورد ما لا تملكه صندوق CI.
"""

from __future__ import annotations

import argparse
import datetime as _dt
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPORT = ROOT / "docs" / "evidence" / "system-completion-report.json"
COVERAGE_SUMMARY = ROOT / "coverage" / "coverage-final.json"

ANSI = re.compile(r"\x1b\[[0-9;]*m")

# الأبعاد: (المعرّف، الاسم، الوزن)
DIMENSIONS = [
    ("typecheck", "فحص الأنواع (tsc)", 8),
    ("lint", "التنقيح (ESLint)", 5),
    ("unit_tests", "اختبارات الوحدة (Vitest)", 18),
    ("python_tests", "اختبارات بايثون", 6),
    ("coverage", "التغطية المقيسة", 12),
    ("ci_gates", "بوابات CI المنفَّذة", 12),
    ("api_protection", "حماية مسارات API", 8),
    ("secrets", "أسرار النظام ونظافتها", 8),
    ("docs", "التوثيق والمعرفة", 6),
    ("database", "قاعدة البيانات وRLS", 5),
    ("hygiene", "نظافة الشجرة", 4),
    ("connectors", "عقود الموصلات", 3),
    ("evals", "التقييمات الوظيفية", 5),
]
WEIGHT_TOTAL = sum(w for _, _, w in DIMENSIONS)

AUTH_EXEMPT_DIR = "src/app/api/auth"
PROTECTED_MARKERS = ("requireUser", "requireAuth", "requireSession")


def _api_guard_wired() -> bool:
    """غلاف withApiGuard التجريبي (src/lib/apiGuard.ts) يُحتسب حمايةً فقط
    ما دام ملفّه محتوياً فعلياً على العلامات الأربع (requireUser وenforceRateLimit وcheckCookieSameOrigin وx-request-id) — فلا
    يُفعَّل الاعتراف بتعليق عابر في مسار ما."""
    path = ROOT / "src" / "lib" / "apiGuard.ts"
    if not path.exists():
        return False
    text = path.read_text(encoding="utf-8", errors="replace")
    return (
        "requireUser" in text
        and "enforceRateLimit" in text
        and "checkCookieSameOrigin" in text
        and "x-request-id" in text
    )
# علامة TODO حقيقية تعيش في تعليق (// أو # أو /* أو *) — لا في نص نطاق
# برمجي مثل مرحلة كانبان 'todo' أو حالة خطّاب 'Todo'.
REAL_TODO = re.compile(r"(?:^|//|#|/\*|\*)\s*(?:TODO|FIXME|XXX|HACK)\b")
SECRETISH = re.compile(
    r"""(?ix)
    \b(api[_-]?key|secret|password|passwd|token|private[_-]?key)
    \s*[:=]\s*['"][A-Za-z0-9_\-]{16,}['"]
    """
)
SECRET_OK_CONTEXT = (
    "process.env", "example", "placeholder", "test", "mock", "dummy",
    "waiver", "fixture", "documented", "env.",
)


def run(cmd: str, timeout: int = 900, cwd: Path = ROOT) -> tuple[int, str]:
    """يشغّل أمراً ويعيد (رمز الخرج، المخرجات مُنقّاة من ANSI)."""
    try:
        p = subprocess.run(
            cmd, shell=True, cwd=str(cwd), timeout=timeout,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
        )
        return p.returncode, ANSI.sub("", p.stdout or "")
    except subprocess.TimeoutExpired:
        return 124, "TIMEOUT"


def rel(p: Path | str) -> str:
    return os.path.relpath(str(p), str(ROOT))


# ───────────────────────────── الطبقة الساكنة ─────────────────────────────

def scan_api_protection() -> dict:
    routes = sorted((ROOT / "src/app/api").rglob("route.ts"))
    markers = PROTECTED_MARKERS + (("withApiGuard",) if _api_guard_wired() else ())
    protected, exempt, open_ = [], [], []
    for r in routes:
        text = r.read_text(encoding="utf-8", errors="replace")
        if any(m in text for m in markers):
            protected.append(rel(r))
        elif rel(r).startswith(AUTH_EXEMPT_DIR):
            exempt.append(rel(r))  # سطح مصادقة مُستثنى صراحةً ومُوثّق
        else:
            open_.append(rel(r))
    total = len(routes)
    return {
        "total": total,
        "protected": len(protected),
        "exempt_auth": len(exempt),
        "open": open_,
        "ratio": (len(protected) + len(exempt)) / total if total else 0.0,
    }


def scan_secrets() -> dict:
    """مسح الأسرار المُضمَّنة + سلامة سجل التنازلات + مصفوفة البيئة."""
    hits = []
    for folder in ("src", "tools", "e2e"):
        for p in (ROOT / folder).rglob("*"):
            if p.suffix not in {".ts", ".tsx", ".py", ".mjs"} or not p.is_file():
                continue
            for i, line in enumerate(p.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                if SECRETISH.search(line) and not any(c in line for c in SECRET_OK_CONTEXT):
                    hits.append(f"{rel(p)}:{i}")

    rc_waiver, out_waiver = run("python3 tools/secret_waiver_audit.py", timeout=120)
    rc_env, out_env = run("python3 tools/env_matrix_audit.py", timeout=120)
    waiver_ok = rc_waiver == 0 and "ledger is current" in out_waiver
    env_ok = rc_env == 0 and "مطابق" in out_env

    checks = [
        (len(hits) == 0, f"مسح مضمَّن: {len(hits)} أثر"),
        (waiver_ok, "سجل تنازلات الأسرار محدَّث"),
        (env_ok, "مصفوفة البيئة مطابقة للكود"),
    ]
    return {
        "hardcoded_hits": hits,
        "waiver_ledger_current": waiver_ok,
        "env_matrix_ok": env_ok,
        "ratio": sum(1 for ok, _ in checks if ok) / len(checks),
        "evidence": "; ".join(msg for ok, msg in checks if ok),
    }


def scan_docs() -> dict:
    md_docs = list((ROOT / "docs").glob("*.md"))
    required = ["README.md", "SECURITY.md", "CONTRIBUTING.md", "CHANGELOG.md"]
    present = [f for f in required if (ROOT / f).is_file()]

    changelog_n = 0
    cl = ROOT / "CHANGELOG.md"
    if cl.is_file():
        changelog_n = len(re.findall(r"^- .*\(\[#\d+\]", cl.read_text(encoding="utf-8"), re.M))

    readme = (ROOT / "README.md").read_text(encoding="utf-8", errors="replace")
    has_readiness = "readiness:begin" in readme and "readiness:end" in readme

    broken = []
    candidates = [ROOT / f for f in required if (ROOT / f).is_file()] + md_docs
    for md in candidates:
        base = md.parent
        for m in re.finditer(r"\]\(([^)#http][^)]*\.md)(?:#[^)]*)?\)", md.read_text(encoding="utf-8", errors="replace")):
            target = (base / m.group(1)).resolve()
            if not target.exists():
                broken.append(f"{rel(md)} → {m.group(1)}")

    checks = [
        (len(present) == len(required), f"الملفات الأساسية {len(present)}/{len(required)}"),
        (len(md_docs) >= 80, f"docs/*.md = {len(md_docs)}"),
        (has_readiness, "كتلة Readiness في README"),
        (changelog_n >= 150, f"قيود CHANGELOG = {changelog_n}"),
        (not broken, f"روابط مكسورة = {len(broken)}"),
    ]
    return {
        "docs_md": len(md_docs),
        "changelog_entries": changelog_n,
        "broken_links": broken,
        "ratio": sum(1 for ok, _ in checks if ok) / len(checks),
        "evidence": "; ".join(msg for ok, msg in checks if ok),
    }


def scan_database() -> dict:
    tables, rls, migrations = set(), set(), 0
    for p in sorted((ROOT / "supabase/migrations").glob("*.sql")):
        migrations += 1
        t = p.read_text(encoding="utf-8", errors="replace")
        tables.update(m.group(1).lower() for m in re.finditer(
            r"create table (?:if not exists )?public\.([a-z_0-9]+)", t, re.I))
        rls.update(m.group(1).lower() for m in re.finditer(
            r"alter table (?:if not exists )?public\.([a-z_0-9]+)\s+enable row level security", t, re.I))
    missing = sorted(tables - rls)
    checks = [
        (migrations >= 10, f"الترحيلات = {migrations}"),
        (bool(tables), f"الجداول = {len(tables)}"),
        (not missing, f"RLS مفعّل على {len(rls & tables)}/{len(tables)} (deny-by-default)"),
    ]
    return {
        "migrations": migrations,
        "tables": len(tables),
        "rls_enabled": len(rls & tables),
        "missing_rls": missing,
        "ratio": sum(1 for ok, _ in checks if ok) / len(checks),
        "evidence": "; ".join(msg for ok, msg in checks if ok),
    }


def scan_hygiene() -> dict:
    empties = [rel(p) for folder in ("src", "tools", "tests", "docs", "e2e")
               for p in (ROOT / folder).rglob("*")
               if p.is_file() and p.stat().st_size == 0]
    todos = []
    for folder in ("src", "tools", "e2e"):
        for p in (ROOT / folder).rglob("*"):
            if p.suffix not in {".ts", ".tsx", ".py", ".mjs"} or not p.is_file():
                continue
            for i, line in enumerate(p.read_text(encoding="utf-8", errors="replace").splitlines(), 1):
                if REAL_TODO.search(line):
                    todos.append(f"{rel(p)}:{i}")
    rc_art, out_art = run("node tools/precommit.mjs --check", timeout=180)
    artefacts_ok = rc_art == 0 and "current" in out_art

    checks = [
        (not empties, f"ملفات فارغة = {len(empties)}"),
        (not todos, f"علامات TODO حقيقية = {len(todos)}"),
        (artefacts_ok, "الأدلة المولَّدة محدَّثة"),
    ]
    return {
        "empty_files": empties,
        "todo_markers": todos,
        "artefacts_current": artefacts_ok,
        "ratio": sum(1 for ok, _ in checks if ok) / len(checks),
        "evidence": "; ".join(msg for ok, msg in checks if ok),
    }


def scan_connectors() -> dict:
    """الموصل = مجلد فيه connect/route.ts (google-workspace مسار مفرد لا عقد status)."""
    base = ROOT / "src/app/api/connectors"
    conns = sorted(p.name for p in base.iterdir()
                   if p.is_dir() and (p / "connect/route.ts").is_file())
    with_status = [c for c in conns
                   if (base / c / "status/route.ts").is_file()]
    return {
        "connectors": conns,
        "with_status_contract": with_status,
        "ratio": len(with_status) / len(conns) if conns else 0.0,
        "evidence": f"عقد status موحّد {len(with_status)}/{len(conns)}",
    }


def scan_evals() -> dict:
    """جودة الأداء من التقييم التنافسي المُثبَّت (تحقّقه بوابة CI من انحرافه)."""
    path = ROOT / "docs/evidence/competitive-eval.json"
    if not path.is_file():
        return {"ratio": 0.0, "evidence": "competitive-eval.json مفقود"}
    data = json.loads(path.read_text(encoding="utf-8"))
    rate = float(data.get("meanSuccessRate", 0.0))
    return {
        "mean_success_rate": rate,
        "suite_size": data.get("suiteSize"),
        "ratio": rate,
        "evidence": f"التقييم التنافسي {rate * 100:.2f}% على {data.get('suiteSize')} مهمة",
    }


# ───────────────────────────── الطبقة المنفَّذة ─────────────────────────────

def exec_typecheck() -> dict:
    rc, out = run("npx tsc --noEmit", timeout=600)
    errors = len(re.findall(r"error TS", out))
    return {"exit": rc, "errors": errors, "ratio": 1.0 if rc == 0 else max(0.0, 1.0 / (1 + errors))}


def exec_lint() -> dict:
    rc, out = run("npx eslint .", timeout=600)
    errors = len(re.findall(r" error ", out)) if rc != 0 else 0
    return {"exit": rc, "errors": errors, "ratio": 1.0 if rc == 0 else max(0.0, 1.0 / (1 + errors))}


def exec_python_tests() -> dict:
    rc, out = run("python3 -m unittest discover -s tests -p 'test_*.py'", timeout=600)
    m = re.search(r"Ran (\d+) tests", out)
    ran = int(m.group(1)) if m else 0
    if rc == 0:
        failed = 0
    else:
        mf = re.search(r"failures=(\d+)", out)
        me = re.search(r"errors=(\d+)", out)
        failed = (int(mf.group(1)) if mf else 0) + (int(me.group(1)) if me else 0)
        failed = failed or (1 if ran else 0)
    ok = rc == 0
    return {
        "ran": ran, "exit": rc, "failed": failed,
        "ratio": (ran - failed) / ran if ran else 0.0,
        "ok": ok,
    }


# ───────────────────────────── الطبقة الطويلة ─────────────────────────────

def _vitest_counts(out: str, label: str) -> tuple[int | None, int | None]:
    """يقرأ عدّاد Vitest مهما كان الفاصل (| أو ،) أو ترتيب الفاشل."""
    m = re.search(rf"{label}\s+([^\n]*?)\((\d+)\)", out)
    if not m:
        return None, None
    total = int(m.group(2))
    mp = re.search(r"(\d+)\s+passed", m.group(1))
    return (int(mp.group(1)) if mp else None), total


def parse_gate(out: str) -> dict:
    """يقرأ مخرجات `npm run gate`: أي خطوة وصلت وأين توقفت + عدّادات Vitest."""
    headers = [(int(i), name.strip()) for i, _, name in
               re.findall(r"^\[(\d+)/(\d+)\] (.+)$", out, re.M)]
    failed = re.search(r"GATE FAILED at step (\d+)/(\d+)", out)
    done = re.search(r"gate: (\d+)/(\d+) steps passed", out)
    fail_at = int(failed.group(1)) if failed else None
    if fail_at is not None:
        total, passed = int(failed.group(2)), fail_at - 1
    elif done:
        total = passed = int(done.group(1))
    else:
        total = passed = 0

    def step_state(fragment: str) -> str | None:
        """'passed' | 'failed' | 'never-ran' — بالنسبة لاسم خطوة في gate.mjs."""
        hits = [i for i, n in headers if fragment.lower() in n.lower()]
        if not hits:
            return None
        if fail_at is None and done:
            return "passed"
        return "passed" if hits[0] < fail_at else "failed"

    tf_p, tf_t = _vitest_counts(out, r"Test Files")
    ts_p, ts_t = _vitest_counts(out, r"Tests")
    return {
        "steps_passed": passed,
        "steps_total": total,
        "step_state": step_state,
        "test_files_passed": tf_p,
        "test_files_total": tf_t,
        "tests_passed": ts_p,
        "tests_total": ts_t,
        "exit_ok": fail_at is None and bool(done),
    }


def exec_coverage() -> dict | None:
    """يقرأ coverage/coverage-final.json الذي خلّفه تشغيل التغطية."""
    if not COVERAGE_SUMMARY.is_file():
        return None
    data = json.loads(COVERAGE_SUMMARY.read_text(encoding="utf-8"))
    counts = {"s": [0, 0], "b": [0, 0], "f": [0, 0]}
    lines = [0, 0]
    seen = set()
    for fname, fc in data.items():
        smap, s = fc.get("statementMap", {}), fc.get("s", {})
        for k, v in s.items():
            counts["s"][0] += 1
            counts["s"][1] += 1 if v > 0 else 0
            line = smap.get(k, {}).get("start", {}).get("line")
            key = (fname, line)
            if line is not None and key not in seen:
                seen.add(key)
                lines[0] += 1
                lines[1] += 1 if v > 0 else 0
        for v in fc.get("b", {}).values():
            for c in v:
                counts["b"][0] += 1
                counts["b"][1] += 1 if c > 0 else 0
        for v in fc.get("f", {}).values():
            counts["f"][0] += 1
            counts["f"][1] += 1 if v > 0 else 0

    def pct(pair):
        return round(100.0 * pair[1] / pair[0], 2) if pair[0] else 0.0

    result = {
        "statements": pct(counts["s"]),
        "branches": pct(counts["b"]),
        "functions": pct(counts["f"]),
        "lines": pct(lines),
        "files": len(data),
    }
    result["mean"] = round(sum(result[k] for k in ("statements", "branches", "functions", "lines")) / 4, 4)
    return result


def e2e_available() -> bool:
    """هل يمكن تنفيذ Playwright محلياً (متصفح مُنزَّل مسبقاً)؟"""
    cache = Path.home() / ".cache/ms-playwright"
    return cache.is_dir() and any(cache.glob("chromium*"))


def exec_full() -> dict:
    """`npm run gate` — نفس خطوات CI حرفاً بحرف، ثم يُعاد قراءة كل شيء."""
    print("  ▸ npm run gate (اختبارات + تغطية + بناء إنتاجي + تقييمات …)", flush=True)
    rc, out = run("npm run gate", timeout=1800)
    gate = parse_gate(out)
    gate["exit"] = rc
    return gate


# ───────────────────────────── التجميع والوزن ─────────────────────────────

def previous_report() -> dict | None:
    if not REPORT.is_file():
        return None
    try:
        data = json.loads(REPORT.read_text(encoding="utf-8"))
        measured = _dt.datetime.fromisoformat(data["measured_at"].replace("Z", "+00:00"))
        age_h = (_dt.datetime.now(_dt.timezone.utc) - measured).total_seconds() / 3600
        data["_age_hours"] = round(age_h, 2)
        return data if age_h <= 48 else None
    except Exception:
        return None


def dimension_result(dim_id: str, name: str, weight: int, payload: dict, how: str) -> dict:
    ratio = max(0.0, min(1.0, float(payload.get("ratio", 0.0))))
    return {
        "id": dim_id,
        "name": name,
        "weight": weight,
        "ratio": round(ratio, 4),
        "achieved": round(ratio * weight, 3),
        "how": how,
        "evidence": payload.get("evidence", ""),
        "detail": {k: v for k, v in payload.items() if k not in ("ratio", "evidence", "_how")},
    }


def build(full: bool) -> tuple[list[dict], list[str], str]:
    """يعيد (الأبعاد، ملاحظات، وضع القياس)."""
    notes: list[str] = []
    rows: list[dict] = []
    prev = previous_report()
    cached = {d["id"]: d for d in (prev or {}).get("dimensions", [])}

    print("▸ الطبقة الساكنة: مسح الشجرة …", flush=True)
    static = {
        "api_protection": scan_api_protection(),
        "secrets": scan_secrets(),
        "docs": scan_docs(),
        "database": scan_database(),
        "hygiene": scan_hygiene(),
        "connectors": scan_connectors(),
        "evals": scan_evals(),
    }

    if full:
        print("▸ الطبقة الطويلة: بوابات CI كاملة (~5 دقائق) …", flush=True)
        gate_started = time.time()
        gate = exec_full()
        print("▸ اختبارات بايثون …", flush=True)
        py = exec_python_tests()
        # التغطية تُحسب فقط إن أعادت خطوة Coverage كتابتها أثناء هذا التشغيل
        cov_fresh = (COVERAGE_SUMMARY.is_file()
                     and COVERAGE_SUMMARY.stat().st_mtime >= gate_started - 2)
        cov = exec_coverage() if cov_fresh else None
        if not cov_fresh:
            notes.append("التغطية غير مقاسة: خطوة Coverage لم تُكتب ضمن هذا التشغيل.")

        steps_total = gate["steps_total"] + 1  # + وظيفة Playwright E2E في CI
        steps_ok = gate["steps_passed"]
        if e2e_available():
            rc_e2e, _ = run("npm run test:e2e", timeout=900)
            steps_ok += 1 if rc_e2e == 0 else 0
            notes.append("E2E (Playwright) نُفِّذ محلياً.")
        else:
            notes.append("E2E (Playwright) غير منفَّذ محلياً: تنزيل المتصفح محجوب في هذه البيئة — احتُسبت خطوة غير مكتملة من أصل 29.")

        st = gate["step_state"]
        measured: dict = {}

        state = st("Typecheck")
        if state is not None:
            measured["typecheck"] = {
                "ratio": 1.0 if state == "passed" else 0.0,
                "evidence": f"خطوة Typecheck في gate — {'ناجحة' if state == 'passed' else 'فشلت'}",
            }
        state = st("Lint (ESLint")
        if state is not None:
            measured["lint"] = {
                "ratio": 1.0 if state == "passed" else 0.0,
                "evidence": f"خطوة Lint في gate — {'ناجحة' if state == 'passed' else 'فشلت'}",
            }
        if gate["tests_passed"] is not None and gate["tests_total"]:
            ut_state = st("Unit + PGlite")
            measured["unit_tests"] = {
                "ratio": gate["tests_passed"] / gate["tests_total"],
                "evidence": (f"{gate['tests_passed']}/{gate['tests_total']} اختباراً في "
                             f"{gate['test_files_passed']}/{gate['test_files_total']} ملفاً — "
                             f"منفَّذة الآن ({'ناجحة' if ut_state == 'passed' else 'فيها فشل'})"),
            }
        py_state = "ناجح" if py["ok"] else "فشل ({})".format(py["failed"])
        measured["python_tests"] = {
            "ratio": py["ratio"],
            "evidence": "{} اختبار بايثون — {}".format(py["ran"], py_state),
        }
        if cov is not None:
            measured["coverage"] = {
                "ratio": cov["mean"] / 100.0,
                "evidence": (f"statements {cov['statements']}% · branches {cov['branches']}% · "
                             f"functions {cov['functions']}% · lines {cov['lines']}%"),
            }
        measured["ci_gates"] = {
            "ratio": steps_ok / steps_total if steps_total else 0.0,
            "evidence": f"{steps_ok}/{steps_total} خطوة CI"
                        + ("" if gate["exit_ok"] else f" — توقفت البوابة عند الخطوة {gate['steps_passed'] + 1}"),
        }
        how = "منفَّذ الآن"
    else:
        measured = {}
        for dim_id in ("typecheck", "lint", "unit_tests", "python_tests", "coverage", "ci_gates"):
            if dim_id in cached and cached[dim_id].get("how") in ("منفَّذ الآن", "من قياس سابق (<48س)"):
                c = cached[dim_id]
                measured[dim_id] = {
                    "ratio": c["ratio"],
                    "evidence": f"{c.get('evidence', '')} [قياس سابق]",
                    "detail": c.get("detail", {}),
                    "_how": "من قياس سابق (<48س)",
                }
            else:
                notes.append(f"البُعد «{dim_id}» غير مقاس في الوضع السريع — شغّل --full لقياسه.")
        # في الوضع السريع نُشغّل البوابات السريعة الحقيقية نفسها
        print("▸ الطبقة المنفَّذة: tsc + ESLint + بايثون …", flush=True)
        tc, lt, py = exec_typecheck(), exec_lint(), exec_python_tests()
        measured["typecheck"] = {"ratio": tc["ratio"], "evidence": f"tsc: {tc['errors']} خطأ"}
        measured["lint"] = {"ratio": lt["ratio"], "evidence": f"eslint: {lt['errors']} خطأ"}
        measured["python_tests"] = {"ratio": py["ratio"],
                                    "evidence": f"{py['ran']} اختبار بايثون — {'ناجح' if py['ok'] else 'فشل'}"}
        how = "سريع: ثابت + منفَّذ"

    for dim_id, name, weight in DIMENSIONS:
        payload = static.get(dim_id) or measured.get(dim_id)
        if payload is None:
            # بُعد بلا قياس: يُستثنى من المقام لاحقاً
            rows.append({"id": dim_id, "name": name, "weight": weight, "ratio": None,
                         "achieved": None, "how": "غير مقاس", "evidence": "", "detail": {}})
            continue
        src_how = payload.get("_how") or (how if dim_id in measured else "فحص ساكن")
        rows.append(dimension_result(dim_id, name, weight, payload, src_how))

    return rows, notes, ("full" if full else "quick")


def score(rows: list[dict]) -> tuple[float, float, int, int]:
    """يعيد (النسبة، المجموع الموزون، المحاصل، الوزن المقاس)."""
    measured = [r for r in rows if r["ratio"] is not None]
    achieved = sum(r["achieved"] for r in measured)
    weight = sum(r["weight"] for r in measured)
    return (100.0 * achieved / weight if weight else 0.0), achieved, weight, len(measured)


def print_report(rows: list[dict], notes: list[str], mode: str) -> float:
    total, achieved, weight, n_measured = score(rows)
    print()
    print("═" * 78)
    print("  مقياس اكتمال النظام — Celasay")
    print("═" * 78)
    print(f"  {'البُعد':34}{'الوزن':>6}{'المؤشر':>9}{'المحقق':>9}  {'القياس':>12}")
    print("  " + "─" * 74)
    for r in rows:
        if r["ratio"] is None:
            print(f"  {r['name']:34}{r['weight']:>6}{'—':>9}{'—':>9}  {'غير مقاس':>12}")
            continue
        print(f"  {r['name']:34}{r['weight']:>6}{r['ratio'] * 100:>8.1f}%{r['achieved']:>9.2f}  {r['how']:>12}")
    print("  " + "─" * 74)
    print(f"  {'المجموع الموزون':34}{weight:>6}{'':>9}{achieved:>9.2f}")
    print()
    print(f"  ★ نسبة اكتمال النظام: {total:.2f}%   ({n_measured}/{len(rows)} بُعداً مقاساً)")
    print()
    for r in rows:
        if r["evidence"]:
            print(f"    • {r['name']}: {r['evidence']}")
    for n in notes:
        print(f"    ⚠ {n}")
    print("═" * 78)
    return total


def write_report(rows: list[dict], notes: list[str], mode: str, total: float) -> None:
    total_w, achieved, weight, n_measured = score(rows)
    payload = {
        "schemaVersion": 1,
        "tool": "tools/system_completion_audit.py",
        "mode": mode,
        "measured_at": _dt.datetime.now(_dt.timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "git_sha": (run("git rev-parse --short HEAD")[1] or "").strip(),
        "score_percent": round(total, 2),
        "weight_measured": weight,
        "weight_total": WEIGHT_TOTAL,
        "dimensions_measured": n_measured,
        "dimensions_total": len(rows),
        "dimensions": rows,
        "notes": notes,
    }
    REPORT.parent.mkdir(parents=True, exist_ok=True)
    REPORT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"\n  الدليل: {rel(REPORT)}")
    # التقرير جزء من الشجرة، والدossier يعدّ أسطرها: أعد مواءمة الأدلة
    # المولَّدة الآن حتى لا يُبطل كتابةُ التقريرِ ما تحققّه القياسُ نفسه.
    rc, _ = run("npm run precommit", timeout=300)
    if rc == 0:
        print("  أُعيدت مواءمة الأدلة المولَّدة (precommit).")


def main() -> int:
    ap = argparse.ArgumentParser(description="مقياس اكتمال النظام")
    ap.add_argument("--full", action="store_true", help="يشغّل بوابات CI الكاملة (~5 دقائق)")
    ap.add_argument("--write", action="store_true", dest="write",
                    help="يكتب docs/evidence/system-completion-report.json")
    args = ap.parse_args()

    rows, notes, mode = build(full=args.full)
    total = print_report(rows, notes, mode)
    if args.write:
        write_report(rows, notes, mode, total)
    # يخرج بالرمز 0 دائماً: هذا مقياس لا بوابة. البوابات لها أدواتها.
    return 0


if __name__ == "__main__":
    sys.exit(main())
