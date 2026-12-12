#!/usr/bin/env python3
"""يفحص أن الأنظمة الثلاثة ما زالت متوافقة — ويكشف الكسر قبل أن يظهر للمستخدم.

ما يفحصه ويسكت عنه:
  1. ترميز Drive: هل `numberedName` في الكود ما زالت تُنتج نفس الأسماء المخزّنة؟
     لو تغيّر عرض الأرقام في TypeScript ولم يتغيّر في المولّد، ستُرفع الملفات
     بأسماء جديدة وتتضاعف بدل أن تُحدَّث — وهذا الكسر لا يظهر في أي اختبار آخر.
  2. حدود المزامنة: هل عدد وثائق docs/ ما زال تحت سقف الكود؟
  3. هوية Vercel: هل /api/health ما زالت تكشف commitSha، وهل مصدره الوحيد
     `buildIdentity`؟ (عقد ما بعد النشر وعقد الهوية الواحدة)
  4. نطاق Drive: هل مسارات Drive كلها داخل docs/*.md كما تُعلن القاعدة؟
  5. **الحتمية:** هل الخريطة خالية من أي أثر لسجل git (SHA، فرع، موضوع التزام)؟
     خبزُها لِـ`HEAD` هو ما أسقط CI: ملف مولَّد يحمل SHA لا يكون حاليًا أبدًا.

التشغيل:
  python3 tools/nexus_check.py          # فحص بشري
  python3 tools/nexus_check.py --json   # للبوابات
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAP = ROOT / "src" / "data" / "nexusMap.json"
DRIVE_SYNC = ROOT / "src" / "lib" / "driveProjectSync.ts"
HEALTH = ROOT / "src" / "app" / "api" / "health" / "route.ts"
BUILD_IDENTITY = ROOT / "src" / "lib" / "buildIdentity.ts"

# أي أثر لسجل git داخل ملف مولَّد هو انحراف حتمية، لا تفصيل.
VOLATILE_COMMIT = re.compile(r"\b[0-9a-f]{40}\b", re.IGNORECASE)
VOLATILE_KEYS = ("commit", "commitSubject", "docsLastCommit", "branch")


def read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8")
    except OSError:
        return ""


def numbered_name(index: int, name: str, total: int) -> str:
    width = max(2, len(str(max(total, 1))))
    return f"{index + 1:0{width}d} · {name}"


def parse_ts_limits(source: str) -> dict[str, int]:
    """اقرأ الحدود من الكود بدل تكرارها هنا: رقم في مكانين يتقادم في أحدهما."""
    limits: dict[str, int] = {}
    for const in ("MAX_PROJECT_FILES", "MAX_PROJECT_FILE_CHARS"):
        m = re.search(rf"export const {const} = ([\d_]+);", source)
        if m:
            limits[const] = int(m.group(1).replace("_", ""))
    return limits


def main() -> int:
    problems: list[str] = []

    if not MAP.exists():
        print("❌ nexusMap.json غير موجود — شغّل tools/nexus_map.py --write", file=sys.stderr)
        return 1
    nexus = json.loads(MAP.read_text(encoding="utf-8"))

    # 1) ترميز Drive مطابق للكود
    ts = read(DRIVE_SYNC)
    if "padStart(width, '0')" not in ts:
        problems.append("driveProjectSync.ts لم يعد يستخدم padStart — تحقّق من numberedName")
    drive_entries = [e for e in nexus["entries"] if "drive" in e["surfaces"]]
    if not drive_entries:
        problems.append("لا مسارات Drive في الخريطة — سيُعلن النظام صفر نسخ احتياطي")
    for i, entry in enumerate(drive_entries):
        expected = numbered_name(i, Path(entry["path"]).name, len(drive_entries))
        if entry.get("driveName") != expected:
            problems.append(
                f"ترميز Drive منحرف: {entry['path']} → {entry.get('driveName')} بدل {expected}"
            )

    # 2) الحدود
    limits = parse_ts_limits(ts)
    cap = limits.get("MAX_PROJECT_FILES")
    if cap is None:
        problems.append("MAX_PROJECT_FILES غير مقروء من الكود")
    elif len(drive_entries) > cap:
        problems.append(f"وثائق Drive ({len(drive_entries)}) تتجاوز سقف المزامنة ({cap})")

    # 3) عقد Vercel: /api/health يجب أن يكشف commitSha، ومن المصدر الواحد
    health = read(HEALTH)
    if "commitSha" not in health:
        problems.append("health لم يعد يكشف commitSha — ينكسر عقد ما بعد النشر")
    if not BUILD_IDENTITY.exists() or "getBuildIdentity" not in read(BUILD_IDENTITY):
        problems.append("buildIdentity.ts غائب أو لا يعرّف getBuildIdentity — الهوية بلا مصدر واحد")
    elif "getBuildIdentity" not in health:
        problems.append("health لا يقرأ الهوية من buildIdentity — نسختان ستتقادمان")

    # 4) نطاق Drive كما تُعلن القاعدة
    outside = [e["path"] for e in drive_entries if not e["path"].startswith("docs/")]
    if outside:
        problems.append(f"مسارات Drive خارج docs/: {outside[:3]}")

    # 5) الحتمية: لا SHA ولا فرع ولا موضوع التزام مخبوز في المولَّد
    for field in VOLATILE_KEYS:
        if field in nexus.get("identity", {}):
            problems.append(
                f"identity.{field} مخبوز في الخريطة — الهوية الحيّة تُقرأ وقت الطلب، "
                "وإلا فالملف المولَّد لا يكون حاليًا أبدًا (هذا ما أسقط CI)"
            )
    if "docsLastCommit" in nexus.get("drift", {}):
        problems.append("drift.docsLastCommit مخبوز — يعتمد على git log وهو غير حتمي")
    if VOLATILE_COMMIT.search(MAP.read_text(encoding="utf-8")):
        problems.append("الخريطة تحتوي SHA كاملًا — سجل git تسلّل إلى ملف مولَّد")

    if problems:
        for p in problems:
            print(f"❌ {p}", file=sys.stderr)
        return 1

    summary = {
        "ok": True,
        "github": nexus["counts"]["github"],
        "drive": nexus["counts"]["drive"],
        "deterministic": True,
    }
    if "--json" in sys.argv:
        print(json.dumps(summary, ensure_ascii=False))
    else:
        print(
            f"nexus: متوافق — {summary['github']} مسار في git، "
            f"{summary['drive']} في Drive بأسماء مطابقة للكود، "
            f"الهوية من مصدر واحد (buildIdentity)، والخريطة بلا سجل git"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
