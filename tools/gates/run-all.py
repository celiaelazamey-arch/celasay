#!/usr/bin/env python3
"""Unified python-gate runner — [13].

البوابات بايثون موزّعة اليوم على `auto_ship.py` و`gate.mjs` و`ci.yml` و`precommit.mjs`.
هذا الملف يشغّل النسخ **التحققية** (check-only، لا تُصلح شيئاً) من مكان واحد::

    python3 tools/gates/run-all.py           # شغّل الكل، exit 1 عند أي فشل
    python3 tools/gates/run-all.py --list    # اعرض القائمة دون تشغيل

قواعد الاختيار (وهي موثّقة في `docs/GATES.md`):
  * check-only — بوابات الإصلاح (`--write`) تبقى ملك `precommit.mjs`.
  * مستقلّة — لا بوابة تعتمد على خطوة أخرى قبلها (لذلك حُذفت hikmah:
    تتطلب تحديث الألبوم عبر precommit أولاً، وتُفقد `--check` وحدها).
  * قياسية — نفس الأوامر كما ترد في auto_ship / gate.mjs / ci.yml؛
    `tests/gateParity.test.ts` يمنع أي انحراف بين هذا القائمة وأولئك.
"""
from __future__ import annotations

import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PY = sys.executable

# (label, argv) — الترتيب: أرخص/أوضح فشلاً أولاً، ثم الشامل.
GATES: list[tuple[str, list[str]]] = [
    ("verify_real (static)", [PY, "tools/verify_real.py", "--static-only", "--no-write"]),
    ("theories gate", [PY, "tools/theories_gate.py", "--check"]),
    ("state dossier", [PY, "tools/nation_builder.py", "--check"]),
    ("secret waiver ledger", [PY, "tools/secret_waiver_audit.py"]),
    ("environment matrix", [PY, "tools/env_matrix_audit.py"]),
    ("nexus map", [PY, "tools/nexus_map.py", "--check"]),
    ("nexus contracts", [PY, "tools/nexus_check.py"]),
    (
        "manus tour report",
        [PY, "tools/manus_pdf_inventory.py",
         "--pdf", "public/docs/manus-interface-tour-2026-12-07.pdf",
         "--out", "src/data/manusPdfReport.json"],
    ),
    ("python unittests", [PY, "-m", "unittest", "discover", "-s", "tests", "-p", "test_*.py"]),
]

# بوابات خارج هذا الموحِّد — بسبب معلن لا إغفال:
EXEMPT = {
    "hikmah audit": (
        "ترتبط بتسلسل precommit (تُحدِّث الألبوم بـ --write ثم تفحص gate.mjs)؛ "
        "تشغيلها مستقلّة يُعطي stale دائماً — موثّقة في docs/GATES.md §4"
    ),
    "nexus/theories/nation/manus --write": (
        "وضع الإصلاح لـ precommit.mjs؛ نسخها --check كلها هنا"
    ),
}


def main(argv: list[str]) -> int:
    if "--list" in argv:
        # الفاصل ` | ` ثابت ومقروء آلياً (tests/gateParity.test.ts) وللإنسان معاً.
        for i, (label, cmd) in enumerate(GATES, 1):
            print(f"{i:>2}. {label} | {' '.join(cmd[1:])}")
        for label, why in EXEMPT.items():
            print(f"    · {label} | {why}")
        return 0

    failed: list[str] = []
    started = time.monotonic()
    for i, (label, cmd) in enumerate(GATES, 1):
        print(f"[{i}/{len(GATES)}] {label} …", flush=True)
        t0 = time.monotonic()
        try:
            proc = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, timeout=600)
        except subprocess.TimeoutExpired:
            print(f"   ✗ TIMEOUT after 600s")
            failed.append(label)
            continue
        secs = time.monotonic() - t0
        if proc.returncode == 0:
            print(f"   ✓ pass ({secs:.1f}s)")
        else:
            failed.append(label)
            tail = (proc.stdout + proc.stderr).strip().splitlines()[-12:]
            print(f"   ✗ FAIL exit={proc.returncode} ({secs:.1f}s)")
            for line in tail:
                print(f"     | {line}")

    total = time.monotonic() - started
    print("-" * 60)
    if failed:
        print(f"FAILED {len(failed)}/{len(GATES)} in {total:.1f}s: {', '.join(failed)}")
        return 1
    print(f"ALL {len(GATES)} python gates passed in {total:.1f}s")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
