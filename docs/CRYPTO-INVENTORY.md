# الجرد التشفيري وخطة الجاهزية ما بعد الكم — `docs/CRYPTO-INVENTORY.md`

> مرجع تشغيلي موحّد مبني على تدقيق فعلي لكل ملف في المستودع (`src/`، `tools/`، `supabase/migrations/`، و`.github/workflows/`).
> تحرسه آليًا بوابة `tests/cryptoInventoryAndRotation.test.ts`: أي ملف جديد في `src/` يستدعي خوارزمية تشفير أو تجزئة أو توليد عشوائي دون توثيقه هنا يُسقط CI فورًا.

---

## ١. قاعدة الحسم الهندسية تجاه الحوسبة ما بعد الكم (PQC)

1. **لا استبدال لـ `AES-256-GCM` بـ `ML-KEM`:** يؤديان وظيفتين مختلفتين تمامًا؛ `ML-KEM` آلية تغليف مفتاح لتأسيس جلسة اتصال (Key Encapsulation)، بينما `AES-256-GCM` تشفير متماثل مصادَق (AEAD) للبيانات المخزّنة. تحت خوارزمية Grover يحتفظ مفتاح متماثل بطول `256-bit` بهامش أمان يقارب `128-bit`، لذا فالأولوية في البيانات المخزّنة هي **عشوائية `TOKEN_ENCRYPTION_KEY` الكاملة وتدويره الآمن** لا تغيير الخوارزمية.
2. **لا طبقة تشفير مخصّصة داخل مسارات `/api/*`:** حماية النقل (`HTTPS / TLS 1.3`) مسؤولية حافة المنصّة (Vercel Edge) ومكتبة TLS القياسية في Node.js والمزوّدين الخارجيين؛ إدخال تشفير يدوي داخل مسارات الويب يفتح ثغرات تنفيذية دون أن يعوّض مصافحة TLS.
3. **تجميد متعمّد لنطاق `SHA-256` و`ECDSA_P256_SHA256` في هذه المرحلة:**
   - تجزئة `SHA-256` في سلاسل الإثبات والكاش والطابور و`PKCE S256` تحتفظ بهامش مقاومة تصادم قوي (~`128-bit` أمام الهجمات الكمومية المعروفة) ولا تُمسّ ضمن خطة تأمين النقل وتدوير مفاتيح الموصّلات.
   - توقيع مصدر الأدلة `ECDSA_P256_SHA256` في `src/lib/evidenceProvenance.ts` خوارزمية مفتاح عام تتأثر نظريًا بخوارزمية Shor على المدى البعيد، لكنها مخصّصة للتحقق من سلامة سجلات الأدلة الداخلية لا لتشفير أسرار النقل («اجمع الآن وفك لاحقًا» لا ينطبق على توقيع علني سبق التحقق منه وقت الإصدار). أي انتقال مستقبلي إلى توقيع هجين أو `ML-DSA` يتطلب تصميمًا مستقلًا لنسخة المخطط (`schemaVersion: 2`) وتوافق WebCrypto في المتصفحات وNode.js.

---

## ٢. جرد جميع مواضع التشفير والتجزئة والعشوائية في التطبيق (`Application Crypto Inventory`)

### أ) التشفير المتماثل المصادَق (`AEAD`)

| الموضع في الشيفرة | الخوارزمية والصيغة | الغرض | مكان المفتاح والجهة المالكة | الأثر الكمومي والقرار الحالي |
|---|---|---|---|---|
| `src/lib/tokenEncryption.ts` | `AES-256-GCM` (`v1:<iv_b64>:<tag_b64>:<ct_b64>`، `IV=96-bit` عشوائي، `Tag=128-bit`، واشتقاق `SHA-256` عند إدخال نصي، مع مقارنة ثابتة الزمن `timingSafeEqual`) | تشفير وفكّ تشفير رموز `access_token` و`refresh_token` في `public.user_connectors` وكعكات حالة OAuth الموقّتة، ودعم التدوير غير المنقطع عبر `TOKEN_ENCRYPTION_KEY_PREVIOUS` و`reencryptSecretIfNeeded` | سرّ خادم التطبيق في بيئة Vercel (`TOKEN_ENCRYPTION_KEY` للكتابة والفكّ، و`TOKEN_ENCRYPTION_KEY_PREVIOUS` للفكّ المؤقت أثناء التدوير فقط) | Grover فقط (~`128-bit` أمان فعلي عند مفتاح عشوائي `256-bit`) — **يبقى كما هو مع تفعيل التدوير المزدوج وفحص قوة الإنتروبيا** |
| `src/lib/connectorAuth.ts` | يستهلك `AES-256-GCM` عبر `src/lib/tokenEncryption.ts` + `timingSafeEqual` | ختم وفكّ كعكة حالة OAuth (`state` + `codeVerifier` + `userId` + انتهاء الصلاحية) ومقارنة رموز الحماية بزمن ثابت | سرّ التطبيق (`TOKEN_ENCRYPTION_KEY` / `TOKEN_ENCRYPTION_KEY_PREVIOUS`، و`CRON_SECRET` / `SENTINEL_SECRET`) | Grover فقط — **يبقى كما هو؛ الكعكات الجارية وقت التدوير تُفكّ بالمفتاح السابق بسلاسة** |

### ب) التوقيع الرقمي بالمفتاح العام (`Asymmetric Signatures`)

| الموضع في الشيفرة | الخوارزمية والصيغة | الغرض | مكان المفتاح والجهة المالكة | الأثر الكمومي والقرار الحالي |
|---|---|---|---|---|
| `src/lib/evidenceProvenance.ts` | `ECDSA` على المنحنى `P-256` مع `SHA-256` عبر WebCrypto (`EVIDENCE_PROVENANCE_ALGORITHM = 'ECDSA_P256_SHA256'`) | إثبات مصدر سجلات الأدلة وقرارات المراجعة البشرية (`Evidence & Decision v1`) بلا أي سلطة تنفيذ شبكي | مفاتيح `CryptoKey` يمرّرها المُستدعي صراحةً مع معرّف `keyId` موثوق في سجل المفاتيح | يتأثر نظريًا بـ Shor كمفتاح عام مستقبلي، لكنه توقيع نزاهة لا سرّية نقل — **خارج نطاق التعديل الحالي بقرار صريح (ينتقل لاحقًا عبر `schemaVersion: 2` عند نضج دعم `ML-DSA` في WebCrypto)** |

### ج) رموز مصادقة الرسائل (`HMAC-SHA256` + `timingSafeEqual`)

| الموضع في الشيفرة | الخوارزمية والصيغة | الغرض | مكان المفتاح والجهة المالكة | الأثر الكمومي والقرار الحالي |
|---|---|---|---|---|
| `src/lib/battleReceipt.ts` | `HMAC-SHA256` (`celasay:battle:v1:...`) + `timingSafeEqual` + `randomUUID` | توقيع والتحقق من إيصالات مواجهات النماذج `A/B` لمنع تزوير التصويت، مع دعم مفتاح سابق `BATTLE_VOTE_SECRET_PREVIOUS` | سرّ التطبيق في Vercel (`BATTLE_VOTE_SECRET` و`BATTLE_VOTE_SECRET_PREVIOUS`، أو اشتقاق معزول النطاق عند غيابه) | متماثل (Grover فقط) — **يبقى كما هو مع دعم التدوير القائم** |
| `src/lib/deployConsent.ts` | `HMAC-SHA256` + `timingSafeEqual` + `randomUUID` | إصدار والتحقق من رمز موافقة نشر إنتاجي قصير العمر وأحادي الاستهلاك (`jti` ذرّي) مع فحص إنتروبيا Shannon ≥ `128-bit` | سرّ التطبيق (`DEPLOY_CONSENT_SECRET` في Vercel Production) | متماثل (Grover فقط) — **يبقى كما هو (يفشل مغلقًا عند غياب السر أو ضعفه)** |
| `src/lib/purgeToken.ts` | `HMAC-SHA256` + `timingSafeEqual` + `crypto.randomUUID` | توقيع رمز التأكيد ثنائي الخطوة لحذف بيانات المستخدم (`POST /api/supabase/purge`) | سرّ التطبيق (`PURGE_TOKEN_SECRET` أو اشتقاق من `TOKEN_ENCRYPTION_KEY`) | متماثل (Grover فقط) — **يبقى كما هو (يفشل مغلقًا بغياب السرّين)** |

### د) التجزئة التشفيرية (`SHA-256` بدون مفتاح) و`PKCE S256`

| الموضع في الشيفرة | الخوارزمية | الغرض | مكان المفتاح والجهة المالكة | القرار الحالي |
|---|---|---|---|---|
| `src/lib/executionProof.ts` | `SHA-256` (`crypto.subtle.digest`) | بصمات سلاسل إثبات التنفيذ وسجل الأحداث غير القابل للتلاعب | بلا مفتاح (تجزئة علنية حتمية) | **لا يُغيَّر** (خارج نطاق النقل بقرار صريح) |
| `src/lib/intentContract.ts` | `SHA-256` (`node:crypto`) | تثبيت بصمة عقد النية قبل التنفيذ | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/purgeControl.ts` | `SHA-256` (`node:crypto`) | تثبيت بصمة معاينة الحذف المحكوم قبل التنفيذ | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/offlineQueue.ts` | `SHA-256` (`crypto.subtle.digest`) | بصمة عدم تكرار المهام في الطابور غير المتصل | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/responseCache.ts` | `SHA-256` (`crypto.subtle.digest`) | مفتاح تجزئة الكاش المطابق حرفيًا | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/semanticProbe.ts` | `SHA-256` (`crypto.subtle.digest`) | بصمة زوج المقارنة الدلالية بلا حفظ نص المستخدم (مطابقة لتعليق `supabase/migrations/20261212000000_semantic_probe_samples.sql`) | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/googleDriveConnector.ts` | `SHA-256` (`PKCE S256`) + `randomBytes` | اشتقاق `code_challenge` وتوليد `state` و`code_verifier` لمصافحة OAuth مع Google | رمز مؤقت لكل مصافحة داخل كعكة مشفَّرة | **يبقى كما هو** (معيار RFC 7636) |
| `src/lib/connectors/dropbox.ts` | `SHA-256` (`PKCE S256`) + `randomBytes` | اشتقاق `code_challenge` وتوليد `state` و`code_verifier` لمصافحة OAuth مع Dropbox | رمز مؤقت لكل مصافحة داخل كعكة مشفَّرة | **يبقى كما هو** (معيار RFC 7636) |
| `src/lib/connectors/linear.ts` | `SHA-256` (`PKCE S256`) + `randomBytes` | اشتقاق `code_challenge` وتوليد `state` و`code_verifier` لمصافحة OAuth مع Linear | رمز مؤقت لكل مصافحة داخل كعكة مشفَّرة | **يبقى كما هو** (معيار RFC 7636) |

### هـ) التوليد العشوائي التشفيري (`CSPRNG`: معرفات التتبع، `nonce`، وحالة OAuth)

| الموضع في الشيفرة | الدالة | الغرض | الجهة المالكة |
|---|---|---|---|
| `src/proxy.ts` | `crypto.getRandomValues` | توليد `nonce` عشوائي لكل طلب لسياسة أمان المحتوى (`CSP`) | التطبيق (WebCrypto على الحافة/الخادم) |
| `src/lib/connectors/github.ts` | `randomBytes` (`node:crypto`) | توليد `state` عشوائي لمصافحة GitHub OAuth | التطبيق |
| `src/lib/notionConnector.ts` | `randomBytes` (`node:crypto`) | توليد `state` عشوائي لمصافحة Notion OAuth | التطبيق |
| `src/app/api/agent/route.ts` | `crypto.randomUUID` | توليد معرّف تتبع `traceId` لكل دورة وكيل | التطبيق |
| `src/lib/agentEngine.ts` | `crypto.randomUUID` | توليد معرّف تتبع داخلي للوكيل (أما بصمة السياق السريعة فمسمّاة صراحةً كدالة غير تشفيرية) | التطبيق |
| `src/lib/cells/contract.ts` · `src/lib/cells/mcp.ts` | `crypto.randomUUID` | معرّفات تتبع استدعاء الخلايا | التطبيق |
| `src/lib/cloudSync.ts` | `crypto.randomUUID` | مفتاح عدم تكرار (`idempotency key`) للمزامنة السحابية (يرفض العمل إن غاب المولّد) | التطبيق |
| `src/lib/workspace.ts` | `crypto.randomUUID` / `crypto.getRandomValues` | توليد معرّفات عناصر مساحة العمل | التطبيق |
| `supabase/migrations/*.sql` | `gen_random_uuid()` | معرّفات صفوف الجداول في Postgres 17 | محرّك قاعدة بيانات Supabase |

### و) أدوات التحقق والمختبرات غير المتصلة في `tools/` (خارج مسار تشغيل المستخدمين)

| الأداة | الخوارزمية / الوظيفة | العلاقة بالإنتاج |
|---|---|---|
| `tools/rsa_lab.py` · `tools/quantum_lattice_lab.py` · `tools/solve_lock2_ecm.py` | مختبرات تعليمية/رياضية أوفلاين لدراسة تحليل `RSA` وشبكات `LWE` وتجزئة `SHA-256` في الاختبارات | **معزولة كليًا عن `src/` وعن مسارات `/api/*`**؛ لا يُستورد منها أي كود في التطبيق (انظر `docs/QUANTUM-LATTICE-LAB-AR.md`) |
| `tools/tls_pq_probe.py` | أداة قراءة فقط تفحص عبر `openssl s_client` ما إذا كان الخادم يفاوض `X25519MLKEM768` أم `CLASSICAL_ONLY` مع إعلان قدرة عميل OpenSSL أولًا | أداة تشخيص خارجي مستقلّة (انظر `docs/TLS-PQ-PROBE-AR.md`) |
| `tools/proofRetry.mjs` · `tools/proofVerification.mjs` · `tools/verify_real.py` · `tools/vercel_deploy_agent.py` | بصمات `SHA-256` لحزم الأدلة الثابتة، واتصال `ssl.create_default_context()` القياسي في أداة النشر | أدوات CI وتشغيل أوفلاين؛ لا خوارزميات مخصّصة |

---

## ٣. جرد اتصالات `TLS` والجهات التي تديرها (`Platform & Upstream TLS Inventory`)

لا ينهي كود `Celasay` جلسات `TLS` بنفسه في أي موضع؛ كل اتصال يعتمد على حافة المزوّد ومكتبة TLS القياسية في المتصفح أو Node.js:

| مسار الاتصال | النطاقات الفعلية في الشيفرة | من يدير إعدادات `TLS` وتبادل المفاتيح؟ | حالة دعم التبادل الهجين ما بعد الكمومي (`X25519MLKEM768`) | الإجراء المسموح في `Celasay` |
|---|---|---|---|---|
| **المتصفح ⇄ واجهة ومسارات التطبيق** | `https://celasay.vercel.app` (+ ترويسة `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` في `src/proxy.ts`) | **Vercel Edge Network** + متصفح المستخدم | **غير مقيس من بيئة الوكيل** (`UNREACHABLE` + عميل الصندوق `OpenSSL 3.0.20` لا يدعم `MLKEM`؛ القياس الصادق يتم من خارج الصندوق بـ `OpenSSL ≥ 3.2` عبر `tools/tls_pq_probe.py` كما يوثّق `docs/TLS-PQ-PROBE-AR.md`) | الحفاظ على `HSTS` و`CSP`؛ **عدم إضافة تشفير مخصّص داخل `/api/*`**؛ مراجعة إعدادات TLS الرسمية في Vercel عند تحديثها |
| **خادم Vercel ⇄ قاعدة البيانات والمصادقة** | `https://*.supabase.co` (`src/lib/supabaseConfig.ts`, `src/app/api/supabase/*`) | **Node.js (OpenSSL في بيئة Vercel Node 24/26)** كعميل + **Supabase / Cloudflare Edge** كخادم | تحكمه نسخة OpenSSL في صورة تشغيل Vercel وإعدادات حافة Supabase/Cloudflare | إبقاء جميع النداءات عبر `https://` فقط (`redirect: 'error'`) وتحديث نسخة Node في Vercel/CI (`Node 24/26`) |
| **خادم Vercel ⇄ مخزن الحصص الموزّع** | `https://*.upstash.io` (`src/lib/redis.ts` — يرفض صراحةً عناوين `rediss://` الخام ويحصر الاتصال بـ HTTPS REST) | **Node.js OpenSSL** + **Upstash Edge** | تحكمه حافة Upstash ومكتبة TLS في Node.js | الإبقاء على مسار REST عبر `https://` فقط |
| **خادم Vercel ⇄ مزوّدي النماذج الخارجيين** | `https://api.openai.com` · `https://generativelanguage.googleapis.com` · `https://openrouter.ai` (`src/lib/models.ts`) | **Node.js OpenSSL** + **حافة كل مزوّد نموذج** | يديره الطرفان تلقائيًا متى دعمت مكتبة OpenSSL في بيئة التشغيل وحافة المزوّد المجموعة الهجينة | عدم تمرير مفاتيح النماذج إلى المتصفح أو إلى وظيفة `verify` في CI |
| **خادم Vercel ⇄ موفّري OAuth وواجهات الإدارة** | `accounts.google.com` · `oauth2.googleapis.com` · `*.googleapis.com` · `github.com` · `api.github.com` · `api.notion.com` · `linear.app` · `api.linear.app` · `www.dropbox.com` · `api.dropboxapi.com` · `api.vercel.com` | **Node.js OpenSSL** + **حافة كل مزوّد OAuth** | يديره كل مزوّد خارجي (مع تفعيل `PKCE S256` في Google وLinear وDropbox وحجب التحويلات التلقائية `redirect: 'error'`) | تشفير الرموز المستلمة فورًا بـ `AES-256-GCM` وتدوير `TOKEN_ENCRYPTION_KEY` دوريًا |

---

## ٤. خطة تدوير `TOKEN_ENCRYPTION_KEY` بلا انقطاع خدمة (`Zero-Downtime Key Rotation Runbook`)

تستخدم `src/lib/tokenEncryption.ts` و`src/lib/userConnectorsStore.ts` نمط **المفتاح المزدوج المحدود بنافذة انتقالية** (المطابق لنمط `BATTLE_VOTE_SECRET_PREVIOUS`):

1. **توليد مفتاح عشوائي كامل (`256-bit`):**
   ```bash
   openssl rand -hex 32
   ```
   يُحفظ في خزنة أسرار بيئة النشر (Vercel Environment Variables لـ Staging/Preview أولًا ثم Production)، **ولا يُكتب أبدًا في المستودع أو في سجلات CI**. تتحقق الدالة `assessTokenEncryptionKeyStrength()` من الإنتروبيا (≥ `128-bit`، بلا قيم مكرّرة أو نص تجريبي) دون إرجاع أي حرف من المفتاح.
2. **التحقق في بيئة Staging / Preview قبل الإنتاج:**
   - ضبط `TOKEN_ENCRYPTION_KEY=<المفتاح_الجديد>` و`TOKEN_ENCRYPTION_KEY_PREVIOUS=<المفتاح_القديم>`.
   - التحقق عبر `/api/health?deep=true` (لحساب المشرف فقط) من أن `tokenEncryption: true` و`tokenEncryptionPreviousKey: true` (قيم منطقية فقط بلا كشف للسر).
   - اختبار المسارات الثلاثة للموصّلات:
     - **الاستعادة (`Restore`)**: قراءة رمز مخزَّن بالمفتاح القديم تنجح وتُعيد تشفير الصف تلقائيًا بالمفتاح الجديد (`rotateConnectorRecordTokens` وعند استخدام أو تجديد الرمز).
     - **الفصل (`Disconnect`)**: فصل موصّل مشفَّر بالمفتاح القديم يفكّ الرمز بالمفتاح السابق لإبطاله لدى المزوّد الخارجي (`/revoke`) ثم يحذف الصف من `user_connectors`.
     - **إعادة الربط (`Reconnect`)**: أي كعكة حالة OAuth جارية وقت التبديل تُفكّ بالمفتاح السابق، وتُحفظ الرموز الجديدة مشفَّرة حصريًا بالمفتاح الجديد (`TOKEN_ENCRYPTION_KEY`).
3. **إعادة تشفير السجلات الخاملة وإغلاق نافذة التدوير:**
   - تمرير `rotateConnectorRecordTokens(env, userId, provider)` على الصفوف القائمة حتى تصير `rotated: false` لجميع الصفوف (كلها مشفَّرة بالمفتاح الجديد وبـ `IV` عشوائي جديد `96-bit`).
   - حذف `TOKEN_ENCRYPTION_KEY_PREVIOUS` من إعدادات البيئة في Vercel والتحقق من عودة `tokenEncryptionPreviousKey: false` في `/api/health?deep=true`.
