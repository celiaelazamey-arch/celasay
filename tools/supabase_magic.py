#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""supabase_magic.py — «سحر بايثون» النظامي من لوحة Supabase.

المجاز معلَن أولًا: لا سحر هنا. ما يحدث هو ثلاث عمليات حتمية بأدوات قياسية
فقط (بلا شبكة، بلا اعتماديات، بلا أسرار في الشجرة):

  1. **قراءة الشجرة**: كل ملف في ``supabase/migrations/`` يُفكَّك إلى جداول
     ودوال وRLS وREVOKE، فيُستخرج منه «السرّ» الهندسي الموثّق (درس مربوط
     بملف وعلامة نصّية، على نمط `theories_gate.py`).
  2. **لقطة الحيّ المقيسة**: حقائق مشروع الموصل المرئي
     (``yqzhgogmtscoqejuxplv``) كما قاسها الموصل قراءةً فقط بتاريخ
     ``2026-12-13`` — مدمجة هنا كثابت موقّع، لا تُجلب من الشبكة، لأن الشجرة
     لا تحمل توكن لوحة ولا يجوز أن تحمل.
  3. **المقارنة والبوابة**: أي جدول بلا RLS، أي دالة بلا سحب صريح من
     ``anon/authenticated``، أي علامة درس غائبة، أو انحراف بين المحلي والحيّ
     غير المُعلَن — يُسقط ``--check`` بدل أن يمرّ صامتًا.

الاستخدام
---------
    python3 tools/supabase_magic.py                    # ملخص عربي مقروء
    python3 tools/supabase_magic.py --json             # التقرير كاملًا JSON
    python3 tools/supabase_magic.py --check            # بوابة: خروج 1 عند كسر ثابت
    python3 tools/supabase_magic.py --write-evidence   # يكتب docs/evidence/supabase-magic-report.json

إعادة قياس الحيّ تتم بيد المالك (SQL Editor أو الموصل) عبر
``supabase/checks/PROD-READONLY-AUDIT.sql`` ثم بتحديث ``LIVE_SNAPSHOT``
هنا — الأداة لا تدّعي أنها تقيس السحابة بنفسها.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS_DIR = "supabase/migrations"
CHECKS_DIR = "supabase/checks"
EVIDENCE_PATH = Path("docs") / "evidence" / "supabase-magic-report.json"
TOOL_VERSION = 1

# رابط لوحة المنظمة كما شاركه المالك في الطلب. الموصل المرئي يعرض منظمة
# مختلفة المعرف (انظر LIVE_SNAPSHOT)؛ لا ندّعي تطابقهما — الفرق موثّق لا مخفي.
DASHBOARD_ORG_URL = "https://supabase.com/dashboard/org/ftypomuzlunvebnmhdqr/general"

# ---------------------------------------------------------------------------
# لقطة الحيّ المقيسة (قراءة فقط، عبر موصّل Supabase، 2026-12-13)
# المصدر: list_projects / get_project / get_project_health / list_migrations
# واستعلامات كتالوجية (`pg_class`/`pg_proc`/`pg_extension`) بمسموحات
# `pg_catalog` فقط. لا صفوف بيانات، لا أسرار، لا مفاتيح API في هذه اللقطة.
# ---------------------------------------------------------------------------

LIVE_SNAPSHOT: dict = {
    "measured_on": "2026-12-13",
    "source": (
        "Supabase connector, read-only: list_projects + get_project + "
        "get_project_health + list_migrations + pg_catalog queries "
        "(pg_class/pg_proc/pg_extension)"
    ),
    "project": {
        "name": "supabase-aero-cable",
        "ref": "yqzhgogmtscoqejuxplv",
        "organization_slug": "vercel_icfg_snS75HTjERGCZVpSxM7wU8x8",
        "organization_name": "cela's projects",
        "region": "us-east-1",
        "status": "ACTIVE_HEALTHY",
        "created_at": "2026-05-25T02:55:53.211848Z",
        "database_host": "db.yqzhgogmtscoqejuxplv.supabase.co",
        "postgres_version": "17.6.1.121",
        "postgres_engine": "17",
        "release_channel": "ga",
    },
    "services": {
        "auth": {"healthy": True, "info": "GoTrue v2.199.0"},
        "db": {"healthy": True},
        "db_postgres_user": {"healthy": True},
        "pooler": {"healthy": True},
        "realtime": {
            "healthy": True,
            # مقيس كما هو: «صحي» من خدمة الحالة، و`db_connected=false` في
            # باطنها. لا نفسّر ولا نخفي — التفسير يحتاج قياسًا آخر.
            "info": "healthy=true while db_connected=false (measured, unexplained)",
        },
        "rest": {"healthy": True, "info": "public,graphql_public"},
        "storage": {"healthy": True},
        "pg_bouncer": {"healthy": True},
    },
    "migrations": [
        {"version": "20261203142310", "name": "init_celasay_arena_schema"},
        {"version": "20261203145012", "name": "harden_rls_and_owner_token"},
        {"version": "20261204014822", "name": "add_user_id_auth"},
        {"version": "20261204014854", "name": "atomic_session_sync"},
        {"version": "20261204165601", "name": "20261204000000_atomic_session_sync"},
        {"version": "20261204220650", "name": "20261205000000_message_ordering"},
        {"version": "20261204224108", "name": "20261206000000_user_connectors"},
        {"version": "20261205120149", "name": "revoke_user_connectors_seq_privs"},
        {"version": "20261205121734", "name": "revoke_workspace_files_seq_privs"},
        {"version": "20261206081339", "name": "claim_idempotency"},
        {"version": "20261206185216", "name": "retention_policy"},
        {"version": "20261207092035", "name": "purge_user_data"},
        {"version": "20261208000143", "name": "semantic_probe_samples"},
        {"version": "20261208000309", "name": "function_public_execute"},
        {"version": "20261208000328", "name": "fix_rows_today_revoke"},
        {"version": "20261210000000", "name": "response_cache"},
        {"version": "20261211000000", "name": "offline_queue"},
        {"version": "20261213070932", "name": "purge_preview"},
    ],
    # كل جدول عام في الحيّ: RLS مفعّل، وanon بلا SELECT/INSERT مباشر.
    "tables": [
        {"name": n, "rls_enabled": True, "anon_select": False, "anon_insert": False}
        for n in (
            "agent_messages",
            "agent_sessions",
            "offline_agent_queue",
            "response_cache",
            "semantic_probe_samples",
            "session_op_idempotency",
            "user_connectors",
            "workspace_files",
        )
    ],
    # دوال التطبيق (لا دوال امتدادات pgvector): service_role وحده ينفّذ.
    "app_functions": [
        {"name": n, "anon_exec": False, "authenticated_exec": False, "service_role_exec": True}
        for n in (
            "claim_offline_jobs",
            "execute_previewed_purge",
            "match_response_cache",
            "preview_user_data",
            "purge_expired_data",
            "purge_owner_data",
            "purge_semantic_probe_samples",
            "purge_user_data",
            "requeue_stale_offline_jobs",
            "semantic_probe_rows_today",
            "sync_agent_session",
            "sync_owned_session",
        )
    ],
    "extensions": [
        {"name": "pg_cron", "version": "1.6.4"},
        {"name": "pg_stat_statements", "version": "1.11"},
        {"name": "pgcrypto", "version": "1.3"},
        {"name": "plpgsql", "version": "1.0"},
        {"name": "supabase_vault", "version": "0.3.1"},
        {"name": "uuid-ossp", "version": "1.1"},
        {"name": "vector", "version": "0.8.0"},
    ],
}

# أسماء الحيّ لا تطابق أسماء الشجرة دائمًا (طابع زمني عند التطبيق اليدوي،
# وترحيل طُبّق مرتين). هذه الخريطة هي التطابق المعلَن المقيس — ما لا يرد
# فيها ولا يطابق باللاحقة يُبلَّغ «غير مطابق» لا يُخمَّن.
LIVE_NAME_BY_LOCAL_SUFFIX: dict[str, tuple[str, ...]] = {
    "init_schema": ("init_celasay_arena_schema",),
    "atomic_session_sync": ("atomic_session_sync", "20261204000000_atomic_session_sync"),
    "message_ordering": ("20261205000000_message_ordering",),
    "user_connectors": ("20261206000000_user_connectors",),
    "retention": ("retention_policy",),
}

# الترحيل المحلي الوحيد غير الموجود في الحيّ عند القياس — معلَن بالاسم،
# وسقوطه من هذه القائمة (أو دخول غيره) يُسقط البوابة حتى تُحدَّث اللقطة.
EXPECTED_LOCAL_ONLY_MIGRATIONS: tuple[str, ...] = (
    "20261215000000_personal_workspace.sql",
)

# ---------------------------------------------------------------------------
# «الأسرار البرمجية»: دروس هندسية مقيسة، لكل منها ملف وعلامة نصّية واحدة.
# السرّ هنا ليس معلومة خفية — بل معرفة موثقة في الشجرة يمكن التحقق منها
# بـ`grep -F`. من لا يجد العلامة لا يملك الدرس.
# ---------------------------------------------------------------------------


class Lesson:
    def __init__(self, n: int, title_ar: str, path: str, marker: str,
                 claim_ar: str, limit_ar: str) -> None:
        self.n, self.title_ar, self.path = n, title_ar, path
        self.marker, self.claim_ar, self.limit_ar = marker, claim_ar, limit_ar


LESSONS: tuple[Lesson, ...] = (
    Lesson(
        1,
        "الإنكار الافتراضي: RLS بلا سياسات",
        "supabase/migrations/20261206000000_user_connectors.sql",
        "deny-by-default",
        "RLS مفعّل وصفر سياسات ⟹ لا وصول لـanon/authenticated أصلًا؛ الوصول الوحيد عبر service_role من الخادم.",
        "يحمي الجدول لا الدالةَ المستدعاة بصلاحية أعلى — الدوال تحتاج سحب EXECUTE منفصلًا (الدرس 5).",
    ),
    Lesson(
        2,
        "الذرّية باشتقاق الهوية خادميًا",
        "supabase/migrations/20261204000000_atomic_session_sync.sql",
        "callers never choose p_user_id",
        "كل الكتابة والتحقق في معاملة واحدة، والخادم وحده يشتقّ user_id من هوية موثّقة — المتصفح لا يختار صاحب الصف.",
        "الذرّية تضمن الاتساق لا صحة المحتوى المنقول؛ التحقق من الشكل يبقى على طبقة التطبيق.",
    ),
    Lesson(
        3,
        "إعادة المحاولة بعد ضياع الرد",
        "supabase/migrations/20261207000000_claim_idempotency.sql",
        "idempotent session claim",
        "الانتقال الكاتب للمرة الأولى بـ«claim» قد ينجح ثم يضيع ردّه؛ مفتاح idempotency بنطاق (user, key) يعيد النتيجة المخزنة حرفيًا بدل رفض كاذب أو تنفيذ ثانٍ.",
        "النطاق مقصود صغير: claim فقط. باقي الأفعال لا تحمل نفس الضمانة.",
    ),
    Lesson(
        4,
        "التسلسلات كائنات مستقلة الصلاحية",
        "supabase/migrations/20261206000001_revoke_user_connectors_seq_privs.sql",
        "Close P3 privilege gap",
        "سحب الصلاحية عن الجدول لا يسحبها عن sequence المولّد؛ بقي UPDATE على التسلسل مفتوحًا حتى سُحب بترحيل مستقل.",
        "القاعدة تُكتشف عند كل كائن جديد: جدولٌ له تسلسل يحتاج سحبين لا سحبًا واحدًا.",
    ),
    Lesson(
        5,
        "فخّ default privileges في EXECUTE",
        "supabase/migrations/20261213000000_function_public_execute.sql",
        "default privileges",
        "Supabase يمنح anon/authenticated صلاحية EXECUTE على كل دالة جديدة في public افتراضيًا؛ الدالة الجديدة تولد مفتوحة ما لم تُسحب صراحةً.",
        "الفخّ في المنح الوراثي لا في الدالة: أي دالة جديدة مستقبلًا ترثه ما لم يُصلَح على مستوى المخطط.",
    ),
    Lesson(
        6,
        "السحب من الأدوار بالاسم، وبعد المنح",
        "supabase/migrations/20261213000000_function_public_execute.sql",
        "from public, anon, authenticated",
        "حين المنح صريح للدورين لا مدخل PUBLIC، فـ`revoke from public` وحده لا يفعل شيئًا؛ السحب الصحيح يسمّي الثلاثة ويأتي بعد أي منح.",
        "ترتيب السطر مهم: سحبٌ قبل منحٍ لاحق يلغيه المنح، فيجب أن يكون السحب آخر عملية على الدالة.",
    ),
    Lesson(
        7,
        "ترحيل بلا ملف = فجوة صامتة",
        "supabase/migrations/20261203145012_harden_rls_and_owner_token.sql",
        "بايتًا ببايت",
        "تصلب RLS طُبّق يدويًا على الحيّ ولم يُحفظ في الشجرة؛ أي قاعدة تُبنى من الشجرة وحدها كانت ستخرج بلا RLS. استُعيد النص من schema_migrations بايتًا ببايت.",
        "الاستعادة تثبت النص لا التاريخ: ترتيب التطبيق الأصلي يبقى موثّقًا في تعليق الملف لا في بصمته.",
    ),
    Lesson(
        8,
        "انحراف رقم الإصدار قيدٌ معلَن",
        "supabase/migrations/20261213000001_fix_rows_today_revoke.sql",
        "20261208000328",
        "الرقم الحيّ لـfix_rows_today_revoke يسبق رقم ملفه، لأن السحب يجب أن يأتي بعد إنشاء الدالة. الاختلاف مقصود وموثّق، و`migration list` سيُظهره حتى يُصلَح بـrepair يدوي.",
        "مقصود لا يعني بلا كلفة: أي `db push` قبل repair سيفشل — وهذا الفشل هو الحارس لا العطل.",
    ),
    Lesson(
        9,
        "تثبيت search_path على الدوال",
        "supabase/migrations/20261204000000_atomic_session_sync.sql",
        "set search_path = pg_catalog, public",
        "كل دالة تطبيق تثبّت مسار بحثها، فلا يظلّل تعريفٌ في public اسمَ دالة كتالوجية عبر search_path الجلسة.",
        "التثبيت يحمي الاستدعاءات الداخلية للدالة لا من يستدعيها؛ والقائمة البيضاء تبقى بلا دوال public من ملف الفحص.",
    ),
    Lesson(
        10,
        "شرط pgvector المسبق للذاكرة الدلالية",
        "supabase/migrations/20261210000000_response_cache.sql",
        "(pgvector)",
        "عمود embedding وفهرس HNSW يشترطان امتداد vector؛ غيابه يعني فشلَ الترحيل على أي مشروع جديد، ووجوده مُتحقَّق حيًّا (0.8.0).",
        "الامتداد شرطُ بناء لا شرطُ صلاحية: دوال pgvector العامة تظهر anon_exec=true وراثةً، والحماية على الجدول والدالة التطبيقية.",
    ),
)

STATE_APPLIED = "مطبَّق"
STATE_MISSING = "غائب"

MIGRATION_RE = re.compile(r"^(\d{14})_([a-z0-9_]+)\.sql$")
CREATE_TABLE_RE = re.compile(
    r"create\s+table(?:\s+if\s+not\s+exists)?\s+(?:public\.)?([a-z_][a-z0-9_]*)", re.I
)
CREATE_FUNCTION_RE = re.compile(
    r"create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?([a-z_][a-z0-9_]*)", re.I
)
RLS_RE = re.compile(
    r"alter\s+table\s+(?:public\.)?([a-z_][a-z0-9_]*)\s+enable\s+row\s+level\s+security",
    re.I,
)
# أنماط سرّية الشكل فقط — لا قيم حقيقية. نفس فلسفة ماسح verify_real.py.
SECRET_SHAPE_RES = (
    re.compile(r"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}"),
    re.compile(r"\bsb_secret_[A-Za-z0-9_-]{16,}\b"),
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----"),
)


def _read(root: Path, rel: str) -> str:
    try:
        return (root / rel).read_text(encoding="utf-8", errors="replace")
    except OSError:
        return ""


def load_migrations(root: Path = ROOT) -> list[dict]:
    """تفكيك حتمي لكل ترحيل: بصمة قصيرة + الجداول والدوال وRLS التي يعلنها."""
    mig_dir = root / MIGRATIONS_DIR
    files = sorted(p for p in mig_dir.glob("*.sql")) if mig_dir.is_dir() else []
    rows: list[dict] = []
    for path in files:
        text = path.read_text(encoding="utf-8", errors="replace")
        m = MIGRATION_RE.match(path.name)
        rows.append(
            {
                "file": path.name,
                "version": m.group(1) if m else None,
                "suffix": m.group(2) if m else None,
                "name_well_formed": m is not None,
                "sha256_16": hashlib.sha256(path.read_bytes()).hexdigest()[:16],
                "tables_created": sorted(set(CREATE_TABLE_RE.findall(text))),
                "functions_created": sorted(set(CREATE_FUNCTION_RE.findall(text))),
                "rls_enabled": sorted(set(RLS_RE.findall(text))),
            }
        )
    return rows


def match_live_migrations(local_rows: list[dict]) -> dict:
    """مطابقة أسماء ضد لقطة الحيّ: صريح باللاحقة، أو بالخريطة المعلنة أعلاه."""
    live = LIVE_SNAPSHOT["migrations"]  # type: ignore[assignment]
    by_name = {r["name"]: r for r in live}  # type: ignore[attr-defined]
    matched_live: set[str] = set()
    mapping: list[dict] = []
    for row in local_rows:
        suffix = row["suffix"] or ""
        candidates = LIVE_NAME_BY_LOCAL_SUFFIX.get(suffix, ())
        hits = [n for n in candidates if n in by_name]
        if not hits:
            hits = [
                n for n in by_name
                if n == suffix or n.endswith("_" + suffix) or suffix in n
            ]
        for name in hits:
            matched_live.add(name)
        mapping.append(
            {
                "local_file": row["file"],
                "live_rows": [
                    {"version": by_name[n]["version"], "name": n} for n in sorted(hits)
                ],
            }
        )
    local_only = [r["file"] for r, mp in zip(local_rows, mapping) if not mp["live_rows"]]
    live_unmatched = sorted(n for n in by_name if n not in matched_live)
    return {
        "mapping": mapping,
        "local_only_files": local_only,
        "live_unmatched_names": live_unmatched,
        "live_rows_total": len(live),
    }


def evaluate_lessons(root: Path = ROOT) -> list[dict]:
    rows: list[dict] = []
    for lesson in LESSONS:
        text = _read(root, lesson.path)
        hits = text.count(lesson.marker) if text else 0
        rows.append(
            {
                "n": lesson.n,
                "title_ar": lesson.title_ar,
                "path": lesson.path,
                "marker": lesson.marker,
                "marker_hits": hits,
                "state": STATE_APPLIED if hits > 0 else STATE_MISSING,
                "claim_ar": lesson.claim_ar,
                "limit_ar": lesson.limit_ar,
            }
        )
    return rows


def evaluate(root: Path = ROOT) -> dict:
    local_rows = load_migrations(root)
    all_sql = "\n".join(
        _read(root, f"{MIGRATIONS_DIR}/{r['file']}") for r in local_rows
    )
    checks_dir = root / CHECKS_DIR
    check_sql = ""
    if checks_dir.is_dir():
        check_sql = "\n".join(
            p.read_text(encoding="utf-8", errors="replace")
            for p in sorted(checks_dir.glob("*.sql"))
        )

    tables_created = sorted({t for r in local_rows for t in r["tables_created"]})
    tables_rls = sorted({t for r in local_rows for t in r["rls_enabled"]})
    functions_created = sorted({f for r in local_rows for f in r["functions_created"]})
    functions_without_revoke = [
        fn
        for fn in functions_created
        if not re.search(
            r"revoke\s+all\s+on\s+function\s+public\." + re.escape(fn) + r"\s*\(",
            all_sql,
            re.I,
        )
    ]

    lessons = evaluate_lessons(root)
    match = match_live_migrations(local_rows)
    live_tables = [t["name"] for t in LIVE_SNAPSHOT["tables"]]  # type: ignore[index]
    live_functions = [f["name"] for f in LIVE_SNAPSHOT["app_functions"]]  # type: ignore[index]

    secret_hits = [
        i
        for i, rx in enumerate(SECRET_SHAPE_RES)
        if rx.search(all_sql) or rx.search(check_sql)
    ]

    invariants = [
        {
            "id": "migration_names_ordered_unique",
            "ok": bool(local_rows)
            and all(r["name_well_formed"] for r in local_rows)
            and len({r["version"] for r in local_rows}) == len(local_rows),
            "detail_ar": (
                f"{len(local_rows)} ملف ترحيل، كل اسمٍ برقم 14 خانة فريد — "
                "الترتيب الزمني شرطُ تطبيق لا زخرفة."
            ),
        },
        {
            "id": "tables_created_equal_tables_rls_enabled",
            "ok": tables_created == tables_rls,
            "detail_ar": (
                f"جداول مُنشأة: {len(tables_created)}؛ عليها RLS: {len(tables_rls)}؛ "
                "المجموعتان متطابقتان اسمًا فلا جدولَ بلا قفل."
            ),
        },
        {
            "id": "every_function_revoked_from_anon_authenticated",
            "ok": not functions_without_revoke,
            "detail_ar": (
                "لكل دالة تطبيق سطرُ سحبٍ صريح من anon/authenticated"
                if not functions_without_revoke
                else f"دوال بلا سحب صريح: {functions_without_revoke}"
            ),
        },
        {
            "id": "lessons_markers_present",
            "ok": all(l["state"] == STATE_APPLIED for l in lessons),
            "detail_ar": (
                f"{sum(1 for l in lessons if l['state'] == STATE_APPLIED)}/{len(lessons)} "
                "درسًا بعلامته النصّية في ملفها."
            ),
        },
        {
            "id": "live_tables_equal_local_tables",
            "ok": sorted(live_tables) == tables_created,
            "detail_ar": "جداول الحيّ الثمانية هي حرفيًا جداول الشجرة الثمانية.",
        },
        {
            "id": "live_tables_rls_on_anon_denied",
            "ok": all(
                t["rls_enabled"] and not t["anon_select"] and not t["anon_insert"]
                for t in LIVE_SNAPSHOT["tables"]  # type: ignore[union-attr]
            ),
            "detail_ar": "في اللقطة الحيّة: RLS مفعّل على الثمانية، وanon بلا قراءة ولا إدخال مباشر.",
        },
        {
            "id": "live_app_functions_service_role_only",
            "ok": all(
                not f["anon_exec"] and not f["authenticated_exec"] and f["service_role_exec"]
                for f in LIVE_SNAPSHOT["app_functions"]  # type: ignore[union-attr]
            ),
            "detail_ar": "دوال التطبيق الاثنتا عشرة: service_role وحده ينفّذ في الحيّ.",
        },
        {
            "id": "vector_extension_present_live",
            "ok": any(e["name"] == "vector" for e in LIVE_SNAPSHOT["extensions"])  # type: ignore[union-attr]
            and "response_cache" in tables_created,
            "detail_ar": "امتداد vector حيّ (شرط ترحيل response_cache) وجدول الذاكرة الدلالية في الشجرة.",
        },
        {
            "id": "local_only_migrations_pinned",
            "ok": tuple(match["local_only_files"]) == EXPECTED_LOCAL_ONLY_MIGRATIONS,
            "detail_ar": (
                "المحليّ فقط عند القياس: "
                + (", ".join(match["local_only_files"]) or "لا شيء")
                + " — أي تغيّر يُسقط البوابة حتى تُحدَّث اللقطة بقياس جديد."
            ),
        },
        {
            "id": "live_migration_rows_all_mapped",
            "ok": not match["live_unmatched_names"],
            "detail_ar": (
                f"{match['live_rows_total']} صف ترحيل حيّ، كلها مربوطة بملف محلي "
                "بالاسم أو بالخريطة المعلنة."
                if not match["live_unmatched_names"]
                else f"صفوف حيّة بلا مقابل محلي: {match['live_unmatched_names']}"
            ),
        },
        {
            "id": "no_secret_shaped_strings_in_sql",
            "ok": not secret_hits,
            "detail_ar": "صفر أنماط سرّية الشكل (JWT/مفتاح/PEM) في migrations وchecks.",
        },
    ]

    gate_pass = all(i["ok"] for i in invariants)
    return {
        "tool": "tools/supabase_magic.py",
        "tool_version": TOOL_VERSION,
        "dashboard_org_url_from_operator": DASHBOARD_ORG_URL,
        "live_snapshot": LIVE_SNAPSHOT,
        "local": {
            "migrations_dir": MIGRATIONS_DIR,
            "migrations": local_rows,
            "tables_created": tables_created,
            "tables_rls_enabled": tables_rls,
            "functions_created": functions_created,
            "functions_without_explicit_revoke": functions_without_revoke,
        },
        "lessons": lessons,
        "diff": {
            "tables_local_only": sorted(set(tables_created) - set(live_tables)),
            "tables_live_only": sorted(set(live_tables) - set(tables_created)),
            "functions_local_only": sorted(set(functions_created) - set(live_functions)),
            "functions_live_only": sorted(set(live_functions) - set(functions_created)),
            "migration_match": match,
        },
        "invariants": invariants,
        "summary": {
            "local_migrations": len(local_rows),
            "live_migration_rows": len(LIVE_SNAPSHOT["migrations"]),  # type: ignore[arg-type]
            "tables": len(tables_created),
            "functions_local": len(functions_created),
            "lessons_applied": sum(1 for l in lessons if l["state"] == STATE_APPLIED),
            "lessons_total": len(lessons),
            "invariants_passed": sum(1 for i in invariants if i["ok"]),
            "invariants_total": len(invariants),
            "gate": "pass" if gate_pass else "fail",
        },
    }


def render_evidence(report: dict) -> str:
    """بايتات حتمية: مفاتيح مرتبة، بلا ساعة جدار — إعادة التوليد تطابق دائمًا."""
    return json.dumps(report, ensure_ascii=False, indent=1, sort_keys=True) + "\n"


def check_evidence(root: Path, report: dict) -> list[str]:
    """أخطاء بوابة الأدلة: غياب الملف أو انحرافه عن إعادة الحساب."""
    errors: list[str] = []
    path = root / EVIDENCE_PATH
    if not path.is_file():
        errors.append(
            f"ملف الأدلة غائب: {EVIDENCE_PATH} — ولّده بـ"
            "`python3 tools/supabase_magic.py --write-evidence`"
        )
        return errors
    committed = path.read_text(encoding="utf-8")
    if committed != render_evidence(report):
        errors.append(
            "ملف الأدلة انحرف عن إعادة الحساب من الشجرة — "
            "ولّده بـ`python3 tools/supabase_magic.py --write-evidence` وراجِع الفرق."
        )
    return errors


def print_summary(report: dict) -> None:
    s = report["summary"]
    live = report["live_snapshot"]
    proj = live["project"]
    print("سحر بايثون × Supabase — علمٌ وفيدٌ نظامي من لوحة التحكم")
    print("=" * 60)
    print(
        f"الحيّ (لقطة مقيسة {live['measured_on']} عبر الموصل): "
        f"{proj['name']} [{proj['ref']}] · {proj['region']} · "
        f"Postgres {proj['postgres_version']} · {proj['status']}"
    )
    healthy = sum(1 for v in live["services"].values() if v["healthy"])
    print(f"الخدمات الصحية: {healthy}/{len(live['services'])}")
    print(
        f"الترحيلات: {s['local_migrations']} محلية · "
        f"{s['live_migration_rows']} صفًّا حيًّا · "
        f"محليٌّ فقط: {', '.join(report['diff']['migration_match']['local_only_files']) or 'لا شيء'}"
    )
    print(
        f"الجداول: {s['tables']} مُنشأة وRLS عليها كلها · "
        f"الدوال المحلية: {s['functions_local']}"
    )
    print(
        f"الدوال: محليٌّ فقط {report['diff']['functions_local_only']} · "
        f"حيٌّ فقط {report['diff']['functions_live_only']}"
    )
    print(f"الدروس (الأسرار الموثقة): {s['lessons_applied']}/{s['lessons_total']} بعلاماتها")
    print(f"الثوابت: {s['invariants_passed']}/{s['invariants_total']} · البوابة: {s['gate']}")
    for lesson in report["lessons"]:
        print(f"  {lesson['n']:>2}. [{lesson['state']}] {lesson['title_ar']}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="سحر بايثون × Supabase: بوابة مقارنة حتمية")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--json", action="store_true", help="يطبع التقرير JSON كاملًا")
    group.add_argument("--check", action="store_true", help="يفشل (1) عند كسر أي ثابت أو انحراف الأدلة")
    group.add_argument("--write-evidence", action="store_true", help="يكتب docs/evidence/supabase-magic-report.json")
    args = parser.parse_args(argv)

    report = evaluate()

    if args.json:
        sys.stdout.write(render_evidence(report))
        return 0

    if args.write_evidence:
        path = ROOT / EVIDENCE_PATH
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(render_evidence(report), encoding="utf-8")
        print(f"كُتب {EVIDENCE_PATH} — بوابة: {report['summary']['gate']}")
        return 0 if report["summary"]["gate"] == "pass" else 1

    if args.check:
        errors = check_evidence(ROOT, report)
        for inv in report["invariants"]:
            if not inv["ok"]:
                errors.append(f"ثابت مكسور [{inv['id']}]: {inv['detail_ar']}")
        if errors:
            for err in errors:
                print(f"✗ {err}", file=sys.stderr)
            return 1
        s = report["summary"]
        print(
            f"مطابق — {s['invariants_passed']}/{s['invariants_total']} ثابتًا · "
            f"{s['lessons_applied']}/{s['lessons_total']} درسًا بعلامته · الأدلة مطابقة لإعادة الحساب"
        )
        return 0

    print_summary(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
