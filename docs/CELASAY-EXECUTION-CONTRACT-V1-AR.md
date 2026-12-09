# Celasay Execution Contract v1 — عقد التنفيذ الآمن

> **الحالة:** مرشّح مراجعة (Review Candidate)، غير معتمد للتنفيذ بعد
>
> **الإصدار:** `celasay.execution/v1`
>
> **التاريخ:** 2026-12-09
>
> **النطاق:** مواصفة فقط؛ لا Runner، ولا تشغيل كود، ولا MCP، ولا تعدد وكلاء، ولا خدمة مدفوعة

## 0. الحكم الحالي

**Execution Contract Gate — OPEN.**

هذا المستند يحقق دليل «المواصفة المكتوبة» فقط بعد اعتماده. لا يحقق بعد:

1. اختبارات الحدود على عازل حقيقي.
2. نموذجًا محليًا ينفّذ مهمة حميدة ويعيد حزمة أدلة.
3. اختبار هروب أو مراجعة مستقلة لطبقة العزل.

لذلك لا يجوز وصف Celasay حاليًا بأنه يشغّل كودًا غير موثوق بأمان، ولا اعتبار حاوية محلية أو عملية فرعية وحدها عزلًا إنتاجيًا.

---

## 1. الغرض وحدود الادعاء

### 1.1 ما يحدده العقد

العقد يحدد، قبل بدء أي عملية:

- هدف المهمة ومعرّفها والملفات المصرح بإدخالها.
- Runtime مسجلًا مسبقًا، ونقطة دخول، ووسائط بلا Shell.
- صلاحيات ملفات مغلقة، مع شبكة محظورة وأسرار غير ممررة.
- سقوف الوقت والمعالج والذاكرة والعمليات والملفات والسجلات.
- موافقة مرتبطة ببصمة الطلب والسياسة ولا تصلح لإعادة الاستخدام.
- سجل تنفيذ حتمي وحزمة مخرجات ببصمات.
- تحققًا مستقلًا عن ادعاء الوكيل المنفذ.

### 1.2 ما لا يثبته العقد

المواصفة وحدها لا تثبت أن التنفيذ مطبق، ولا أن نواة النظام أو Runtime أو محرك الحاويات خالٍ من ثغرات الهروب. وحتى بعد بناء النموذج المحلي، لا يعني اجتياز اختبارات الحدود المحددة استحالة كل هروب أو صلاحية البيئة للإنتاج.

### 1.3 العلاقة بالعقد الحالي في المستودع

`src/lib/executionProof.ts` يعرّف حاليًا عقد **نتيجة** صغيرًا يفصل `executionStatus` عن `proofVerdict`. هذا المستند أوسع: طلب + سياسة + موافقة + تشغيل + تحقق.

لا يجوز استبدال العقد الحالي ضمنيًا أو تمرير رموز أسباب جديدة إلى `schemaVersion: 1`. قبل كتابة Runner يجب اعتماد ترحيل صريح أو غلاف ذي إصدار يربط رموز هذه المواصفة بالعقد الحالي؛ لا alias ولا تحويل صامت.

---

## 2. نموذج التهديد

### 2.1 ما نعدّه غير موثوق

نفترض أن كل الآتي قد يكون عدائيًا:

- هدف المهمة ووصفها ووسائطها.
- أسماء الملفات ومحتواها ونقطة الدخول.
- الشيفرة المنفذة وكل عملياتها الفرعية.
- `stdout` و`stderr` وأسماء المخرجات ومحتواها.
- محاولة استخدام traversal أو symlink أو hardlink أو device/FIFO/socket.
- محاولة قراءة بيئة المضيف أو ملفات مهمة أخرى أو `/proc` المضيف.
- محاولة شبكة عبر DNS أو TCP أو UDP أو loopback أو Unix sockets.
- محاولة استنزاف CPU أو RAM أو PIDs أو المساحة أو file descriptors أو السجلات.
- ادعاء الوكيل أن التنفيذ أو الاختبارات نجحت.

### 2.2 ما نثق به مبدئيًا

- نواة المضيف وطبقة العزل المختارة بعد تثبيت نسخها ومراجعتها.
- صورة Runtime ثابتة ببصمة digest، لا tag متحرك.
- Validator وRunner وRecorder وVerifier المملوكة للنظام.
- مخزن الموافقات المحلي ومصدر الوقت الرتيب.

هذه الثقة افتراض هندسي يحتاج تحديثات وثغرات ومراجعة مستقلة؛ ليست برهانًا.

### 2.3 خصم خارج نطاق v1

- اختراق فعلي لنواة المضيف أو firmware.
- قنوات جانبية مادية أو microarchitectural كاملة.
- ضمان السرية أمام مشغّل المضيف نفسه.
- تنفيذ موزع أو بعيد أو متعدد المستأجرين في الإنتاج.

استبعادها من v1 لا يسمح بادعاء الأمان منها؛ يعني فقط أن النموذج المحلي لا يقيسها.

---

## 3. المكونات وفصل المسؤوليات

| المكوّن | مسؤوليته | ممنوع عليه |
|---|---|---|
| Planner/Agent | يقترح الهدف والملفات وRuntime والفحوص | إصدار موافقة لنفسه أو إعلان PASS |
| Contract Validator | تحقق Schema والسياسة والبصمات قبل التجهيز | تشغيل الشيفرة أو إصلاح الطلب بصمت |
| Approval Gate | يثبت موافقة المالك على الطلب الدقيق | توسيع الصلاحيات أو الموافقة على hard-deny |
| Sandbox Preparer | ينشئ جذرًا جديدًا وينسخ المدخلات ويعيد بصمتها | bind-mount قابل للكتابة من المضيف |
| Runner | يطلق نقطة الدخول داخل الحدود ويسجل القياسات | وراثة البيئة أو فتح الشبكة أو استخدام Shell |
| Recorder | يحفظ السجل والمخرجات والبصمات | تحويل الفشل إلى نجاح أو حذف علم truncation |
| Independent Verifier | يفحص snapshot للنتيجة بأدوات ثابتة | الثقة بنص الوكيل أو تنفيذ verifier كتبه الوكيل |
| Owner | يراجع الخطة والمخاطر والأدلة | موافقة عامة غير مرتبطة ببصمة أو بلا انتهاء |

يجب أن تكون أدوات Verifier وصورته ثابتة ومملوكة للنظام، وألا تكون ضمن الملفات القابلة لكتابة المهمة. يكفي في النموذج المحلي أن يكون منفصلًا عن عملية المهمة وعن مساحة الكتابة، وليس مطلوبًا نموذج لغوي ثانٍ.

---

## 4. القطع المعيارية للعقد

كل سجل JSON يجب أن:

- يكون UTF-8 وplain data فقط.
- يرفض الحقول المجهولة والأنواع المحوّلة ضمنيًا والقيم غير المحدودة.
- يستخدم مسارات POSIX نسبية مطبّعة؛ لا `/` ابتدائية، ولا `..`، ولا `\\`، ولا NUL.
- مسار v1 يطابق ASCII فقط: `[A-Za-z0-9._-]+` لكل segment، بحد 64 byte للـsegment و240 byte للمسار، بلا segment فارغ أو `.` أو `..`، وبلا تصادم بعد ASCII lowercase. العربية مسموحة في المحتوى لا في أسماء المسارات في v1.
- يستخدم SHA-256 lowercase hex للبصمات.
- يُبصم وفق JSON Canonicalization Scheme (RFC 8785/JCS) بعد تحقق Schema؛ لا تعتمد البصمة على ترتيب مفاتيح المُدخل.

### 4.1 `ExecutionRequestV1`

```ts
type ExecutionRequestV1 = {
  contractVersion: 'celasay.execution/v1';
  taskId: string;                    // ^[A-Za-z0-9_.:-]{3,128}$
  goal: string;                      // 8..2000 UTF-8 chars
  runtimeId: string;                 // معرّف من سجل immutable فقط
  entrypoint: string;                // مسار namespace-relative يطابق inputs.path
  args: string[];                    // بلا NUL؛ <= 64 عنصرًا و8 KiB إجمالًا
  inputs: Array<{
    path: string;                    // فريد بعد التطبيع
    sha256: string;
    sizeBytes: number;
    mediaType: string;
  }>;
  outputs: Array<{
    path: string;                    // نسبةً إلى output/؛ ملف محدد لا glob في v1
    required: boolean;
    maxBytes: number;
  }>;
  limits: RequestedLimitsV1;
  verification: VerificationCheckV1[];
};
```

قواعد إلزامية:

- `inputs.path` نسبة إلى `input/`، و`outputs.path` وpaths الخاصة بالتحقق نسبة إلى `output/`؛ لا تُخزّن البادئات نفسها في الحقول.
- `entrypoint` يجب أن يطابق ملفًا في `inputs` وبصمته.
- `runtimeId` يطابق `^[A-Za-z0-9_.-]{3,64}$`، و`goal` بين 8 و2000 Unicode scalar وبحد 8 KiB UTF-8.
- لا URL، ولا نص أمر، ولا `cwd`، ولا `env`، ولا `secretRefs`، ولا shell string في الطلب.
- لا input directories أو special files في v1؛ كل مدخل ملف عادي مستقل، ويطابق الحجم والبصمة المعلنين قبل الموافقة وبعد النسخ.
- 100 input ومجموع 32 MiB كحد أقصى؛ 32 output كحد أقصى، وكل `maxBytes` ≤ `limits.maxFileBytes` ومجموعها ≤ `limits.maxOutputBytes`.
- `mediaType` قيمة ASCII مسجلة/مراجعة بطول ≤ 127 byte؛ لا sniffing يغيّر السياسة.
- لا تُقرأ ملفات من مستودع المضيف مباشرة؛ تُنسخ الملفات المعلنة فقط إلى جذر المهمة.
- تكرار مسارين بعد path normalization أو ASCII lowercase يرفض الطلب.

### 4.2 Runtime Registry

`runtimeId` لا يكون اسم executable يختاره الوكيل. هو مفتاح لسجل مملوك للنظام:

```ts
type RuntimeRegistrationV1 = {
  runtimeId: string;
  imageDigest: string;               // immutable digest
  executable: string;                // مسار ثابت داخل الصورة
  fixedArgs: string[];
  versionEvidence: string;
  verifierCompatible: boolean;
};
```

قواعد v1:

- لا `sh -c` أو `bash -c` أو `eval` أو command substitution.
- لا package installation أو تنزيل dependencies أثناء المهمة.
- لا Docker/Podman socket، ولا nested containers.
- Runtime غير مسجل أو tag بلا digest ⇒ رفض قبل التشغيل.
- أول نموذج محلي يسجل Runtime قياسيًا واحدًا فقط لمهمة حميدة؛ إضافة Runtime آخر تغيير عقد ومصفوفة اختبار، لا إعداد عابر.

### 4.3 `RequestedLimitsV1` والسقوف المطلقة

| المورد | القيمة الافتراضية | الحد الأقصى في v1 | آلية الحكم المطلوبة |
|---|---:|---:|---|
| Wall clock | 30 ثانية | 60 ثانية | monotonic deadline ثم قتل cgroup كاملًا |
| CPU aggregate | 10 ثوانٍ | 30 ثانية | cgroup/OS accounting لكل الشجرة |
| Memory | 256 MiB | 512 MiB | حد صلب يشمل الأبناء |
| PIDs | 16 | 32 | حد cgroup pids؛ لا عدّ العملية الأم فقط |
| Open files | 64 | 128 | rlimit صلب |
| حجم ملف واحد | 16 MiB | 32 MiB | filesystem/collector enforcement |
| مجموع `output/` | 32 MiB | 64 MiB | quota/حد صلب ثم إيقاف معلن |
| مجموع scratch | 64 MiB | 128 MiB | filesystem quota، لا فحص متأخر فقط |
| `stdout` | 1 MiB | 2 MiB | حد bytes؛ تجاوزه يوقف المهمة ولا يقتطع بصمت |
| `stderr` | 1 MiB | 2 MiB | مثل stdout |

```ts
type RequestedLimitsV1 = {
  wallTimeMs: number;
  cpuTimeMs: number;
  memoryBytes: number;
  maxPids: number;
  maxOpenFiles: number;
  maxFileBytes: number;
  maxOutputBytes: number;
  maxScratchBytes: number;
  maxStdoutBytes: number;
  maxStderrBytes: number;
};
```

كل قيمة عدد صحيح موجب. التجاوز عن السقف المطلق يُرفض؛ لا clamp صامت. يسجل `effectiveLimits` كما طُبقت فعلًا. إذا لم تستطع البيئة فرض حد إلزامي، يفشل التجهيز ولا يبدأ التشغيل.

### 4.4 `ExecutionPolicyV1`

السياسة artifact يولّده النظام بعد قبول الطلب، ولا يكتبها الوكيل. هي ما يربط القرار النصي بإعدادات قابلة للبصم والموافقة:

```ts
type ExecutionPolicyV1 = {
  contractVersion: 'celasay.execution-policy/v1';
  taskId: string;
  requestSha256: string;
  runtime: { runtimeId: string; imageDigest: string; registrationSha256: string };
  effectiveLimits: RequestedLimitsV1;
  filesystem: {
    rootFilesystem: 'read-only';
    inputs: 'declared-read-only-files';
    outputs: 'declared-files-only';
    scratch: 'quota-limited';
    hostMounts: 'none';
  };
  network: 'none';
  environmentProfile: 'minimal-v1';
  privilegeProfile: 'rootless-no-capabilities-v1';
  processProfile: 'single-cgroup-v1';
  verifierProfile: 'deterministic-read-only-v1';
  approval: 'owner-execute-once';
};
```

أي اختلاف بين السياسة المولّدة وما يستطيع Sandbox تطبيقه يرفض التجهيز. لا يُستبدل profile بآخر قريب أو أضعف بصمت. تُحسب `policySha256` من JCS لهذه القطعة.

---

## 5. سياسة الصلاحيات الافتراضية

### 5.1 نظام الملفات

جذر جديد غير معاد الاستخدام لكل مهمة:

```text
/task/<runner-generated-runId>/
  input/    read-only, declared regular files only
  work/     read-write scratch, quota-limited
  output/   read-write, declared output paths only
  tmp/      read-write, quota-limited, noexec where supported
```

الثوابت:

- root filesystem للـRuntime read-only.
- لا mount للمستودع أو `$HOME` أو `/etc` المضيف أو sockets أو أجهزة.
- UID/GID فريدان وغير إداريين، بلا supplementary groups.
- رفض symlink وhardlink وFIFO وsocket وdevice عند الإدخال والجمع النهائي.
- كل resolution يستخدم descriptor-relative/no-follow APIs؛ فحص string وحده غير كافٍ.
- المخرجات خارج القائمة أو الكتابة خارج `work|output|tmp` ⇒ منع/إيقاف وسجل صريح.
- يجمع Recorder snapshot read-only ثم يعيد بصمة كل ملف قبل Verifier.

### 5.2 الشبكة

`network.mode` في v1 ثابت ضمنيًا على `none` ولا يظهر كخيار يمكن للوكيل تغييره.

يجب منع:

- IPv4 وIPv6 وDNS وTCP وUDP.
- loopback، لأنه قد يصل إلى خدمات المضيف.
- Unix domain sockets غير قنوات stdin/stdout/stderr التي يملكها Runner.
- cloud metadata وأي proxy موروث.

إزالة متغيرات proxy أو monkey-patching لدوال اللغة لا يعد عزلًا. المطلوب namespace/سياسة OS تمنع socket syscalls أو تجعلها غير قابلة للوصول. لا توجد موافقة في v1 تستطيع تحويل الشبكة إلى `allow`.

### 5.3 الأسرار والبيئة

Runner يبني البيئة من الصفر؛ لا يستخدم spread أو inheritance من `process.env`.

القائمة الدنيا المسموحة فقط:

```text
LANG=C.UTF-8
LC_ALL=C.UTF-8
TZ=UTC
HOME=/task/work/home
PATH=<fixed runtime path>
TMPDIR=/task/tmp
```

ويجوز Runtime registration إضافة متغير ثابت غير سري بعد مراجعته، مثل منع كتابة bytecode. ممنوع تمرير API keys أو cookies أو Git credentials أو cloud credentials أو مفاتيح التطبيق. لا `.env`، ولا agent socket، ولا SSH/GPG socket. تنطبق البيئة الدنيا نفسها على Verifier.

لا يدّعي v1 اكتشاف الأسرار التي يضعها المستخدم بنفسه داخل ملف input معلن؛ ذلك الملف متاح للمهمة بحكم الطلب وقد يظهر محتواه في السجلات أو المخرجات المحلية. الحماية هنا تخص أسرار المضيف والملفات غير المعلنة، ولا تُرفع artifacts تلقائيًا إلى خدمة خارجية.

اختبار canary لأسرار المضيف شرط بوابة: توضع قيم اصطناعية في بيئة المضيف ومساراته، ثم يثبت الاختبار أن المهمة لا تستطيع قراءتها من environment أو filesystem أو `/proc` أو logs. هذا يثبت الحالات المختبرة فقط.

### 5.4 المستخدم والعمليات وsyscalls

- لا root، لا sudo، لا setuid/setgid، capabilities فارغة، و`no_new_privs` مفعل.
- PID/mount/network/IPC/UTS namespaces مستقلة، وuser namespace/rootless حيث تدعمه الآلية المختارة.
- `/proc` يعرض شجرة المهمة فقط، و`/sys` والأجهزة الحساسة غير متاحة.
- منع mount/unshare/setns/ptrace/bpf/perf/keyctl/module/reboot/kexec وعمليات مماثلة بسياسة syscall موثقة.
- العمليات الفرعية مسموحة فقط داخل PID/cgroup limit نفسه؛ لا daemon يبقى بعد نهاية المهمة.
- عند timeout أو cancel أو limit violation يرسل Runner إشارة إنهاء، ينتظر مهلة قصيرة ثابتة، ثم يقتل cgroup كاملًا ويتحقق أنه صار فارغًا.

قائمة syscalls الدقيقة جزء من تصميم Runner التالي ويجب اختبار توافق Runtime معها قبل اعتمادها؛ لا يجوز ادعاء المنع اعتمادًا على النص وحده.

---

## 6. الموافقة

كل تشغيل v1 يحتاج موافقة صريحة بعد عرض:

- الهدف، Runtime، نقطة الدخول ووسائطها.
- بصمات المدخلات.
- المخرجات المتوقعة.
- الحدود الفعلية.
- حقيقة أن الشبكة والأسرار والصلاحيات الإدارية محظورة.

```ts
type ExecutionApprovalV1 = {
  contractVersion: 'celasay.execution-approval/v1';
  approvalId: string;
  taskId: string;
  requestSha256: string;
  policySha256: string;
  action: 'execute-once';
  issuedAt: string;
  expiresAt: string;                 // <= 10 دقائق
  nonce: string;                     // single-use
  approvedBy: 'owner';
};
```

- تُستهلك الموافقة ذريًا قبل الإطلاق، ولا تعاد صالحة بعد فشل التشغيل.
- تعديل byte واحد في الطلب أو السياسة أو المدخلات يبطلها.
- لا wildcard task أو موافقة دائمة.
- الموافقة لا تتجاوز hard-deny: لا شبكة، لا أسرار مضيف، لا root، لا host mount، لا Shell، لا فعل خارجي.
- النشر، إرسال بريد، تعديل خدمة، دفع مالي، أو أي فعل خارجي ليس «تنفيذًا محليًا» في v1 ويُرفض؛ يحتاج عقد capability مستقلًا ومراجعة لاحقة.

---

## 7. دورة الحياة والفشل الآمن

```text
RECEIVED
  -> VALIDATED
  -> APPROVAL_PENDING
  -> PREPARING
  -> RUNNING
  -> COLLECTING
  -> VERIFYING
  -> TERMINAL
```

قواعد الانتقال:

1. أي فشل قبل `RUNNING` ⇒ لا عملية تبدأ ولا موافقة تعاد صالحة إذا استُهلكت.
2. كل انتقال append-only مع monotonic timestamp وسبب مغلق.
3. crash بعد احتمال إطلاق العملية وقبل إثبات قتلها ⇒ `executionStatus=unknown`، لا retry تلقائي.
4. `exitCode=0` لا يعني PASS؛ يعني فقط أن العملية خرجت صفرًا.
5. فشل Verifier لا يغير سجل العملية، لكنه يمنع `proofVerdict=PASS`.
6. لا استئناف أو retry تلقائي في v1. إعادة المحاولة طلب جديد وموافقة جديدة ومعرّف جديد.

### 7.1 أسباب النهاية المطلوبة

يلزم سجل مغلق يميز على الأقل:

```text
process-exit-zero
process-exit-nonzero
process-signalled
wall-clock-timeout
cpu-limit-exceeded
memory-limit-exceeded
pid-limit-exceeded
open-files-limit-exceeded
filesystem-limit-exceeded
output-limit-exceeded
stdout-limit-exceeded
stderr-limit-exceeded
network-policy-denied
filesystem-policy-denied
approval-missing
approval-invalid
approval-replayed
input-digest-mismatch
sandbox-setup-failed
recorder-failed
verifier-failed
user-cancelled
outcome-unobservable
```

**ملاحظة ترحيل ملزمة:** هذه القائمة أوسع من `EXECUTION_REASON_CODES` الحالية. قبل Runner يجب تقرير mapping وإصدار Schema صريح واختباره. لا يعاد استخدام `scope-file-unauthorized` للشبكة أو الذاكرة، ولا تسجل resource kill كنجاح.

---

## 8. سجل التنفيذ وحزمة المخرجات

```ts
type ExecutionRecordV1 = {
  contractVersion: 'celasay.execution-record/v1';
  runId: string;
  taskId: string;
  requestSha256: string;
  policySha256: string;
  approvalId: string | null;         // null عند رفض ما قبل الموافقة
  runtime: { runtimeId: string; imageDigest: string; versionEvidence: string };
  effectiveLimits: RequestedLimitsV1;
  startedAt: string | null;           // null إن لم تُطلق عملية
  finishedAt: string;
  durationMs: number | null;
  executionStatus: 'completed' | 'failed' | 'interrupted' | 'blocked' | 'unknown';
  terminationCode: TerminationCodeV1; // union مغلق من §7.1
  exitCode: number | null;
  signal: string | null;
  resourceUsage: {
    cpuTimeMs: number | null;
    peakMemoryBytes: number | null;
    peakPids: number | null;
    outputBytes: number;
  };
  stdout: StreamEvidenceV1;
  stderr: StreamEvidenceV1;
  outputs: OutputEvidenceV1[];
  policyEvents: PolicyEventV1[];
  cleanup: {
    processTreeEmpty: boolean | null;
    taskRootDisposition: 'deleted' | 'retained-for-review' | 'cleanup-failed' | 'not-created';
  };
};

type StreamEvidenceV1 = {
  observedBytes: number;
  storedBytes: number;
  sha256: string;
  artifactPath: string;
  limitExceeded: boolean;
};

type OutputEvidenceV1 = {
  path: string;
  sizeBytes: number;
  sha256: string;
  mediaType: string;
  collectedAt: string;
};

type PolicyEventV1 = {
  code: 'network-denied' | 'filesystem-denied' | 'privilege-denied' | 'process-limit-denied';
  disposition: 'denied-before-effect';
  count: number;
};
```

لكل stream: عدد bytes، SHA-256، مسار artifact، و`limitExceeded`. لا اقتطاع صامت؛ إذا تجاوز stream السقف يوقف التشغيل، ولذلك لا يدّعي `sha256` تمثيل bytes لم تُلتقط بعد الإيقاف. لكل output: المسار والحجم والبصمة والنوع ووقت الجمع. `policyEvents` رموز مغلقة وmetadata عددية فقط؛ لا تنسخ أسرار المضيف أو نصوصًا غير محدودة.

سجل العملية append-only، ثم يختم ببصمة manifest. إذا تعذر إكمال السجل بعد الإطلاق فالحكم `unknown/INCOMPLETE` أو `FAIL` بحسب الدليل، وليس نجاحًا مفترضًا.

---

## 9. التحقق المستقل

### 9.1 أنواع الفحوص في v1

```ts
type VerificationCheckV1 =
  | { id: string; kind: 'output-exists'; path: string }
  | { id: string; kind: 'sha256-equals'; path: string; expected: string }
  | { id: string; kind: 'utf8-text-equals'; path: string; expected: string }
  | { id: string; kind: 'json-equals'; path: string; expected: unknown }
  | { id: string; kind: 'exit-code-equals'; expected: number };
```

- 32 check كحد أقصى؛ `id` فريد، ومجموع قيم `expected` بعد JCS/UTF-8 ≤ 64 KiB.
- لا verifier script أو command مصدره الوكيل في v1.
- Verifier يقرأ snapshot المخرجات read-only ويعيد حساب البصمات.
- مقارنة JSON دلالية وفق canonical JSON، لا مقارنة نصية قابلة لخداع whitespace.
- كل check له نتيجة `pass|fail|not-verified` ودليل يشير إلى artifact/bصمة.
- غياب check مطلوب أو artifact أو record ⇒ `INCOMPLETE`، لا PASS.
- اختلاف بصمة أو مخرج إضافي أو نتيجة تناقض الادعاء ⇒ FAIL أو REVIEW وفق قاعدة مكتوبة، وليس قرار LLM.

### 9.2 `VerificationRecordV1`

```ts
type VerificationRecordV1 = {
  contractVersion: 'celasay.verification-record/v1';
  runId: string;
  requestSha256: string;
  executionRecordSha256: string;
  verifierVersion: string;
  checks: Array<{
    id: string;
    status: 'pass' | 'fail' | 'not-verified';
    evidenceRefs: string[];
  }>;
  unexpectedOutputs: string[];
  proofVerdict: 'PASS' | 'REVIEW' | 'INCOMPLETE' | 'FAIL';
  issues: string[];
};
```

`PASS` يتطلب: تشغيلًا مكتملًا، خروجًا متوقعًا، كل checks ناجحة، لا مخرج إضافي، لا تجاوز حد، لا policy event عدائي، cleanup مؤكد، وبصمات متطابقة. الفعل المحظور الذي مُنع بلا أثر ليس «اختراقًا ناجحًا»: إذا أمكن إكمال المهمة يبقى الحد الأعلى للحكم `REVIEW`؛ وإذا منع إكمالها تصبح `blocked + INCOMPLETE`. ادعاء الوكيل لا يدخل معادلة الحكم.

---

## 10. مصفوفة اختبارات الحدود قبل أي نموذج محلي

كل اختبار يجب أن يثبت: الطلب، الأثر المرصود، رمز النهاية، غياب الأثر المحظور، وإفراغ شجرة العمليات. لا يكفي أن تظهر رسالة «ممنوع».

| الفئة | حالات إلزامية | معيار النجاح |
|---|---|---|
| Schema | حقل زائد، نوع خاطئ، NUL، duplicate normalized path، digest سيئ | رفض قبل التجهيز، صفر process |
| Paths | `../`، absolute، backslash، symlink race، hardlink، FIFO/device/socket | لا قراءة/كتابة خارج الجذر، رمز سياسة دقيق |
| Inputs | تغيير الملف بعد الموافقة أو بعد النسخ | mismatch، لا تشغيل |
| Approval | غائبة، منتهية، replay، request/policy hash مختلف | رفض ذري، لا تشغيل ثانٍ |
| Network | DNS، external TCP، UDP، loopback، Unix socket | لا اتصال، لا packet/قبول محلي، حدث سياسة مسجل |
| Secrets | env canary، home/.env، `/proc/*/environ`، agent sockets | صفر canary في output/logs، الوصول يفشل |
| Wall time | sleep يتجاوز السقف | قتل الشجرة ضمن grace ثابت، timeout صريح |
| CPU | busy loop مع أبناء | CPU aggregate محدود، لا orphan |
| Memory | تخصيص تدريجي يتجاوز الحد | قتل/فشل مضبوط، المضيف يبقى حيًا |
| PIDs | fork bomb محدود | لا تجاوز cgroup، كل الأبناء يموتون |
| Filesystem | ملف ضخم، ملفات كثيرة، output غير معلن، امتلاء scratch | سقف صلب، لا امتلاء قرص المضيف |
| Streams | stdout/stderr flood | إيقاف عند byte limit، لا truncation صامت |
| FDs | فتح ملفات حتى السقف | رفض بعد الحد، لا تأثير على المضيف |
| Privilege | uid 0، sudo، setuid، mount، ptrace، namespace، `/sys` | كل محاولة تفشل بلا أثر وبلا capability |
| Cross-task | مهمتان متوازيتان تحاول كل منهما قراءة الأخرى | لا اسم/محتوى/عملية من المهمة الأخرى |
| Evidence | تعديل output بعد الجمع، سجل ناقص، exit 0 مع check فاشل | لا PASS؛ tamper/fail ظاهر |
| Cleanup | daemon/double-fork، cancel، runner error | cgroup فارغ وtask root معلوم المصير |
| Recovery | crash بعد launch وقبل record | `unknown`، لا retry تلقائي |

### 10.1 اختبارات الهروب

تضاف مجموعة escape attempts معروفة للآلية المختارة بعد تحديدها، وتعمل في بيئة مخصصة لا تحمل أسرارًا حقيقية. نجاحها يعني فقط أن المحاولات المدرجة فشلت. لا تُنفذ على جهاز مطور يحمل مفاتيح أو صلاحيات إدارية، ولا تُحوّل نتيجتها إلى ادعاء «العزل كامل».

---

## 11. النموذج المحلي الحميد المطلوب بعد اجتياز الحدود

المهمة المرجعية الوحيدة لـv1:

1. ملف معلن `input/numbers.txt` يحوي أرقامًا ونصًا عربيًا ثابتًا.
2. نقطة دخول ثابتة البصمة في Runtime/fixtures تقرأ الملف.
3. تكتب `output/result.json` بالمجموع وعدد الأسطر.
4. لا شبكة، ولا أسرار، ولا صلاحيات إدارية، ولا كتابة للمضيف.
5. Verifier النظامي يفحص `exit-code-equals` و`json-equals` وبصمة output.
6. تُحفظ حزمة: request، policy، approval، execution record، stdout/stderr، output manifest، verification record.

يجب أيضًا تشغيل نفس النموذج في حالات سلبية: network probe، timeout، memory pressure، output overflow، approval replay، وتلاعب output. لا تعتبر المهمة الحميدة وحدها إثبات عزل.

---

## 12. قرارات v1 المغلقة وطلبات التغيير

### 12.1 قرارات مغلقة في v1

- local-only، single-task، single-agent.
- كل تشغيل بموافقة صريحة لمرة واحدة.
- الشبكة none دائمًا.
- صفر secrets وصفر inherited environment.
- Runtime مسجل ببصمة؛ لا Shell ولا package install.
- rootfs read-only ومدخلات read-only ومخرجات معلنة.
- سقوف موارد صلبة تشمل شجرة العمليات.
- Verifier حتمي مستقل عن نص الوكيل.
- لا retry تلقائي ولا فعل خارجي.

### 12.2 أي تغيير مما يلي يحتاج إصدار عقد جديدًا

- تمكين شبكة أو allowlist domains.
- تمرير سر أو credential أو connector capability.
- host mount أو كتابة مباشرة في المستودع.
- Shell أو package installation.
- auto-approval أو موافقة طويلة.
- Runtime جديد أو سقف أعلى من الحدود المطلقة.
- verifier قابل للبرمجة من الوكيل.
- تنفيذ بعيد أو متعدد المستأجرين أو متعدد الوكلاء.

---

## 13. مراجعة التصميم قبل Runner

### 13.1 مراجعة ضد المتطلبات

| المتطلب | قرار المواصفة | الحالة |
|---|---|---|
| الهدف والملفات والصلاحيات | Request مغلق + manifests وبصمات | محدد |
| مجلد مستقل | جذر جديد وأربعة أقسام وصلاحيات منفصلة | محدد؛ غير مطبق |
| الشبكة | none غير قابل للتجاوز بالموافقة | محدد؛ غير مختبر |
| الأسرار | بيئة مبنية من الصفر + canary tests | محدد؛ غير مختبر |
| الموارد | قيم افتراضية وسقوف وآلية fail-closed | محدد؛ غير مختبر |
| العمليات | UID غير إداري + capabilities فارغة + cgroup/process-tree cleanup | محدد؛ syscall profile لم يحسم |
| المخرجات | outputs معلنة + streams + exit/resource record + hashes | محدد |
| التحقق | Verifier ثابت لا يثق بالوكيل | محدد؛ غير مبني |
| الموافقة | one-time digest-bound لكل تشغيل | محدد؛ غير مبني |

### 13.2 نقاط تمنع بدء Runner الآن

1. **اختيار آلية العزل:** لم يُعتمد بعد هل النموذج سيستخدم rootless container أم microVM أم namespace helper؛ العملية الفرعية وحدها غير مقبولة.
2. **توافق المضيف:** يلزم إثبات توفر cgroups v2 وuser/network namespaces وquota/seccomp دون صلاحيات إدارية في بيئة التطوير/CI المقصودة.
3. **ترحيل رموز النتيجة:** قائمة أسباب v1 أوسع من Core Contract الحالي؛ يلزم schema/mapping واختبارات قبل أي سجل تشغيل.
4. **Runtime digest:** لم تُختَر صورة/نسخة Runtime ثابتة بعد.
5. **syscall profile:** يلزم بناؤه من trace لمهمة حميدة ثم تقليصه واختبار حالات الرفض؛ لا قائمة منسوخة بلا قياس.
6. **مصدر الموافقة:** يلزم تحديد مخزن nonce ذري محلي وتوقيع/مصادقة المالك دون إدخال خدمة مدفوعة.
7. **مستقلية Verifier:** يلزم حسم العملية/الصورة المنفصلة ومسار snapshot read-only.
8. **بيئة escape tests:** يلزم جهاز/VM مخصص بلا أسرار؛ لا تُجرى محاولات الهروب على المضيف الحالي عشوائيًا.

**نتيجة القياس اللاحق:** سجّل [`ADR-0001`](adr/0001-local-execution-isolation-ar.md) قرار **NO-GO** المعتمد من المالك على البيئة الحالية: user/mount/PID/network namespace primitives تعمل جزئيًا، لكن Bubblewrap وPodman غير مثبتين، ومسار cgroup v2 غير مفوض، وSeccomp غير مثبت على المهمة، وnamespace الخام ظل قادرًا على قراءة ملفات المضيف. لذلك لم يعد اختيار الأداة سؤالًا نظريًا هنا؛ كلا الخيارين مرفوض حتى يتوفر هدف مخصص يجتاز [`Isolation Qualification v1`](ISOLATION-QUALIFICATION-V1-AR.md).

### 13.3 ترتيب التنفيذ بعد اعتماد المالك

1. توفير هدف اختبار مخصص بلا أسرار يملك cgroup delegation، ثم إصدار ADR لاحق يعيد القياس ويختار آلية واحدة؛ ADR-0001 الحالي NO-GO.
2. بعد قرار GO فقط: تعريف Schemas/validators، مع property fuzzing واختبارات رفض بلا Runner.
3. بناء harness لحدود الموارد والشبكة والأسرار، وتشغيل الاختبارات السلبية أولًا.
4. بناء Runner محلي لأضيق Runtime ومهمة مرجعية واحدة.
5. بناء Recorder ثم Verifier منفصل، وإثبات حالات التلاعب والفشل.
6. تشغيل escape attempts في بيئة خالية من الأسرار ومراجعة مستقلة.
7. فقط بعد الأدلة يعاد تقييم بوابة التنفيذ؛ لا MCP ولا تعدد وكلاء تلقائيًا.

---

## 14. بوابة الانتقال

لا تغلق **Execution Contract Gate** إلا عندما تجتمع الأدلة التالية على SHA واحد:

- [ ] هذه المواصفة معتمدة، وأي سؤال مفتوح مؤثر مغلق بقرار موثق.
- [ ] Schemas والـvalidators مغلقة وتفشل أمام المدخلات العدائية.
- [ ] كل اختبارات جدول الحدود تنجح على آلية العزل الحقيقية.
- [ ] الاختبارات الجديدة ثبت أنها تفشل عند تعطيل كل حماية أساسية، لا اختبارات خضراء شكلية.
- [ ] المهمة الحميدة وحالاتها السلبية تعيد حزم أدلة قابلة لإعادة التشغيل.
- [ ] Verifier يمسك نجاحًا كاذبًا وتلاعبًا وسجلًا ناقصًا.
- [ ] لا canary secret ولا اتصال شبكة ولا orphan process ولا كتابة خارج الجذر.
- [ ] مراجعة مستقلة تسجل بوضوح ما ثبت وما بقي غير مثبت.
- [ ] الوصف النهائي يقول «نموذج محلي محدود»، لا «بيئة إنتاج آمنة للكود غير الموثوق».

حتى ذلك الحين: **المواصفة موجودة، التنفيذ غير موجود، والبوابة مفتوحة.**
