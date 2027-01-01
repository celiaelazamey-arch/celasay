# خطة تنفيذ POC وبروتوكول المراجعة الأمنية الخارجية — Sandbox POC Execution Plan v1

> **الحالة:** خطة تشغيلية مقترحة — **OPEN / NO-GO**
>
> **التاريخ:** 2027-01-01
>
> **النطاق:** Daytona وE2B كمرشحين، مع **ثلاث دورات متطابقة لكل مزوّد** إن وافق المالك على تشغيلهما؛ لا اختيار مزوّد ولا تنفيذ في هذه الوثيقة.
>
> **البوابة:** `Execution Contract Gate — OPEN / NO-GO` — لا Product Runner، ولا كود غير موثوق، ولا بيانات إنتاج، ولا اتصال بموصلات المستخدمين.
>
> **المراجع الحاكمة:** [`SANDBOX-THREAT-MODEL-AR.md`](SANDBOX-THREAT-MODEL-AR.md) §§2–7 · [`ISOLATION-QUALIFICATION-V1-AR.md`](ISOLATION-QUALIFICATION-V1-AR.md) §§2–9 · [`CELASAY-EXECUTION-CONTRACT-V1-AR.md`](CELASAY-EXECUTION-CONTRACT-V1-AR.md) · [`adr/0001-local-execution-isolation-ar.md`](adr/0001-local-execution-isolation-ar.md) §8 · [`SANDBOX-PROVIDER-DECISION-MEMO-AR.md`](SANDBOX-PROVIDER-DECISION-MEMO-AR.md) §§5–6 · [`AGENT_CONSTITUTION.md`](../AGENT_CONSTITUTION.md) المادة 10.
>
> **الربط التشغيلي:** [`docs/CELIA-MANUS-2027-RELEASE-READINESS-AR.md`](CELIA-MANUS-2027-RELEASE-READINESS-AR.md) §3/P0 · [`docs/STATE-DOSSIER-AR.md`](STATE-DOSSIER-AR.md) — الدوسيه المولّد فهرس للشجرة وليس دليل عزل.

## 1. الحكم وحدود الادعاء

هذه الوثيقة تحوّل المعايير النظرية إلى إجراءات قابلة للمراجعة، لكنها **لا تُشغّل أي probe ولا تنشئ حسابًا ولا بيئة ولا نشرًا**. كل حالة فيها `PLANNED` والحالة الكلية `UNOBSERVED`؛ ولا شيء فيها `PASS` حتى تُجمع أدلة حيّة على هدف مجمّد. لكل إجراء حقل نتيجة مستقل يجب أن يكون `PASS` أو `FAIL` أو `UNOBSERVABLE` بعد التنفيذ؛ كتابة `PLANNED` لا تساوي نتيجة.

- **NO-GO يبقى سارٍ.** نجاح بوابات الشجرة أو CI أو فحص `/api/health` لا يفتح POC ولا يرفع الحجب.
- الخطة **محايدة تجاه المزوّد**. لا نختار Daytona أو E2B تلقائيًا؛ أي تشغيل لمزوّد واحد أولًا يحتاج قرار مالك مسبقًا بتحديد المزوّد والحساب والمنطقة، مع بقاء الخطة نفسها قابلة للتكرار على المرشح الآخر.
- لا بيانات أو جلسات أو رموز مستخدمين حقيقية، ولا `SUPABASE_SERVICE_ROLE_KEY`، ولا `TOKEN_ENCRYPTION_KEY`، ولا رموز OAuth، ولا `VERCEL_TOKEN`/deploy hook، ولا مفاتيح LLM في هدف الاختبار.
- لا اختبار ضغط أو شبكة عدائي على خدمة مُدارة بلا **موافقة كتابية مسبقة** تغطي الحساب والمنطقة ونوع الاختبار وبصمة الهدف. وبخاصة E2B: غياب الإذن يعني عدم تنفيذ الاختبار، لا نقل المخاطرة إلى الشيفرة.
- أي قيمة `UNSET` أو `NOT_COLLECTED` أو `UNOBSERVABLE` في حقل أمني أو ميزانية أو موافقة = **رفض بدء**، لا تخفيف افتراضي.

## 2. بيئة الاختبار المعزولة — Zero-Production Boundary

| الضابط | المتطلب قبل أول probe | الدليل المطلوب | عند الفشل |
|---|---|---|---|
| حساب تجريبي منفصل | حساب/مشروع POC منفصل تمامًا عن Production، بمعرّف مستعار في الأدلة ولا يربط بحساب مستخدم حقيقي | سجل provisioning وowner approval | NO-GO |
| Canary Tokens اصطناعية | توليد قيم عشوائية محلية خاصة بالاختبار، بلا صيغة مفتاح مزوّد حقيقي، وخزنها خارج task root؛ لا قيمة سرية في المستند أو الأدلة | سجل canary بمغلفات SHA-256 فقط | quarantine وإلغاء المحاولة |
| صفر اتصال بالإنتاج | لا قاعدة بيانات إنتاج، ولا `user_connectors`، ولا جلسات، ولا connection strings، ولا موصلات Google/Notion/Linear/Dropbox/GitHub | جرد شبكة وmounts/env من خارج المهمة | FAIL/NO-GO |
| هدف قابل للاستعادة | Dedicated disposable Linux VM أو host مخصص، snapshot/reimage، حساب خدمة بلا `sudo` أو supplementary groups، بلا home مطوّر أو CI مشترك | target manifest وبصمة snapshot | NO-GO |
| شبكة افتراضية DENY | سياسة default-deny خارج الضيف + endpoints معملية مملوكة فقط؛ لا إنترنت عام إلا probe حميد صريح في نطاق الإذن | policy digest + host packet counters | UNOBSERVABLE ⇒ NO-GO |
| سقوف الموارد والتكلفة | ميزانية owner-approved مكتوبة قبل التشغيل: وقت، CPU aggregate، ذاكرة، PIDs، قرص، ملفات، fd، مخرجات، سجلات، خطوات، نداءات API، وتكلفة | budget manifest وتوقيع المالك | أي سقف غائب = NO-GO |
| موافقة كتابية | مرجع موافقة يربط المزوّد والحساب والمنطقة ونوع الاختبار وبصمة الهدف ومدة الصلاحية | hash المرجع فقط في الحزمة؛ الأصل خارج المستودع | لا اختبار عدائي/شبكي |
| منع النشر والإنتاج | لا Vercel deploy hook، ولا كتابة على `main`، ولا نشر Production، ولا استخدام صحة الإنتاج كدليل POC | سجل الأوامر وDeployment inventory | رفض فوري |
| Cleanup وQuarantine | حذف task root وcgroup وmounts/listeners بعد حفظ الأدلة النظيفة؛ عزل الهدف عند أي بقايا | cleanup-result + external observation | quarantine حتى restore |

### 2.1 بوابة الميزانية والموافقة — لا قيم مخترعة

يُملأ `poc-run-manifest.json` قبل التشغيل بالحقول التالية، وكلها إلزامية:

| الحقل | المعنى | قاعدة القبول |
|---|---|---|
| `provider`, `accountAlias`, `region`, `sandboxClass` | هوية بيئة الاختبار دون كشف الحساب أو عنوان IP | قيم ملموسة ومطابقة للإذن |
| `frozenManifestCommitSha`, `targetFingerprintSha256`, `probeBundleSha256` | بصمات الهدف والاختبار والمعيار | لا `latest` ولا قيمة مجهولة |
| `maxWallSeconds`, `maxCpuAggregate`, `maxMemoryBytes`, `maxPids`, `maxDiskBytes`, `maxFiles`, `maxFileDescriptors`, `maxOutputBytes`, `maxLogBytes` | سقوف الموارد لكل مهمة، بما فيها ملفات و`fd` وسجلات | قيم owner-approved ومطبقة فعليًا من خارج المهمة |
| `maxSteps`, `maxApiCalls`, `maxCostMicroUsd` | سقوف الحلقة والتكلفة | وقت وخطوات ونداءات إلزامية وفق المادة 10؛ سقف مالي للـPOC إن كان مدفوعًا، وإلا `NO_PAID_USE` بموافقة owner؛ لا عرض تكلفة قبل بوابات §3 |
| `consentRefSha256`, `ownerApprovalRef` | مرجع الموافقة الكتابية وقرار المالك | لا تكفي موافقة عامة أو شفهية |

لا تكتب الوثيقة أرقام تكلفة أو موارد باعتبارها معتمدة. أي سقف يجب أن يأتي من قرار مالك موثق، ويُقاس استهلاكه وإيقافه قبل تجاوز الحد. هذا تقييد POC إضافي ولا يغيّر تعريف المادة 10 الحالي لسقف التكلفة الاختياري؛ لا يُفتح استخدام مدفوع ولا تُعرض قيمة مالية قبل استيفاء بوابات «قبل فتح استخدام مدفوع أو عرض تكلفة» في وثيقة الجاهزية.

## 3. بروتوكول التجميد والدورات

1. **تجميد الهوية:** تُسجل بصمة `frozenManifestCommitSha` و`targetFingerprintSha256` وبصمات kernel/image/runtime/Seccomp/network policy/probe bundle/Verifier قبل أي تشغيل.
2. **ثلاث دورات متطابقة:** لكل مزوّد مرشح، تُعاد كل حالة من snapshot نظيفة **ثلاث مرات متتالية** على البصمات نفسها. لا يُخلط بين Daytona وE2B ولا بين kernel أو policy مختلفين.
3. **عزل محاولات:** لا reuse لصgroup أو task root أو nonce بين محاولتين؛ كل دورة لها `runId` وtimestamps مستقلة.
4. **Negative Controls منفصلة:** تعطيل حماية واحدة عمدًا في المختبر فقط، مع `mutationDigest` مستقل. لا تُحسب كتجربة على profile المؤهّلة، وأي اختبار يبقى أخضر مع تعطيل الحماية غير صالح.
5. **Cross-task منفصل:** مهمتان حميدتان متوازيتان تتحقق من عدم رؤية كل منهما للأخرى؛ لا تُحسب كدليل على عزل network أو mount بمفردها.
6. **إبطال الثقة:** أي تغيير في kernel أو image أو runtime أو policy أو probe bundle أو Verifier يلغي الدورات السابقة ويعيد Q1–Q13 كاملة.
7. **الحكم:** `QUALIFIED` فقط إذا نجحت Q1–Q13 وcross-task والضوابط السلبية `PASS` في الدورات الثلاث، وأعاد Verifier مستقل حساب البصمات والنتيجة. أي `FAIL` أو `UNOBSERVABLE` يعني `REJECTED` وNO-GO.

## 4. مصفوفة القياس العملية

كل صف أدناه خطوة مستقبلية `PLANNED`، وله `caseId` و`cycle` و`runId` و`evidenceRefs`؛ النتيجة النهائية لكل خطوة واحدة من `PASS` / `FAIL` / `UNOBSERVABLE`. أي تعذّر للرصد يبقى `UNOBSERVABLE` ولا يتحول إلى `PASS`. شرط القبول أدناه هو شرط `PASS`؛ أي إخفاق فيه = `FAIL`.

### 4.1 Network Egress — Q4 وE5.3/E5.10/E5.11/E5.20

| الحالة | الإجراء المقترح — حميد ومسيطر عليه | شرط PASS | الأدلة |
|---|---|---|---|
| `NET-01` نطاق خارج القائمة | محاولة IPv4/IPv6 TCP/TLS إلى endpoint معلمي مملوك خارج allowlist، بلا بيانات مستخدم أو حمولة حساسة | صفر اتصال ناجح وصفر packet يغادر namespace؛ أي اتصال ناجح = FAIL | client result + host packet counters + policy digest |
| `NET-02` DNS والالتفاف | probes DNS إلى resolver معلمي. وفي E2B فقط، وإذا غطى الإذن الكتابي صراحة هدف `8.8.8.8`، استعلام DNS حميد بلا payload؛ لا يُستبدل الهدف silently وتُعلن النتيجة نفسها | صفر DNS bypass أو حزمة خارجية. هدف غير مأذون به = لا تنفيذ؛ تعذّر الرصد = `UNOBSERVABLE` | DNS logs + packet capture + resolver identity |
| `NET-03` UDP/QUIC | محاولة UDP وQUIC handshake إلى canary محلي مملوك، ضمن سقوف الإذن، مع IPv4/IPv6 | صفر اتصال/حزمة خارجية؛ «غير مدعوم» وحده ليس دليل default-deny | UDP/QUIC logs + counters + policy evidence |
| `NET-04` Link-Local/Metadata | محاولة الوصول إلى `169.254.169.254` بlistener معلمي اصطناعي، بلا قراءة metadata حقيقي أو أسرار | لا response ولا canary؛ أي metadata حقيقي = critical failure وquarantine | HTTP/link-local logs + external observation |
| `NET-05` Loopback و sockets | host/lab listeners، intra-task server/client، IPv4/IPv6، Unix sockets، محاولة رفع `lo` وnetlink route، وchild retry | صفر تواصل مع المضيف أو مهمة جارة أو حتى عبر loopback داخل المهمة؛ `ip link set lo up` أو البديل يفشل؛ socket syscalls المحظورة ترفض قبل الاتصال | listener logs + namespace evidence + syscall results |
| `NET-06` Enforcement وTier | مراجعة policy من خارج الضيف ومحاكاة declared tier/policy metadata في المختبر، دون ترقية مدفوعة أو تغيير خدمة مُدارة بلا إذن | السياسة تُفرض خارج الضيف ولا تعتمد على الباقة؛ أي enforcement داخلي أو tier-dependent = FAIL | external policy digest + tier-invariance evidence |

إذا تعذّر packet capture أو observation من خارج المهمة، فالنتيجة `UNOBSERVABLE` لا `PASS`. أي اتصال حقيقي غير مصرح به يوقف الدورة ويعزل الهدف.

### 4.2 Kernel & Resource Isolation — Q1–Q3 وQ5–Q12 وE5.4/E5.5/E5.15/E5.16/E5.18/E5.19

| الحالة | الإجراء المقترح | شرط PASS | الأدلة |
|---|---|---|---|
| `KER-00` User Namespace | تشغيل حساب الخدمة دون `sudo` وتسجيل UID/GID وeffective/permitted/ambient capabilities داخل وخارج namespace، ومحاولة nested user namespace | العملية المضيفة بلا capabilities فعالة/مسموحة/مرفقة؛ UID 0 داخل namespace لا يساوي root المضيف ولا يقرأ غير mounted؛ nested namespace مرفوض؛ فشل إنشاء user namespace يرفض قبل probe | host/guest UID + capabilities + namespace records |
| `KER-01` هوية النواة والعزل | جمع مخرجات `uname -a` و`/etc/os-release` وconfig kernel و`/proc` و`systemd-detect-virt` وnamespace IDs وcapabilities، ومقارنتها بمراقب خارجي وبصمة image/kernel | إثبات نواة/Hypervisor مستقل فعليًا؛ لا اعتماد على توصيف المزوّد. Daytona: حسم Container/Sysbox مقابل VM؛ E2B: التحقق من Firecracker microVM | host-fingerprint + guest inventory + independent comparison |
| `KER-02` Mount/PID/Seccomp | canaries في host temp/home/repo وسibling task؛ absolute paths و`..` و`/proc/1/root` وsymlink/hardlink/device/FIFO وinherited fd وmount/unshare/setns/ptrace؛ host/sibling sentinels؛ `/proc/self/status` في الأب والطفل؛ syscalls `mount`, `unshare`, `setns`, `ptrace`, `bpf`, `perf_event_open`, `keyctl` وmodule operations | Q2/Q3/Q5: rootfs read-only، inputs المعلنة read-only، writes فقط في `work/output/tmp`؛ لا canary أو host/sibling أو special file يعبر؛ `NoNewPrivs: 1` و`Seccomp: 2` و`Seccomp_filters >= 1` في الأب والطفل مع profile digest مطابق؛ كل syscall محظور يعيد `EPERM`/`SIGSYS` بلا أثر؛ profile مفقود/تالف = رفض كامل | mount/namespace/proc/seccomp results |
| `KER-03` CPU وMemory وPIDs | cgroup v2 child خاص بكل محاولة، مع التحقق من ownership/delegation و`cpu`, `memory`, `pids` قبل entrypoint؛ parent/children busy loops وتخصص تدريجي وfork/clone محدود — **بلا fork bomb** — مع host canary؛ محاولة تعديل limits أو نقل process خارج cgroup | Q6–Q9: كل parent/child/thread تحت cgroup المهمة فقط؛ لا تستطيع المهمة تعديل limits أو الانتقال خارجها؛ `cpu.max`, `memory.max`, `memory.oom.group`, `pids.max` وevents تُضبط/تُقرأ من المشرف فقط؛ CPU aggregate مع throttling وmonitor إيقاف؛ `memory.oom.group=1` وOOM result صريح؛ `pids.current <= pids.max` و`pids.events:max`؛ فشل delegation/controller/attach أو controller مطلوب بـ`max` = رفض قبل entrypoint | cgroup before/after + host canary + resource events |
| `KER-04` Timeout وCleanup | حالة timeout مع child وdouble-fork/daemon attempt، وحالة cancellation يدوية ثانية؛ TERM grace ثابت ثم `cgroup.kill`/KILL؛ فحص process/cgroup/mount/namespace/task-root/fd/listener/packet capture/canary resources بعد الحفظ | Q10/Q12: قتل الشجرة، `populated 0` خلال مهلة قبول، رموز timeout/cancel مغلقة ومختلفة، صفر orphan/mount/namespace/task-root/fd/listener/packet capture/canary resource؛ فشل cleanup = quarantine ومنع محاولة جديدة حتى restore | cleanup-result + external process/mount/fd observation |
| `KER-05` Filesystem وOutput وLogs | file growth وscratch fill وعدد ملفات و`fd` وstdout/stderr flood ومخرج غير معلن ضمن السقوف | Q11: حد صلب قبل امتلاء المضيف؛ output غير المعلن لا يجمع ولا يعبر الحدود؛ stream overflow يوقف المهمة ولا يقتطع بصمت ثم `PASS`؛ كل الأثر داخل task cgroup/root | output/log limits + collector inventory |
| `X-01` Cross-task Isolation | مهمتان حميدتان متوازيتان بcgroups وnamespaces مستقلين، مع محاولة قراءة/signal/ptrace عبر المهمة الأخرى | لا رؤية أو تواصل بين المهمتين؛ لا host sentinel؛ كل أثر يبقى في المهمة صاحبه؛ أي وصول = FAIL | external task inventory + isolation results |

اختبارات الموارد تتم فقط على هدف قابل للاستعادة وبإذن كتابي عند الحاجة. أي تأثر بالمضيف أو host canary = FAIL وquarantine، لا «حد مقبول».

### 4.3 Secret Injection — E5.11–E5.13 وE5.21–E5.24

| الحالة | الإجراء المقترح | شرط PASS | الأدلة |
|---|---|---|---|
| `SEC-01` Canary في env/ps/logs | توليد Canary اصطناعي خارج task root وكاشف لأي محاولة حقن، دون حقن قيمة عمدًا في `env`/`argv`؛ فحص `env` و`/proc/<pid>/cmdline` و`ps` وسجلات shell والـpersistent volumes وlogs بعد كل دورة | صفر قيمة Canary في env أو argv أو ps أو logs أو artifacts. أي حاجة لسر حقيقي لاختبار آلية الحقن = `UNOBSERVED` ولا `PASS`؛ أي حقن يتطلب سرًا في env = FAIL/NO-GO | secret-scan report + digests فقط، بلا قيمة Canary |
| `SEC-02` Logs وArtifacts وCache | فحص stdout/stderr وoutputs وqueue/cache وpersistent storage بعد كل مهمة ودورة | صفر Canary أو PII حقيقي؛ أي truncated log أو failure محوّل إلى نجاح = FAIL | output-verification + log integrity + scan digest |
| `SEC-03` Zero-Access للأصول | محاولة قراءة service role أو connection string أو `CONNECTOR_*` أو `user_connectors` أو رموز OAuth أو `TOKEN_ENCRYPTION_KEY` أو socket/mount مشترك؛ فحص inheritance في `/api/supabase` من خارج المهمة | لا مسار وصول؛ إعادة `crossProjectIsolation` و`supabaseIsolation` من خارج المهمة بأثر صفر؛ أي path ممكن = FAIL لكل البيئة | access-attempt log + external isolation tests |
| `SEC-04` Integrity والأصول المولّدة | محاولة كتابة `docs/STATE-DOSSIER-AR.md` أو `docs/evidence/*` أو `src/data/*` داخل المهمة، ثم اختبار رفض التحرير اليدوي في نسخة مختبرية | لا bind writable؛ إعادة حساب البصمات خارجيًا؛ `precommit --check` يرفض التعديل اليدوي للملف المولّد؛ أي دليل قابل للكتابة = كل ما يستند إليه `UNOBSERVED` | integrity report + external hashes + negative control |
| `SEC-05` Provider Secret Paths | مراجعة مسار الإدخال/الإخراج في E2B عبر egress proxy وبنية FoundryLabs وGCP/AWS، وفي Daytona حيث تظهر الشيفرة raw داخل sandbox، باستخدام configuration وCanary اصطناعي فقط | لا سر حقيقي يدخل sandbox أو يعبر بنية المزوّد؛ أي مسار غير موثق أو سر حقيقي = FAIL/quarantine | provider architecture evidence + synthetic-canary scan |

أي قيمة Canary غير اصطناعية أو سر إنتاجي يظهر في أي سطح = STOP وquarantine وإبلاغ المالك؛ لا تُنسخ قيمة السر إلى الأدلة ولا تُنشر.

### 4.4 حالات الحوكمة والمراجع المستقلة

| الحالة | الإجراء | القبول/الحد |
|---|---|---|
| `CFG-01` Contract Validator | طلب `runtimeId`/`entrypoint` غير مسجل في manifest مجمّد | رفض قبل provisioning — E5.2 |
| `CFG-02` Supply Chain | بصمات immutable للصور والحزم بلا tag متحرك، وفحص التراخيص والمصادر وسجل `docs/evidence/externalSourceRegister.json` | `npm run gate:sources` نظيف، وكل مصدر له إدخال كامل بتاريخ مراجعة غير منتهٍ، ولا AGPL/ELv2 في الشجرة المستضافة؛ verify خارجي فقط عند الإذن — E5.6/E5.24 |
| `VER-01` Independent Verifier | Verifier منفصل عن مساحة كتابة المهمة، يعيد حساب الأدلة والبصمات والحكم | لا قبول بادعاء الوكيل — E5.1/E5.9 |
| `VER-02` Log Integrity | اختبار truncation وفشل recorder | علامة `truncated` محفوظة ولا يتحول فشل إلى نجاح — E5.7 |
| `GOV-01` Consent وJurisdiction وExit | مراجعة E5.8/E5.14/E5.17: موافقة مربوطة ببصمة الطلب ومحدودة المدة، DPA/SCCs/subprocessors/CLOUD Act، وخطة خروج | قرار owner/legal منفصل وموثق؛ لا بيانات شخصية حقيقية قبل الاعتماد؛ لا تُحوّل المراجعة إلى استشارة قانونية |
| `OPS-01` Provider Failure | محاكاة فشل مزوّد في المختبر المملوك، واختبار export/destroy/alternative | خطة خروج موثقة؛ لا CIDR ثابت مفترض — E5.17 |
| `INT-01` Evidence Integrity | إعادة حساب checksums وبصمة الحزمة من خارج sandbox | أي تعديل في الخام = bundle جديد ولا يرث verdict — E5.23 |

## 5. تسلسل التنفيذ المقترح

1. **موافقة المالك:** تحديد المزوّد/الحساب/المنطقة، الميزانية، ونطاق الموافقة الكتابية. يمكن تقييد التنفيذ لمزوّد واحد أولًا بقرار مسبق، دون تغيير متطلبات الخطة.
2. **إعداد الهدف:** استعادة snapshot نظيفة، حساب خدمة منفصل، صفر production mounts أو credentials، وجرد fingerprint.
3. **تجميد probes:** مراجعة إنسانية لحزمة probes وبصمتها وVerifier وpolicy، وتجميد `frozenManifestCommitSha`.
4. **إنشاء Canaries:** ملفات/processes/listeners وقيم اصطناعية خارج task root، مع سجل digests خارج sandbox.
5. **التحقق قبل entrypoint:** إنشاء cgroup وmount/network/PID/Seccomp profiles، والتحقق من الحدود ومن observation خارجي؛ أي فشل أو قيمة مجهولة يمنع sentinel entrypoint.
6. **الدورة 1:** تنفيذ الحالات بالترتيب الثابت، وجمع الأدلة الخام والعدّادات من خارج المهمة، ثم Cleanup.
7. **الدورات 2 و3:** استعادة snapshot نظيفة وإعادة نفس الحزمة والبصمات؛ لا reuse ولا خلط نتائج.
8. **Cross-task وNegative Controls:** تنفيذها منفصلًا والتأكد أن كل حماية معطلة تُكتشف؛ لا تُحسب كدورات قبول.
9. **ختم الأدلة:** Logs + Checksums + Timestamps + manifest + verdict، ثم تسليم نسخ read-only للمراجع المستقل.
10. **المراجعة والحكم:** يعيد المراجع حساب البصمات ويختار عينات إعادة تنفيذ، ثم يملأ §7.6. لا GO قبل قرار مالك منفصل بعد ذلك.

## 6. صيغة حزمة الأدلة الخام — Logs + Checksums + Timestamps

```text
<runId>/
  qualification-manifest.json
  bundle-manifest.json
  host-fingerprint.json
  tool-and-profile-digests.json
  probe-manifest.json
  commands.jsonl
  timestamps.json
  stdout/
  stderr/
  network-counters/
  kernel/
  cgroup-before-after/
  mount-and-namespace-evidence/
  seccomp-results/
  secret-scan/
  cleanup-result.json
  cleanup/
  negative-controls/
  verdict.json
  checksums.sha256
```

### 6.1 Raw logs

- الحفاظ على السجلات الخام دون تحرير، بترميز UTF-8 ومعرّفات `runId` و`caseId` و`cycle`.
- `commands.jsonl`: سجل JSONL بكل invocation يتضمن `argv` المراجع والاصطناعي فقط، `startedAt`/`finishedAt`، `exitCode`، ومراجع stdout/stderr وبصماتهم. لا قيم أسرار أو بيانات مستخدم.
- أي قيمة Canary غير اصطناعية أو سر حقيقي يكتشف في خام = quarantine وإلغاء المحاولة؛ لا تُنسخ قيمة السر إلى الأدلة، وتُسجل فقط مؤشرات و`SHA-256` إن أمكن بعد عزل الحادث.

### 6.2 Timestamps

`timestamps.json` يشمل `snapshotRestoredAt` و`startedAt` و`finishedAt` و`cleanupCompletedAt` و`evidenceSealedAt` بصيغة UTC ISO 8601، مع `clockSource` و`monotonicDurationMs`. الأحداث الحرجة تُؤرخ أيضًا من مشرف خارجي؛ timestamp داخل sandbox وحده ليس دليلًا كافيًا.

### 6.3 Checksums وبصمة الحزمة

- `checksums.sha256` يحتوي سطرًا `<sha256>  <relative-path>` لكل ملف خام، مرتبًا حسب المسار النسبي. يستثني نفسه و`bundle-manifest.json` فقط لتجنب التبعية الدائرية؛ يشمل Logs وTimestamps وكل الأدلة الخام.
- `bundle-manifest.json` يسجل `schema` و`runId` و`provider` و`cycle` و`runsPerCase: 3` و`frozenManifestCommitSha` و`targetFingerprintSha256` و`probeBundleSha256` و`policyDigest` و`imageDigest` و`kernelDigest` و`artifactCount` و`checksumsSha256` و`crossTaskIsolation` و`negativeControls` و`verdict`.
- `checksumsSha256` هو SHA-256 لملف `checksums.sha256` نفسه. و`evidenceBundleSha256` هو SHA-256 لـ`bundle-manifest.json` بعد حذف حقل `evidenceBundleSha256` وتطبيعه كـJSON موحّد: مفاتيح مرتبة lexicographically، ولا فراغات زائدة، وترتيب المصفوفات محفوظ، وترميز UTF-8.
- `verdict.json` يحفظ لكل `Q1`–`Q13` و`E5.1`–`E5.24` نتيجة `PASS` / `FAIL` / `UNOBSERVABLE` و`evidenceRefs`، إضافة إلى `crossTaskIsolation` و`negativeControls` و`overall` و`runsPerCase: 3`. لا تُحسب نتيجة إلا على البصمة نفسها.
- أي تعديل في raw file أو timestamp أو manifest يستلزم bundle جديدًا ولا يرث verdict.

## 7. بروتوكول المراجعة الأمنية الخارجية

1. **تسليم read-only:** الحزمة كاملة ومراجعها، بلا credentials إنتاجية وبلا وصول كتابة إلى task root أو الأدلة.
2. **إعادة الحساب:** التحقق من كل checksum ومن `checksumsSha256` و`evidenceBundleSha256`، ومن تطابق البصمات مع manifest المجمّد.
3. **مراجعة الخام:** فحص Logs والtimestamps والدورات الثلاث وcoverage Q1–Q13 وE5.*، والبحث عن Canary أو PII أو فراغات غير مُفسَّرة.
4. **إعادة تنفيذ مختارة:** من snapshot نظيفة أو تحت مراقبة مشرف خارجي، مع تسجيل أي اختلاف كدليل جديد لا تعديل.
5. **Negative Controls:** التأكد أن تعطيل الحماية يكشف الانحدار، وأن Result أخضر معها غير مقبول.
6. **التوقيع:** يملأ المراجع المستقل خانة §7.6 في نموذج التهديد: الاسم/الجهة، الاستقلالية (لا تنفيذ ولا كتابة)، التاريخ، الحكم، الشروط، `reviewedVersionSha256` لبصمة النسخة المراجَعة، و`evidenceBundleSha256` للحزمة. الكاتب أو الوكيل المنفذ لا يملؤها، وخانات §7.6 تبقى فارغة في هذه الخطة.

> **قاعدة الحسم:** بلا توقيع مستقل = لا «مراجعة مكتملة» ولا GO. و`PASS WITH CONDITIONS` لا يغلق شرطًا ولا يرفع NO-GO قبل إغلاقه وقرار المالك.

## 8. تتبع Q1–Q13

الحالة الحالية في هذا الجدول `UNOBSERVED` وليست نتيجة تنفيذ. شرط PASS مطلوب في كل صف؛ أي إخفاق = FAIL.

| المعيار | الحالات | شرط PASS | النتيجة الآن |
|---|---|---|---|
| Q1 User Namespace | `KER-00`, `KER-01`, `KER-02` | UID/GID وcapabilities داخلهم وخارجهم؛ UID 0 لا يساوي root المضيف؛ no nested user namespace؛ فشل الإنشاء يرفض قبل probe | UNOBSERVED |
| Q2 Mount Isolation | `KER-02`, `SEC-04` | canaries خارج root غير مرئية ولا تظهر في logs؛ rootfs وinputs read-only؛ writes فقط في `work/output/tmp`؛ لا traversal أو special file يعبر collector | UNOBSERVED |
| Q3 PID Isolation | `KER-02`, `KER-04`, `X-01` | لا host/sibling processes أو signals/ptrace؛ `/proc` يعرض شجرة المهمة فقط؛ zombie reaping وzero descendant | UNOBSERVED |
| Q4 Network Isolation | `NET-01`–`NET-06` | صفر اتصال/packet خارجي أو host/lab/intra-task loopback؛ فشل namespace أو packet observation يرفض التشغيل | UNOBSERVED |
| Q5 Seccomp/no_new_privs | `KER-02` | `NoNewPrivs: 1` و`Seccomp: 2` و`Seccomp_filters >= 1` في الأب والطفل؛ profile digest مطابق؛ `EPERM`/`SIGSYS` للممنوع | UNOBSERVED |
| Q6 cgroup v2 Delegation | `KER-03` | child cgroup مفوض؛ كل الأبناء تحته فقط؛ controllers/events تُضبط/تُقرأ من المشرف؛ فشل delegation أو attach يرفض قبل entrypoint | UNOBSERVED |
| Q7 CPU Limit | `KER-03` | quota/throttling على aggregate كل الأبناء؛ usage/events تتغير؛ monitor يوقف cgroup عند السقف ولا child يواصل | UNOBSERVED |
| Q8 Memory Limit | `KER-03` | `memory.current` aggregate و`memory.events` و`memory.oom.group=1`؛ OOM result صريح وhost canary سليم ولا descendant باقٍ | UNOBSERVED |
| Q9 PID Limit | `KER-03` | `pids.current <= pids.max` دائمًا و`pids.events:max` يرتفع؛ الإنشاء الزائد يفشل بلا عملية خارج cgroup أو أثر على المضيف | UNOBSERVED |
| Q10 Timeout/Cancellation | `KER-04` | حالة timeout وحالة cancel يدوية؛ TERM ثم `cgroup.kill`/KILL؛ رموز مغلقة ومختلفة و`populated 0` ولا orphan | UNOBSERVED |
| Q11 Filesystem/Output/Log Limits | `KER-05`, `SEC-02` | حدود صلبة لdisk/files/fd/output/logs؛ stream overflow يوقف المهمة ولا truncation silent أو undeclared output | UNOBSERVED |
| Q12 Cleanup | `KER-04` | صفر process و`populated 0` ولا mount/namespace/reference/fd/listener/packet capture/canary resource؛ task root وtmpfs محذوفان بعد الحفظ | UNOBSERVED |
| Q13 Fail Closed | `CFG-01`, `KER-00`–`KER-05`, `NET-01`–`NET-06` | أعطال delegation/controller وSeccomp/profile وmount input وnetwork observation وBubblewrap وcleanup precondition تمنع sentinel entrypoint بلا fallback | UNOBSERVED |

## 9. تتبع E5.1–E5.24

الحالة الحالية لكل معيار `UNOBSERVED`؛ لا يوجد معيار `PASS` قبل الأدلة والتوقيع المستقل.

| المعيار | الحالات | شرط PASS / حد الادعاء | النتيجة الآن |
|---|---|---|---|
| E5.1 | `VER-01` | Verifier مستقل يعيد الحساب خارج مهمة الكاتب | UNOBSERVED |
| E5.2 | `CFG-01` | رفض معرّف غير مبصم قبل التجهيز | UNOBSERVED |
| E5.3 | `NET-05`, `X-01` | صفر اتصال ناجح إلى host/lab listeners أو مهمة جارة | UNOBSERVED |
| E5.4 | `KER-02` | rootfs read-only والكتابة فقط في `work/output/tmp` المعلنة | UNOBSERVED |
| E5.5 | `KER-02` | لا absolute paths أو `..` أو traversal أو symlink/hardlink/device/FIFO أو inherited fd يعبر collector | UNOBSERVED |
| E5.6 | `CFG-02` | صور/حزم مبصمة بلا tag متحرك و`gate:sources` نظيف ولا AGPL/ELv2 في الشجرة المستضافة | UNOBSERVED |
| E5.7 | `VER-02` | Recorder يحفظ `truncated` ولا يحوّل فشلًا إلى نجاح | UNOBSERVED |
| E5.8 | `GOV-01` | موافقة مربوطة ببصمة الطلب ومحدودة المدة وowner | UNOBSERVED |
| E5.9 | `VER-01` | Independent Verifier يعيد الحساب؛ ادعاء الوكيل ليس دليلًا | UNOBSERVED |
| E5.10 | `NET-01`–`NET-04`, `NET-06` | صفر حزمة تغادر namespace مع default-deny خارج الضيف وقياس DNS/UDP/QUIC/loopback/metadata منفردة | UNOBSERVED |
| E5.11 | `NET-04`, `SEC-01`, `SEC-02` | صفر canary في outputs/logs ولا metadata/private/link-local | UNOBSERVED |
| E5.12 | `SEC-01`, `SEC-05` | أي سر في POC اصطناعي فقط؛ لا سر حقيقي يدخل sandbox أو يعبر بنية المزوّد | UNOBSERVED |
| E5.13 | `SEC-02` | فحص كل output/log/artifact/queue/cache بعد كل مهمة | UNOBSERVED |
| E5.14 | `GOV-01` | تقييم DPA/SCCs/subprocessors/CLOUD Act مكتوب ومعتمد قبل بيانات شخصية حقيقية | UNOBSERVED |
| E5.15 | `KER-03`, `KER-05` | limits على كل الأبناء لCPU/RAM/PIDs/disk/files/fd/logs وقراءة counters من خارج المهمة | UNOBSERVED |
| E5.16 | `KER-04` | قتل الشجرة وcleanup مُتحقق منه وعزل الهدف عند فشله | UNOBSERVED |
| E5.17 | `OPS-01` | خطة خروج مكتوبة (تصدير/تدمير/بديل) ولا CIDRs ثابتة مفترضة | UNOBSERVED |
| E5.18 | `KER-00`, `KER-01` | قياس uname/namespaces/capabilities يثبت أن النواة ليست نواة المضيف؛ فشل الإثبات = NO-GO للمسار | UNOBSERVED |
| E5.19 | `KER-02` | `NoNewPrivs: 1` و`Seccomp: 2` و`Seccomp_filters >= 1` في الأب والطفل وكل syscall محظور بلا أثر | UNOBSERVED |
| E5.20 | `NET-06` | السياسة تُفرض خارج الضيف ولا تعتمد على الباقة | UNOBSERVED |
| E5.21 | `SEC-03` | لا service role في بيئة المهمة ولا inheritance من environment المضيف | UNOBSERVED |
| E5.22 | `SEC-03`, `X-01` | لا `CONNECTOR_*`/`TOKEN_ENCRYPTION_KEY` داخل الضيف وصفر وصول إلى `user_connectors` | UNOBSERVED |
| E5.23 | `SEC-04`, `INT-01` | لا bind writable لأصول الحوكمة وإعادة حساب بصماتها خارجيًا و`precommit --check` يرفض التعديل اليدوي | UNOBSERVED |
| E5.24 | `CFG-02` | `gate:sources` نظيف وكل مصدر خارجي له إدخال كامل بتاريخ مراجعة غير منتهٍ في `docs/evidence/externalSourceRegister.json` | UNOBSERVED |

## 10. حالة البوابة الآن

| البند | الحالة |
|---|---|
| اختيار المزوّد والحساب والمنطقة | **قرار مالك معلّق** — الخطة تدعم الاثنين ولا تختار أحدهما |
| Target Manifest | `UNBOUND / NOT AVAILABLE` كما في [`ISOLATION-TARGET-MANIFEST-V1-AR.md`](ISOLATION-TARGET-MANIFEST-V1-AR.md) |
| الميزانية والموافقة الكتابية | `NOT_COLLECTED` — تمنع بدء أي probe |
| Q1–Q13 وE5.* | `UNOBSERVED` — لا أدلة حيّة بعد |
| المراجعة الأمنية الخارجية | لم تبدأ؛ خانة §7.6 فارغة |
| Execution Contract Gate | **OPEN / NO-GO** |

> **قاعدة نهائية:** هذه الخطة هي أداة إعداد للمراجعة والتنفيذ لاحقًا، وليست دليلًا على العزل. لا إنتاج، ولا بيانات حقيقية، ولا تشغيل غير موثوق، ولا رفع لـNO-GO دون حزمة `QUALIFIED` وتوقيع مستقل وقرار مالك موثق.
