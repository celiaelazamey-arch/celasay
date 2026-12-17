# خارطة طريق موصّلات Cela (`Cela Connectors`) — مرجع صادق للوضع الفعلي

> **بطاقة صدق الوثيقة**
> - **النوع:** خارطة طريق حيّة (مرجع تخطيط وحالة — ليست ختم `EXISTS_VERIFIED` ولا إعلان جاهزية).
> - **آخر قياس:** 2026-12-17 · **المرجع الأساسي:** `main` عند `b353aa56` + التغييرات المنفَّذة على الفرع `arena/c14a0d8c-celasay`.
> - **حماية `README.md`:** لا تستبدل هذه الوثيقة نصّ `README.md` الجذري؛ يُحدَّث فيه فقط قسم الجاهزية الآلي (`<!-- readiness:begin -->`) عبر `node tools/precommit.mjs`.
> - **قاعدة الأرقام:** لا تُثبَّت هنا أعداد اختبارات من نوع `N/N`. للحصول على الأعداد الحالية في أي وقت، شغّل `npm test` و`node tools/readinessScore.mjs --json` و`npm run verify:python` (الحارس: `tests/liveDocNumbers.test.ts`).
> - **مصادر الحقيقة:** الكود الفعلي في `src/app/api/connectors/` و`src/lib/` و`src/components/ConnectorsModal.tsx`، وفحص الإنتاج الحي `GET https://celasay.vercel.app/api/health` (آخر لقطة مسجَّلة: `2026-12-17T11:06:17.133Z` على الالتزام `b353aa56`).

---

## 1) مفاتيح التصنيف

تلتزم كل خانة في هذه الوثيقة بأربع حالات فقط — دون خلط بين وجود الكود وتهيئته على الإنتاج أو دمجه في `main`:

1. **مبني ومفعّل على الإنتاج (`main`):** الكود موجود في `main` (`b353aa56`) ومهيأ على `https://celasay.vercel.app` وفق `/api/health` أو اختبار حي موثّق.
2. **مبني على الفرع (غير مدموج بعد):** موجود على `arena/c14a0d8c-celasay` فقط؛ ولأن `vercel.json` ينشر `celasay.vercel.app` من `main` وحده، فلا يُعدّ فعّالًا على الإنتاج قبل الدمج والنشر والتحقق الحي.
3. **جاهز في الكود (غير مهيأ على الإنتاج):** مسارات OAuth والعقد الموحّد موجودة، لكن متغيرات البيئة المقابلة في Production غير مضبوطة (`false` في `/api/health`).
4. **مخطط / غير مبني:** غير منفَّذ بعد في الكود أو يقتصر على نموذج محلي/محاكاة.

---

## 2) الوضع الفعلي اليوم (مقابل رؤية مستويات الموصّلات)

### 2.1 موصّلات OAuth للمستخدم

| الموصّل | الحالة | النطاقات المعلنة في الكود | مسارات القراءة/الاستهلاك الموجودة | دليل الإعداد | ملاحظات وحدود |
|---|---|---|---|---|---|
| **GitHub OAuth** | **مبني ومفعّل على الإنتاج** (`connect/callback/status/disconnect`) · **مبني على الفرع** (`account`) | `read:user user:email` (`src/lib/connectors/github.ts`) | `GET /api/connectors/github/account` *(على الفرع فقط)* | [`github-connector-setup.md`](github-connector-setup.md) | `githubConnectorConfigured: true`؛ اجتاز دورة ربط ← فصل ← إعادة ربط على `fjvwinhmqrgpegcpkwwb`. الإبطال لدى GitHub هو **best-effort** (لم يُتحقق منه مستقلًا). إعادة استخدام التوكن بعد الربط **غير مُثبتة حيًّا على `main`** قبل دمج `github/account`. منفصل عن تسجيل الدخول عبر Supabase (`external_github_enabled`). |
| **Google Drive** | **مبني ومهيأ على الإنتاج** | `drive.file` + `userinfo.email` (`src/lib/googleDriveConnector.ts`) | `GET/POST /api/connectors/google-drive` | [`google-drive-oauth-setup.md`](google-drive-oauth-setup.md) | `googleDriveConnectorConfigured: true` و`googleDrivePinnedFolder: true` في `/api/health`. يستخدم `resolveValidDriveAccessToken`. |
| **Google Workspace** | **مبني ومهيأ على الإنتاج** | `gmail.readonly`، `gmail.compose`، و`calendar/documents/spreadsheets/presentations.readonly` | `GET/POST /api/connectors/google-workspace` | [`google-workspace-oauth-setup.md`](google-workspace-oauth-setup.md) | `googleWorkspaceConnectorConfigured: true` في `/api/health`. تفويض تدريجي فوق `google-drive/callback`. الكود يعرّض `list_messages` و`create_draft` فقط، مع توثيق حدّ المزوّد بأن نطاق `gmail.compose` في Google يشمل الإرسال من جهة المزوّد. |
| **Notion** | **جاهز في الكود (غير مهيأ على الإنتاج)** | `notion` (`src/lib/notionConnector.ts`) | لا يوجد مستهلك مستقل بعد (`status` فقط) | [`notion-connector-setup.md`](notion-connector-setup.md) | `notionConnectorConfigured: false` في `/api/health`. |
| **Linear** | **جاهز في الكود (غير مهيأ على الإنتاج)** | `read` (`src/lib/connectors/linear.ts`) | `GET /api/connectors/linear/issues` (يعيد حتى 6 في الواجهة عند الطلب) | [`linear-connector-setup.md`](linear-connector-setup.md) | `linearConnectorConfigured: false` في `/api/health`. يستخدم PKCE وتجديد زوج توكنات دوّار عبر `resolveLinearAccessToken`. |
| **Dropbox** | **جاهز في الكود (غير مهيأ على الإنتاج)** | `account_info.read` (`src/lib/connectors/dropbox.ts`) | `GET /api/connectors/dropbox/account` | [`dropbox-connector-setup.md`](dropbox-connector-setup.md) | `dropboxConnectorConfigured: false` في `/api/health`. يستخدم PKCE وتجديد زوج توكنات دوّار عبر `resolveDropboxAccessToken`. |

> **تمييز مهم:** المساران `GET /api/github` و`GET /api/diagnostics` للقراءة العامة/التشخيص فقط ولا يستخدمان توكنات GitHub OAuth المخزَّنة للمستخدمين.

### 2.2 البنية الأساسية والواجهات والقدرات المخططة

| القدرة | الحالة | الموضع في المستودع | التفاصيل الصادقة |
|---|---|---|---|
| **مخزن التوكنات المشفَّر** | **مبني ومفعّل على الإنتاج** | `supabase/migrations/20261206000000_user_connectors.sql` · `src/lib/userConnectorsStore.ts` | جدول `public.user_connectors` بـ RLS (`service_role` فقط) وتشفير `AES-256-GCM` بصيغة `v1:iv:tag:ct` وتدوير انتهازي `rotateConnectorRecordSnapshot` (CAS). |
| **واجهة مركز التكامل السحابي** | **مبني ومفعّل على الإنتاج** | `src/components/ConnectorsModal.tsx` | بطاقات علوية لكل موصّل (ربط / فصل / إجراءات قراءة) + شبكة سفلية لـ12 بطاقة. |
| **مواءمة بطاقة GitHub السفلية بالحالة الحية** | **مبني على الفرع (غير مدموج بعد)** | `src/components/ConnectorsModal.tsx` | رُبطت بطاقة `github` السفلية بـ `Boolean(ghOauthData?.connected)` بدل `app.connected` الثابت، لتتطابق مع بقية البطاقات الـ11 في الشبكة. |
| **إشعارات العودة من OAuth بقائمة سماح** | **مبني على الفرع (غير مدموج بعد)** | `src/lib/connectorMessages.ts` · `src/app/page.tsx` | دالة `connectorConnectedMessage` تغطي الأكواد الخمسة الصادرة عن callbacks (`dropbox`, `github`, `google_drive`, `linear`, `notion`) وتفتح نافذة الموصّلات مع توجيه لمراجعة الحالة الحية. القيم المجهولة/المزوَّرة تُزال بصمت دون فتح النافذة أو عكس النص. |
| **Custom MCP (خوادم بعيدة)** | **مخطط / غير مبني** | `src/lib/cells/mcp.ts` | الملف الحالي نموذج محلي داخلي لأداة `arabic-normalizer` فقط، بلا SDK ولا عميل MCP بعيد ولا إدارة اعتمادات/SSRF لخوادم خارجية. |
| **استدعاء الموصّلات الحية تلقائيًا من الدردشة** | **مخطط / غير مبني** | `src/lib/agentEngine.ts` | المحرك المدمج يطبع معاينة قالب محاكاة صريحة (`simulated — does not invoke live account connectors`) ولا يستدعي أي موصّل حي. |
| **بطاقات موافقة HITL لعمليات الكتابة على الموصّلات** | **مخطط / غير مبني** | — | آلية الموافقة الموجودة (`src/lib/deployConsent.ts`) تخص نشر الإنتاج على Vercel فقط، وليست عامة لعمليات الكتابة في الموصّلات. |
| **Webhooks / Zapier / Make / n8n والأتمتة المجدولة** | **مخطط / غير مبني** | `src/components/AutomationsView.tsx` | واجهة عرض للأتمتة فقط؛ لا توجد نقاط استقبال Webhooks موقَّعة ولا مشغّل مهام مجدولة ولا جداول تدفقات خلفية. |

---

## 3) العقد الأمني المطبّق فعليًا (لا يُتنازل عنه في أي مرحلة)

- **مصادقة وحد معدل افتراضيًا:** كل مسار موصّل (خارج سطح الهوية المستثنى صراحةً) محمي بـ `requireUser` وحد معدل موثَّق في `tools/verify_real.py` مع ترويسة `Cache-Control: private, no-store`.
- **تشفير وربط بالملكية:** كوكي حالة OAuth مختومة بـ `v1:iv:tag:ct` (`src/lib/connectorAuth.ts`) ومربوطة بـ `userId` مع مهلة TTL؛ وفك التشفير في المخزن يتحقق من `record.user_id === userId && record.provider === '<name>'` ولا يعيد أي توكن أو نص مشفَّر في الاستجابات أو السجلات.
- **قائمة سماح لحدود الرابط (URL boundary):** كلا معاملَي `?connector_error=` و`?connector_connected=` يمرّ عبر قائمة سماح ثابتة في `src/lib/connectorMessages.ts`؛ وعند اجتماع المعاملين معًا تسود حالة الخطأ (fail-safe).
- **حدّ قياس الحالة الفرعية (`subsystems.connectors`):** في `src/lib/connectorMetrics.ts` ترجع الدالة `stateFor` القيمة `'active'` لأي عيّنة `0 < total < 5` (`DEGRADED_MIN_SAMPLES = 5`، `DEGRADED_FAILURE_RATE = 0.2`)؛ لذلك لا يُعدّ `active` وحده بديلًا عن اختبار المسار الحي.

---

## 4) حدود وثغرات معروفة (متابعات صادقة خارج هذا الفرع)

1. **اختصارات الدردشة وعرض الإضافات:** ما زال `src/components/AgentChatPanel.tsx` و`src/components/PluginsView.tsx` يقرآن `connector.connected` من الحالة الأولية (`INITIAL_CONNECTORS` في `src/data/arenaData.ts` تضع `github.connected = true` للقراءة العامة). تُركت خارج هذا الفرع لتفادي التعارض مع عقد `tests/arenaData.test.ts` وPR #243.
2. **رابط Supabase Table Editor الاحتياطي:** ما زال رابط `Table Editor` في `src/components/ConnectorsModal.tsx` والبطاقة السفلية في `src/data/arenaData.ts` يشيران إلى المعرّف الاحتياطي للتطوير (`yqzhgogmtscoqejuxplv`) بينما مشروع الإنتاج الفعلي هو `fjvwinhmqrgpegcpkwwb` (انظر [`SUPABASE-UNIFY-KIT-AR.md`](SUPABASE-UNIFY-KIT-AR.md)).
3. **إعدادات `main` عند الدمج:** قواعد الحماية النشطة على `main` تفرض توقيع الالتزامات (`required_signatures`) وموافقة إضافية (`require_extra_approval_for_unattributed_changes`)؛ الالتزامات المنشأة من صندوق التنفيذ غير موقَّعة وتحتاج قرار المالك عند الدمج.
4. **تنبيهات `Vercel` و`Notion`:** بطاقة Vercel تُظهر «تعذّر التحقق» حين يكون نطاق التوكن مقيدًا، و`Notion` لا يمتلك مستهلك قراءة مستقلًا بعد.

---

## 5) خارطة الطريق المرحلية (بترتيب التنفيذ الآمن)

تُبنى هذه المراحل فوق العقد الموحّد الموصوف في [`connector-expansion-plan.md`](connector-expansion-plan.md). **لا تُدمج أي مرحلة دون اجتياز `npm run ship` (بوابات CI + مسح الأسرار + `precommit --check`).**

### المرحلة 0 — إغلاق حلقة GitHub والإنتاج الحالية (الأولوية الفورية)
- [x] تفعيل GitHub OAuth على الإنتاج (`main`) والتحقق من دورة ربط ← فصل ← إعادة ربط على `fjvwinhmqrgpegcpkwwb`.
- [x] إضافة `GET /api/connectors/github/account` و`resolveGitHubAccessToken` على `arena/c14a0d8c-celasay`.
- [x] مواءمة بطاقة GitHub السفلية وإشعارات `?connector_connected=` الخمسة بقائمة سماح على `arena/c14a0d8c-celasay`.
- [ ] دمج هذا الفرع (أو تسويته مع PR #243) في `main` بعد استيفاء قواعد التوقيع والموافقة.
- [ ] التحقق الحي بعد النشر: استدعاء `GET https://celasay.vercel.app/api/connectors/github/account` من جلسة مسجّلة للتأكد من عودة `{ ok: true, connected: true, account: { login, email } }` دون أي توكن، ثم اختبار إعادة التوجيه `/?connector_connected=github`.

### المرحلة 1 — تثبيت الصدق المرئي وتفعيل الموصّلات الجاهزة
- توحيد قراءة الحالة الحية في `AgentChatPanel.tsx` و`PluginsView.tsx` (والفصل الواضح بين «قراءة GitHub العامة» و«حساب GitHub المرتبط»).
- ربط زر `Table Editor` بـ `sbData.projectRef` المتحقَّق منه بدل المعرّف الثابت `yqzhgogmtscoqejuxplv`.
- تفعيل موصّل واحد في كل مرة من (**Notion** / **Linear** / **Dropbox**) بإضافة متغيرات Production وإعادة النشر واختبار دورة كاملة (ربط ← قراءة حية ← فصل)، مع إضافة مسار قراءة بسيط لـ Notion (`GET /api/connectors/notion/workspace` أو `search`) على غرار `dropbox/account`.
- تقسيم `ConnectorsModal.tsx` (أكثر من 1400 سطر) إلى مكونات أصغر محمية باختبارات العقد في `tests/connectorsModal.test.tsx`.

### المرحلة 2 — أدوات قراءة حية داخل الدردشة + بوابة موافقة HITL للكتابة
- تصميم طبقة وسيط موحَّدة على الخادم تستدعي **مستهلكات القراءة الموجودة فقط** (`github/account`, `linear/issues`, `dropbox/account`, `google-drive`, `google-workspace`) مع عزل كامل للهوية (`requireUser`) وسجل تدقيق (`operationalAudit`) دون تمرير أي توكن للنموذج.
- تعميم آلية رمز الموافقة الموقَّع (`deployConsent.ts`) إلى بطاقة موافقة صريحة (HITL) لمرة واحدة ومربوطة بالحمولة قبل السماح بأي عملية كتابة خارجية (مثل مسودات Gmail أو عمليات PR #243 إن دُمجت).
- توسيع تغطية `src/lib/googleWorkspaceConnector.ts` واختبارات التكامل العكسي (تبديل الحسابات، إبطال التوكن، انتهاء الصلاحية).

### المرحلة 3 — توسيع النظام (Custom MCP وWebhooks والأتمتة)
- بناء عميل **Custom MCP** بعيد محكوم بـ `src/lib/ssrfGuard.ts` (حظر العناوين الخاصة)، قوائم سماح للنطاقات، حدود مهلة/حجم، وتخزين اعتمادات مشفَّر لكل مستخدم في Supabase، مع استبدال أو توضيح الفصل عن النموذج المحلي `src/lib/cells/mcp.ts`.
- تصميم **Webhooks** واردة/صادرة موقَّعة بـ HMAC مع حماية replay ومنع التكرار (idempotency) ومعدل محدود، قبل أي ربط مع Zapier/Make/n8n.
- ربط `AutomationsView.tsx` بمحرك تشغيل مجدول فعلي مع سجل تشغيل وحدود حصة وإلغاء آمن.

---

## 6) العلاقة مع الوثائق القائمة وPR #243

- **العقد التقني:** [`connector-expansion-plan.md`](connector-expansion-plan.md) · [`ENV-MATRIX.md`](ENV-MATRIX.md) · [`OWNER-SETTINGS.md`](OWNER-SETTINGS.md) · [`KNOWN-LIMITS.md`](KNOWN-LIMITS.md).
- **طلب السحب المفتوح PR #243** (`feat(github): add comprehensive OAuth suite and operations API`): **يبقى مفتوحًا ولم يُدمج.** يضيف ترقية اختيارية (`repo + workflow`) و24 ملفًا. يتداخل مع هذا الفرع في `src/lib/connectors/github.ts` (`resolveGitHubAccessToken` بنفس التوقيع) وبعض ملفات الحراس والمخرجات المولَّدة؛ لذلك يسهل إما دمج هذا الفرع الصغير أولًا لإثبات `github/account` وإشعارات العودة والصدق المرئي بأقل مخاطرة، أو اعتماد PR #243 بعد مراجعة نطاقات الكتابة وتسوية تعارضات الدمج وقواعد التوقيع.

---

## 7) أوامر إعادة التحقق

```sh
# 1) فحص الجاهزية وحراس المستندات والمخرجات
node tools/readinessScore.mjs --json
npm run artefacts:check
npm run eval:retrieval:check

# 2) فحص المسارات والأمان والبيئة
npm run python:check
python3 tools/env_matrix_audit.py

# 3) فحص الاختبارات الكاملة والتغطية والبناء
npm run lint && npm run typecheck && npm run test:coverage && npm run build
```
