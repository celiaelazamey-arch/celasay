# الجرد التشفيري وخطة الجاهزية ما بعد الكم — `docs/CRYPTO-INVENTORY.md`

> مرجع تشغيلي موحّد مبني على تدقيق فعلي لكل ملف في المستودع (`src/`، `tools/`، `supabase/migrations/`، و`.github/workflows/`).
> تحرسه آليًا بوابة `tests/cryptoInventoryAndRotation.test.ts`: أي ملف جديد في `src/` يستدعي خوارزمية تشفير أو تجزئة أو توليد عشوائي دون توثيقه هنا يُسقط CI فورًا.
>
> **حدّ صريح لا ادّعاء فيه:** دعم تبادل المفاتيح الهجين ما بعد الكمومي على طبقة النقل (`TLS X25519MLKEM768`) **غير مقيس في هذه البيئة (`UNMEASURED`)** ولا يُعرض كأنه مفعَّل. أدوات الجرد وتدوير المفاتيح تحمي الأسرار المخزَّنة وتمنع انقطاع الموصّلات، لكنها **لا تُثبت** أن اتصالات الإنتاج تفاوض اليوم على تبادل مفاتيح هجين.

---

## ١. قاعدة الحسم الهندسية تجاه الحوسبة ما بعد الكم (PQC)

1. **لا استبدال لـ `AES-256-GCM` بـ `ML-KEM`:** يؤديان وظيفتين مختلفتين تمامًا؛ `ML-KEM` آلية تغليف مفتاح لتأسيس جلسة اتصال (Key Encapsulation)، بينما `AES-256-GCM` تشفير متماثل مصادَق (AEAD) للبيانات المخزّنة. تحت خوارزمية Grover يحتفظ مفتاح متماثل بطول `256-bit` بهامش أمان يقارب `128-bit`، لذا فالأولوية في البيانات المخزّنة هي **توليد `TOKEN_ENCRYPTION_KEY` بمصدر عشوائية تشفيري حقيقي (`32` بايت مفكوك الترميز) وتدويره الآمن** لا تغيير الخوارزمية.
2. **لا طبقة تشفير مخصّصة داخل مسارات `/api/*`:** حماية النقل (`HTTPS / TLS 1.3`) مسؤولية حافة المنصّة (Vercel Edge) ومكتبة TLS القياسية في Node.js والمزوّدين الخارجيين؛ إدخال تشفير يدوي داخل مسارات الويب يفتح ثغرات تنفيذية دون أن يعوّض مصافحة TLS.
3. **لا ادّعاء لقياس الإنتروبيا من شكل النص وحده:** لا يمكن استنتاج العشوائية التشفيرية لمفتاح مفرد بعد توليده بمجرد حساب تكرار محارفه (فالسلسلة الدورية `0123456789abcdef` المكرّرة أربع مرات تعطي تنوّع محارف ظاهريًا بلا أي عشوائية). لذلك تتحقق `validateTokenEncryptionKeyFormat` و`parseStrict32ByteKey` من **فكّ الترميز الفعلي إلى `32` بايت بالضبط (`hex` بطول `64` محرفًا أو `base64` قياسي بطول `43/44` محرفًا)** ومن غياب الدورات التافهة المكرّرة، مع تثبيت `cryptographicRandomnessProven: false` صراحةً واشتراط التوليد عبر `openssl rand -hex 32` أو `crypto.randomBytes(32)`.
4. **تجميد متعمّد لنطاق `SHA-256` و`ECDSA_P256_SHA256` في هذه المرحلة:**
   - تجزئة `SHA-256` في سلاسل الإثبات والكاش والطابور و`PKCE S256` تحتفظ بهامش مقاومة تصادم قوي (~`128-bit` أمام الهجمات الكمومية المعروفة) ولا تُمسّ ضمن خطة تأمين النقل وتدوير مفاتيح الموصّلات.
   - توقيع مصدر الأدلة `ECDSA_P256_SHA256` في `src/lib/evidenceProvenance.ts` خوارزمية مفتاح عام تتأثر نظريًا بخوارزمية Shor على المدى البعيد، لكنها مخصّصة للتحقق من سلامة سجلات الأدلة الداخلية لا لتشفير أسرار النقل («اجمع الآن وفك لاحقًا» لا ينطبق على توقيع علني سبق التحقق منه وقت الإصدار). أي انتقال مستقبلي إلى توقيع هجين أو `ML-DSA` يتطلب تصميمًا مستقلًا لنسخة المخطط (`schemaVersion: 2`) وتوافق WebCrypto في المتصفحات وNode.js.

---

## ٢. جرد جميع مواضع التشفير والتجزئة والعشوائية في التطبيق (`Application Crypto Inventory`)

### أ) التشفير المتماثل المصادَق (`AEAD`)

| الموضع في الشيفرة | الخوارزمية والصيغة | الغرض | مكان المفتاح والجهة المالكة | الأثر الكمومي والقرار الحالي |
|---|---|---|---|---|
| `src/lib/agentAllowance.ts` | `SHA-256` و`randomUUID` | بصمة يومية لمعرّف الحساب وإيصال لمرة واحدة لمنع تكرار خصم أمر Redis | لا مفاتيح؛ البصمة اسم مستعار لا تشفير ولا تخويل | لا يعتمد على مفتاح عام |
| `src/lib/tokenEncryption.ts` | `AES-256-GCM` (`v1:<iv_b64>:<tag_b64>:<ct_b64>`، `IV=96-bit` عشوائي، `Tag=128-bit`، مع مقارنة ثابتة الزمن `timingSafeEqual`) | تشفير وفكّ تشفير رموز `access_token` و`refresh_token` في `public.user_connectors` وكعكات حالة OAuth الموقّتة، ودعم التدوير غير المنقطع عبر `TOKEN_ENCRYPTION_KEY_PREVIOUS` و`reencryptSecretIfNeeded` و`canDecryptWithActiveKeyOnly`، والتحقق من صيغة `32` بايت مفكوكة الترميز عبر `validateTokenEncryptionKeyFormat` و`parseStrict32ByteKey` | سرّ خادم التطبيق في بيئة Vercel (`TOKEN_ENCRYPTION_KEY` للكتابة والفكّ، و`TOKEN_ENCRYPTION_KEY_PREVIOUS` للفكّ المؤقت أثناء التدوير فقط) | Grover فقط (~`128-bit` أمان فعلي عند مفتاح عشوائي `32` بايت) — **يبقى كما هو مع التدوير المزدوج، وحماية التزامن `CAS`، ومسح السجلات الخاملة** |
| `src/lib/connectorAuth.ts` | يستهلك `AES-256-GCM` عبر `src/lib/tokenEncryption.ts` + `timingSafeEqual` | ختم وفكّ كعكة حالة OAuth (`state` + `codeVerifier` + `userId` + انتهاء الصلاحية) ومقارنة رموز الحماية بزمن ثابت | سرّ التطبيق (`TOKEN_ENCRYPTION_KEY` / `TOKEN_ENCRYPTION_KEY_PREVIOUS`، و`CRON_SECRET` / `SENTINEL_SECRET`) | Grover فقط — **يبقى كما هو؛ الكعكات الجارية وقت التبديل تُفكّ بالمفتاح السابق بسلاسة** |

### ب) التوقيع الرقمي بالمفتاح العام (`Asymmetric Signatures`)

| الموضع في الشيفرة | الخوارزمية والصيغة | الغرض | مكان المفتاح والجهة المالكة | الأثر الكمومي والقرار الحالي |
|---|---|---|---|---|
| `src/lib/evidenceProvenance.ts` | `ECDSA` على المنحنى `P-256` مع `SHA-256` عبر WebCrypto (`EVIDENCE_PROVENANCE_ALGORITHM = 'ECDSA_P256_SHA256'`) | إثبات مصدر سجلات الأدلة وقرارات المراجعة البشرية (`Evidence & Decision v1`) بلا أي سلطة تنفيذ شبكي | مفاتيح `CryptoKey` يمرّرها المُستدعي صراحةً مع معرّف `keyId` موثوق في سجل المفاتيح | يتأثر نظريًا بـ Shor كمفتاح عام مستقبلي، لكنه توقيع نزاهة لا سرّية نقل — **خارج نطاق التعديل الحالي بقرار صريح (ينتقل لاحقًا عبر `schemaVersion: 2` عند نضج دعم `ML-DSA` في WebCrypto)** |

### ج) رموز مصادقة الرسائل (`HMAC-SHA256` + `timingSafeEqual`) — مفصولة صارمًا عن مفاتيح التشفير

| الموضع في الشيفرة | الخوارزمية والصيغة | الغرض | مكان المفتاح والجهة المالكة | الأثر الكمومي والقرار الحالي |
|---|---|---|---|---|
| `src/lib/battleReceipt.ts` | `HMAC-SHA256` (`celasay:battle:v1:...`) + `timingSafeEqual` + `randomUUID` | توقيع والتحقق من إيصالات مواجهات النماذج `A/B` لمنع تزوير التصويت، مع فصل كامل عن مفاتيح التشفير ودعم مفتاح انتقال/تدوير للتحقق فقط (`BATTLE_VOTE_SECRET_PREVIOUS`) | سرّ التطبيق المخصّص في Vercel (`BATTLE_VOTE_SECRET` للتوقيع والتحقق، و`BATTLE_VOTE_SECRET_PREVIOUS` للتحقق المؤقت فقط — بلا أي اشتقاق من `TOKEN_ENCRYPTION_KEY` أو `TOKEN_ENCRYPTION_KEY_PREVIOUS`) | متماثل (Grover فقط) — **يبقى كما هو مع فصل المفاتيح ودعم الانتقال الآمن** |
| `src/lib/deployConsent.ts` | `HMAC-SHA256` + `timingSafeEqual` + `randomUUID` | إصدار والتحقق من رمز موافقة نشر إنتاجي قصير العمر وأحادي الاستهلاك (`jti` ذرّي) | سرّ التطبيق (`DEPLOY_CONSENT_SECRET` في Vercel Production) | متماثل (Grover فقط) — **يبقى كما هو (يفشل مغلقًا عند غياب السر أو ضعفه)** |
| `src/lib/purgeToken.ts` | `HMAC-SHA256` + `timingSafeEqual` + `crypto.randomUUID` | توقيع رمز التأكيد ثنائي الخطوة لحذف بيانات المستخدم (`POST /api/supabase/purge`) بفصل كامل عن مفاتيح التشفير ودعم مفتاح سابق للتحقق فقط (`PURGE_TOKEN_SECRET_PREVIOUS`) | سرّ التطبيق المخصّص (`PURGE_TOKEN_SECRET` للتوقيع والتحقق، و`PURGE_TOKEN_SECRET_PREVIOUS` للتحقق المؤقت خلال مهلة الـ65 ثانية فقط — بلا أي اشتقاق من `TOKEN_ENCRYPTION_KEY` أو `TOKEN_ENCRYPTION_KEY_PREVIOUS`) | متماثل (Grover فقط) — **يفشل مغلقًا عند غياب `PURGE_TOKEN_SECRET`** |

### د) التجزئة التشفيرية (`SHA-256` بدون مفتاح) و`PKCE S256`

| الموضع في الشيفرة | الخوارزمية | الغرض | مكان المفتاح والجهة المالكة | القرار الحالي |
|---|---|---|---|---|
| `src/lib/executionProof.ts` | `SHA-256` (`crypto.subtle.digest`) | بصمات سلاسل إثبات التنفيذ وسجل الأحداث غير القابل للتلاعب | بلا مفتاح (تجزئة علنية حتمية) | **لا يُغيَّر** (خارج نطاق النقل بقرار صريح) |
| `src/lib/intentContract.ts` | `SHA-256` (`node:crypto`) | تثبيت بصمة عقد النية قبل التنفيذ | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/purgeControl.ts` | `SHA-256` (`node:crypto`) | تثبيت بصمة معاينة الحذف المحكوم قبل التنفيذ | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/makerChecker.ts` | `SHA-256` (`node:crypto`) على حمولة `canonicalJson` | بصمة حمولة بوابة Maker–Checker (G2a): ربط حكم المدقق المستقل بالحمولة الدقيقة التي ستُنفَّذ ومنع التبديل في اللحظة الأخيرة (TOCTOU) | بلا مفتاح (تجزئة علنية حتمية؛ لا تُخزَّن ولا تُرسل إلا بادئة 8 أحرف في سجل الحظر) | **لا يُغيَّر** (نزاهة لا سرية) |
| `src/lib/writeToolGate.ts` | `SHA-256` (`node:crypto`) | بصمات محتوى كتابات مساحة العمل (`contentSha256` لكل ملف في حمولة Maker–Checker) وبصمة لقطة المجموعة المطبّقة (`snapshotHash`) في إثبات بوابة الكتابة المرخّصة — المدقق يرى البصمات لا النصوص الخام | بلا مفتاح (تجزئة علنية حتمية) | **لا يُغيَّر** (نزاهة لا سرية) |
| `src/lib/offlineQueue.ts` | `SHA-256` (`crypto.subtle.digest`) | بصمة عدم تكرار المهام في الطابور غير المتصل | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/responseCache.ts` | `SHA-256` (`crypto.subtle.digest`) | مفتاح تجزئة الكاش المطابق حرفيًا | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/driveIndex.ts` | `SHA-256` (`crypto.subtle.digest`) | بصمة محتوى صف فهرس Drive (`content_hash` على الاسم + المقتطف المموّه + نوع MIME) لكشف تغيّر الملف المفهرس | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/semanticProbe.ts` | `SHA-256` (`crypto.subtle.digest`) | بصمة زوج المقارنة الدلالية بلا حفظ نص المستخدم (مطابقة لتعليق `supabase/migrations/20261212000000_semantic_probe_samples.sql`) | بلا مفتاح | **لا يُغيَّر** |
| `src/lib/googleDriveConnector.ts` | `SHA-256` (`PKCE S256`) + `randomBytes` | اشتقاق `code_challenge` وتوليد `state` و`code_verifier` لمصافحة OAuth مع Google | رمز مؤقت لكل مصافحة داخل كعكة مشفَّرة | **يبقى كما هو** (معيار RFC 7636) |
| `src/lib/connectors/dropbox.ts` | `SHA-256` (`PKCE S256`) + `randomBytes` | اشتقاق `code_challenge` وتوليد `state` و`code_verifier` لمصافحة OAuth مع Dropbox | رمز مؤقت لكل مصافحة داخل كعكة مشفَّرة | **يبقى كما هو** (معيار RFC 7636) |
| `src/lib/connectors/linear.ts` | `SHA-256` (`PKCE S256`) + `randomBytes` | اشتقاق `code_challenge` وتوليد `state` و`code_verifier` لمصافحة OAuth مع Linear | رمز مؤقت لكل مصافحة داخل كعكة مشفَّرة | **يبقى كما هو** (معيار RFC 7636) |
| `src/app/api/health/route.ts` | `SHA-256` (`node:crypto.createHash`) — مقتطعة ١٢ خانة | بصمة المجلد المثبّت في Drive تُنشر في `/api/health` بدل معرّفه: تثبت **أيّ** مجلد يستخدمه الإنتاج بلا كشفه، لأن معرّف المجلد قدرةٌ — من يملكه ويصل للمجلد يستطيع مخاطبته. البصمة أحادية الاتجاه: تؤكّد قيمة تعرفها ولا تستخرج قيمة لا تعرفها | بلا مفتاح؛ تجزئة علنية حتمية لمعرّف غير سرّي بطبيعته | **لا يُغيَّر** (البوابة تحتاجها لإثبات عدم التحوّل إلى مجلد آخر) |
| `src/lib/driveProjectSync.ts` | `randomBytes` | حدود `multipart/related` عند رفع ملفات المشروع إلى Drive — فصل عشوائي يمنع أن تتطابق حدودة مع محتوى ملف، وهو ما يحوّل رفعًا بريئًا إلى حقن أجزاء | بلا مفتاح؛ عشوائية لكل ملف | **يبقى كما هو** (المتطلّب من RFC 7578 §4.1) |
| `src/lib/pcp/grants.ts` | `SHA-256` (`node:crypto.createHash`) + `randomBytes` (16 بايت) + `randomUUID` | بصمة رموز قدرة PCP (`cap`): يُخزَّن في Redis `sha256(cap)` فقط ويُبحث بها، فتسريب المخزن لا يمنح الروابط؛ الرمز الخام 128-بت عشوائي يُعرض للمالك مرة واحدة عند الإصدار. العشوائية هنا هي أمان النداء ذاته (تخمين الرابط = تخمين 2^128) | بلا مفتاح؛ الرمز نفسه هو السرّ ويُعامل كذلك (انتهاء ≤24h وإلغاء فوري) | **لا يُغيَّر** (تجزئة علنية حتمية لسرٍّ عالي الانتروبيا؛ المقاومة أمام Grover تناسب زمن حياة المنح القصير) |

### هـ) التوليد العشوائي التشفيري (`CSPRNG`: معرفات التتبع، `nonce`، وحالة OAuth)

| الموضع في الشيفرة | الدالة | الغرض | الجهة المالكة |
|---|---|---|---|
| `src/proxy.ts` | `crypto.getRandomValues` | توليد `nonce` عشوائي لكل طلب لسياسة أمان المحتوى (`CSP`) | التطبيق (WebCrypto على الحافة/الخادم) |
| `src/lib/connectors/github.ts` | `randomBytes` (`node:crypto`) | توليد `state` عشوائي لمصافحة GitHub OAuth | التطبيق |
| `src/lib/notionConnector.ts` | `randomBytes` (`node:crypto`) | توليد `state` عشوائي لمصافحة Notion OAuth | التطبيق |
| `src/app/api/agent/route.ts` | `crypto.randomUUID` | توليد معرّف تتبع `traceId` لكل دورة وكيل | التطبيق |
| `src/lib/agentEngine.ts` | `crypto.randomUUID` | توليد معرّف تتبع داخلي للوكيل (أما بصمة السياق السريعة فمسمّاة صراحةً كدالة غير تشفيرية) | التطبيق |
| `src/lib/apiGuard.ts` | `crypto.randomUUID` | توليد معرّف الطلب (`x-request-id`) الذي يُختم على كل رد من الحارس الأمامي الموحّد ويربط رفض الحماية بسطر سجله؛ ليس سرًّا ولا يدخل أي تجزئة أو تخويل | التطبيق |
| `src/lib/cells/contract.ts` · `src/lib/cells/mcp.ts` | `crypto.randomUUID` | معرّفات تتبع استدعاء الخلايا | التطبيق |
| `src/lib/agentQuota.ts` | `crypto.randomUUID` | معرّف حجز الحصة (`request_id`) — يجب أن يكون **UUID** لأن عمود الدفتر `uuid` والعميل يرفض غيره بـ`invalid-input` (وهو يُترجَم 503 فشلًا مغلقًا)؛ ليس سرًّا ولا يدخل أي تجزئة | التطبيق (يُسجَّل في السجلات المهيكلة للإسناد) |
| `src/lib/cloudSync.ts` | `crypto.randomUUID` | مفتاح عدم تكرار (`idempotency key`) للمزامنة السحابية (يرفض العمل إن غاب المولّد) | التطبيق |
| `src/lib/workspace.ts` | `crypto.randomUUID` / `crypto.getRandomValues` | توليد معرّفات عناصر مساحة العمل | التطبيق |
| `supabase/migrations/*.sql` | `gen_random_uuid()` | معرّفات صفوف الجداول في Postgres 17 | محرّك قاعدة بيانات Supabase |

### و) أدوات التحقق والمختبرات غير المتصلة في `tools/` (خارج مسار تشغيل المستخدمين)

| الأداة | الخوارزمية / الوظيفة | العلاقة بالإنتاج |
|---|---|---|
| `tools/rsa_lab.py` · `tools/quantum_lattice_lab.py` · `tools/solve_lock2_ecm.py` | مختبرات تعليمية/رياضية أوفلاين لدراسة تحليل `RSA` وشبكات `LWE` وتجزئة `SHA-256` في الاختبارات | **معزولة كليًا عن `src/` وعن مسارات `/api/*`**؛ لا يُستورد منها أي كود في التطبيق (انظر `docs/QUANTUM-LATTICE-LAB-AR.md`) |
| `tools/tls_pq_probe.py` | أداة قراءة فقط تفحص عبر `openssl s_client` ما إذا كان الخادم يفاوض `X25519MLKEM768` أم `CLASSICAL_ONLY` مع إعلان قدرة عميل OpenSSL أولًا | أداة تشخيص خارجي مستقلّة (انظر `docs/TLS-PQ-PROBE-AR.md`) |
| `tools/rotateConnectorKeys.mjs` | أداة تشغيلية محدودة الصلاحيات وقابلة لإعادة التشغيل لمعاينة (`--preview` افتراضيًا دون أي كتابة) وتدوير (`--execute` بـ `CAS PATCH` وترقيم `Keyset Cursor`) والتحقق النهائي (`--verify-retirement` يمنع إزالة المفتاح السابق ما دام أي سجل يحتاجه) دون طباعة أي أسرار أو رموز | أداة تشغيلية للمالك/المشغّل أثناء تدوير `TOKEN_ENCRYPTION_KEY` (تقبل مفتاح دور مقيّد `CONNECTOR_ROTATION_SUPABASE_KEY`) |
| `tools/proofRetry.mjs` · `tools/proofVerification.mjs` · `tools/verify_real.py` · `tools/vercel_deploy_agent.py` | بصمات `SHA-256` لحزم الأدلة الثابتة، واتصال `ssl.create_default_context()` القياسي في أداة النشر | أدوات CI وتشغيل أوفلاين؛ لا خوارزميات مخصّصة |

---

## ٣. جرد اتصالات `TLS` والجهات التي تديرها (`Platform & Upstream TLS Inventory`)

لا ينهي كود `Celasay` جلسات `TLS` بنفسه في أي موضع؛ كل اتصال يعتمد على حافة المزوّد ومكتبة TLS القياسية في المتصفح أو Node.js:

| مسار الاتصال | النطاقات الفعلية في الشيفرة | من يدير إعدادات `TLS` وتبادل المفاتيح؟ | حالة دعم التبادل الهجين ما بعد الكمومي (`X25519MLKEM768`) | الإجراء المسموح في `Celasay` |
|---|---|---|---|---|
| **المتصفح ⇄ واجهة ومسارات التطبيق** | `https://celasay.vercel.app` (+ ترويسة `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload` في `src/proxy.ts`) | **Vercel Edge Network** + متصفح المستخدم | **غير مقيس (`UNMEASURED`)** من بيئة الوكيل (`UNREACHABLE` + عميل الصندوق `OpenSSL 3.0.20` لا يدعم `MLKEM`؛ القياس الصادق يتم من خارج الصندوق بـ `OpenSSL ≥ 3.2` عبر `tools/tls_pq_probe.py` كما يوثّق `docs/TLS-PQ-PROBE-AR.md`) | الحفاظ على `HSTS` و`CSP`؛ **عدم إضافة تشفير مخصّص داخل `/api/*`**؛ مراجعة إعدادات TLS الرسمية في Vercel عند تحديثها |
| **خادم Vercel ⇄ قاعدة البيانات والمصادقة** | `https://*.supabase.co` (`src/lib/supabaseConfig.ts`, `src/app/api/supabase/*`) | **Node.js (OpenSSL في بيئة Vercel Node 24/26)** كعميل + **Supabase / Cloudflare Edge** كخادم | **غير مقيس في الإنتاج**؛ تحكمه نسخة OpenSSL في صورة تشغيل Vercel وإعدادات حافة Supabase/Cloudflare | إبقاء جميع النداءات عبر `https://` فقط (`redirect: 'error'`) وتحديث نسخة Node في Vercel/CI (`Node 24/26`) |
| **خادم Vercel ⇄ مخزن الحصص الموزّع** | `https://*.upstash.io` (`src/lib/redis.ts` — يرفض صراحةً عناوين `rediss://` الخام ويحصر الاتصال بـ HTTPS REST) | **Node.js OpenSSL** + **Upstash Edge** | **غير مقيس في الإنتاج**؛ تحكمه حافة Upstash ومكتبة TLS في Node.js | الإبقاء على مسار REST عبر `https://` فقط |
| **خادم Vercel ⇄ مزوّدي النماذج الخارجيين** | `https://api.openai.com` · `https://generativelanguage.googleapis.com` · `https://openrouter.ai` (`src/lib/models.ts`) | **Node.js OpenSSL** + **حافة كل مزوّد نموذج** | **غير مقيس في الإنتاج**؛ يديره الطرفان تلقائيًا متى دعمت مكتبة OpenSSL في بيئة التشغيل وحافة المزوّد المجموعة الهجينة | عدم تمرير مفاتيح النماذج إلى المتصفح أو إلى وظيفة `verify` في CI |
| **خادم Vercel ⇄ موفّري OAuth وواجهات الإدارة** | `accounts.google.com` · `oauth2.googleapis.com` · `*.googleapis.com` · `github.com` · `api.github.com` · `api.notion.com` · `linear.app` · `api.linear.app` · `www.dropbox.com` · `api.dropboxapi.com` · `api.vercel.com` | **Node.js OpenSSL** + **حافة كل مزوّد OAuth** | **غير مقيس في الإنتاج**؛ يديره كل مزوّد خارجي (مع تفعيل `PKCE S256` في Google وLinear وDropbox وحجب التحويلات التلقائية `redirect: 'error'`) | تشفير الرموز المستلمة فورًا بـ `AES-256-GCM` وتدوير `TOKEN_ENCRYPTION_KEY` وفق التسلسل أدناه |

---

## ٤. التسلسل التشغيلي الدقيق لتدوير `TOKEN_ENCRYPTION_KEY`، وحماية التزامن، وخطة التراجع

### أ) الترتيب التشغيلي الإلزامي (نشر الكود يسبق تبديل المفاتيح)

1. **المرحلة ٠ — نشر النسخة الداعمة للتدوير أولًا من دون تغيير المفاتيح:**
   - انشر الكود الذي يدعم `TOKEN_ENCRYPTION_KEY_PREVIOUS` مع إبقاء `TOKEN_ENCRYPTION_KEY = K_old` و`TOKEN_ENCRYPTION_KEY_PREVIOUS` فارغًا.
   - **لماذا؟** لأن فصل نشر الكود عن تبديل المفاتيح يضمن أن النسخة المنشورة تفهم المفتاحين قبل أن يُكتب بايت واحد بالمفتاح الجديد.
2. **المرحلة ١ — توليد مفتاح `32` بايت والتحقق في Staging أولًا:**
   - ولّد المفتاح بمصدر عشوائية تشفيري موثوق حصريًا:
     ```bash
     openssl rand -hex 32
     # أو: openssl rand -base64 32
     ```
   - افحص الصيغة بـ `parseStrict32ByteKey` / `validateTokenEncryptionKeyFormat` للتأكد من فكّ الترميز إلى **`32` بايت بالضبط** وغياب الأنماط الدورية التافهة (علمًا أن الفحص يتحقق من الصيغة والطول المفكوك لا من إثبات مصدر العشوائية).
   - طبّق التبديل في Staging أولًا واختبر الاستعادة والفصل وإعادة الربط ومسح السجلات الخاملة والتراجع قبل لمس Production.
3. **المرحلة ٢ — تبديل المفاتيح (`Cutover`):**
   - اضبط `TOKEN_ENCRYPTION_KEY = K_new` (يصبح المفتاح النشط لكل تشفير جديد وإعادة تشفير) و`TOKEN_ENCRYPTION_KEY_PREVIOUS = K_old` (للفكّ المؤقت فقط).
   - تحقّق عبر `/api/health?deep=true` (لحساب المشرف) من `tokenEncryption: true` و`tokenEncryptionPreviousKey: true`.
4. **المرحلة ٣ — إعادة تشفير السجلات النشطة والخاملة بأمان تزامن (`CAS`):**
   - تعيد مسارات الموصّلات النشطة تشفير السجل عند القراءة أو التجديد عبر `rotateConnectorRecordSnapshot`، والتي تستخدم طلب `PATCH` مشروطًا بـ `Compare-And-Swap` (`WHERE updated_at = ... AND encrypted_refresh_token = ... AND encrypted_access_token = ...`):
     - إذا حدّث طلب متزامن الرمزَ أثناء إعادة التشفير، يفشل شرط `CAS` (`0` صفوف محدَّثة) **فلا يُستبدل الرمز الأحدث أبدًا**.
     - إذا فصل المستخدم الموصّل (`DELETE`) بالتزامن مع إعادة التشفير، لا يُعيد `PATCH` إنشاء السجل المحذوف أبدًا (`skippedReason: 'concurrent-modification-or-delete'`).
   - لتغطية **السجلات الخاملة (`Dormant Records`)** التي لم يفتح أصحابها التطبيق، شغّل الأداة محدودة الصلاحيات في وضع المعاينة أولًا ثم وضع التنفيذ القابل لإعادة التشغيل:
     ```bash
     node tools/rotateConnectorKeys.mjs --preview
     node tools/rotateConnectorKeys.mjs --execute
     ```
     حيث يمسح `sweepAndRotateDormantConnectors` جميع صفوف `public.user_connectors` بترقيم المؤشر الترتيبي (`Keyset Cursor` على `user_id,provider` فلا يتخطّى أي صف عند حدوث حذف متزامن) ويعيد تشفيرها بـ `CAS PATCH` دون طباعة أي رموز أو مفاتيح.
5. **المرحلة ٤ — بوابة التحقق الصارمة قبل حذف `TOKEN_ENCRYPTION_KEY_PREVIOUS`:**
   - **محظور حذف `TOKEN_ENCRYPTION_KEY_PREVIOUS` لمجرد نجاح اختبارات CI أو عمل حساب واحد.**
   - شغّل بوابة التقاعد (`node tools/rotateConnectorKeys.mjs --verify-retirement` / `verifyAllConnectorsRotatedToActiveKey(env)`) للتحقق من أن `100%` من صفوف `public.user_connectors` (النشطة والخاملة) تُفكّ بالمفتاح النشط `K_new` وحده (`canDecryptWithActiveKeyOnly` ⇐ `stillRequiresPreviousKeyRows === 0` و`unreadableRows === 0` و`complete === true` و`safeToRemovePreviousKey === true`)؛ تعيد الأداة رمز خروج `1` وتمنع الحذف ما دام سجل واحد يحتاجه.
   - عندها فقط يُحذف `TOKEN_ENCRYPTION_KEY_PREVIOUS` من إعدادات البيئة في Vercel ويُتحقق من عودة `tokenEncryptionPreviousKey: false`.

### ج) فصل مفاتيح التوقيع عن التشفير وخطة الانتقال للتواقيع القديمة (`HMAC Transition Plan`)

- **حظر خلط الاستخدام:** لا يُستخدم `TOKEN_ENCRYPTION_KEY` ولا `TOKEN_ENCRYPTION_KEY_PREVIOUS` مطلقًا لتوقيع أو التحقق من تواقيع `HMAC` في `src/lib/battleReceipt.ts` أو `src/lib/purgeToken.ts`.
- **انتقال إيصالات `Battle` التاريخية (`battleReceipt.ts`):** كل إيصال جديد يُوقَّع حصريًا بـ `BATTLE_VOTE_SECRET` (≥`32` حرفًا). إذا كانت بيئة قديمة قد أصدرت إيصالات تاريخية قبل ضبط `BATTLE_VOTE_SECRET` (عبر الصيغة القديمة `token-encryption:<old_key>`)، يُضبط `BATTLE_VOTE_SECRET` بسرّ عشوائي مستقل جديد، وتوضع السلسلة القديمة صراحةً في `BATTLE_VOTE_SECRET_PREVIOUS` للتحقق المؤقت فقط دون إصدار أي توقيع جديد بها، ثم تُحذف بعد انتهاء نافذة القبول.
- **انتقال وتدوير رموز تأكيد الحذف (`purgeToken.ts`):** كل رمز تأكيد جديد يُوقَّع حصريًا بـ `PURGE_TOKEN_SECRET` (≥`32` حرفًا، وعمره الكلي `65` ثانية شاملة هامش الساعة). عند تدوير السرّ (أو الانتقال من بيئة قديمة)، يوضع السرّ السابق في `PURGE_TOKEN_SECRET_PREVIOUS` للتحقق فقط ريثما تنقضي مهلة الـ`65` ثانية للرموز الجارية، ثم يُحذف فورًا.

### ب) خطة التراجع الآمن (`Rollback Runbook`) — تحذير حرج

> ⚠️ **لا تتراجع أبدًا عن نسخة التطبيق (`Code Rollback`) إلى إصدار سابق لا يدعم `TOKEN_ENCRYPTION_KEY_PREVIOUS` بعد أن يكون `K_new` قد شفّر أي سجل في `user_connectors`؛** فالنسخة القديمة تقرأ مفتاحًا واحدًا فقط وستعجز عن فكّ السجلات المشفَّرة بـ `K_new` أو بـ `K_old` أحدهما.

إذا لزم التراجع عن المفتاح الجديد `K_new` والعودة إلى `K_old` أثناء نافذة التدوير:
1. **أبقِ نسخة الكود الحالية الداعمة للمفتاحين منشورة كما هي.**
2. **اعكس متغيّري البيئة:** اضبط `TOKEN_ENCRYPTION_KEY = K_old` و`TOKEN_ENCRYPTION_KEY_PREVIOUS = K_new`.
   - السجلات الخاملة التي بقيت على `K_old` تُفكّ مباشرةً كمفتاح نشط.
   - السجلات التي شُفِّرت بـ `K_new` أثناء المحاولة الملغاة تُفكّ عبر `TOKEN_ENCRYPTION_KEY_PREVIOUS = K_new` بلا انقطاع.
3. شغّل `sweepAndRotateDormantConnectors(env)` لإعادة تشفير السجلات التي كُتبت بـ `K_new` رجوعًا إلى `K_old`، ثم تحقّق عبر `verifyAllConnectorsRotatedToActiveKey(env)` (`safeToRemovePreviousKey === true`) قبل إزالة `K_new` من `TOKEN_ENCRYPTION_KEY_PREVIOUS`.
