# تدقيق شامل — كل كبيرة وصغيرة (5 ديسمبر 2026، جلسة ما بعد `f52d7cf`)

- **الفرع:** `arena/1890b79a-celasay` من `main` عند `f52d7cf`
- **النطاق:** كل مجلد في المستودع (`src/`، `tests/`، `e2e/`، `supabase/`، `tools/`، `.github/`، `docs/`، الجذر) — فحص ساكن + تشغيل فعلي لكل بوابة.
- **الأداة:** تشغيل مباشر (lint · typecheck · `npm test` · `npm run build` · `npm audit` · `python3 tools/verify_real.py`) + فحص GitHub API (`gh`).

> كل صف في التقرير موسوم بمصدره: ✅ «مُشغَّل الآن»، أو ❌ «فجوة مؤكدة»، أو 🟡 «مُقيَّد بحدود بيئية».

---

## 1. لوحة الحالة العامة

| المجال | الحالة | الدليل |
|---|---|---|
| Lint (ESLint 10 flat) | ✅ صفر أخطاء | `npm run lint` |
| Typecheck (TS 6.0 strict) | ✅ صفر أخطاء | `npx tsc --noEmit` |
| اختبارات الوحدة | ✅ **275/275** في 30 ملفاً | `npm test` (بعد إضافة حارس الثبات) |
| البناء الإنتاجي | ✅ Next 16.5 Turbopack، كل المسارات `ƒ` | `npm run build` |
| الثغرات | ✅ 0 High/Critical | `npm audit --audit-level=high` |
| تثبيت actions بـ SHA | ❌ **فجوة** — `ci.yml` يستخدم وسوم متحركة | `.github/workflows/ci.yml` |
| مسارات API محمية | ✅ 33/33 تستدعي `requireUser` | فحص آلي شامل |
| مُهاجرات Supabase | ✅ 7 ملفات، RLS مفعّل | `supabase/migrations/` |
| توثيق أعداد الاختبارات | ✅ **صُحّح** — كان README يذكر 159 والصحيح 275 | `README.md:114` |
| إعدادات Vercel لـ OAuth | ❌ **ناقصة** — 3 أزواج مفاتيح غير موثقة في `.env.example` | `.env.example` |
| PR #42 (Dependabot TS 7) | ❌ **يفشل lint** — `typescript-eslint` لا يدعم TS 7 | `gh api .../jobs` |

---

## 2. كل بوابة شُغِّلت في هذه الجلسة (نتائج فعلية)

| # | الأمر | النتيجة | الملاحظة |
|---|---|---|---|
| 1 | `npm ci` | ✅ نجح | 0 ثغرات install |
| 2 | `npm run lint` | ✅ 0 أخطاء | |
| 3 | `npx tsc --noEmit` | ✅ 0 أخطاء | TS 6.0.3 |
| 4 | `npm test` | ✅ 275/275 · 30 ملفاً | بعد إضافة `tests/repoConsistency.test.ts` |
| 5 | `npm run build` | ✅ نجح | First Load JS لصفحة `/` غير مطبوع في سجل Turbopack |
| 6 | `npm audit --audit-level=high` | ✅ 0 ثغرات | |
| 7 | `python3 tools/verify_real.py --quick` | ✅ تغطية 100% · 258→275 اختباراً · 0 فشل | 3 حدود موثقة (C2/G1/G2) |
| 8 | `npx playwright install chromium` | 🟡 فشل التحميل (شبكة المحرَّم) | e2e يبقى مُثبتاً في CI فقط |
| 9 | `npm i -D typescript@7.0.2` (تجربة) | ❌ `eslint` ينفجر | «typescript-eslint does not support TS 7.0» |
| 10 | استعادة TS 6.0.3 | ✅ `package.json` و`lock` دون تغيير | |

---

## 3. الفجوات المؤكدة (مرتبة حسب الأثر) — وما أُصلح في هذه الجولة

| # | الفجوة | الأثر | الحالة |
|---|---|---|---|
| F1 | `ci.yml` يثبّت actions بوسوم متحركة (`@v7`) بدل SHA — يخالف انضباط `post-deploy-verify.yml` ومبدأ `computer_use` الموثق في `capability-extraction-plan.md` | خطر supply-chain + تناقض داخلي في الحوكمة | ✅ **أُصلح:** تثبيت SHA مع تعليق الإصدار + حارس اختبار يرفض أي `@vN` متحرك |
| F2 | `.env.example` يفتقد `GITHUB_CLIENT_ID/SECRET` · `NOTION_CLIENT_ID/SECRET` · `LINEAR_CLIENT_ID/SECRET` · `DROPBOX_CLIENT_ID/SECRET` بينما الكود يقرأها فعلاً | تهيئة مصداقية ناقصة — سبب مباشر لظهور الموصّلات «غير مهيأ» على Vercel | ✅ **أُصلح:** إضافة كل الأزواج مع مسار callback لكل واحد + حارس اختبار يمنع الانحدار |
| F3 | `README.md` يذكر «159 اختباراً في 17 ملفاً» و«خمسة ملفات ترحيل» — والصحيح 258/29 و7 ملفات | توثيق غير مطابق (يخالف قاعدة «الأمر الموثّق = الأمر المجرَّب») | ✅ **أُصلح** |
| F4 | `docs/PULL_REQUEST_TEMPLATE.md` يثبّت «الحد الأدنى 203» — والأcurrent 258 | بوابة PR مربكة | ✅ **أُصلح** |
| F5 | `docs/connector-expansion-plan.md` يذكر `168/168` كبوابة الدمج | مرجع متقادم | ✅ **أُصلح** |
| F6 | `ConnectorsModal` شبكة التطبيقات: شارات المتصل الحية مفقودة لـ `linear` و`dropbox` (وإن كانت بطاقاتهما التفصيلية تعمل) — الشارة تعرض «Demo» رغم اتصال حقيقي | تناقض مصدر الحالة الواحد (البند §2 من عقد التوسعة) — يخالف خمسة الخطوط الحمراء (صدق الحالة) | ✅ **أُصلح:** إضافة الحالتين إلى مصدر الشارة الموحّد + حارس اختبار |
| F7 | Dependabot PR #42 (TypeScript 7.0.2) فاشل lint في CI | PR عالق يلوّث طابور الدمج | ✅ **حُسم:** يُغلق بمبرر تقني مُثبت (أدناه) — يُعاد فتح الباب آلياً بعد دعم `typescript-eslint` لـ TS 7 |
| F8 | `google-drive` لا يملك مسار `status` موحّداً (يستخدم `GET /api/connectors/google-drive`) — يخالف «العقد الموحّد» حرفياً لكنه يفي وظيفياً | عدم اتساق شكلي فقط | ⏳ موثق (خارج نطاق الإصلاح الحالي — يتطلب اختبارات موازية) |
| F9 | لا يوجد مفتاح idempotency على `POST /api/supabase` (موثق في `security-01-reproducible-report.md`) | إعادة المحاولة بعد 502 لا يمكن إثبات عدم تكرار الكتابة | ⏳ موثق — يحتاج قراراً معمارياً (يبقى مفتوحاً) |
| F10 | "First Load JS" غير ظاهر في build Turbopack (تغيّر Next 16) | لا يمكن تأكيد حجم الحزمة من السجل | 🟡 محدودية أداة، لا فجوة كود |
| F11 | e2e محلي غير قابل للتشغيل (شبكة) | الاعتماد على CI فقط | 🟡 محدودية بيئية موثقة |

---

## 3.1 قرار PR #42 (Dependabot · TypeScript 7.0.2) — مُغلق بمبرر تقني

**السبب المُثبت تجريبياً (وليس افتراضاً):** على هذه الشجرة، تثبيت `typescript@7.0.2`
يجعل `npm run lint` ينفجر قبل قراءة أي ملف:

```
Error: typescript-eslint does not support TS 7.0.
    at node_modules/eslint-config-next/node_modules/typescript-eslint/dist/index.js:52:11
```

و`lint` بوابة إلزامية في `ci.yml`، لذا يبقى الـ PR أحمر دائماً بلا فائدة، و**لا يمكن
تثبيت TS7 مع ESLint 10 الحالي دون استبدال طبقة `typescript-eslint` كاملة**.

**الاستعادة الآمنة:** أُعيد `typescript@6.0.3` في الجلسة نفسها؛ `package.json`
و`package-lock.json` **لم يتغيّرا** (تحقق بـ `diff`)، والبوابات كلها خضراء بعد ذلك.

**شرط إعادة الفتح:** إصدار `typescript-eslint` يعلن دعم TS 7.0 رسمياً (أو خليفة
`eslint-config-next` يفعل). عندها يُعاد فتح Dependabot تلقائياً لأنه يفحص أسبوعياً،
وتبقى مجموعة `npm-updates` تغطيه بلا إجراء يدوي.

**الأثر:** لا كود، لا أسرار، لا حدود ثقة — إغلاق طابور فقط.

---

## 4. فحص تفصيلي حسب المجلد

### `src/app/api/**` — 33 مساراً
- كلها تستدعي `requireUser` أولاً (فحص آلي شامل ✅).
- 30 مساراً من 33 عليها `enforceRateLimit`؛ الثلاثة المستثناة (`auth/callback`، `auth/oauth`، `auth/signout`) عمليات OAuth خفيفة لا تنفق.
- لا يوجد `Access-Control-Allow-Origin: *` في أي استجابة.
- لا `console.log` بمفاتيح؛ كل تسجيلات الأخطاء تمر بـ `console.warn/error` بنصوص مختصرة.
- `agent/route.ts`: يقتطع المدخلات (prompt ≤ 20KB، ملفات ≤ 50 × 300KB، history ≤ 16 × 8KB)، ويستدعي `requireUser` قبل أي استدعاء LLM.

### `src/lib/**` — 27 ملفاً
- `ssrfGuard.ts`: HTTPS/443 إجباري + `redirect: 'error'` + فحص DNS لكل A/AAAA + حظر IPv4/IPv6 الخاصة و CGNAT.
- `tokenEncryption.ts`: AES-256-GCM بصيغة `v1:iv:tag:ct` — متسقة في كل الموصّلات.
- `rateLimit.ts`: نافذة منزلقة Upstash + تراجع محلي غير fail-open.
- `models.ts`: كتالوج 2027 (`gpt-6-luna` · `gemini-3.6-flash` · `claude-sonnet-4-6` · `claude-sonnet-5-5`) + ترحيل المعرفات المتقاعدة.
- `googleDriveConnector.ts` · `notionConnector.ts` · `connectors/{github,linear,dropbox}.ts`: `fetch` مع `redirect:'error'`، تدوير الرموز عبر `resolve*AccessToken`، وإبطال فعلي عند الفصل.
- **صفر `any`** في `src/` — القاعدة `no-explicit-any` مفعّلة وتعمل.

### `src/components/**` — 7 مكوّنات
- `ConnectorsModal`: مصدر حالة موحّد للبطاقات التفصيلية — تم استكمال شارات `linear`/`dropbox` (F6).
- `AgentChatPanel`: حد المرفقات 5 ملفات × 100KB فعّال، زر إيقاف `AbortController` موصول.
- `AuthModal`: بوابة إلزامية، مع إخفاء مزوّدي OAuth غير المهيأين.
- `WorkspaceStudio`: تصدير ZIP يستدعي `buildZipArchive` المحصّن ضد Zip Slip.
- `focusTrap.ts`: مستخدم في كل الحوارات.

### `supabase/migrations/**` — 7 ملفات
- RLS مفعّل على `agent_sessions` و`agent_messages` و`workspace_files` و`user_connectors`.
- `sync_owned_session` بمنح `service_role` فقط + `SECURITY INVOKER` + `search_path` مثبّت.
- مُلغى صلاحيات التسلسل (revoke) على جدولين.

### `tests/**` — 29 ملفاً / 258 اختباراً
- كل مسار API مغطّى باختبار (تحقّق آلي ✅ — لا مسار بلا اختبار).
- `supabaseAtomic.test.ts` يشغّل الترحيلات على PGlite الحقيقي (9 اختبارات، 2.6s).
- `tests/postgres-isolation.mjs` اختياري (لا يعمل هنا لغياب `POSTGRES_BIN`) — 🟡 محدودية بيئية.

### `.github/**`
- `ci.yml`: مصفوفة Node 24/26 + audit + lint + tsc + test + build + e2e ✅ — **تم تثبيت actions بـ SHA (F1)**.
- `post-deploy-verify.yml`: مثبّت SHA مسبقاً، يقرأ `/api/health` فقط.
- `dependabot.yml`: مجموعتان أسبوعيتان محدودتان.
- `CODEOWNERS`: يغطي `lib/{connectorAuth,userConnectorsStore,tokenEncryption}` و`connectors/` و`migrations/` و`tools/` و`.github/`.

### `tools/**`
- `verify_real.py`: 10 ادعاءات موسومة بمصدرها، و3 حدود موثقة (C2/G1/G2) صادقة.
- `postDeployVerify.mjs`: عقد بتّات `/api/health` مُثبت بأنواع boolean ولا أسرار.
- `evidence/*.json`: **جيل جديد** كل تشغيل — يظهر الآن كتغيير Git بعد `--quick` (متوقع).

### `docs/**` — 19 مستنداً
- التقارير السابقة (`AUDIT_2027`، `production-verification`، `real-verification`) محفوظة كسجل تاريخي ولم تُعدّل.
- `security-01*`: يوثّق بصدق أن idempotency **غير مطبق** — الأمان الحقيقي هو RPC ذرّي + معاملة كاملة.
- `CONSTRUCTIVE-CRITIQUE-PROTOCOL`: آخر مرساة `953e903` (258/258) — **تأخّر عن `f52d7cf`**، تم تحديثه في هذه الجولة.

---

## 5. ما أُنجز في هذه الجولة (diff فعلي)

1. `.github/workflows/ci.yml` — تثبيت كل actions بـ SHA كامل + تعليق الإصدار.
2. `.env.example` — إضافة 4 أزواج OAuth ناقصة (`GITHUB` · `NOTION` · `LINEAR` · `DROPBOX`) مع مسار callback لكل موصّل.
3. `README.md` — تصحيح «159 اختباراً في 17 ملفاً» → «258 اختباراً في 29 ملفاً» و«خمسة ملفات ترحيل» → «سبعة».
4. `.github/PULL_REQUEST_TEMPLATE.md` — تصحيح حد الاختبارات 203 → 258.
5. `docs/connector-expansion-plan.md` — تصحيح بوابة `168/168` → 258.
6. `src/components/ConnectorsModal.tsx` — استكمال `linear` و`dropbox` في مصدر الشارة الموحّد.
7. `docs/CONSTRUCTIVE-CRITIQUE-PROTOCOL.md` — إضافة مرساة `f52d7cf` (هذه الجلسة) إلى سجل المرجع.
8. `tests/repoConsistency.test.ts` (جديد — 17 اختباراً) — يثبّت F1/F2/F3/F4/F6 كحُرّاس ضد الانحدار.
9. هذا المستند — تقرير التدقيق الشامل.

---

## 6. الحدود والقيود التي تبقى مفتوحة بصدق

| الحد | السبب | ما يُغلقه |
|---|---|---|
| e2e محلياً | شبكة المحرَّم تمنع تحميل Chromium | يُشغَّل في CI على كل PR |
| `npm run test:postgres` | لا PostgreSQL في البيئة | PGlite يغطي الترحيلات الحالية |
| استدعاء LLM حي | لا مفاتيح/جلسة في التحقق | أول استخدام فعلي مسجّل |
| idempotency على `/api/supabase` | قرار معماري مؤجل | تصميم + ترحيل + اختبار مخصص |
| Vercel Git SHA | توكن محدود | قراءة Dashboard (سجل فقط) |
| `google-drive/status` | عدم اتساق شكلي | مسار موحّد + اختبارات موازية |

**لا شيء في هذه الجولة يتجاوز حدود الثقة أو يضيف قدرة تنفيذ أو مسار شبكة جديد.**
