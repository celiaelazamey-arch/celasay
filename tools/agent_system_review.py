#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
agent_system_review.py — «سحر بايثون»: فاحص مكوّنات نظام الوكلاء (2027).

يقرأ قائمة المراجعة (58 مكوّناً في 9 أقسام) ويتحقق **آلياً** من أدلة كل بند
داخل شجرة المستودع (وجود ملفات + أنماط regex)، ثم يولّد النسخة المعبّأة من
القائمة في docs/AGENT-SYSTEM-REVIEW-2027.md.

قاعدة عدم النجاح الصامت (موروثة من tools/verify_real.py):
  - الحالة ✅/🟡 تتطلب أن تنجح كل مجسّات الدليل المصرّح بها؛ فشل أي مجسّ
    يُخفض البند فوراً إلى ❌ ويُطبع تحذير صريح.
  - الحالة ❌ لا تتطلب دليلاً (ادعاء الغياب)، لكن إن وُجد دليل مفاجئ يُطبع
    تنبيه «ربما صار موجوداً» بدل تمريره بصمت.

الاستخدام:
  python3 tools/agent_system_review.py            # يكتب التقرير ويطبع الخلاصة
  python3 tools/agent_system_review.py --no-write # طباعة فقط
"""

from __future__ import annotations

import argparse
import os
import re
import subprocess
import sys
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

OK, PARTIAL, MISSING = "✅", "🟡", "❌"
# ➖: غير مطلوب في هذه البيئة بقرار معماري موثَّق (لا فجوة قابلة للتنفيذ).
NOT_REQUIRED = "➖"


@dataclass
class Probe:
    """دليل آلة: ملف يجب أن يوجد + نمط regex اختياري يجب أن يطابق داخله."""
    path: str
    pattern: str | None = None


@dataclass
class Item:
    name: str
    priority: str
    status: str
    note: str
    probes: list[Probe] = field(default_factory=list)


@dataclass
class Section:
    title: str
    items: list[Item]


def P(path: str, pattern: str | None = None) -> Probe:
    return Probe(path, pattern)


# ---------------------------------------------------------------------------
# قائمة المراجعة: 58 مكوّناً — الحالة مُقيَّمة يدوياً من قراءة الكود،
# والمجسّات تثبت آلياً أن الدليل المذكور حقيقي في الشجرة.
# ---------------------------------------------------------------------------
SECTIONS: list[Section] = [
    Section("1. النواة", [
        Item("موجّه نماذج (رخيص/قوي)", "P1", PARTIAL,
             "توجيه حتمي بين OpenAI/Gemini/OpenRouter مع وضع auto وترتيب مزودين وخريطة نماذج متقاعدة؛ لكن الاختيار بتوفر المفتاح لا بمعادلة رخيص/قوي حسب المهمة، ولا قياس تكلفة فعلي يُغذّي القرار.",
             [P("src/lib/models.ts", r"resolveModelForRequest"),
              P("src/lib/models.ts", r"RETIRED_MODEL_MAP"),
              P("src/lib/models.ts", r"PROVIDER_ENDPOINTS")]),
        Item("حلقة وكيل: تخطيط ← تنفيذ ← تحقق ← تصحيح", "P1", OK,
             "الدورة الرباعية كاملة (Plan ← Execute ← Verify ← Fix) في runAgentLoop: تخطيط tool_call ← تحقق حتمي من المعاملات قبل التنفيذ ← تنفيذ أدوات قراءة محلياً ← تحقق من النتيجة (خطأ/فراغ) ← تغذية راجعة منظمة بالمخطط الصحيح ومحاولة تصحيح واحدة (MAX_RETRIES_PER_STEP=1) ← مغلّف final عبر التحقق الحتمي. سقف 5 خطوات، ميزانية 45s، كاشف حلقات، وtraceId موحد مع حالة كل محاولة (ok/repaired/failed).",
             [P("src/lib/agentEngine.ts", r"runAgentLoop"),
              P("src/lib/agentEngine.ts", r"MAX_RETRIES_PER_STEP"),
              P("src/lib/agentEngine.ts", r"validateToolArgs"),
              P("src/app/api/agent/route.ts", r"runAgentLoop"),
              P("tests/agentLoop.test.ts", r"Verify ← Fix")]),
        Item("مخطط بنفس النموذج مع تقدير تكلفة", "P2", MISSING,
             "لا يوجد مخطط (planner) ولا تقدير تكلفة قبل التنفيذ.", []),
        Item("تنفيذ دائم: نقاط حفظ واستئناف", "P1", PARTIAL,
             "استئناف جلسة كامل عبر الأجهزة (sync_owned_session الذرّي) + مفاتيح idempotency لعملية claim تعيد النتيجة المسجلة عند إعادة المحاولة؛ لكن لا نقاط حفظ داخل تنفيذ دورة الوكيل نفسها.",
             [P("supabase/migrations/20261207000000_claim_idempotency.sql", r"session_op_idempotency"),
              P("supabase/migrations/20261204000000_atomic_session_sync.sql"),
              P("src/lib/cloudSync.ts", r"claimKey")]),
        Item("مخرجات مقيّدة بمخطط JSON مع تحقق", "P1", OK,
             "response_format: json_object (في وحدة النقل llmTransport) + مُنقّح حتمي (parseModelOutputWithReport) مع تحقق: مسارات، حدود حجم، JSON داخلي، أصول خارجية — وعلم verification.passed.",
             [P("src/lib/agentEngine.ts", r"parseModelOutputWithReport"),
              P("src/lib/llmTransport.ts", r"response_format"),
              P("src/lib/agentEngine.ts", r"verification")]),
        Item("مترجم نية: طلب طبيعي ← سير عمل منظم", "P2", OK,
             "مترجم نية قاعدي حتمي بلا LLM: detectIntent في المحرك (7 نوايا عربي/إنجليزي) + خلايا cells/intent بمعجم لهجات (MSA/مصري/خليجي/شامي) — النية تسوق سير عمل قوالب منظم.",
             [P("src/lib/agentEngine.ts", r"function detectIntent"),
              P("src/lib/cells/intent.ts", r"createIntentDetector"),
              P("src/lib/cells/lexicon.ts")]),
        Item("محرك سياسات يفصل القرار عن النموذج", "P2", PARTIAL,
             "القرارات الحساسة مفروضة في الكود خارج النموذج (requireUser، حدود معدل، حارس SSRF، تنقية مسارات، رفض أصول خارجية) — لكنها موزعة وليست محرك سياسات مستقلاً بقواعد معلنة.",
             [P("src/lib/requireAuth.ts"),
              P("src/lib/rateLimit.ts", r"enforceRateLimit"),
              P("src/lib/ssrfGuard.ts", r"assertPublicHttpsBaseUrl")]),
    ]),
    Section("2. التنفيذ والأدوات", [
        Item("بيئة تنفيذ معزولة (shell، ملفات، متصفح)", "P1", PARTIAL,
             "معاينة معزولة فقط: iframe بأصل معتم (بلا allow-same-origin) + CSP تمنع كل الشبكات (connect-src 'none') + مسار /preview-tab لمرة واحدة. لا shell ولا متصفح وكيل ولا تنفيذ كود مولّد.",
             [P("src/lib/previewBundle.ts", r"sandbox"),
              P("src/app/preview-tab/page.tsx")]),
        Item("أدوات عبر MCP", "P1", PARTIAL,
             "سطح أدوات بهيئة MCP (5 أدوات: normalize/intent/number/amount/rank) مع inputSchema وannotations ودليل أمان MCP — بلا خادم MCP فعلي أو SDK.",
             [P("src/lib/cells/mcp.ts", r"callTool"),
              P("docs/mcp-security-guidelines.md", r"MCP")]),
        Item("تحكم بالشاشة (رؤية، نقر، كتابة)", "P3", MISSING,
             "غير موجود (مؤجَّل P3 بوعي).", []),
        # قرار معماري موثَّق (2026-12-07): البند ➖ لا ❌ — ليس نقصاً قابلاً للتنفيذ.
        # 1) بيئة الخادم: Vercel Serverless (مهلة 60s وسقف حجم حزمة) لا تشغّل
        #    Chromium/Playwright بلا خدمة متصفح خارجية مدفوعة (Browserless وأمثالها)
        #    ⟵ يكسر قيد $0 الذي يحكم المستودع كله.
        # 2) جسر المتصفح (Client-Side Bridge): تشغيل التحكم في متصفح المستخدم نفسه
        #    يصطدم بـ Same-Origin Policy/CORS — لا يمكن قراءة DOM موقع خارجي أو
        #    التحكم به إلا بإضافة متصفح (Chrome Extension) ذات صلاحيات واسعة،
        #    وهي مشروع منفصل عن التطبيق لا بند داخله.
        # 3) لا بديل مجاني صادق: Playwright الموجود في المستودع يخدم e2e للتطبيق
        #    نفسه فقط، واستخدامه كوكيل مكاناً تسويقاً بلا تنفيذ.
        # إعادة التقييم: تصبح قابلة للتنفيذ عند تغيّر أحد شرطين — مزوّد متصفح
        # مجاني/مفتوح يخدم Serverless، أو تحوّل المنتج إلى إضافة متصفح.
        Item("تحكم بالمتصفح عبر DOM / accessibility tree", "P1", NOT_REQUIRED,
             "غير مطلوب معمارياً تحت قيد $0 + Serverless: تشغيل Chromium في Vercel يتطلب خدمة متصفح مدفوعة، وجسر المتصفح يصطدم بـ Same-Origin Policy/CORS ويستلزم إضافة متصفح كاملة كمنتج منفصل. Playwright في المستودع مخصص لاختبارات e2e للتطبيق نفسه فقط. يُعاد التقييم إذا توفّر مزوّد متصفح مجاني متوافق مع Serverless أو تحوّل المنتج إلى إضافة متصفح.",
             []),
        Item("تحميل الأدوات عند الحاجة (lazy)", "P1", OK,
             "فهرس أدوات خفيف (اسم + وصف سطر واحد) في System Prompt، وأداة inspect_tool تجلب JSON Schema الكاملة للمعاملات عند الطلب وتُحقن في سياق الخطوات التالية، مع كاش داخل الدورة يمنع إعادة الجلب ولا يتسرّب بين الطلبات — توفير ~43% من حجم الـ Prompt الأولي (2042 مقابل 3589 حرفاً).",
             [P("src/lib/agentEngine.ts", r"inspect_tool"),
              P("src/lib/agentEngine.ts", r"loopPromptBudget"),
              P("tests/agentLoop.test.ts", r"التحميل الكسول")]),
        Item("أدوات تُولَّد عند الطلب وتُختبر وتُسجَّل", "P3", MISSING,
             "غير موجود (مؤجَّل P3).", []),
        Item("مكتبة playbooks من تنفيذ بشري", "P2", PARTIAL,
             "5 قوالب playbook مصنوعة بشرياً (repo health، cloud organizer، kanban، landing، analytics) تُنتقى بالنية؛ ليست مستخرجة آلياً من تنفيذات بشرية مسجلة.",
             [P("src/lib/templates/repoHealth.ts"),
              P("src/lib/templates/cloudOrganizer.ts"),
              P("src/lib/templates/kanbanBoard.ts"),
              P("src/lib/templates/landingPage.ts"),
              P("src/lib/templates/analyticsDashboard.ts")]),
        Item("مهارات قابلة للتركيب والإصدار", "P2", OK,
             "عقد Cell موحد (id + version + costCap + timeoutMs + health) مع VERSION وCHANGELOG وحدود موثقة — خلايا عربية قابلة للتركيب (v0.2.0).",
             [P("src/lib/cells/contract.ts", r"interface Cell"),
              P("src/lib/cells/cell.ts", r"VERSION"),
              P("src/lib/cells/CHANGELOG.md")]),
        Item("سوق مهارات داخلي بتقييمات", "P3", MISSING,
             "غير موجود (مؤجَّل P3).", []),
    ]),
    Section("3. الذاكرة والسياق", [
        Item("ذاكرة قصيرة + طويلة + ملفات", "P1", OK,
             "قصيرة: سجل محادثة (16 دورة × 4k) — طويلة: جلسات/رسائل Supabase بترتيب position — ملفات: workspace_files مع استرجاع بالصلة.",
             [P("src/lib/agentEngine.ts", r"MAX_HISTORY_TURNS"),
              P("supabase/migrations/20261205000000_message_ordering.sql", r"position"),
              P("supabase/migrations/20261203000000_init_schema.sql", r"workspace_files")]),
        Item("هندسة السياق: ضغط، تلخيص، تخزين مؤقت", "P1", PARTIAL,
             "ميزانيات صريحة + قصّ + ترتيب بالصلة المعجمية (repoRetrieval: تطبيع وجذور عربية)؛ لا تلخيص للمحادثات الطويلة ولا تخزين مؤقت دلالي للأوامر.",
             [P("src/lib/repoRetrieval.ts", r"selectRelevantFiles"),
              P("src/lib/agentEngine.ts", r"MAX_TOTAL_FILE_CONTEXT_CHARS")]),
        Item("ذاكرة رسومية: كيانات وعلاقات", "P3", MISSING,
             "غير موجودة (مؤجَّلة P3).", []),
        Item("ذاكرة تخزين دلالية للاستجابات", "P1", OK,
             "ذاكرة دلالية على Supabase/pgvector: جدول response_cache بمتجه 128 بُعداً وفهرس HNSW ودالة match_response_cache بعتبة 0.92، وتضمين محلي حتمي (Feature Hashing ثنائي اللغة + تجذيع عربي خفيف، 0ms و$0 بلا API). تُفحص قبل النموذج في direct/agent وتُحفظ بعدها، مع استبعاد كامل لأي طلب فيه PII محجوب أو سياق معقّد (history/files/connectors) أو بثّ. صلاحية EXECUTE: كانت match_response_cache تحملها لـ anon/authenticated بمنح PUBLIC الافتراضي، فسُحبت بالترحيل 20261213000000_function_public_execute.sql (سحب من public/anon/authenticated عنها وعن الدالتين الشقيقتين + تحقق داخل الترحيل نفسه يفشل بصوت عالٍ إن بقي أي منفذ) ثم بالترحيل 20261213000001_fix_rows_today_revoke.sql (السحب آخرًا بلا منح بعده)؛ الحالة الحية المقيسة 2026-12-19: anon=false وauthenticated=false وservice_role=true على الدوال الثلاث (proacl بلا PUBLIC). الحد المعلن: PGlite لا يحمل pgvector فتُثبَّت بنية SQL نصياً في اختبارات القاعدة بدل تشغيلها؛ وسلوك المطابقة الدلالية يُقاس على الطبقة الشبكية في vitest. الحالة الحية تُقرأ من كتالوج قاعدة الإنتاج (pg_proc) وقت القراءة، لا من هذه القائمة.",
             [P("supabase/migrations/20261210000000_response_cache.sql", r"vector\(128\)"),
              P("supabase/migrations/20261210000000_response_cache.sql", r"hnsw"),
              P("supabase/migrations/20261213000000_function_public_execute.sql", r"match_response_cache\(uuid, vector, float8, int\) from public, anon, authenticated"),
              P("supabase/migrations/20261213000001_fix_rows_today_revoke.sql", r"semantic_probe_rows_today"),
              P("src/lib/semanticMemory.ts", r"computeLocalEmbedding"),
              P("src/lib/responseCache.ts", r"isCacheEligible"),
              P("src/app/api/agent/route.ts", r"lookupCachedResponse"),
              P("tests/semanticCacheRoute.test.ts", r"semantic-memory hit")]),
        Item("ملف تفضيلات قابل للعرض والتعديل والحذف", "P2", OK,
             "إعدادات قابلة للعرض/التعديل (مزود، مفتاح BYOK، temperature، topP، seed) + حذف فعلي عبر purge_user_data وسياسة احتفاظ موثقة.",
             [P("src/components/SettingsModal.tsx", r"temperature"),
              P("supabase/migrations/20261209000000_purge_user_data.sql", r"purge_user_data"),
              P("docs/DATA-RETENTION.md")]),
        Item("بريد وتقويم ومستندات كسياق دائم", "P3", PARTIAL,
             "موصلات OAuth حقيقية مشفرة لـGoogle Drive وDropbox وNotion وLinear وGitHub. ترقية Google Workspace تقرأ Gmail/Calendar/Docs/Sheets/Slides وتُنشئ مسودات Gmail بلا إرسال؛ ما زال الناقص إدخال هذه المصادر تلقائيًا في سياق الوكيل بدل طلبها من بطاقة الربط. فهرس Drive الدلالي (جلسة 2026-12-19): المزامنة الناجحة وفعل index-drive الصريح يفهرسان ملفات مجلد عمل التطبيق في Supabase/pgvector (مقتطف مموّه بـ piiGuard عند معرفة المحتوى، وبيانات وصفية في مسح المجلد)، والبحث ?indexSearch= بمعرّف المستخدم الموثّق وحده؛ الحدّان المعلنان: النطاقان drive.file وdrive.metadata.readonly (الثاني لوصفية مجلد العمل المثبّت فقط، بلا محتوى؛ درايف كله ما زال خارج النطاق وتوسيعه إلى drive.readonly قرار OAuth منفصل) بقرار مالك 2026-12-20، والترحيل 20261217000000 طُبّق على مشروع التطوير yqzhgogmtscoqejuxplv (2026-12-19) وما زال بانتظار لصق المالك على مشروع الإنتاج fjvwinhmqrgpegcpkwwb (الموصل مرفوض 403 منه) — حتى ذلك الحين يعلن مسار الإنتاج indexAvailable:false بصدق.",
             [P("src/app/api/connectors/google-workspace/route.ts", r"create-gmail-draft"),
              P("src/lib/googleWorkspaceConnector.ts", r"GOOGLE_WORKSPACE_SERVICE_SCOPES"),
              P("src/app/api/connectors/dropbox/connect/route.ts"),
              P("src/app/api/connectors/linear/connect/route.ts"),
              P("src/lib/driveIndex.ts", r"match_drive_files"),
              P("supabase/migrations/20261217000000_drive_file_index.sql", r"drive_file_index"),
              P("tests/driveIndexRoute.test.ts", r"index-drive")]),
        Item("مزامنة حالة عبر الأجهزة", "P3", OK,
             "مزامنة سحابية ثنائية: رفع بمعاملة ذرّية + استعادة تلقائية للجلسات والرسائل والملفات عند الدخول من جهاز جديد + claim للجلسات المجهولة مع idempotency.",
             [P("src/lib/cloudSync.ts", r"syncSessionToCloud"),
              P("src/app/api/supabase/route.ts")]),
        Item("مخزن artifacts بإصدارات وروابط مشاركة", "P3", PARTIAL,
             "تخزين ملفات لكل جلسة مع updated_at + تصدير ZIP آمن المسارات؛ بلا إصدارات ولا روابط مشاركة.",
             [P("src/lib/zipExport.ts"),
              P("src/lib/workspace.ts", r"sanitizeWorkspacePath")]),
    ]),
    Section("4. الوكلاء والتنسيق", [
        Item("وكلاء فرعيون بالتوازي", "P2", PARTIAL,
             "توازٍ حقيقي لاستدعاءين بنموذجين مختلفين في وضع Battle (Promise.allSettled مع إجهاض مترابط)؛ ليسا وكيلين فرعيين مفوَّضين بمهام.",
             [P("src/app/api/agent/route.ts", r"Promise\.allSettled"),
              P("src/app/api/agent/route.ts", r"runRealBattle")]),
        Item("بروتوكول وكيل↔وكيل (A2A)", "P2", MISSING,
             "غير موجود.", []),
        Item("نموذج مُقيِّم مستقل", "P2", PARTIAL,
             "التقييم بشري عبر تصويت Battle الأعمى + تقييمات حتمية بلا شبكة؛ لا يوجد نموذج مُقيِّم مستقل للمخرجات.",
             [P("src/components/LeaderboardView.tsx"),
              P("evals/agentTasks.json", r"\"tasks\"")]),
        Item("وكيل مراقبة استباقي (webhooks)", "P2", OK,
             "Sentinel: فحص /api/health كل 6 ساعات عبر GitHub Actions + قراءة /api/health/subsystems برمز الخدمة لرصد تراكم المهام الفاشلة (>=5) أو العالقة (>=5 أقدم من 10 دقائق) وتصنيف أسبابها، مع إشعار webhook بلا أسرار وحارس «خالٍ من الأسرار» وفتح/تحديث Issue عند الفشل وتحقق بعد كل نشر.",
             [P(".github/workflows/sentinel.yml", r"health/subsystems"),
              P("tools/sentinelSubsystems.mjs", r"evaluateSubsystems"),
              P("tools/sentinelNotify.mjs", r"payloadLooksSecretFree"),
              P("tools/postDeployVerify.mjs")]),
        Item("وضع غير متصل: طابور مهام", "P1", OK,
             "طابور مهام مؤجلة على Supabase: جدول offline_agent_queue بحالات queued/processing/completed/failed، وسحب ذرّي claim_offline_jobs (for update skip locked، مهام مستنفدة تُوسم failed) وإعادة المهام المعلّقة. عند نفاد الحصة (429) أو انقطاع الشبكة يحفظ /api/agent الطلب ويرد 202 مع jobId ومعرف تكرار مشتقّ من المحتوى يمنع التكرار، ويُصرَّف عبر /api/agent/queue/drain المحمي بمفتاح Cron أو بهوية المستخدم (مهامه فقط). لا تُخزَّن مفاتيح API ولا أي طلب فيه PII؛ سقف 3 محاولات ودفعة ≤5 احتراماً لمهلة Vercel.",
             [P("supabase/migrations/20261211000000_offline_queue.sql", r"claim_offline_jobs"),
              P("supabase/migrations/20261211000000_offline_queue.sql", r"for update skip locked"),
              P("src/lib/offlineQueue.ts", r"enqueueOfflineJob"),
              P("src/app/api/agent/queue/drain/route.ts", r"drainOfflineQueue"),
              P("src/app/api/agent/route.ts", r"queueOnQuotaExhausted"),
              P("tests/offlineQueueRoute.test.ts", r"202")]),
        Item("تعدد المستأجرين وعزل البيانات", "P3", OK,
             "عزل لكل user_id: RLS مرفوض افتراضياً (صفر سياسات عامة)، كتابات عبر service_role بمعاملة تفحص الملكية، حدود معدل لكل مستخدم، وحذف كامل بـ purge_user_data.",
             [P("supabase/migrations/20261203000001_add_user_id_auth.sql"),
              P("src/lib/requireAuth.ts", r"requireUser"),
              P("tests/postgres-isolation.mjs")]),
    ]),
    Section("5. الأمان والحوكمة", [
        Item("صلاحيات + موافقات بشرية + سجل تدقيق", "P1", PARTIAL,
             "مصادقة إلزامية fail-closed على كل المسارات (__PROTECTED_ROUTES__/__GATED_ROUTES__ محمي بـ requireUser عدا مدخل وكيل PCP الواحد بفحص بصمة verifyPcpGrant المعلن بنوع وصول capability-link في مصفوفة الوصول، عدا __AUTH_SURFACES__ من أسطح المصادقة المستثناة صراحةً تحت src/app/api/auth/ — عدّ حيّ من الشجرة بمنهجية readinessScore نفسها) + موافقات OAuth بشرية — لكن سجل التدقيق مخطط مرجعي لخلية D1 فقط (events.sql) وغير مفعّل في قاعدة الإنتاج.",
             [P("src/lib/requireAuth.ts"),
              P("src/lib/cells/events.sql", r"events"),
              P("tools/readinessScore.mjs")]),
        Item("خزنة اعتماد + OAuth بصلاحيات ضيقة", "P1", OK,
             "AES-256-GCM لرموز الموصلات في user_connectors (RLS)، PKCE S256، وإبطال فعلي عند الفصل. النطاقات ضيقة بحسب الميزة: Drive drive.file + drive.metadata.readonly، Calendar/Docs/Sheets/Slides للقراءة فقط، Gmail قراءة + gmail.compose لإنشاء المسودات (بلا مسار إرسال داخل التطبيق)، GitHub read:user، Linear read، Dropbox account_info.read.",
             [P("src/lib/tokenEncryption.ts", r"AES-256-GCM|aes-256-gcm|createCipheriv"),
              P("supabase/migrations/20261206000000_user_connectors.sql"),
              P("src/lib/googleDriveConnector.ts", r"GOOGLE_WORKSPACE_SCOPES"),
              P("src/lib/connectorAuth.ts")]),
        Item("دفاع من حقن التعليمات", "P1", OK,
             "حدود ثقة صريحة: وسم untrusted_workspace_files مع هروب المحددات، تعليمة عزل في system prompt، حارس SSRF واعي بـ DNS مع redirect:'error'، تنقية مسارات، واختبارات أمنية مخصصة + CodeQL أسبوعي.",
             [P("src/lib/agentEngine.ts", r"untrusted_workspace_files"),
              P("src/lib/agentEngine.ts", r"escapeWorkspaceDelimiter"),
              P("src/lib/ssrfGuard.ts"),
              P("tests/security2027.test.ts"),
              P(".github/workflows/codeql.yml")]),
        Item("إخفاء PII قبل إرسالها للنماذج", "P1", OK,
             "piiGuard يخفي (بريد/هواتف مصرية ودولية/رقم قومي بتاريخ صالح/بطاقات Luhn/أسرار معروفة البادئات) برموز [KIND_n] قبل أي استدعاء خارجي في /api/agent — بما فيه history والملفات — ويستعيدها محلياً في الرد (بثٌّ آمن عبر حدود المقاطع) مع سطر إفصاح بلا قيم؛ الـ vault لا يغادر الطلب.",
             [P("src/lib/piiGuard.ts", r"redactPii"),
              P("src/lib/piiGuard.ts", r"rehydratePii"),
              P("src/lib/piiGuard.ts", r"createStreamRehydrator"),
              P("src/app/api/agent/route.ts", r"piiVault"),
              P("tests/piiGuard.test.ts")]),
        Item("محاكاة تنفيذ (dry-run) قبل الإجراء المدمّر", "P2", MISSING,
             "غير موجود؛ الإجراءات المدمرة الوحيدة (فصل موصل، حذف جلسة) بقرار المستخدم المباشر بلا محاكاة مسبقة.", []),
        Item("تراجع (rollback) للإجراءات الخارجية", "P2", PARTIAL,
             "تراجع ذرّي داخل قاعدة البيانات (معاملة واحدة، rollback كامل عند التعارض) + originalContent لكل ملف يسمح بالاسترجاع في الواجهة؛ لا تراجع لإجراءات خارجية (الموصلات قراءة فقط أصلاً).",
             [P("supabase/migrations/20261204000000_atomic_session_sync.sql"),
              P("src/app/api/agent/route.ts", r"originalContent")]),
        Item("تحويل ذكي للبشر عند عدم اليقين", "P2", PARTIAL,
             "عدم اليقين يُكشف بصدق للإنسان: علم simulated + fallbackReason مصنف يظهر أعلى الرد + شارات Demo؛ لا يوجد مسار تصعيد منظم لمراجعة بشرية.",
             [P("src/lib/agentEngine.ts", r"sanitizeFallbackReason"),
              P("src/lib/agentEngine.ts", r"simulated")]),
        Item("حدود موارد لكل وكيل (وقت، خطوات، استدعاءات)", "P1", OK,
             "مهلة 60s + maxDuration، سقوف أحرف/ملفات/بايتات بث صريحة، حد معدل 15/دقيقة لكل مستخدم موزع عبر Upstash، وعقد Cell بـ costCap/timeoutMs.",
             [P("src/app/api/agent/route.ts", r"AGENT_RATE_LIMIT"),
              P("src/lib/agentEngine.ts", r"LLM_TIMEOUT_MS"),
              P("src/lib/agentEngine.ts", r"MAX_OUTPUT_FILES"),
              P("src/lib/cells/contract.ts", r"costCap")]),
        Item("مراقب انحراف الهدف", "P2", MISSING,
             "غير موجود.", []),
        Item("كاشف حلقات وتكرار", "P1", OK,
             "كاشف حلقات ببصمة canonical JSON (ترتيب مفاتيح ثابت متكرر) يكسر الاستدعاء المتكرر المتتالي قبل تنفيذه + سقف 5 خطوات + ميزانية 45s + كشف duplicatePaths في المخرجات — كل حد يُعلن برمز صادق (loop-detected/loop-step-cap/loop-budget-exceeded).",
             [P("src/lib/agentEngine.ts", r"canonicalJson"),
              P("src/lib/agentEngine.ts", r"loop-detected"),
              P("tests/agentLoop.test.ts", r"كاشف الحلقات")]),
    ]),
    Section("6. التقييم والمراقبة", [
        # المراقبة (اتجاه أ، 2026-12-07): صار قياس التشغيل حقيقياً — نسبة إصابة
        # الكاش، نسبة استئناف الطابور، وتوزيع أسباب الفشل — لكن يبقى البند جزئياً
        # بصدق: لا عداد توكنات/تكلفة محسوب من usage الفعلي لكل مهمة.
        Item("تقييم مستمر: اختبارات + مقاييس تكلفة وجودة", "P1", PARTIAL,
             "__DECLARED_TESTS__ حالة اختبار معلنة في __TEST_FILES__ ملف Vitest داخل CI (عدّ حيّ من الشجرة بمنهجية readinessScore؛ العدد المنفَّذ يطبعه Vitest عند التشغيل ولا يُثبَّت هنا) (lint/typecheck/vitest/build/audit + node:test) + بوابة تقييم وكيل حتمية + مقاييس تشغيل فعلية: نسبة إصابة/تفويت الكاش (getCacheStats، عدّاد ذاكرة + نافذة Redis 7 أيام)، نسبة استئناف الطابور وتوزيع حالاته، وكلها في /api/health؛ يبقى الناقص عدّاد تكلفة/جودة محسوب من usage الفعلي لكل مهمة.",
             [P(".github/workflows/ci.yml", r"matrix"),
              P("tests/agentEval.test.ts"),
              P("package.json", r"eval:agent"),
              P("src/lib/agentMetrics.ts", r"getCacheStats"),
              P("src/lib/queueStats.ts", r"getQueueStats"),
              P("src/app/api/health/subsystems/route.ts", r"getSubsystemReport")]),
        Item("تتبع كامل (tracing) وإعادة تشغيل", "P1", PARTIAL,
             "traceId لكل دورة حلقة يربط خطوات الأدوات في خط زمني (toolCalls بمدد وحالات) + traceId في عقد الخلايا + إثبات إعادة تشغيل حتمي (proof:retry بمطابقة SHA-256)؛ لا تتبع موزع كامل لكل طلب.",
             [P("src/lib/agentEngine.ts", r"traceId"),
              P("src/lib/cells/contract.ts", r"traceId"),
              P("tools/proofRetry.mjs"),
              P("docs/evidence/retry-proof.json")]),
        Item("مجموعة اختبارات ذهبية", "P1", OK,
             "مجموعة ذهبية صريحة للخلايا العربية (نوايا/أرقام/تطبيع) + 24 مهمة تقييم وكيل حتمية + baseline للمقارنة، تعمل في CI.",
             [P("src/lib/cells/evals/golden.ts", r"intentCases"),
              P("src/lib/cells/evals/baseline.ts"),
              P("evals/agentTasks.json")]),
        Item("بيئة محاكاة لاختبار الوكلاء", "P3", PARTIAL,
             "المحرك التجريبي المدمج محاكاة حتمية قابلة للاختبار (يميّز نفسه بصدق simulated:true) + بيئات jsdom/pgLite؛ ليست بيئة محاكاة عامة لتجارب وكلاء.",
             [P("src/lib/agentEngine.ts", r"runBuiltinAgent"),
              P("tests/postgres-isolation.mjs")]),
        Item("تفسير القرار: سجل مقروء", "P2", OK,
             "كل دورة تعرض: ملخص تفكير، خط زمني لاستدعاءات الأدوات بحالاتها، مخرجات طرفية، وسبب الرجوع المصنف عند الفشل — سجل مقروء في الواجهة.",
             [P("src/lib/agentEngine.ts", r"terminalOutput"),
              P("src/components/AgentChatPanel.tsx")]),
        Item("تحقق من المصادر: ادعاء ← دليل", "P2", PARTIAL,
             "للادعاءات عن المستودع نفسه: سجل compliance (ادعاء ← ملف ← أمر إعادة إنتاج) وreadinessScore يستخرج الأرقام من الشجرة؛ لا تحقق مصادر لإجابات LLM الواقعية.",
             [P("docs/compliance/README.md"),
              P("tools/readinessScore.mjs", r"readiness")]),
        Item("تحليل أسباب الفشل وتصنيفها", "P2", OK,
             "ثلاث طبقات: تصنيف حتمي للرموز الآمنة (sanitizeFallbackReason) يُعرض للمستخدم؛ تصنيف مهام الطابور الفاشلة إلى سبع فئات مغلقة (quota/timeout/no-server-provider/empty-result/auth/network/other) بلا كشف نصوص الأخطاء؛ وتصنيف فشل الإنتاج في Sentinel (probe + subsystems) مع تحليل موثق للأنماط.",
             [P("src/lib/agentEngine.ts", r"sanitizeFallbackReason"),
              P("src/lib/queueStats.ts", r"classifyQueueFailure"),
              P("src/lib/subsystemAlerts.ts", r"queue-quota-pressure"),
              P("tools/sentinelSubsystems.mjs", r"evaluateSubsystems"),
              P("tests/agentStreamPayload.test.ts")]),
        Item("تصحيح ذاتي من فشل الاختبارات", "P2", OK,
             "التصحيح الذاتي مغلق على مستوى فشل الأدوات والتحقق الدلالي: أي فشل (معامل خاطئ، معامل ناقص، نوع غير مطابق، مسار غير موجود، نتيجة فارغة) يعيد للنموذج تغذية راجعة منظمة تحمل سبب الفشل + المخطط الصحيح، مع محاولة تصحيح واحدة لكل خطوة تُسجَّل بحالة repaired. حدّ صريح: تشغيل حزمة الاختبارات (npm test) داخل الحلقة ليس ضمن النطاق — الإصلاح يقوم على فشل الأداة/التحقق لا على تشغيل اختبارات المشروع.",
             [P("src/lib/agentEngine.ts", r"MAX_RETRIES_PER_STEP"),
              P("src/lib/agentEngine.ts", r"pushToolFeedback"),
              P("tests/agentLoop.test.ts", r"سقف المحاولة الواحدة")]),
        Item("قياس العائد: وقت موفَّر مقابل تكلفة", "P3", MISSING,
             "غير موجود (مؤجَّل P3).", []),
    ]),
    Section("7. التكلفة والنماذج", [
        Item("عدّاد تكلفة لكل مهمة بسقف صارم", "P1", PARTIAL,
             "سقوف صارمة ثابتة (max_tokens 8192، مهلة 60s، حد معدل) وcostCap في عقد الخلية؛ لا عدّاد تكلفة محسوب لكل مهمة من usage الفعلي.",
             [P("src/lib/llmTransport.ts", r"MAX_OUTPUT_TOKENS"),
              P("src/lib/cells/arabicCell.ts", r"costCap"),
              P("src/lib/cells/contract.ts", r"costCap")]),
        Item("جدولة واعية بالحصص بين المزودين المجانيين", "P1", PARTIAL,
             "الموجّه يجرب المزودين بترتيب (مفتاح المستخدم ثم OpenAI ← Gemini ← OpenRouter) ويرتدع عند 429 بحدود المعدل؛ لا جدولة واعية بحصص مجانية متبقية.",
             [P("src/lib/models.ts", r"serverKeyForProvider"),
              P("src/lib/rateLimit.ts", r"retryAfterSec")]),
        Item("نموذج محلي صغير للمهام الخاصة", "P2", PARTIAL,
             "خلايا عربية محلية 100% (تطبيع/جذور/نية/أرقام/ترتيب) بتكلفة صفر وبلا شبكة — «نموذج قاعدي» صغير للمهام الخاصة؛ لا نموذج لغوي محلي، وbaseUrl المخصص يمنع العناوين الخاصة عمداً (SSRF).",
             [P("src/lib/cells/cell.ts", r"costCap: 0"),
              P("tools/arabic_cell.py")]),
        Item("نماذج صغيرة مخصصة (LoRA) للمهام المتكررة", "P3", MISSING,
             "غير موجود (مؤجَّل P3).", []),
    ]),
    Section("8. التحسين الذاتي", [
        Item("استخراج مهارات من سجلات النجاح", "P3", MISSING,
             "خطة موثقة فقط (capability-extraction-plan) لاستخراج قدرات من مستودعات شقيقة؛ لا استخراج آلياً من سجلات النجاح.", []),
        Item("حلقة تغذية راجعة: تقييم المستخدم ← تحسين", "P3", PARTIAL,
             "تصويت Battle الحي يُخزَّن وتجمعه لوحة صدارة Elo بعد التحقق من إيصال HMAC للزوج واستبعاد القوالب وإعادة التشغيل؛ التقييم لا يُغذّى راجعةً إلى أي تحسين آلي.",
             [P("src/components/AgentChatPanel.tsx", r"vote|battle"),
              P("src/app/api/leaderboard/route.ts", r"live-battle-votes"),
              P("src/lib/liveLeaderboard.ts", r"countedReceipts")]),
        Item("وكيل تحسين كود عبر PR بموافقة بشرية", "P3", MISSING,
             "غير موجود (مؤجَّل P3).", []),
    ]),
    Section("9. الواجهة", [
        Item("مهام خلفية وجدولة + واجهة دردشة", "P1", PARTIAL,
             "واجهة دردشة كاملة (بث SSE، إيقاف فعلي، مرفقات، عربي/إنجليزي) + مهام خلفية خارجية مجدولة (Sentinel/post-deploy عبر Actions)؛ لا جدولة مهام خلفية داخل التطبيق نفسه.",
             [P("src/components/AgentChatPanel.tsx"),
              P("src/app/api/agent/route.ts", r"text/event-stream"),
              P(".github/workflows/sentinel.yml")]),
        Item("واجهة صوتية ومتعددة الوسائط", "P3", MISSING,
             "غير موجودة (مؤجَّلة P3).", []),
    ]),
]

LEGEND = "الحالة: ✅ موجود | 🟡 جزئي | ❌ غير موجود | ➖ غير مطلوب"
PRIORITY_NOTE = "الأولوية تحت قيد $0: P1 عالية، P2 متوسطة، P3 منخفضة."


def _walk(rel_dir: str, suffix_pred) -> list[Path]:
    """كل الملفات تحت rel_dir بمطابقة لاحقة، متجاهلاً المدخلات المخفية.

    مرآة `walk` في tools/readinessScore.mjs: نفس التجاهل للمدخلات المخفية
    (مثل tests/.probe-*) حتى لا يتحرّك العدّاد أثناء تشغيل متوازٍ. المجلد
    المخفي لا يُفتح أصلًا: `rglob` كان يفتحه ثم يصفّيه، فيسقط على بايثون 3.11
    إن حُذف المجلد بين الخطوتين.
    """
    found: list[Path] = []
    for folder, subdirs, names in os.walk(ROOT / rel_dir):
        subdirs[:] = [d for d in subdirs if not d.startswith(".")]
        found += [Path(folder, n) for n in names if not n.startswith(".") and suffix_pred(n)]
    return sorted(found)


def live_numbers() -> dict[str, int]:
    """أرقام حية من الشجرة، بمنهجية readinessScore نفسها (لا أرقام منسوخة).

    - الاختبارات: عدد الحالات «المعلنة» (it/test عند بداية سطر، بلا .each)
      في ملفات *.test.ts(x) — العدد المنفَّذ يطبعه Vitest عند التشغيل ولا
      يُثبَّت هنا، وإلا تقادم كما تقادم «1727 في 137» قبله.
    - المسارات: gated = route.ts خارج src/app/api/auth/، وprotected منها
      ما يحمل requireUser نصيًا أو يمر عبر غلاف withApiGuard السلكي — نفس
      منهجية readinessScore.mjs وحارس liveDocNumbers حرفيًا، وإلا اختلف
      العدد المعلن عن المقاس (33 مقابل 37 تاريخيًا).
    """
    test_files = _walk("tests", lambda n: n.endswith(".test.ts") or n.endswith(".test.tsx"))
    declared_re = re.compile(r"^\s*(?:it|test)(?:\.(?:only|skip|todo))?\s*\(", re.M)
    declared = sum(
        len(declared_re.findall(p.read_text(encoding="utf-8", errors="replace")))
        for p in test_files
    )
    route_files = _walk("src/app/api", lambda n: n == "route.ts")
    auth_prefix = "src/app/api/auth/"
    auth_surfaces = [p for p in route_files if str(p.relative_to(ROOT)).startswith(auth_prefix)]
    gated = [p for p in route_files if p not in auth_surfaces]
    guard_src = (ROOT / "src/lib/apiGuard.ts").read_text(encoding="utf-8", errors="replace")
    guard_wired = all(
        token in guard_src
        for token in ("requireUser", "enforceRateLimit", "checkCookieSameOrigin", "x-request-id")
    )
    protected = sum(
        1
        for p in gated
        if (lambda text: "requireUser" in text or (guard_wired and "withApiGuard" in text))(
            p.read_text(encoding="utf-8", errors="replace")
        )
    )
    return {
        "test_files": len(test_files),
        "declared_tests": declared,
        "gated_routes": len(gated),
        "protected_routes": protected,
        "auth_surfaces": len(auth_surfaces),
    }


def fill_live_tokens(note: str, numbers: dict[str, int]) -> str:
    """يستبدل رموز __TEST_FILES__ ونظرائها بأعداد الشجرة الحية."""
    return (
        note.replace("__TEST_FILES__", str(numbers["test_files"]))
        .replace("__DECLARED_TESTS__", str(numbers["declared_tests"]))
        .replace("__PROTECTED_ROUTES__", str(numbers["protected_routes"]))
        .replace("__GATED_ROUTES__", str(numbers["gated_routes"]))
        .replace("__AUTH_SURFACES__", str(numbers["auth_surfaces"]))
    )


def current_branch() -> str:
    try:
        out = subprocess.run(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"],
            cwd=ROOT, capture_output=True, text=True, timeout=10, check=True,
        ).stdout.strip()
        return out or "غير معروف"
    except Exception:  # noqa: BLE001 — خارج git أو بلا git: نعلن ولا نخمن
        return "غير معروف (خارج git)"


def run_probe(probe: Probe) -> str | None:
    """يعيد None عند النجاح، ورسالة فشل صريحة عند غياب الدليل."""
    path = ROOT / probe.path
    if not path.is_file():
        return f"الملف غير موجود: {probe.path}"
    if probe.pattern is not None:
        text = path.read_text(encoding="utf-8", errors="replace")
        if not re.search(probe.pattern, text):
            return f"النمط /{probe.pattern}/ غير موجود في {probe.path}"
    return None


def main() -> int:
    ap = argparse.ArgumentParser(description="فاحص مكوّنات نظام الوكلاء")
    ap.add_argument("--no-write", action="store_true", help="طباعة فقط بلا كتابة التقرير")
    ap.add_argument("--out", default="docs/AGENT-SYSTEM-REVIEW-2027.md")
    args = ap.parse_args()

    warnings: list[str] = []
    numbers = live_numbers()
    counts = {OK: 0, PARTIAL: 0, MISSING: 0, NOT_REQUIRED: 0}
    p1_missing: list[str] = []
    deferred: list[str] = []
    total = 0

    lines: list[str] = []
    lines.append("# قائمة مراجعة مكونات نظام الوكلاء (2027) — معبّأة آلياً")
    lines.append("")
    # التاريخ والفرع يُقرآن وقت التوليد (كانا مثبتين يدوياً فتقادما بصمت:
    # فرعٌ لفرعٍ آخر وتاريخُ قياسٍ قديم يظهران كأنهما لحظة التوليد الحالية).
    generated_on = datetime.now(timezone.utc).date().isoformat()
    lines.append(f"تم توليدها بواسطة `tools/agent_system_review.py` بتاريخ **{generated_on}** على فرع "
                 f"`{current_branch()}`: كل حالة ✅/🟡 مدعومة بمجسّات دليل آلية (ملف + نمط) "
                 f"فُحصت ضد الشجرة، وأي دليل غائب يُسقط البند إلى ❌ (لا نجاح صامت). ملاحظات البنود نفسها "
                 f"تقييم يدوي مؤرخ داخل نصها، وقد تتقادم هي قبل أن تتقادم المجسّات — الحالة الحية تُقرأ من أنظمتها لا من هذه القائمة وحدها.")
    lines.append("")
    lines.append(LEGEND)
    lines.append("")
    lines.append(PRIORITY_NOTE)
    lines.append("")

    for section in SECTIONS:
        lines.append(f"## {section.title}")
        lines.append("| المكوّن | الحالة | الأولوية | ملاحظات |")
        lines.append("|---|---|---|---|")
        for item in section.items:
            total += 1
            status = item.status
            if status in (OK, PARTIAL):
                failures = [f for f in (run_probe(p) for p in item.probes) if f]
                if failures:
                    status = MISSING
                    warnings.append(f"⛔ {item.name}: أُسقط إلى ❌ — " + "؛ ".join(failures))
            elif status == NOT_REQUIRED:
                if item.probes:
                    warnings.append(
                        f"⚠️ {item.name}: موسوم ➖ (غير مطلوب) لكن له مجسّات دليل — أزل المجسّات أو أعد التصنيف."
                    )
            elif item.probes:  # بند «غير موجود» وُضعت له مجسّات كشف مفاجئ
                hits = [p for p in item.probes if run_probe(p) is None]
                if hits:
                    warnings.append(f"⚠️ {item.name}: موسوم ❌ لكن وُجد دليل محتمل — راجع يدوياً.")
            counts[status] += 1
            if status == NOT_REQUIRED:
                deferred.append(item.name)
            if status == MISSING and item.priority == "P1":
                p1_missing.append(item.name)
            evidence = ""
            if item.probes and status != MISSING:
                paths = sorted({p.path for p in item.probes})
                evidence = "<br>الدليل: " + "، ".join(f"`{p}`" for p in paths)
            lines.append(f"| {item.name} | {status} | {item.priority} | {fill_live_tokens(item.note, numbers)}{evidence} |")
        lines.append("")

    lines.append("## الخلاصة")
    lines.append(f"- عدد المكونات: {total}")
    lines.append(f"- الموجود: {counts[OK]}")
    lines.append(f"- الجزئي: {counts[PARTIAL]}")
    lines.append(f"- غير الموجود: {counts[MISSING]}")
    lines.append(
        f"- غير مطلوب بقرار معماري: {counts[NOT_REQUIRED]}"
        + (f" ({'، '.join(deferred)})" if deferred else "")
    )
    lines.append(
        f"- الناقص P1 قابل للتنفيذ: {len(p1_missing)}"
        + (f" ({'، '.join(p1_missing)})" if p1_missing else " — صفر")
    )
    lines.append("")
    lines.append("### قراءة سريعة")
    lines.append("- **نقاط القوة (✅):** مخرجات JSON مقيّدة مع تحقق، إخفاء PII قبل النماذج مع استعادة محلية (piiGuard)، كاشف حلقات ببصمة canonical، خزنة اعتماد OAuth بصلاحيات ضيقة، دفاع حقن تعليمات متعدد الطبقات، حدود موارد صارمة، مترجم نية عربي حتمي، مهارات خلوية مُصدَّرة، ذاكرة قصيرة/طويلة/ملفات، مزامنة أجهزة، مراقبة استباقية Sentinel، اختبارات ذهبية، تصنيف فشل، عزل مستأجرين، سجل قرار مقروء.")
    lines.append("- **الفجوات الحرجة (❌ P1):** لا شيء — صفر فجوة P1 قابلة للتنفيذ في بيئة Serverless تحت قيد $0 (البند المعماري الوحيد موسوم ➖ مع سبب صريح).")
    lines.append("- **أكبر خطوة تالية:** المجدول `.github/workflows/queue-drain.yml` موجود في الكود (كل ساعة عبر GitHub Actions لا Vercel Cron)، لكن «يُصرّف الطابور حياً» لا يُثبَت من المستودع — يُقرأ من حالة الـworkflow وتشغيلاته المجدولة في GitHub وقت القراءة (كان عند قياس 2026-12-19 في حالة `disabled_manually` بلا أي تشغيلة مجدولة، فعّله المالك فعادت حالته `active` وسُجّلت أول تشغيلة مجدولة ناجحة 2026-12-20T00:51Z؛ لكن GitHub أسقط ~94% من نوافذ `*/10` في قياس ذلك اليوم، فخُفّف الجدول إلى كل ساعة بقرار المالك في 2026-12-20؛ وجدول الطابور حيٌّ في الإنتاج). والقياس (getCacheStats/getQueueStats + /api/health/subsystems + Sentinel) يقرأ أرقاماً حقيقية منذ تطبيق الترحيلين 11 و12؛ الخطوة الباقية: قراءة أسبوع من نسبة الاستئناف ونسبة إصابة الكاش قبل أي ميزة جديدة.")

    report = "\n".join(lines) + "\n"

    for w in warnings:
        print(w, file=sys.stderr)

    print(
        f"المكونات: {total} | ✅ {counts[OK]} | 🟡 {counts[PARTIAL]} | ❌ {counts[MISSING]} | "
        f"➖ {counts[NOT_REQUIRED]} | ناقص P1 قابل للتنفيذ: {len(p1_missing)}"
    )

    if total != 58:
        print(f"⛔ عدد المكونات {total} ≠ 58 — القائمة انحرفت عن المرجع!", file=sys.stderr)
        return 1

    if not args.no_write:
        out = ROOT / args.out
        out.write_text(report, encoding="utf-8")
        print(f"✍️  كُتب التقرير: {args.out}")

    # فشل المجسّات = رمز خروج 1 (لا نجاح صامت)، لكن التقرير يُكتب بالحالة الصادقة.
    return 1 if warnings else 0


if __name__ == "__main__":
    sys.exit(main())
