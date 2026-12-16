# دليل إعداد تكامل GitHub الشامل لـ celasay — `https://celasay.vercel.app`

> مُستخرَج من الكود الفعلي:
> - `src/lib/connectors/github.ts`
> - `src/lib/connectors/githubOperations.ts`
> - `src/app/api/connectors/github/*` (بما فيها `operations/route.ts`)
> - `src/components/GitHubSuiteCard.tsx`
>
> **تحذير أمني:** لا تُكتب أي قيم سرّية (`Client Secret` أو رموز الوصول) هنا ولا في المحادثة ولا في Git.

---

## 0) إنشاء GitHub OAuth App

1. افتح `https://github.com/settings/developers` ← **OAuth Apps** ← **New OAuth App**.
2. أدخل القيم التالية:
   - **Application name:** `celasay`
   - **Homepage URL:** `https://celasay.vercel.app`
   - **Authorization callback URL** (إجباري — حرفياً):
     ```
     https://celasay.vercel.app/api/connectors/github/callback
     ```
   - *(للتشغيل المحلي، أنشئ OAuth App منفصلاً بعناوين `http://localhost:3000` و`http://localhost:3000/api/connectors/github/callback`.)*
3. أنشئ التطبيق ثم انسخ **Client ID** وأنشئ **Client Secret** واحفظهما بأمان لإضافتهما إلى بيئة الخادم.

---

## 1) متغيرات البيئة المطلوبة على Vercel (Production)

| المتغير | المصدر | الغرض |
|---|---|---|
| `GITHUB_CLIENT_ID` | GitHub OAuth App | معرّف التطبيق |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth App | السر لتبديل كود OAuth وإبطال الرمز |
| `SUPABASE_SERVICE_ROLE_KEY` | مشروع Supabase | حفظ سجل `user_connectors` المشفَّر |
| `TOKEN_ENCRYPTION_KEY` | مفتاح عشوائي 32 بايت (`openssl rand -hex 32`) | تشفير AES-256-GCM لرموز الوصول |

بعد إضافة أو تعديل المتغيرات نفّذ: **Deployments → ⋮ → Redeploy**.

---

## 2) نموذج الصلاحيات التدريجي (Incremental Least Privilege)

يتبع التكامل مرحلتين منفصلتين:

1. **الربط الأساسي (`/api/connectors/github/connect`)** — هوية فقط:
   - النطاقات: `read:user user:email`
   - لا يمنح أي وصول للمستودعات أو الكتابة.
2. **ترقية الحزمة الشاملة (`/api/connectors/github/connect?suite=1`)** — موافقة صريحة من المستخدم:
   - النطاقات: `read:user user:email repo workflow`

### مصفوفة الصلاحيات (OAuth App)

| النطاق | ما الذي يتيحه | مستوى الخطورة |
|---|---|---|
| `read:user` | قراءة اسم المستخدم والملف العام لتوثيق الهوية | منخفض |
| `user:email` | قراءة البريد الإلكتروني المُتحقَّق منه عند إخفاء البريد العام | منخفض |
| `repo` | إدارة المستودعات (العامة والخاصة)، الفروع، الالتزامات، طلبات السحب، المشكلات، وقراءة/تشغيل/إعادة تشغيل/إلغاء عمليات Actions | مرتفع (قراءة وكتابة) |
| `workflow` | مطلوب من GitHub لإدارة ملفات سير العمل داخل `.github/workflows/*` وتكامل GitHub Actions الكامل | مرتفع |

### صلاحيات مُستبعدة عمداً (أقل صلاحية ممكنة)

- `delete_repo` — **لا توجد عملية لحذف المستودعات** داخل التكامل.
- `admin:org` / `write:org` — لا صلاحيات إدارة منظمات.
- `admin:repo_hook` — لا تعديل إداري لـ webhooks.

> **ملاحظة حول مستودعات المنظمات (Organizations):** إذا كنت تعمل على مستودعات تابعة لمنظمة تفعّل سياسة **OAuth App access restrictions**، ستحتاج إلى موافقة مالك المنظمة (Request / Approve) من `https://github.com/organizations/<ORG>/settings/oauth_application_policy`.

### المكافئ الدقيق في حال استخدام GitHub App أو Fine-grained PAT (للمؤسسات)

| الصلاحية (Permission) | المستوى المطلوب | النطاق |
|---|---|---|
| Metadata | Read-only | معلومات المستودع الأساسية |
| Contents | Read and write | الفروع والالتزامات والملفات |
| Administration | Read and write | فقط عند إنشاء/تحديث المستودعات أو تغيير الفرع الافتراضي/الأرشفة |
| Pull requests | Read and write | قراءة وإنشاء وتعديل ودمج طلبات السحب |
| Issues | Read and write | قراءة وإنشاء وتعديل المشكلات والتعليقات |
| Actions | Read and write | قراءة سير العمل وعمليات التشغيل وإعادة التشغيل والإلغاء و`workflow_dispatch` |
| Workflows | Read and write | تعديل ملفات `.github/workflows/*.yml` |

*(التطبيق الحالي يعتمد OAuth App عبر المتغيرين `GITHUB_CLIENT_ID` و`GITHUB_CLIENT_SECRET` الموثّقَين أعلاه.)*

---

## 3) العمليات المتاحة عبر `/api/connectors/github/operations`

جميع الطلبات تتطلب جلسة مستخدم صالحة (`requireUser`)، وتعود بترويسة `Cache-Control: private, no-store`، ولا تُرجِع أي رموز وصول أو رسائل خطأ خام من المزوّد.

### أ) عمليات القراءة (`GET /api/connectors/github/operations?operation=<op>&...`)

| المجال | `operation` | المعاملات | النطاق المطلوب |
|---|---|---|---|
| المستودعات | `list_repositories` | `perPage`, `sort`, `visibility` | `repo` |
| المستودعات | `get_repository` | `repo` (`owner/name`) | `repo` |
| المستودعات | `list_branches` | `repo`, `perPage` | `repo` |
| المستودعات | `list_commits` | `repo`, `branch`, `perPage` | `repo` |
| طلبات السحب | `list_pull_requests` | `repo`, `state` (`open`/`closed`/`all`), `perPage` | `repo` |
| طلبات السحب | `get_pull_request` | `repo`, `pullNumber` | `repo` |
| المشكلات | `list_issues` | `repo`, `state`, `labels`, `perPage` *(تُستبعد طلبات السحب تلقائياً)* | `repo` |
| المشكلات | `get_issue` | `repo`, `issueNumber` | `repo` |
| سير العمل والإجراءات | `list_workflows` | `repo`, `perPage` | `repo` + `workflow` |
| سير العمل والإجراءات | `list_workflow_runs` | `repo`, `workflowId`, `branch`, `status`, `perPage` | `repo` + `workflow` |
| سير العمل والإجراءات | `get_workflow_run` | `repo`, `runId` | `repo` + `workflow` |

### ب) عمليات الكتابة والتنفيذ (`POST /api/connectors/github/operations`)

محميّة بـ `checkCookieSameOrigin` (CSRF)، وسقف حجم الطلب (1 MB عبر `checkRequestBodySize`)، وحد معدّل (20 عملية/دقيقة للكتابة، 60/دقيقة للقراءة).

| المجال | `action` | الحقول الأساسية | النطاق المطلوب |
|---|---|---|---|
| المستودعات | `create_repository` | `name`, `description?`, `private?` (افتراضي `true`), `autoInit?` | `repo` |
| المستودعات | `update_repository` | `repo`, `description?`, `private?`, `defaultBranch?`, `hasIssues?`, `archived?` | `repo` |
| المستودعات | `create_branch` | `repo`, `branch`, `fromBranch` | `repo` |
| طلبات السحب | `create_pull_request` | `repo`, `title`, `head`, `base`, `body?`, `draft?` | `repo` |
| طلبات السحب | `update_pull_request` | `repo`, `pullNumber`, `title?`, `body?`, `state?`, `base?` | `repo` |
| طلبات السحب | `merge_pull_request` | `repo`, `pullNumber`, **`confirm: true` (إجباري)**, `mergeMethod?` (`squash`/`merge`/`rebase`), `commitTitle?`, `commitMessage?` | `repo` |
| المشكلات | `create_issue` | `repo`, `title`, `body?`, `labels?`, `assignees?` | `repo` |
| المشكلات | `update_issue` | `repo`, `issueNumber`, `title?`, `body?`, `state?`, `stateReason?`, `labels?` | `repo` |
| المشكلات | `comment_issue` | `repo`, `issueNumber`, `body` | `repo` |
| سير العمل والإجراءات | `dispatch_workflow` | `repo`, `workflowId` (معرّف رقمي أو اسم ملف `.yml`), `ref`, `inputs?` | `repo` + `workflow` |
| سير العمل والإجراءات | `rerun_workflow` | `repo`, `runId`, `failedOnly?` | `repo` + `workflow` |
| سير العمل والإجراءات | `cancel_workflow_run` | `repo`, `runId` | `repo` + `workflow` |

---

## 4) الضمانات الأمنية المطبّقة

- **حماية CSRF في OAuth:** `state` عشوائي مشفَّر (AES-256-GCM) داخل كوكي `HttpOnly` لمدة 10 دقائق مرتبط بمعرّف المستخدم (`userId`) والرابط الدقيق. *(ملاحظة: GitHub OAuth Apps لا تدعم PKCE رسمياً.)*
- **تخزين مشفَّر:** رموز الوصول تُخزَّن مشفَّرةً (`v1:iv:tag:ct`) في Supabase `user_connectors`؛ وبما أن رموز GitHub OAuth Apps لا تنتهي تلقائياً ولا تحمل `refresh_token`، يُخزَّن `expiresAt: null` وحقل refresh فارغ مشفَّر بصدق. يدعم `resolveGitHubAccessToken` تدوير مفتاح التشفير (`TOKEN_ENCRYPTION_KEY_PREVIOUS`) بأسلوب CAS.
- **حارس الصلاحيات (409 صادق):** أي طلب عملية تتجاوز النطاقات الممنوحة يعيد `409 insufficient-github-scope` مع `missingScopes` و`reconnectUrl: /api/connectors/github/connect?suite=1`.
- **حماية الدمج:** عملية `merge_pull_request` تفشل مغلقاً (`400 confirmation-required`) ما لم يُمرَّر `confirm: true` صراحةً.
- **سقوف وحماية الإدخال:** التحقق من صيغ `owner/repo` وأسماء الفروع (`ref`) والمعرّفات الرقمية وأسماء ملفات `.yml` والروابط (`https://github.com/` فقط)، مع سقف قراءة `2 MB` لاستجابات GitHub ومهلة `10s`.
- **إبطال فعلي عند الفصل:** `POST /api/connectors/github/disconnect` يرسل طلب إبطال الرمز إلى GitHub ثم يحذف الصف المحلي.
- **قياسات وتدقيق بلا محتوى:** `observeConnectorOperation('github', ...)` و`operationalAudit` يسجّلان نجاح/فشل العملية فقط بدون أسماء مستودعات أو عناوين أو رموز.

---

## 5) خطوات التحقق بعد الإعداد

1. افتح **مركز التكامل السحابي (`ConnectorsModal`)** داخل التطبيق.
2. اضغط **«ربط حساب GitHub»** ووافق على الهوية (`read:user user:email`).
3. ستظهر بطاقة **«عمليات GitHub الشاملة»** مع شارات الصلاحيات (`○`)؛ اضغط **«ترقية صلاحيات GitHub (repo + workflow)»** وأكمل الموافقة.
4. تحقّق من تحوّل الشارات الأربع إلى `✓` (`repositories`, `pull_requests`, `issues`, `actions`) وجرّب قراءة المستودعات وطلبات السحب والمشكلات وسير العمل من نفس البطاقة.
5. عند الحاجة للفصل، اضغط **«فصل»** في بطاقة حساب GitHub — سيُبطَل الرمز لدى GitHub ويُحذف من التخزين المحلي.
6. إذا ظهرت أخطاء `403` على مستودع منظمة، اعتمد التطبيق في إعدادات المنظمة كما هو موضح في القسم (2).
