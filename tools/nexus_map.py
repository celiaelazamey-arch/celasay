#!/usr/bin/env python3
"""يبني nexus-map.json — خريطة ذاتية واحدة تربط كل مسار في الأنظمة الثلاثة.

المشكلة التي يحلّها:
  المسار `docs/DATA-RETENTION.md` له **ثلاثة أسماء** في الأنظمة الثلاثة:
    - في Git:    `docs/DATA-RETENTION.md`  (path)
    - في Drive:  `20 · DATA-RETENTION.md`  (numberedName)
    - في Vercel: جزء من بناء `commitSha`      (deploy)
  بلا مصدر حقيقة واحد، يتقادم كل واحد بصمت. وهذا الملف هو المصدر.

لماذا Python وليس مكتوبًا بيد:
  `numberedName` تُحسب بنفس قاعدة `src/lib/driveProjectSync.ts` بالضبط
  (عرض من الإجمالي، لا من الرقم). لو تغيّرت القاعدة هناك ولم تتغيّر هنا،
  ستنكسر المزامنة صامتة — والاختبار يمنع ذلك.

قاعدة الحتمية — دُفعت ثمنها مرّة واحدة، فلا تُكسر:
  **الخريطة دالّة على الشجرة وحدها.** النسخة الأولى كانت تخبز `HEAD` واسم
  الفرع وموضوع الالتزام و«آخر التزام لكل وثيقة» عبر `git log`. النتيجة أن
  ملفًا مولَّدًا لا يمكن أن يكون «حاليًا» أبدًا: يختلف مع كل التزام، فيكتبه
  `precommit --check`، فيغيّر عدد أسطر `src/`، فيُسقط بوابة ملف الدولة في
  الخطوة التالية من CI — بلا أن يمسّ أحدٌ شيئًا.
  القاعدة الآن: **لا شيء من سجل git يدخل المخرجات.** الهوية الحيّة (الالتزام،
  الفرع) تُقرأ وقت الطلب في `src/lib/buildIdentity.ts`، ومصدر الالتزام المنشور
  الوحيد يبقى `/api/health`.

التشغيل:
  python3 tools/nexus_map.py --write    # اكتب الخريطة
  python3 tools/nexus_map.py --check    # افشل إن انحرفت الملتزمة عن الشجرة
  python3 tools/nexus_map.py --stats    # اطبع الأعداد فقط
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "src" / "data" / "nexusMap.json"

# هوية النشر الثابتة. **ليست** الالتزام: ذاك يُقرأ حيًّا من المنصّة.
DEFAULT_REPO = "celiaelazamey-arch/celasay"
DEFAULT_PROD = "https://celasay.pro"

# الأنظمة التي تُعرض للمستخدم افتراضيًا في Drive: الوثائق وحدها.
# المصدر يعيش في Git؛ نسخه إلى Drive يخلق نسخة تتقادم بصمت (موثّق في
# docs/OWNERSHIP-AND-COMMERCIAL-USE-AR.md).
DRIVE_DOC_GLOBS = ("docs/*.md",)

# مرساة الحقيقة: ما هو **فعلًا** في مجلد Drive، مقروءًا من Drive لا مولَّدًا.
# بلا هذا الملف كان `nexus_check` يفحص الخريطة ضد نفسها فيمرّ، بينما مجلد
# Drive الحقيقي يحمل أسماء أخرى — بوابةٌ تطابق نفسها ليست بوابة.
DRIVE_MANIFEST = ROOT / "src" / "data" / "driveManifest.json"


def git(*args: str) -> str:
    try:
        return subprocess.run(
            ["git", *args], cwd=ROOT, capture_output=True, text=True, check=True
        ).stdout.strip()
    except (subprocess.CalledProcessError, FileNotFoundError):
        return ""


def tracked_files() -> list[str]:
    """ما يراه git فعلًا — لا مشي القرص، الذي يحصي __pycache__ ويغيّر النتيجة
    حسب من شغّل الاختبارات قبلك.

    نطاق الملفات هو `--cached --others --exclude-standard` — **نفس** نطاق
    `tools/nation_builder.py` بالضبط. السبب ليس التجميل: الملف الجديد غير
    المتتبَّع قبل الالتزام. لو عدّته أداة واحدة فقط، لاختلفت الخريطة المولَّدة
    قبل الالتزام عن شجرة CI بعده، فينحرف الملتزم بلا أن يمسّه أحد. هذا بالضبط
    صنف العطل الذي أسقط CI، فالمصدر واحد هنا أيضًا.
    """
    out = git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
    if not out:
        return []
    return sorted(p for p in out.split("\0") if p)


def drive_key(path: str) -> str:
    """مطابقة `driveKey` في الكود: المجلد مسطّح، والمفتاح هو اسم الملف وحده."""
    return path.rsplit("/", 1)[-1]


def flatten(path: str) -> str:
    """مطابقة `flattenPath`: بلا «/» داخل الاسم."""
    return drive_key(path).replace("/", " · ")


def strip_number(name: str) -> str | None:
    """يطابق `stripDriveNumber`: يعيد الاسم بلا رقمه، أو None لاسم ليس من صنعنا."""
    m = re.match(r"^\d{2,4} · (.*)$", name)
    return m.group(1) if m else None


def drive_manifest() -> dict | None:
    """الملف الملتزم من Drive نفسه. غيابه يعني «لا أعرف» لا «صفر»."""
    if not DRIVE_MANIFEST.exists():
        return None
    try:
        return json.loads(DRIVE_MANIFEST.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None


def assign_numbers(paths: list[str], existing_names: list[str]) -> dict[str, str]:
    """يطابق `assignNumbers` في src/lib/driveProjectSync.ts.

    الرقم يُثبَّت على **الملف** لا على موضعه في القائمة. النسخة الأولى رقّمت
    بالموضع، فإدخال وثيقة واحدة في المنتصف زحزح كل ما بعدها برقم — ونظام
    المزامنة يبحث بالاسم، فلم يجد الأسماء الجديدة وأعاد رفع نسخ مكرّرة
    وترك الأصلية يتيمة. الأرقام لا تتحرك هنا أبدًا.

    الاسم داخل Drive هو **اسم الملف وحده** (`20 · DATA-RETENTION.md`)، لأن
    المجلد مسطّح: ما فيه 65 ملفًا كلها في مستوى واحد. أما محتوى مجلدات
    `docs/` الفرعية فخارج نطاق النسخ (القاعدة `docs/*.md`)، فلا تصادم أسماء.
    """
    by_name: dict[str, str] = {}
    highest = 0
    for name in existing_names:
        stem = strip_number(name)
        if stem is None:
            continue
        by_name[stem] = name
        highest = max(highest, int(name.split(" ", 1)[0]))

    # العرض من الإجمالي، مطابقةً لـ`numberedName(index, path, total)`.
    width = max(2, len(str(max(len(paths), 1))))
    names: dict[str, str] = {}
    nxt = highest
    for path in paths:
        stem = Path(path).name
        anchored = by_name.get(stem)
        if anchored:
            names[path] = anchored
            continue
        nxt += 1
        names[path] = f"{nxt:0{width}d} · {stem}"
    return names


def surface_of(path: str) -> list[str]:
    """أين يظهر هذا الملف من الأنظمة الثلاثة."""
    surfaces = ["github"]
    if path == "README.md":
        surfaces.append("vercel-home")
    if any(Path(path).match(g) for g in DRIVE_DOC_GLOBS):
        surfaces.append("drive")
    return surfaces


def build() -> dict:
    files = tracked_files()
    docs = [p for p in files if any(Path(p).match(g) for g in DRIVE_DOC_GLOBS)]

    manifest = drive_manifest()
    existing_names = [f["name"] for f in manifest["files"]] if manifest else []
    names = assign_numbers(docs, existing_names)
    in_drive = {n for n in existing_names if strip_number(n) is not None}

    entries = []
    for path in files:
        surfaces = surface_of(path)
        entry = {"path": path, "surfaces": surfaces}
        if "drive" in surfaces and path in docs:
            name = names[path]
            entry["driveName"] = name
            entry["driveFolder"] = "celasay"
            # الحالة الحقيقية: حاضر في Drive فعلًا أم لا. هذا ما يمنع البوابة
            # من أن تطابق نفسها وتظن أنها تعرف.
            entry["driveState"] = "present" if name in in_drive else "pending"
        if path == "README.md":
            entry["vercelPath"] = "/"
        entries.append(entry)

    return {
        "_generated": "tools/nexus_map.py --write — لا يُحرَّر يدويًا",
        "_why": "المسار الواحد له اسم مختلف في كل نظام؛ هذا هو الربط البيني الوحيد.",
        "_deterministic": (
            "دالّة على الشجرة وحدها: لا سجل git هنا. الالتزام والفرع يُقرآن "
            "وقت الطلب في src/lib/buildIdentity.ts، والمصدر المنشور هو /api/health."
        ),
        "identity": {
            "repo": DEFAULT_REPO,
            "productionUrl": DEFAULT_PROD,
            "healthPath": "/api/health",
            "repoFiles": len(files),
            "driveFiles": len(docs),
            # ما في Drive فعلًا كما قرأناه، لا كما نتمنّاه.
            "drivePresent": sum(
                1 for e in entries if e.get("driveState") == "present"
            ),
            "drivePending": sum(
                1 for e in entries if e.get("driveState") == "pending"
            ),
            "driveManifestAt": (manifest or {}).get("listedAt"),
        },
        "rule": {
            "driveNumbering": "width = max(2, digits(total)) — مطابقة numberedName في الكود",
            "driveScope": "docs/*.md فقط؛ المصدر يبقى في git",
            "vercelScope": "الالتزام المنشور يُستنسخ في commitSha داخل /api/health",
        },
        "counts": {
            "github": sum("github" in e["surfaces"] for e in entries),
            "drive": sum("drive" in e["surfaces"] for e in entries),
            "vercel": sum("vercel-home" in e["surfaces"] for e in entries),
        },
        "entries": entries,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="خريطة الأنظمة الثلاثة")
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--stats", action="store_true")
    args = parser.parse_args()

    data = build()

    if args.stats:
        print(json.dumps(data["counts"], ensure_ascii=False, indent=2))
        print(f"{data['identity']['repoFiles']} مسارًا في git · {data['identity']['driveFiles']} في Drive")
        return 0

    rendered = json.dumps(data, ensure_ascii=False, indent=2) + "\n"

    if args.check:
        if not OUT.exists():
            print("❌ الخريطة غير موجودة — شغّل --write", file=sys.stderr)
            return 1
        if OUT.read_text(encoding="utf-8") != rendered:
            print("❌ انحراف في nexusMap.json — أعد التوليد بـ --write", file=sys.stderr)
            return 1
        print(f"nexus: current — {data['counts']['github']} مسار، {data['counts']['drive']} في Drive")
        return 0

    if args.write:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        OUT.write_text(rendered, encoding="utf-8")
        print(
            f"كُتب {OUT.relative_to(ROOT)} — "
            f"{data['counts']['github']} مسار، منها {data['counts']['drive']} في Drive"
        )
        return 0

    parser.print_help()
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
