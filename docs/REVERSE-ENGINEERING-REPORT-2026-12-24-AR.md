# تقرير الهندسة العكسية — نظام Celasay (نسخة نهائية مصححة)

- **النظام:** Celasay · AI Workspace — مساحة عمل ذكاء اصطناعي خاصة (دردشة + برمجة + معاينات معزولة + مزامنة سحابية)
- **المستودع:** `celiaelazamey-arch/celasay` — الفرع `arena/d1f7c58f-celasay` (أساس `f472b4d` = دمج PR #292)
- **تاريخ القياس:** 2026-12-24 (UTC) — جلستا فحص حيّة في اليوم نفسه على نفس الـHEAD `f472b4d`، كل الأرقام أدناه ناتج أمر شُغِّل فعليًا
- **البيئة:** حاوية Ubuntu · Node `v22.22.3` · npm `10.9.8` · Python `3.11.2` (المستودع يشترط Node `^24 || >=26` — ظهر تحذير `EBADENGINE` عند التثبيت ولم يمنع أي بوابة)
- **الحجم المقاس:** `src/` = 214 ملف TS/TSX · **58,425 سطرًا** · `tests/` = 225 ملف Vitest + 39 ملف Python · `tools/` = 215 ملفًا · `docs/` = 142 ملفًا · `supabase/` = 22 ترحيلًا
- **حالة النسخة:** هذه النسخة النهائية المصححة تحل محل النسخة الأولى (2026-12-24) في البنود الأربعة المصححة: توحيد عدّ المصادقة (§4.1) · تدرّج التحقق من RLS (§3.5) · استبدال «جاهز للإنتاج» بـ«مرشح للإنتاج» (§0، §10) · تقييد حكم الثغرات الحرجة بنطاق الفحص (§0، §9، §10). ويليها ملحق تنفيذ (§11) بما أُغلق فعلًا بأوامر صريحة في اليوم نفسه.

> **قاعدة الصدق:** هذا تقرير هندسة عكسية — أُعيد بناء النظام من الشجرة والكود والترحيلات والبوابات، لا من الوثائق وحدها. كل ادعاء تحته دليل (ملف + سطر/أمر + نتيجة). ما لم يُقَس حيًّا موسوم صراحةً في §9.

---

## 0) الحكم التنفيذي

| المحور | الحكم | الخلاصة في سطر |
|---|---|---|
| البناء والأنواع واللينت | 🟢 ممتاز | lint = 0 · tsc = 0 · `next build` نجح · `npm audit` = 0 ثغرات |
| الاختبارات | 🟢 ممتاز | **3220/3220 Vitest** في 220 ملفًا + **544/544 Python** (skip=1) |
| التغطية | 🟢 فوق العتبات | 84.82% statements · 73.47% branches · 81.82% functions · 87.26% lines |
| الأمان التطبيقي | 🟢 قوي ضمن نطاق الفحص المحلي | بقاعدة عدّ موحدة: 36/42 ملف `route.ts` فيه استدعاء فعلي للحارس؛ 35/35 من المسارات غير المصادقة (100%) — §4.1 · RLS بلا أي `CREATE POLICY` في الـ22 ترحيلًا (حصر آلي) — §3.5 · SSRF/CSRF/PII/تشفير AES-256-GCM مقروءة بالكود |
| المعمارية | 🟢 واضحة ومتماسكة | طبقات صارمة: Proxy → Auth → Route → Lib → Providers → DB، بلا استيراد مزدوج |
| صدق الادعاءات والبوابات | 🟢 عالٍ | 12/12 بوابة CI · 27/27 action مثبّتة بـ SHA · theories 31/31 · precommit current |
| قابلية الصيانة | 🟡 تحتاج تفكيكًا | 4 ملفات «إله» (God Files) تتجاوز 1500 سطر — أكبر خطر مستقبلي |
| الجاهزية | 🟡 **مرشح للإنتاج — فحوص حية غير منفذة** | كل البوابات المحلية خضراء؛ الفحوص الحية (نشر Vercel فعلي، Supabase/Redis/OAuth حية، E2E متصفح) لم تُنفَّذ في هذه البيئة وتحتاج مفاتيح — §9 |

**بخصوص الثغرات الحرجة:** ضمن نطاق ما فُحص هنا — اختبارات محلية (حقيقية + محاكاة للمزودين)، فحص ساكن بالـgrep، وقراءة كود — **لم يُعثر على ملاحظة حرجة** (0 حرجة · 2 متوسطة · 4 منخفضة · 5 توصيات، §7–§8). هذا **ليس إثباتًا لغياب الثغرات** في الإنتاج الحي ولا ضمانًا بخلو النظام من الأخطاء: الفحوص الحية والاختراق الخارجي والأداء تحت الحمل خارج النطاق (§9). النظام مُصمَّم بفلسفة «fail-closed + لا ادعاء بلا دليل» — وهذه الفلسفة مطبَّقة فعليًا لا شعارًا.

---

## 1) منهج الهندسة العكسية (كيف فُكّك النظام)

| الخطوة | الأداة | الناتج |
|---|---|---|
| 1. جرد الشجرة | `find src -type f` · `wc -l` | 214 ملف TS/TSX · 58,425 سطرًا · أكبر ملف `agentEngine.ts` (3145) |
| 2. خريطة الأسطح | `find src/app/api -name route.ts` · `find src/app -name page.tsx` | 42 مسار API · 15 صفحة |
| 3. قراءة الحُرّاس | `src/proxy.ts` · `src/lib/requireAuth.ts` · `next.config.mjs` | CSP nonce + fail-closed auth + ترويسات أمان |
| 4. قراءة الدفاعات | `ssrfGuard` · `csrfGuard` · `rateLimit` · `tokenEncryption` · `piiGuard` · `toolGuard` · `bodyGuard` | 7 طبقات دفاع مُثبتة بالكود |
| 5. قراءة قاعدة البيانات | `supabase/migrations/*.sql` (22) | RLS + RPC ذرية + revoke شامل (بتدرّج تحقق §3.5) |
| 6. فحص آلي شامل | grep على `any` / `eval` / `dangerouslySetInnerHTML` / أسرار · وحصر موحّد لاستدعاءات الحارس (§4.1) | 0/0/0 · عدّ موحّد معلن القاعدة |
| 7. تشغيل حي | `npm ci` → `lint` → `typecheck` → `test` → `build` → `coverage` → بوابات (جلستان) | كل النتائج في §2 |
| 8. مطابقة الوثائق | `AGENT_CONSTITUTION.md` · `AUDIT-REPORT-2026-12-18-AR.md` · `docs/` | التحقق من إغلاق ملاحظات التدقيق السابق (§6) |

---

## 2) سجلّ القياس الحي (أوامر شُغِّلت فعليًا)

| # | الأمر | النتيجة | ملاحظة |
|---|---|---|---|
| 1 | `npm ci` | ✅ 484 حزمة في 21s | تحذير `EBADENGINE` فقط (Node 22 < 24 المطلوب) — لم يمنع شيئًا |
| 2 | `npm run lint` | ✅ **0 أخطاء** (جلستان) | ESLint 10 flat config |
| 3 | `npm run typecheck` | ✅ **0 أخطاء** (جلستان) | TS 6.0.3 strict |
| 4 | `npm run build` | ✅ نجح (~28s) | Next 16.5 Turbopack · كل الصفحات `ƒ` ديناميكية عدا `robots/sitemap` |
| 5 | `npm audit --audit-level=high` | ✅ **0 ثغرات** | |
| 6 | `npm test` (Vitest) | ✅ **3220/3220** في 220 ملفًا (201s) | 0 فشل — تحسّن عن تدقيق 12-18 (كان 2871/2872 بفشل شبكي بيئي) |
| 7 | `vitest run --coverage` | ✅ **84.82 / 73.47 / 81.82 / 87.26%** | فوق العتبات (83/71/79/86) |
| 8 | `python3 -m unittest discover` | ✅ **544 اختبارًا** (OK, skip=1) في 25.6s | |
| 9 | `node tools/precommit.mjs --check` | ✅ generated artefacts current | |
| 10 | `python3 tools/theories_gate.py --check` | ✅ **31/31** مبدأً مربوطًا بملف وعلامة | |
| 11 | `node tools/capabilityTable.mjs --check` | ✅ 14 صفًا مطابقًا | |
| 12 | `python3 tools/env_matrix_audit.py` | ✅ **60/60** متغيرًا مقروءًا · 67 موثّقًا · بلا أسرار | |
| 13 | `python3 tools/secret_waiver_audit.py` | ✅ 126 تنازلًا · ledger current | |
| 14 | `node tools/readinessScore.mjs --json` | ✅ 8/8 إشارات pass | CI 12/12 · SHA 27/27 (عدّ routeAuth الوارد فيها متقادَم — المرجع §4.1 الموحد) |
| 15 | إعادة طازجة: `lint` + `typecheck` + `vitest run` هدفية | ✅ exit 0 · exit 0 · **186/186** في 8 ملفات (أمن+وكيل) | جلسة ثانية في اليوم نفسه |
| 16 | حصر موحّد لاستدعاءات `requireUser(`/`requireAuth(` في 42 `route.ts` | ✅ 36 موضع-ملف فيه استدعاء فعلي؛ 6 بلا (سطح المصادقة) | القاعدة والحدود في §4.1 |
| 17 | حصر آلي في 22 ترحيلًا (`enable RLS`/`CREATE POLICY`/`REVOKE`/`CREATE TABLE`) | ✅ enable في 10 ملفات تغطي الجداول الـ11؛ `CREATE POLICY` = **0**؛ `REVOKE` في 21 ملفًا | التفصيل وحدود التحقق في §3.5 |

**حدود القياس:** الفحوص الحيّة (نشر Vercel الفعلي، Supabase حي، Redis حي، OAuth حقيقي، E2E بمتصفح) غير قابلة للتنفيذ من هذه الحاوية — تُغطَّى بالاختبارات المحاكية فقط (§9)، ولذلك يُوصف النظام بأنه «مرشح للإنتاج» لا «جاهز» قياسًا حيًّا.

---

## 3) المعمارية المُعاد بناؤها (Reverse-Engineered Architecture)

### 3.1 المكدّس (Stack)

| الطبقة | التقنية (مقيسة من `package.json`) |
|---|---|
| الإطار | Next.js `^16.5.3` (App Router) + React `^19.3.1` + TypeScript `~6.0.3` strict |
| التنسيق | Tailwind CSS `^4.3.5` + PostCSS · خطوط IBM Plex (Sans/Mono/Arabic) |
| المصادقة | Supabase Auth (`@supabase/ssr` PKCE + كوكيز HttpOnly) + MFA/TOTP + AAL2 |
| قاعدة البيانات | Supabase Postgres (22 ترحيلًا) + RLS deny-by-default + RPC ذرية |
| حدود المعدل | Upstash Redis (`@upstash/ratelimit` + `@upstash/redis`) مع fallback محلي |
| النماذج | OpenAI `gpt-6-luna` · Google `gemini-3.6-flash` · Anthropic `claude-sonnet-4-6/5-5` + OpenRouter + `auto` router |
| الموصلات | Google Drive · GitHub · Notion · Linear · Dropbox (OAuth لكلٍّ منها) |
| النشر | Vercel (إنتاج من `main` فقط) + GitHub Actions (9 سير عمل) |

### 3.2 خريطة الأسطح

```
src/
  app/api/          42 مسارًا: 7 مصادقة + 23 موصلات + 12 نواة (agent/supabase/vercel/health/nexus/...)
  app/              15 صفحة: / (1931 سطرًا) · /system · /system/map · /preview-tab · /quran · /legends
                    /manus-tour · /learn/* (7) · /tools/diff
  components/       23 مكوّن React (AgentChatPanel · WorkspaceStudio · ConnectorsModal · CouncilPanel ...)
  lib/              ~110 وحدة: الوكيل · النقل · الأمان · المزامنة · الخلايا العربية · القوالب
  data/             16 سجل JSON مولّد/ملتزم (nexusMap · quranCharter · sunnah · legendsMirror ...)
supabase/migrations 22 ترحيل SQL (RLS + RPC + revoke)
tools/              215 أداة تحقق (Python + Node) — بوابات CI الحقيقية
tests/              225 Vitest + 39 Python unittest
docs/               142 وثيقة + evidence
.github/workflows/  9 سير عمل، 27 مرجع action مثبّت SHA بالكامل
```

### 3.3 دورة حياة الطلب (Request Lifecycle) — مُعاد بناؤها من الكود

```
المتصفح
  │
  ▼
src/proxy.ts (Middleware)
  • CSP بـ nonce عشوائي لكل طلب (script-src 'nonce-…' 'strict-dynamic'، بلا 'unsafe-inline')
  • X-Frame-Options: SAMEORIGIN افتراضيًا (يُحذف فقط مع allowlist صريحة PREVIEW_FRAME_ANCESTORS)
  • تحديث كوكيز جلسة Supabase HttpOnly قبل Server Components
  │
  ▼
requireUser() — src/lib/requireAuth.ts (fail-closed)
  • Bearer token أو كوكي HttpOnly — بلا مفتاح تحقق = 503، لا خدمة
  • MFA/AAL2: مستخدم بلا عامل موثّق لا يصل Redis أصلًا (ترتيب مقصود)
  • x-expected-user: تبويب قديم لا يرسل حسابًا آخر (409 account-changed)
  • Rate limit: auth-verify 120/دقيقة/IP
  │
  ▼
Route Handler (42 مسارًا)
  • bodyGuard: سقف حجم + مهلة قراءة + رفض Content-Length/Transfer-Encoding مزدوج (anti-smuggling)
  • csrfGuard: Origin/Referer صريح + رفض Origin:null مع كوكي جلسة
  • rateLimit: Upstash sliding-window (user.id) → fallback محلي ملزِم (لا fail-open)
  │
  ▼
Lib Layer
  • agentEngine.ts (3145 سطرًا): الحلقة · المجلس · Battle · التوجيه التكيفي · التحقق
  • llmTransport.ts: نقطة عبور واحدة نحو المزوّد (redirect:'error' دائمًا)
  • ssrfGuard.ts: HTTPS + منفذ 443 + DNS lookup + رفض RFC1918/CGNAT/link-local/metadata
  • piiGuard.ts: تنقية PII قبل المزوّد (vault لكل طلب، rehydrate محلي)
  • toolGuard.ts: عزل مخرجات الأدوات <untrusted_tool_data> + كشف حقن/كناري/base64
  │
  ▼
Providers (خارجيون)
  OpenAI / Gemini / OpenRouter · Supabase · Upstash · Google Drive · GitHub · Notion · Linear · Dropbox · Vercel
  │
  ▼
Supabase Postgres (service_role فقط)
  • RLS مفعّل + صفر سياسات anon/authenticated + revoke شامل
  • الكتابات عبر RPC ذرية sync_owned_session (قفل صف + rollback كامل عند تعارض)
```

### 3.4 محرك الوكيل (Agent Engine) — قلب النظام

- **الحلقة (Loop):** خطوات أدوات مقيدة (`LOOP_MAX_STEPS` + `LOOP_TOOLS`) مع كشف حلقات (`detectLoopPattern`) وكشف كتابات قديمة (`detectStaleWrites`) ومقارنة الخطة بالواقع (`comparePlanToActual`).
- **المجلس (Council):** 3 مقاعد (معماري · مدقق أمني · مصمم تجربة) كلٌّ يرى بريفًا مختلفًا ثم قرار واحد معلَّل بقاعدة مكتوبة — لا بالانطباع.
- **Battle:** مرشحان + إيصال موقّع (`battleReceipt`) + تصويت.
- **التوجيه التكيفي (Adaptive Router):** تصنيف تعقيد المهمة → اختيار نموذج → سجل نتائج تجريبي → كفاءة توجيه.
- **التعلم المحلي:** `localLearningLoop` (1753 سطرًا) + `localSmallGenerative` — مهام محلية بلا شبكة، بلا تخزين نصوص مستخدمين.
- **التحقق:** `planVerifier` (بصمة خطة + اعتماد) · `executionProof` (إثبات ظل) · `evidenceDecision` (ختم أدلة) · `taskLifecycle` (ظل) — كلها «shadow» تقيس ولا تحظر، ما عدا الحظر الصريح في الحُرّاس.
- **الخلايا العربية (Cells):** NLP حتمي (تطبيع · ترتيب · نية · أرقام منطوقة) في `src/lib/cells/` — 100% تغطية على معظم الوحدات.

### 3.5 نموذج البيانات (مُعاد بناؤه من الترحيلات) — مع تدرّج التحقق من RLS

| الجدول/الدالة | الغرض | الحماية |
|---|---|---|
| `agent_sessions` | جلسات الوكيل (id · title · mode · model · repo · branch · owner_token · user_id) | RLS + فهرس owner |
| `agent_messages` | رسائل الجلسة (role · content · thinking · tool_calls · battle_*) | FK cascade + فهرس session |
| `workspace_files` | ملفات مساحة العمل (session_id · path · language · content) | unique(session, path) |
| `user_connectors` | رموز OAuth مشفّرة لكل مستخدم | RLS + revoke sequences |
| `sync_owned_session(...)` | RPC ذرية: sync/claim في معاملة واحدة | EXECUTE لـ service_role فقط |
| `purge_user_data` / `execute_previewed_purge` | حذف محكوم بعد معاينة | لا حذف خارج هذا المسار |
| `response_cache` · `offline_queue` · `semantic_probe_samples` | كاش · طابور · عينات قياس (أرقام وبصمات فقط، بلا نصوص) | RLS |
| `drive_file_index` · `account_entitlements` · `workspace_quotas` | فهرس Drive · استحقاقات · حصص (الأخيرة **غير مربوطة** بمسار حي — معلن) | RLS + RPC مقيدة |

**تدرّج التحقق من RLS (مميَّز صراحة):**

- **فُحص سطرًا بسطر** (جلسة اليوم الأولى): `20261203000000_init_schema.sql` كاملًا تقريبًا — الجداول الثلاثة + `enable row level security` في الأسطر 65–67 + `revoke all … from anon, authenticated` في 74–76 + revoke التتابعات في 77؛ وبداية `20261203145012_harden_rls_and_owner_token.sql`؛ وبداية `20261204000000_atomic_session_sync.sql` ومنها `revoke all on function sync_owned_session … from public, anon, authenticated` (السطر 71).
- **حُصر آليًا** (جلسة اليوم الثانية، على الملفات الـ22 كلها): عبارات `enable row level security` في **10 ملفات / 14 موضعًا** تغطي الجداول الـ11 كلها (`agent_sessions` · `agent_messages` · `workspace_files` · `user_connectors` · `session_op_idempotency` · `response_cache` · `offline_agent_queue` · `semantic_probe_samples` · `drive_file_index` · `account_entitlements` · `workspace_quotas` — بعضها عبر `execute '…'` ديناميكي)؛ **`CREATE POLICY` = 0** في الـ22 ملفًا كلها (لا توجد أي سياسة مُنشأة في النصوص — وهذا هو أساس وصف deny-by-default)؛ `REVOKE` موجود في **21/22** ملفًا؛ `FORCE ROW LEVEL SECURITY` = 0.
- **لم يُعَد التحقق منه:** مضمون كل عبارة `GRANT` (موجودة في 17 ملفًا) سطرًا بسطر في هذه الجلسة — الحصر أعلاه يثبت وجودها لا وجهتها؛ أن الترحيلات الـ22 طُبّقت فعليًا وبالترتيب على قاعدة Supabase الحية (يحتاج وصولًا حيًا)؛ أي سياسات أو صلاحيات على مستوى المنصة خارج نصوص SQL. والحصر الآلي يثبت النصوص في الشجرة، لا حالة قاعدة حية.
- **تحديث (جلسة التنفيذ §11):** فُحصت كل عبارات `GRANT` الـ21 سطرًا بسطر — كلها `TO service_role` حصريًا، صفر منح لـ`anon`/`authenticated`/`PUBLIC` كطرف مخوَّل.

---

## 4) الأمان — تحليل عكسي مفصّل

### 4.1 المصادقة والتفويض — عدّ موحّد معلن القاعدة

**قاعدة العدّ الموحدة (المرجع الوحيد من الآن):** يُعَدّ الملف «محميًا» إذا احتوى **استدعاءً فعليًا** `requireUser(` أو `requireAuth(` (نمط الاستدعاء، لا مجرد ذكر الاسم في استيراد أو تعليق). طُبّقت على كل ملفات `src/app/api/**/route.ts` (42 ملفًا) في جلسة اليوم الثانية، مع عدّ موازٍ لمواضع الذكر للمقارنة.

| الفحص | النتيجة (بالقاعدة الموحدة) | الدليل |
|---|---|---|
| ملفات فيها استدعاء فعلي للحارس | **36/42** | حصر آلي: كل ملف غير الـ6 أدناه فيه ≥1 استدعاء (أربعة ملفات فيها استدعاءان: `admin/entitlements` · `connectors/google-drive/route` · `connectors/google-workspace/route` · `supabase/route`) |
| المسارات غير المصادقة (مقام مستبعِد ملفات `auth/` السبعة) | **35/35 (100%)** | 42 − 7 ملفات تحت `src/app/api/auth/` = 35، وكلها فيها استدعاء فعلي |
| ملفات سطح المصادقة بلا استدعاء (بالتصميم) | **6**: `auth/callback` · `auth/oauth` · `auth/session` · `auth/signin` · `auth/signout` · `auth/signup` | هي التي تُنشئ الجلسة أصلًا؛ مقيدة بـ rate limit + `blockProjectTraffic` (قُرئت في الجلسة الأولى) |
| ملف المصادقة السابع | `auth/mfa/route.ts` **فيه استدعاء فعلي** (1) | لذا 36 = ‏35 غير مصادقة + 1 مصادقة |
| حدّ هذه النتيجة | الحصر على **مستوى الملف** (وجود استدعاء)؛ لم يُدقَّق فرعًا فرعًا أن كل منهج/مسار داخل كل ملف يمر بالحارس قبل أي معالجة — ذلك تدقيق أعمق لم يُنفَّذ هنا | — |
| أصل الرقمين المتقادمين | «36/42» القديم عدّ **ذكر السلسلة** لا الاستدعاء (اتفقتا عدديًا هذه المرة لأن كل ملف ذاكر يستدعي فعلًا — تحقق بالعمودين المتوازيين في الحصر)؛ «35/35» من `readinessScore` بقاعدة استبعاد ملفات `auth/` كلها من المقام. تُستبدل بهما القاعدة الموحدة أعلاه ولا يُستشهد بالقديمين بعدها | — |
| Fail-closed بلا مفتاح | ✅ | `requireAuth.ts`: بلا `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` → 503 على كل شيء |
| MFA/AAL2 | ✅ | `mfaPolicy` + `mfaFlag` — ترتيب مقصود: بلا عامل موثّق = لا قراءة Redis |
| تسجيل ذاتي معطّل إنتاجيًا | ✅ (معلن) | `disable_signup=true` مقيس حيًا 2026-12-19 (الدستور المادة 2) |
| حماية تبويب قديم | ✅ | `x-expected-user` → 409 عند اختلاف الحساب |

### 4.2 الدفاعات السبع (مُثبتة بالقراءة المباشرة)

| # | الحارس | الملف | الحالة |
|---|---|---|---|
| 1 | CSP nonce لكل طلب + `strict-dynamic` + بلا `unsafe-inline` | `src/proxy.ts` | ✅ الاستثناء الوحيد: `/preview-tab` المعزول (مقصود ومحدود) |
| 2 | SSRF: HTTPS + 443 + DNS لكل A/AAAA + رفض خاص/CGNAT/metadata + `redirect:'error'` | `src/lib/ssrfGuard.ts` + 84 سطرًا يحوي `redirect:'error'` في `src/` (عدّ grep طازج، يعدّ الأسطر لا النداءات) | ✅ (TOCTOU معلن — §7) |
| 3 | CSRF صريح ثلاثي القاعدة + رفض `Origin:null` مع كوكي | `src/lib/csrfGuard.ts` | ✅ |
| 4 | Rate limit موزّع (Upstash) + fallback محلي ملزِم + مفتاح `user.id` | `src/lib/rateLimit.ts` | ✅ (إصلاح XFF — §6) |
| 5 | PII redaction قبل المزوّد + rehydrate محلي + vault لكل طلب | `src/lib/piiGuard.ts` | ✅ (precision-first، معلن الحدود) |
| 6 | عزل مخرجات الأدوات + كشف حقن/كناري/zero-width/base64 | `src/lib/toolGuard.ts` | ✅ (عدّ لا منع — مقصود) |
| 7 | تشفير رموز OAuth: AES-256-GCM · IV 12B · tag 16B · رفض مفاتيح ضعيفة · تدوير | `src/lib/tokenEncryption.ts` | ✅ 91.6% تغطية |

### 4.3 عزل المعاينة (Preview Isolation)

- iframe بـ `sandbox="allow-scripts"` **بلا** `allow-same-origin` → أصل معتم (opaque origin).
- CSP داخلية: `default-src 'none'` + `connect-src 'none'` + `form-action 'none'` — صفر شبكة.
- أُلغي فتح `blob:` على نفس الأصل نهائيًا؛ التبويب الجديد عبر `/preview-tab` بحمولة لمرة واحدة.
- النتيجة: كود غير موثوق لا يقرأ `localStorage` ولا رموز الجلسة ولا يستدعي `/api/*`.

### 4.4 فحوص آلية على الكود (شُغِّلت في الجلستين)

| الفحص | النتيجة |
|---|---|
| `any` في `src/` | ✅ **0** |
| `dangerouslySetInnerHTML` | ✅ **0** |
| `eval(` / `new Function(` | ✅ **0** |
| `TODO` / `FIXME` / `HACK` | ✅ **0** |
| أسرار مكتوبة في الشجرة | ✅ **0** (النتائج الوحيدة: regex كاشفة في `intentContract`/`learningCore` + placeholder `sk-...` في واجهة الإعدادات) |
| `console.log` | 🟡 13 — كلها أمثلة/قوالب ما عدا 1 في `src/app/api/vercel/route.ts:102` (سجل تدقيق JSON مقصود بعد اتخاذ القرار — §7) |
| `redirect:'error'` على نداءات `fetch` الصادرة | ✅ 84 سطرًا يحوي النمط في `src/` (عدّ أسطر؛ لم يُدقَّق أن كل نداء صادر يمر به — §9) |

### 4.5 سلسلة التوريد (Supply Chain)

- **27/27** مرجع GitHub Action مثبّت بـ SHA كامل في 9 ملفات workflows.
- `npm audit` = **0 ثغرات**. CodeQL أسبوعي + كل PR (مجاني للمستودع العام) مع استثناء موثّق لوحدة النقل فقط.
- النشر الإنتاجي: `main` فقط (Vercel `deploymentEnabled` + بوابة `GITHUB_REF` + بيئة `Production` مقيدة بـ `main`) + تحقق بعد النشر بتطابق SHA (`postDeployVerify --require-sha`).

---

## 5) الجودة والاختبارات

| البُعد | المقاس | التقييم |
|---|---|---|
| Vitest | 3220/3220 في 220 ملفًا | 🟢 100% — بلا فشل واحد |
| Python unittest | 544/544 (skip=1) | 🟢 |
| التغطية | 84.82% stmts · 73.47% branches · 81.82% funcs · 87.26% lines | 🟢 فوق العتبات (83/71/79/86) |
| تغطية الخلايا العربية | 94–100% على معظم الوحدات | 🟢 |
| تغطية الموصلات | 89–93% | 🟢 |
| نظافة الكود | 0 `any` · 0 `eval` · 0 TODO · lint 0 · tsc 0 | 🟢 |
| بوابات الأدلة | precommit current · theories 31/31 · capability 14/14 · env 60/60 | 🟢 |

**ملاحظة صدق:** `readinessScore` يعلن 2430 اختبارًا (عدّ ثابت من الشجرة) بينما التشغيل الحي أعطى 3220 — الفرق عدّ تعريفات مقابل تشغيل فعلي، وكلاهما فوق الهدف (250) بمراحل. لا يوجد تضارب جوهري.

---

## 6) مطابقة تدقيق 2026-12-18 (هل أُغلقت الملاحظات السابقة؟)

| ملاحظة التدقيق السابق | الحالة الآن | الدليل |
|---|---|---|
| `clientKey` يقرأ أول `X-Forwarded-For` (قابل للتزييف) | ✅ **أُصلح** | `rateLimit.ts:181` — الآن: `x-real-ip` أولًا ثم **آخر** قيمة في `x-forwarded-for` ثم `'unknown'`، مع تعليق يشرح لماذا ليس الأول |
| فشل اختبار شبكي `probeTls` (بيئي) | ✅ **اختفى** | Vitest الآن 3220/3220 بلا فشل — الاختبار الشبكي إما أُصلح أو أُعيد تصميمه |
| `docs/STATUS-REPORT-AR.md` أقدم من الشجرة | ⚠️ لم يُعَد التحقق | خارج نطاق هذه الجلسة — يحتاج مالكًا |
| CHANGELOG متأخر عن GitHub | ⚠️ لم يُعَد التحقق | يحتاج `--network` (غير متاح هنا) |
| فرعان من rulesets على `main` + موافقات = 0 | ⚠️ **معلن كفجوة** | الدستور المادة 1.2 — قرار مالك وحده، والوكيل لا يدمج بلا موافقة صريحة |
| E2E غير قابل للتشغيل محليًا | ⚠️ ما زال | لا Chromium في الحاوية — يُغطَّى في CI فقط |

---

## 7) الملاحظات (Findings)

### 🟡 متوسطة

| # | الملاحظة | الدليل | الأثر |
|---|---|---|---|
| M1 | **ملفات «إله» (God Files):** `agentEngine.ts` 3145 سطرًا · `page.tsx` 1931 · `localLearningLoop.ts` 1753 · `systemSnapshot.ts` 1526 — مجموعها 8355 سطرًا في 4 ملفات | `wc -l` | صعوبة مراجعة/اختبار/تغيير؛ أي خطأ في `agentEngine` يطال الحلقة والمجلس والتوجيه معًا |
| M2 | **Maker–Checker غير منفّذ:** مراجعة الخطة بنموذج ثانٍ قبل التنفيذ غائبة — الدستور المادة 6.2 يعلنها «جزئيًا» بصدق | `AGENT_CONSTITUTION.md` | النظام يتحقق من المخرجات لكن لا يراجع الخطة قبل التنفيذ — فجوة معلنة لا مخفية |

### 🟢 منخفضة

| # | الملاحظة | الدليل |
|---|---|---|
| L1 | `console.log` واحد إنتاجي في `src/app/api/vercel/route.ts:102` — سجل تدقيق JSON مقصود (بعد القرار، بلا معرّفات) لكنه يذهب إلى stdout بلا مستوى/وسم | مقبول لكن يُفضَّل logger مهيكل |
| L2 | نافذة DNS-rebinding (TOCTOU) بين فحص DNS و`fetch` — معلنة في `ssrfGuard.ts`، ومخفَّفة بـ `redirect:'error'` + عدم إرسال مفاتيح خادم لعناوين مخصصة | لا تُغلق إلا بـ dispatcher مخصص يثبّت IP |
| L3 | `workspaceQuotas` غير مربوطة بأي مسار حي (مقصود: بانتظار عقد refund/release) — كود ميت مؤقتًا لكنه موثّق | `src/lib/workspaceQuotas.ts` |
| L4 | بطاقة الخطة (`planCard`) خلف علم `CELASAY_PLAN_CARD=on` ومطفأة افتراضيًا — مساران للحلقة، أحدهما غير مُفعَّل | `src/app/api/agent/route.ts` |

---

## 8) التوصيات (مرتبة بالأولوية)

| الأولوية | التوصية | الجهد |
|---|---|---|
| P1 | تفكيك `agentEngine.ts` إلى وحدات (حلقة / مجلس / توجيه / تحقق) — كل وحدة < 800 سطر مع اختباراتها | متوسط |
| P1 | تنفيذ Maker–Checker أو إسقاط الادعاء الجزئي من الدستور — لا منطقة رمادية | متوسط |
| P2 | تفعيل `planCard` أو حذف العلم والمسار الميت — مساران = سطح اختبار مضاعف | صغير |
| P2 | ربط `workspaceQuotas` بعقد refund/release أو أرشفتها صراحةً | صغير–متوسط |
| P2 | تشديد GitHub: موافقة بشرية ≥1 على `main` + إزالة bypass الواسع (قرار مالك) | صغير (إعدادات) |
| P3 | dispatcher مخصص يثبّت IP أثناء الاتصال لإغلاق TOCTOU | متوسط |
| P3 | logger مهيكل بدل `console.log` في مسار Vercel | صغير |
| P3 | تحديث `STATUS-REPORT` + CHANGELOG من GitHub (شبكة) | صغير |

---

## 9) حدود هذا التقرير — ما فُحص مباشرة وما بقي غير متحقق

### فُحص مباشرة (مُتحقق في هذه الشجرة والبيئة)

- **قراءة كود:** `src/proxy.ts` · `src/lib/requireAuth.ts` · الحُرّاس السبعة (`ssrfGuard` · `csrfGuard` · `rateLimit` · `tokenEncryption` · `piiGuard` · `bodyGuard` · `toolGuard`) · رأس `llmTransport.ts` · بنية/استيرادات `agentEngine.ts` وكتلته 218–345 · `tenantPolicy` و`workspaceQuotas` (رؤوسهما) · سطح المصادقة (رؤوس ملفاته).
- **ترحيلات قُرئت سطرًا بسطر:** `20261203000000_init_schema.sql` (الجداول الثلاثة + RLS + revoke) وبدايتا `harden_rls_and_owner_token` و`atomic_session_sync` — انظر تدرّج §3.5.
- **تشغيل حي محلي:** `npm ci` · `npm audit` (0) · `lint` (0) · `typecheck` (0) · `next build` (نجح) · Vitest كامل 3220/3220 + تغطية · Python 544 · إعادة طازجة هدفية 186/186 · بوابات `precommit/theories/capability/env/secret/readiness`.
- **حصر آلي طازج:** عدّات `any/eval/dangerouslySetInnerHTML/TODO/console.log/redirect:'error'` · حصر استدعاءات الحارس الموحّد على 42 ملفًا (§4.1) · حصر RLS على 22 ترحيلًا (§3.5).

### بقي غير متحقق (خارج نطاق الفحص — لا يُستنتج منه شيء)

- **الإنتاج الحي:** لم يُفحص `celasay.vercel.app` فعليًا (لا خروج شبكي للمضيف من الحاوية) — `productionPass` و`postDeployVerify` يحتاجان مفاتيح. لذا فالحكم «مرشح للإنتاج» استنتاجٌ من البوابات المحلية وقراءة الإعدادات، لا نتيجة قياس حي.
- **الخدمات الحية:** Supabase (بما فيه هل طُبّقت الترحيلات الـ22 فعلًا على القاعدة) · Redis/Upstash · OAuth حقيقية (Google/GitHub/Notion/Linear/Dropbox) · مزودو النماذج الحقيقيون — كلها مُحاكاة في الاختبارات فقط.
- **E2E:** لا Chromium محليًا — يُشغَّل في CI فقط.
- **الأداء والحمل:** لم يُقَس زمن استجابة حي تحت ضغط — البنشمارك المحلي (60 حالة) يعطي hybrid 47/60 (من تدقيق سابق، لم يُعَد تشغيله هنا).
- **GitHub الحية:** قواعد حماية `main` لم تُقرأ عبر API في هاتين الجلستين — الحالة من الدستور (2026-12-19).
- **عمق كودي أدق لم يُنفَّذ:** تدقيق أن كل فرع داخل كل handler يمر بالحارس قبل المعالجة (الحصر على مستوى الملف — §4.1) · مضمون كل عبارات `GRANT` سطرًا بسطر (§3.5) · أن كل نداء `fetch` صادر — بلا استثناء — يحمل `redirect:'error'` (العدّ على مستوى الأسطر) · سلوك النماذج وتوفر معرفاتها مستقبلًا.
- **اختراق خارجي (pentest):** لم يُجرَ — وغياب ملاحظة حرجة في نطاق §0 لا يعادل شهادة أمان.

---

## 10) الخلاصة

نظام Celasay — كما أُعيد بناؤه من الكود — هو **مساحة عمل ذكاء اصطناعي خاصة مُصمَّمة بصرامة أمنية نادرة**: مصادقة إلزامية fail-closed، قاعدة بيانات مغلقة افتراضيًا، دفاعات SSRF/CSRF/PII/حقن مُثبتة بالكود لا بالوثائق، واختبارات 3220/3220 خضراء مع تغطية فوق العتبات وبناء نظيف بلا ثغرات معروفة **في التبعيات المقاسة محليًا**.

أكبر مخاطر النظام ليست أمنية بل **هندسية**: ملفات إله ضخمة ترفع كلفة التغيير، وMaker–Checker غائب، ومساران ميتان مؤقتًا (planCard · workspaceQuotas). كلها معلنة بصدق في الدستور والكود — وهذه الشفافية نفسها دليل نضج.

**الحكم النهائي: 🟡 مرشح للإنتاج مع فحوص حية غير منفذة — البوابات المحلية كلها خضراء والتصميم متماسك، ولا يُرفع وصف «جاهز للإنتاج» إلا بعد الفحوص الحية في §9؛ ولا يُدَّعى انعدام الثغرات من اختبارات محلية ومحاكاة وحدهما.**

---

## 11) ملحق التنفيذ — 2026-12-24 (بأمر صريح بالتنفيذ وسدّ الفجوات)

نُفِّذت الشرائح التالية فعليًا في هذه الجلسة، كلٌّ بتحقق كامل قبل التالية (lint/tsc/targeted/full/build). لم تُستخدم أي تبعية خارجية جديدة — كل الإغلاقات بأدوات المشروع الداخلية ومكدّسه مفتوح المصدر الحالي:

| الشريحة | ما أُغلق | التحقق المقاس |
|---|---|---|
| Phase 1: استخراج سياسة الأخطاء | `sanitizeFallbackReason` + `isRetryableAutoProviderError` + `autoAttemptTimeout` نُقلت حرفيًا من `agentEngine.ts` (222–280) إلى `src/lib/agentErrorPolicy.ts` (66 سطرًا) مع إعادة تصدير من المحرك؛ `agentEngine.ts` صار 3089 سطرًا | diff بايت-مطابق: سطر واحد مختلف فقط (`export` المضافة) · `tests/agentErrorPolicy.test.ts` ‏15/15 (هوية مرجعية `toBe` + جداول سلوك) · lint/tsc = 0 |
| G5: logger مهيكل | `src/lib/structuredLog.ts` (`logStructuredEvent`) صارت نقطة العبور الوحيدة؛ `api/vercel/route.ts` بلا `console.log` مباشر (نفس حمولة JSON بسطر واحد) | `tests/structuredLog.test.ts` ‏3/3 (منها حالة حقول دائرية لا تُسقط الطلب) · `console.log` الإنتاجي الوحيد الآن داخل الـlogger |
| G8: تدقيق الحارس فرعًا فرعًا | `auth/mfa`: الدالتان GET/POST تستدعيان `context()` المشتركة التي تستدعي `requireUser` (سطر 17؛ الاستخدامان 80 و156) ✔ · `supabase/purge`: الـPOST محمي عبر `guardWriteRequest`+`requireUser`؛ الـGET يرجع علمًا ثنائيًا فقط (`enabled`) بلا بيانات — مقصود وموثق، ليس فجوة ✔ · بقية الملفات: handlers ≤ guardCalls | حصر آلي لكل الـ42 ملفًا + قراءة الموضعين المُعلَّمين |
| G9: تدقيق `GRANT` سطرًا بسطر | كل الـ21 عبارة `GRANT` في الترحيلات إلى `service_role` حصريًا؛ صفر منح لـ`anon`/`authenticated`/`PUBLIC` | حصر كامل معروض في الجلسة (21/21) |
| G10: تدقيق `fetch` الصادر | 135 موضع `fetch(`؛ الـ53 بلا `redirect:` كلها نداءات متصفح same-origin بصيغة نسبية (`/api/…`) — صفر عناوين مطلقة؛ نداءات الخادم الصادرة كلها بـ`redirect:'error'` قربها | تصنيف آلي كامل (relative=53، absolute=0)؛ لا تغيير كود: فرض `redirect:'error'` على نداءات العميل الأولى-الطرف قد يكسر تدفقات OAuth |
| G2ب: صدق نص الدستور | `AGENT_CONSTITUTION.md` الأسطر 108–111 و139 تقول صراحة «Maker–Checker غير منفّذة — لا تُنسب إلى النظام» — النص صادق أصلًا، فلا تعديل لازم | قراءة مباشرة |
| G11/G12 جزئيًا: تحديث أرقام حية | بعد إضافة ملفي اختبار صار العدّ الصحيح 222 ملفًا؛ أُعيد توليد القطع المشتقة بأداة المشروع نفسها (`tools/precommit.mjs`: كتلة README، `nexusMap.json`، `STATE-DOSSIER`، `hikmah.json`) وصحّح صف التقييم في `AGENT-SYSTEM-REVIEW-2027.md` (2448 معلنة في 222 ملفًا بمنهجية readinessScore)؛ وأُعيد توليد بصمة تقرير retrieval المجمد (تغيّر سطر `sha256` فقط، مقاييس hit@12 مطابقة) | `gateCoverage` + `repoConsistency` + `liveDocNumbers` خضراء بعد التوليد |

**ما بقي مفتوحًا صراحة (لم يُغلق ولم يُدَّعَ إغلاقه):** بقية شرائح G1 للملفات الكبيرة (`page.tsx` وبقية عناقيد `agentEngine.ts` — أُغلقت شريحتا `localLearningLoop.ts` و`systemSnapshot.ts` أدناه)؛ تحديث CHANGELOG من GitHub (أُغلق لاحقًا — انظر قسم G11 أدناه)؛ G13 موافقات `main` البشرية (قرار مالك)؛ وG14 كل الفحوص الحية (Vercel/Supabase/Redis/OAuth/نماذج/E2E/حمل/pentest). وبقاء الحكم: **مرشح للإنتاج — فحوص حية غير منفذة**.

---

### G7 + G6 (تنفيذ لاحق في اليوم نفسه)

- **G7 — توحيد `canonicalJson`:** أثبت اختبار تكافؤ (قبل التوحيد) تطابق النسختين على مدونة JSON-safe من 27 حالة، ووثّق الاختلافين خارجها (إسقاط مقابل تصفير قيم `undefined`/الدوال، و`undefined` العلوي). وحُّدت الدلالة الحاملة للتوقيع (سابقًا في `evidenceProvenance`) في `src/lib/canonicalJson.ts`، وحُذفت النسختان المحليتان من `agentEngine.ts` و`evidenceProvenance.ts` مع إعادة تصدير من المحرك. الاختبار النهائي `tests/canonicalJsonParity.test.ts` (4) يثبت الهوية والتكافؤ مع الخوارزمية القديمة كمرجع على مجال JSON والدلالة الموحدة على الحالات الحدية؛ خضرة `evidenceDecision`/`cryptoInventoryAndRotation` تثبت عدم كسر أي توقيع.
- **G6 — إغلاق TOCTOU بـIP-pinning (وحدات Node المدمجة فقط، صفر تبعيات):** أُضيف `pinnedHttpsFetch` في `ssrfGuard.ts`: حلٌّ واحد بـ`node:dns` مع رفض أي جواب محظور (`isPinnedAddressBlocked`: الخاص/الحلقي/link-local/CGNAT/البث/التوثيق/NAT64 + رفض صيغ mapped/compatible + بوابة شكل fail-closed)، ثم تثبيت المجموعة في `lookup` مخصص يجيب من الذاكرة فقط (لا استعلام ثانٍ عند فتح المقبس) مع حفظ SNI وHost الأصليين ودلالة `redirect:'error'`. وُصِّل بمسارَي خروج الـLLM ذوي العنوان المحدد من العميل فقط (`llmTransport.postJsonCompletion` ومسار البث في `agentEngine` عند `isCustomBaseUrl`)؛ عناوين المزودين الثابتة والموصلات (أصول ثابتة في الكود) تبقى على `fetch` العالمي — حدود موثقة لا ادعاء شمول. الاختبارات `tests/pinnedFetch.test.ts` (13) تغطي الحظر شاملًا mapped، ومحاكاة Rebinding بعدّاد استدعاءات DNS (=1)، وحفظ SNI/Host، وسلوك المقبس الفعلي فوق خادم HTTP محلي (جسم/بث/redirect/abort).

### G4 (تنفيذ لاحق في اليوم نفسه) — عقد استرداد/تحرير الحصص

- **G4 — عقد refund/release لـ`workspaceQuotas` (المانع الموثق منذ شريحة 2A):** الفحص أظهر آليتين منفصلتين: `enforceRateLimit` الحي في `api/agent/route.ts` (حارس إساءة بلا بدائية استرداد في Upstash sliding-window — لم يُمسّ)، و`workspace_quotas` غير الموصولة المصممة أصلًا لهذا العقد. تُنفّذ ترحيلة 23 الجديدة `20261224000000_workspace_quota_reservations.sql`: دفتر `workspace_quota_reservations` بمفتاح `request_id` وحالة أحادية الاتجاه `consumed→released` (مع اتساق `released_at` إلزامي)، ودالتا `reserve_workspace_quota`/`release_workspace_quota` بنفس قفل `pg_advisory_xact_lock` وترتيب الأقفال في `consume` وEXECUTE لـ`service_role` وحده وRLS بلا سياسات. العقد المدقق: إعادة `reserve` بالمفتاح والمعاملات نفسها لا تخصم ثانية (`reservation_replayed`)؛ `release` الثاني no-op آمن بـ`quota_released=false`؛ مفتاح مجهول يفشل P0012 ولا يمنح ائتمانًا أبدًا؛ إعادة استخدام بمعاملات مختلفة P0013؛ مفتاح محرر نهائي لا يُحجز مجددًا P0014؛ و`consume` القائمة لم تُلمس. عميل TS (`reserveWorkspaceQuota`/`releaseWorkspaceQuota` في `workspaceQuotas.ts`) بنفس انضباط SQLSTATE وعدم تسريب رسائل المنبع، وغلاف `runWithQuotaReservation` (`quotaReservation.ts`) يحرر في `catch` عند فشل المزود أو المهلة أو الإلغاء، وفشل التحرير نفسه يُسجَّل عبر `structuredLog` بالمفردات المغلقة فقط (بلا معرّف مستخدم) دون إخفاء الخطأ الأصلي. الاختبارات: `workspaceQuotasSql` (33 على PGlite حقيقي، منها 12 لـG4)، `workspaceQuotas` (23 محاكاة fetch موسومة)، `quotaReservation` (11: نجاح يحتفظ بالخصم، فشل/مهلة/إلغاء يحرر، توازٍ بنفس المفتاح يرد مرة واحدة، فشل تحرير يُسجَّل ولا يخفي). **حدود صادقة:** العقد مُختبر محليًا فقط ولم يُطبَّق على Supabase الحي، وغير موصول بأي مسار حي لأن سياسة إنشاء صفوف الحصص وحدودها قرار Provisioning للمالك لم يُتّخذ بعد — التوصيل شريحة لاحقة بقرار صريح، لا افتراض مُخترع.

### G3 (تنفيذ لاحق في اليوم نفسه) — حسم مسار `planCard`

- **G3 — قرار الحسم: السيناريو (أ) ميزة حية مكتملة خلف علم، لا كود ميت.** الفحص الشامل أظهر شريحة عمودية كاملة ومختبرة: اقتراح خطة بلا تنفيذ (`planOnly`)، بصمة نسخة (`planFingerprint`/`approvePlan`)، تنفيذ خطوات معتمدة حصرًا بصفر تنفيذ عند أي اختلاف، بطاقة UI بحالات pending/approved/stale وحذف خطوات، وإعلان العلم للعميل عبر `/api/health` — مع بقاء المسار القديم حرفيًا عند الإطفاء (مثبت باختبارات Route والمحرك معًا). الحذف كان سيدمر بوابة الاعتماد البشري هذه، فحُسمت بالتثبيت والتحصين بدل الإزالة: (1) عقد شكل صارم موحد `sanitizePlanSteps`/`isPlanStep` في `planVerifier.ts` تُعقّم به الصفحة خطواتِ الشبكة قبل أي عرض أو بصمة (عنصر مشوه واحد يُسقط الخطة كلها، مِرآةً لصرامة `readApprovedSteps` في الـRoute الذي يشترط أيضًا `toolName ∈ LOOP_TOOLS`)؛ (2) عرض دفاعي في `PlanApprovalCard` يُصفّي المدخلات المشوهة ويُصرّح بحالة «لا خطوات» بدل الانهيار؛ (3) توثيق العلم `CELASAY_PLAN_CARD` في `.env.example` (كان غير قابل للاكتشاف تشغيليًا)؛ (4) توضيح دستوري في المادة 6 بأن بطاقة الخطة بوابةُ اعتمادٍ **بشري** متميزة عن Maker–Checker الغائبة نصًا — لا تُنسب إليها. الاختبارات +12 (تعقيم 6، بطاقة دفاعية 4، حدّ Route بمدخلات مشوهة/أداة خارج السجل 2). **يبقى العلم مطفأً افتراضيًا**؛ تفعيله في بيئة حية قرار تشغيلي للمالك، والآن كلا المسارين مثبتان بالاختبارات فلا غموض متبقٍّ.

### G2a (تنفيذ لاحق في اليوم نفسه) — بوابة Maker–Checker

- **G2a — بوابة Maker–Checker مغلقة الأمان (`src/lib/makerChecker.ts`، صفر تبعيات):** الفحص الدستوري والتقني حدّد «العالي الخطورة» بقاعدة الكود الواحدة القائمة `contractRequiresApproval` (عقد `MUTATION_CRITICAL` أو `requiresApproval:true`) — مع إثبات صادق: كل أدوات الحلقة الحالية `READ_ONLY` مشتقة، فلا أداة حرجة اليوم. بُنيت البوابة fail-closed: مدقق ثانٍ مستقل (نداء نموذج منفصل بموجه نظامي خاص وعقد حكم JSON صارم) يراجع حمولة مقنّنة بـ`canonicalJson` مربوطة ببصمة SHA-256 يعيد المدقق ترديدها — فلا اعتماد إلا على الحمولة نفسها التي ستُنفَّذ (سدّ TOCTOU). كل شكٍّ يحظر بصفر تنفيذ: رفض (`checker-rejected`)، تشويه (`checker-malformed`)، اختلاف بصمة (`fingerprint-mismatch`)، عطل/غياب (`checker-unavailable`)، مهلة 8 ثوانٍ (`checker-timeout`)، وحمولة غير قابلة للتقنين (`payload-unserializable`) — وكل حظر يُسجَّل عبر `structuredLog` باسم الأداة والمستوى وبادئة بصمة فقط، بلا محتوى معاملات وبلا معرّفات. وُصّلت في مسارَي المحرك (التفاعلي والخطوات المعتمدة) عند نقطة ما قبل `spec.run` مباشرة، **مفعّلة افتراضيًا** مع مفتاح إيقاف صريح وحيد `CELASAY_MAKER_CHECKER=off` (موثق في `.env.example` ومعلَن في `/api/health`)؛ أول أداة حرجة ترث الحماية تلقائيًا بلا تغيير توصيل. الدستور (المادة 6.2 وجدول المادة 8) حُدّث ليقول «منفّذة» بحدودها المعلنة، وحارس `agentConstitution` انقلب لفرض الصدق بالاتجاهين. الاختبارات: `makerChecker` (19: محفّز، بصمة حتمية، صرامة تحليل، ستة أسباب حظر، مهلة بمدقق معلّق ومحترم للإشارة، عدم تسريب محتوى/أسرار للسجل)، `agentMakerChecker` (3: التوصيل لا يمس الأدوات القرائية أبدًا حتى مع مدقق دائم الرفض). **حدود صادقة:** الإطلاق في المحرك لم يُمارَس بعد ضد أداة حرجة حقيقية — المثبت هو البوابة بكل فروعها بعقود اصطناعية وتوصيلها غير المُغيّر للمسارات القرائية؛ واستقلالية المدقق تعني سياقًا وعقدَ حكمٍ منفصلين، وتنوّع المزود رهن إعدادات النشر.

### G1 — الشريحة الأولى: تفكيك `localLearningLoop.ts` (1753 سطرًا)

- **G1/1 — استخراجات حرفية مع واجهة تصدير:** فُكّك الملف إلى تسع وحدات وحيدة المسؤولية بحدٍّ أقصى 400 سطر: `localLearningTypes` (الأنواع/الثوابت المشتركة، ورقية بلا أي استيراد شقيق)، `localLearningGuards` (اعتراض الشبكة الفعلي + مسح التسريب الحسّاس وتدقيق العينات)، `localExemplarMemory`، `localTaskClassification`، `localArithmetic`، `localLearningReward`، `localAlgorithmicTurn` (الدورة المتكاملة + قبول المستخدم)، `localTrainingBatch` (تنسيق الدفعة + عزل holdout الرباعي)، `localSpecialistBenchmark` (قياس لكل فئة + تدريب/تقييم). الأصلي صار Facade من 92 سطرًا يعيد تصدير **التصديرات الـ41 نفسها** (مثبت آليًا بمقارنة أسماء التصديرات قبل/بعد: تطابق تام، صفر كسر لأي مستورِد)؛ وكل سطر من جسم الأصلي موجود حرفيًا في الوحدات الجديدة (مقارنة multiset بلا أي سطر مفقود) — نقل بلا أي تغيير سلوك، والاعتماديات بين الوحدات أحادية الاتجاه نحو الأنواع الورقية فلا دورات. البوابات حتى الآن: typecheck/lint نظيفان ومجموعات `localLearningLoop` و`localTaskCompletionBenchmark` و`agentLoop` خضراء (43 اختبارًا) قبل التشغيل الكامل.

### G1 — الشريحة الثانية: تفكيك `systemSnapshot.ts` (1526 سطرًا)

- **G1/2 — استخراجات حرفية خلف واجهة تصدير (إعادة هيكلة صِرفة، صفر تغيير سلوك):** فُكّك الملف إلى ثماني وحدات وحيدة المسؤولية كلٌّ منها ≤431 سطرًا باعتماديات أحادية الاتجاه نحو الأنواع الورقية فلا دورات: `snapshotTypes` (299: كل أنواع المدخلات/المخرجات، ورقية بلا استيرادات شقيقة)، `snapshotHelpers` (71: الحتميات `stableJsonValue`/`cyrb53`/`comparisonFingerprint`/`parseMs`/`cmpStr`/`isRecord`/`strOrNull`/`nonEmpty`/`derivedProvenance`)، `snapshotSanitize` (326: تعقيم المدخلات غير الموثوقة)، `snapshotIdentity` (82: حدود العينة واشتقاق الهوية)، `snapshotPolicy` (120: بصمتا السجل/العدّ + حلّ صدق سجل السياسات `resolvePolicyRegistry`)، `snapshotSources` (189: نضارة المصادر + التحقق من إثبات الجرد + التعارضات)، `snapshotCapabilities` (431: تقييم سجلات الأدلة واشتقاق حالة كل قدرة)، `snapshotAggregate` (148: المجمّع الرئيسي الرشيق ينسيق الأقسام الأربعة المستخرجة بنفس الترتيب الأصلي مع تمرير المتراكمات المشتركة (`unknowns`/`blindSpots`/`conflicts`) كوسائط صريحة ونتائج مرجعة — الأجسام حرفية، والتوقيعات/التمرير فقط ما تغيّر). الأصلي صار Facade من 77 سطرًا يعيد تصدير **التصديرات الـ32 نفسها** (مثبت آليًا: مقارنة أسماء التصديرات قبل/بعد تطابق تام 32/32؛ والمستورِد الوحيد `tests/systemSnapshot.test.ts` بلا أي تعديل). مقارنة multiset لأسطر الأصل أظهرت 13 سطرًا فقط «مفقودًا» وكلها توقيعات دُوّال/أنواع داخلية اكتسبت بادئة `export` اللازمة للعبور بين الوحدات — لا سطر محتوى مفقود ولا منطق متغير. التحقق: lint 0 (أُزيل استيراد `SubsystemState` غير المستعمل الزائد)، typecheck 0، `tests/systemSnapshot` ‏47/47، ثم التشغيل الكامل وإعادة توليد القطع المشتقة وبناء الإنتاج في نهاية الشريحة.

### G11 + إغلاق الدفعة حيًّا (تنفيذ لاحق في اليوم نفسه، بعد دمج PR #296)

- **G11 — مزامنة `CHANGELOG.md` مع GitHub:** أُضيفت إدخالات الـ38 PR المدمجة بعد #246 (حتى #296) مجمّعةً بالتواريخ (2026-12-18 ← 2026-12-24) في قسم `[Unreleased]` — لا وسوم إصدار جديدة منذ `v0.1.1` (`e16d45f`) فلا قسم إصدار جديد — وحُدّث Provenance إلى 270. التحقق الحرفي: `npm run changelog:check` ‏270 إدخالًا وبنية سليمة، ومع `--network`: «GitHub reports 270 merged PRs, file lists 270» — تطابق تام، صفر فجوة.
- **إغلاق حي للدفعة كلها (G13/G14) بعد الدمج:** دمج المالك PR #296 بصيغة Squash (`e4375ff`) متجاوزًا قاعدة التوقيعات بصلاحية المالك الإدارية؛ ونجحت على الالتزام المدمج سيرُ أعمال `Deploy production` و`Post-deploy verify` وCI وCodeQL، وقُرئ `/api/health` حيًّا على الإنتاج فطابق `commitSha` التزامَ الدمج وأظهر `makerCheckerEnabled: true`؛ وطُبّقت الترحيلة 23 على مشروع الإنتاج `fjvwinhmqrgpegcpkwwb` وتحقّق المالك بمخرجات SQL من وجود الجدول والدالتين `reserve/release_workspace_quota` بصلاحية تنفيذ لـ`service_role` وحده وتسجيل `20261224000000` في `schema_migrations`. بهذا أُغلق G13 (قواعد `main` الفعالة أصلًا) وG14 (الفحوص الحية) بالقياس المباشر لا بالادعاء. ما بقي بعد هذا القسم: بقية شرائح G1 (`page.tsx` وعناقيد `agentEngine.ts`) كجولة هندسية مستقلة لاحقة، وقرارات مالك تشغيلية (تفعيل `CELASAY_PLAN_CARD=on`، سياسة حدود الحصص، تهيئة موصلات Notion/Linear/Dropbox) لم تُنفّذ ولم تُدَّعَ.

### UI-1 — تبسيط الواجهة الأمامية بنمط Manus الهادئ (الشريحة الأولى)

- **UI-1 — تخفيف كثافة الغلاف البصري دون أي تغيير سلوك أو نصوص مثبتة بالاختبارات:** في `AgentChatPanel` (وضع البداية): صُغّر شعار البطل من 25rem إلى 11rem، وأُزيلت الزخرفة المدارية بين الشعار والعنوان، وضُبط إيقاع العنوان، ووسُط البطل عموديًا في منطقة التمرير (تركيز بصري واحد كنمط Manus بدل شعار ضخم أعلى الصفحة)، وأُخفيت شارة المستودع/الفرع في وضع البداية (تبقى داخل المحادثة حيث لها معنى سياقي). في `Sidebar`: أُزيلت بطاقة الجلسة النشطة المكررة لشارة المحادثة، واستُبدلت شارة عدّاد الموصلات بنصٍّ هادئ، وحُذفت نقاط النبض الزخرفية، وكُثّف إيقاع التنقل (`py-2.5` ← `py-1.5`). كل الأزرار والأسماء الميسّرة والhandlers كما هي — التغيير بصري حِرفي. التحقق: lint/typecheck‏ 0، و`launcherUI`+`workspaceUi`+`appShell` ‏49/49، ثم المجموعة الكاملة وبناء الإنتاج في نهاية الشريحة. شرائح لاحقة ممكنة (إعادة تموضع المُدخِل أسفل العنوان مباشرة، وتجميع التنقل الثانوي) تُنفّذ كلٌّ منها بجولة مستقلة بعد معاينة المالك.

*أُنتج هذا التقرير بالهندسة العكسية من الشجرة الحية في 2026-12-24 (نسخة نهائية مصححة في اليوم نفسه بعد المراجعة، وملحق تنفيذ لاحق في اليوم نفسه) — كل رقم فيه ناتج أمر شُغِّل، وكل ادعاء مربوط بملف أو موسوم صراحةً بحدود تحققه.*
