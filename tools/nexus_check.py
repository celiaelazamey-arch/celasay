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
  0. **هل تحرس هذه البوابة ما تدّعيه؟** ملفات الخريطة يجب أن تساوي بالضبط ما يراه
     git (لا ناقص ولا زائد). قبل هذا الفحص، كان `git ls-files` يفشل بصمت فيُعاد
     ``""``، فلا يُحصى شيء — فتأتي بوابة «لا SHA في الخريطة» صحيحة على نصّ فارغ.
     اختبارٌ لم يُشغَّل، وملف اختبار جديد، يظهران هنا لا في تقرير أخضر.
  6. **الثبات مقابل Drive الحقيقي:** هل كل اسم في الخريطة موجود فعلًا في المجلد
     بنفس الرقم؟ النسخة الأولى كانت تفحص الخريطة ضد نفسها فتمرّ، بينما المجلد
     الحقيقي يحمل `37 · ONE-PAGER.md` والخريطة تقول `38 ·`. بوابة تطابق نفسها
     ليست بوابة — هذه تقارن بـ`driveManifest.json` المقروء من Drive.

التشغيل:
  python3 tools/nexus_check.py          # فحص بشري
  python3 tools/nexus_check.py --json   # للبوابات
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAP = ROOT / "src" / "data" / "nexusMap.json"
DRIVE_SYNC = ROOT / "src" / "lib" / "driveProjectSync.ts"
HEALTH = ROOT / "src" / "app" / "api" / "health" / "route.ts"
BUILD_IDENTITY = ROOT / "src" / "lib" / "buildIdentity.ts"
DRIVE_MANIFEST = ROOT / "src" / "data" / "driveManifest.json"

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


def git_visible(root: Path) -> set[str] | None:
    """الملفات التي يراها git في هذه الشجرة، أو None إن تعذّرت القراءة."""
    try:
        out = subprocess.run(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
            cwd=root, capture_output=True, check=True,
        ).stdout.decode("utf-8")
    except (OSError, subprocess.CalledProcessError):
        return None
    return {name for name in out.split("\0") if name}


def coverage_gaps(map_paths: set[str], root: Path) -> list[str]:
    """فجوات التغطية بصياغة قابلة للطباعة. لا git ⇒ سنقولها لا نسكت عنها.

    القراءة بلا git تسمح بمقارنة **الوجود** فقط (الخريطة تشير إلى ملفات
    موجودة فعلًا)، ولا تسمح بمقارنة «لا شيء خارج الخريطة» — لأن عدّ الملفات
    الموجودة يعطي دائمًا مساواةً مع نفسها.
    """
    visible = git_visible(root)
    if visible is None:
        missing = [p for p in sorted(map_paths) if not (root / p).is_file()]
        gaps = [f"الخريطة تشير إلى مسار غير موجود: {p}" for p in missing]
        if not gaps:
            print(
                "⚠️ git غير متاح: تم التحقق من وجود مسارات الخريطة فقط، "
                "ولم يُتحقق من كونها تساوي ما يراه git — لا نجاح صامت.",
                file=sys.stderr,
            )
        return gaps

    gaps = [
        f"في الشجرة وليست في الخريطة ({len(visible - map_paths)}): "
        + ", ".join(sorted(visible - map_paths)[:3])
        for _ in [0]
        if visible - map_paths
    ]
    gaps += [
        f"في الخريطة وليست في الشجرة ({len(map_paths - visible)}): "
        + ", ".join(sorted(map_paths - visible)[:3])
        for _ in [0]
        if map_paths - visible
    ]
    return gaps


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
    if "assignNumbers" not in ts:
        problems.append("driveProjectSync.ts لا يعرّف assignNumbers — الترقيم بالموضع عاد")
    # صيغة الاسم: `NN · basename`، بعرض ٢ على الأقل. الترقيم نفسه يُفحص
    # مقابل Drive الحقيقي في الفحص ٦، لا مقابل موضع في قائمة (وإلا دُرنا في حلقة).
    seen_numbers: dict[int, str] = {}
    for entry in drive_entries:
        name = entry.get("driveName") or ""
        m = re.fullmatch(r"(\d{2,4}) · (.+)", name)
        if not m:
            problems.append(f"اسم Drive لا يطابق الصيغة «NN · name»: {entry['path']} → {name!r}")
            continue
        if "/" in name:
            problems.append(f"اسم Drive يحوي «/» — Drive يرفضه: {name}")
        if m.group(2) != Path(entry["path"]).name:
            problems.append(
                f"اسم Drive لا يخصّ مساره: {entry['path']} → {name}"
            )
        n = int(m.group(1))
        if n in seen_numbers:
            problems.append(f"رقم Drive مكرّر {n}: {seen_numbers[n]} و{entry['path']}")
        seen_numbers[n] = entry["path"]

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

    # 6) الثبات مقابل Drive الحقيقي — الفحص الذي كان غائبًا
    manifest = None
    if DRIVE_MANIFEST.exists():
        try:
            manifest = json.loads(DRIVE_MANIFEST.read_text(encoding="utf-8"))
        except ValueError:
            problems.append("driveManifest.json غير قابل للقراءة — المرساة مفقودة")
    if manifest is None:
        problems.append(
            "driveManifest.json غائب — لا مرساة حقيقية، والفحص يقارن الخريطة بنفسها"
        )
    else:
        real = {f["name"] for f in manifest["files"]}
        by_state = {}
        for e in drive_entries:
            by_state.setdefault(e.get("driveState"), []).append(e)
        # كل ما تدّعي الخريطة أنه «حاضر» يجب أن يوجد بالاسم نفسه في Drive.
        lying = [e["driveName"] for e in by_state.get("present", []) if e["driveName"] not in real]
        if lying:
            problems.append(f"الخريطة تدّعي حضورًا وDrive لا يحمله: {lying[:3]}")
        # وما هو «معلّق» يجب ألا يكون موجودًا فعلًا (وإلا وُصف بأنه ناقص وهو ليس كذلك).
        phantom = [e["driveName"] for e in by_state.get("pending", []) if e["driveName"] in real]
        if phantom:
            problems.append(f"وصفنا موجودًا بأنه معلّق: {phantom[:3]}")
        listed = sum(1 for e in drive_entries if e.get("driveState") == "present")
        if listed != len(real & {e["driveName"] for e in drive_entries}):
            problems.append("عدد «الحاضر» لا يطابق التقاطع مع المجلد الحقيقي")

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

    # 7) المرساة: مسارات الخريطة = ما يراه git بالضبط.
    #
    # قبل هذا الفحص كان كل ما سبق يُقاس على خريطة قد تكون أقدم من الشجرة، أو
    # على خريطة من توليد جرى في مجلد بلا git (فعدّت الملفات الموجودة فقط).
    # «متوافق» كانت تعني «الملف يصدّق نفسه».
    for path in coverage_gaps({e['path'] for e in nexus['entries']}, ROOT):
        problems.append(path)

    if problems:
        for p in problems:
            print(f"❌ {p}", file=sys.stderr)
        return 1

    summary = {
        "ok": True,
        "github": nexus["counts"]["github"],
        "drive": nexus["counts"]["drive"],
        "drivePresent": nexus["identity"].get("drivePresent"),
        "drivePending": nexus["identity"].get("drivePending"),
        "deterministic": True,
    }
    if "--json" in sys.argv:
        print(json.dumps(summary, ensure_ascii=False))
    else:
        print(
            f"nexus: متوافق — {summary['github']} مسار في git، "
            f"{summary['drive']} في Drive بأسماء مطابقة للكود، "
            f"{summary['drivePresent']} حاضرًا فعلًا في Drive و{summary['drivePending']} معلّقًا، "
            f"الهوية من مصدر واحد (buildIdentity)، والخريطة بلا سجل git"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
