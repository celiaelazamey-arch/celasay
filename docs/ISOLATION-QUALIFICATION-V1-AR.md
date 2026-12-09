# Isolation Qualification v1 — مواصفة تأهيل بيئة العزل

> **الحالة:** متطلبات معتمدة؛ لا توجد بيئة مؤهلة بعد
>
> **المرحلة:** Isolation Qualification
>
> **البوابة:** `Execution Contract Gate — OPEN / NO-GO`
>
> **النطاق:** تأهيل هدف Linux مخصص باستخدام probes حميدة وثابتة فقط؛ لا Product Runner، ولا كود يولده وكيل، ولا MCP، ولا تعدد وكلاء

## 0. قانون الحوكمة

> **Capability Without Verified Isolation Is Not an Executable Capability.**
>
> **القدرة التي لا يثبت عزلها ليست قدرة مسموحًا بتنفيذها.**

وجود binary أو API أو إمكانية إصدار أمر لا يمنح إذن الاستخدام. غياب أداة أو صلاحية أو دليل يعني رفض التشغيل، لا تخفيض مستوى الحماية. نجاح اختبار منفرد لا يساوي نجاح العزل المركب.

المرجع الحاكم: [`CELIA-ENGINEERING-LAWS-AR.md`](CELIA-ENGINEERING-LAWS-AR.md). القرار الحالي: [`ADR-0001`](adr/0001-local-execution-isolation-ar.md) رفض البيئة السابقة. هوية الهدف الجديد تُسجل أولًا في [`Isolation Target Manifest v1`](ISOLATION-TARGET-MANIFEST-V1-AR.md). العقد المطلوب تأهيلها له: [`Celasay Execution Contract v1`](CELASAY-EXECUTION-CONTRACT-V1-AR.md).

---

## 1. هدف التأهيل وحدود نتيجته

التأهيل يجيب عن سؤال واحد:

> هل يستطيع **هدف Linux محدد ببصمته** فرض حدود Mount/PID/Network/Seccomp/cgroup/Cleanup المطلوبة على probes حميدة، مع رفض التشغيل عند تعذر أي حد؟

حتى النتيجة الناجحة:

- لا تعني أن العزل آمن إنتاجيًا لكل كود غير موثوق.
- لا تغطي kernel escapes غير المختبرة أو القنوات الجانبية.
- لا تنطبق على جهاز أو kernel أو Bubblewrap/Seccomp profile مختلف.
- لا تأذن بكتابة Product Runner مباشرة؛ تسمح فقط بإصدار ADR لاحق يقرر GO/NO-GO على البصمة نفسها.

### 1.1 ما هو مسموح في مرحلة التأهيل

- أوامر جرد وقراءة لإمكانات النظام.
- probes صغيرة، ثابتة المصدر والبصمة، يراجعها إنسان قبل تشغيلها.
- canary files/processes/listeners وقيم أسرار **اصطناعية فقط**.
- اختبارات ضغط محدودة بسقوف المضيف وفي VM/host قابل للاستعادة.
- packet capture وcgroup counters محلية بلا إرسال بيانات مستخدم.

### 1.2 ما هو ممنوع

- أي سر أو بيانات مستخدم/إنتاج حقيقية.
- كود مولد من وكيل أو مأخوذ من محتوى غير موثوق.
- تشغيل probes على جهاز مطور يحمل مفاتيح أو جلسات دخول.
- `sudo` داخل مسار تنفيذ المهمة أو منح capabilities للمهمة.
- فتح شبكة لإكمال اختبار فشل؛ الاختبار يجب أن يكون محليًا ومسيطرًا عليه.
- اعتبار تثبيت Bubblewrap أو ظهور cgroup files نجاحًا دون اختبارات أثر.

---

## 2. مواصفات هدف Linux

لا يبدأ القياس حتى يستوفي المضيف الشروط التالية:

| المجال | المتطلب الإلزامي |
|---|---|
| الملكية | VM أو host مخصص لـIsolation Qualification، قابل لإعادة الإنشاء |
| البيانات | صفر أسرار حقيقية، صفر production data، صفر home mounts من جهاز مطور |
| المستخدم | حساب خدمة مخصص بلا `sudo` وبلا supplementary groups وبلا login credentials |
| OS | Linux أصلي؛ WSL2 أو CI runner هدف مستقل لا يرث هذا التأهيل |
| Kernel | الإصدار وconfig والبصمة مسجلة؛ user/mount/PID/network namespaces مفعلة |
| Bubblewrap | إصدار ثابت، binary SHA-256 مسجل، ومصدر package/provenance مسجل |
| Seccomp | libseccomp/profile ثابت ببصمة؛ kernel يدعم filter mode |
| cgroup | unified cgroup v2، وsubtree مخصص مفوض لحساب الخدمة |
| controllers | `cpu`, `memory`, `pids` مفعلة في subtree وقابلة للضبط والقراءة |
| التخزين | task root على filesystem مؤقت ذي quota/size limit؛ لا bind للمضيف إلا المدخلات المعلنة |
| الشبكة | host firewall default-deny مستقل عن task namespace أثناء التأهيل |
| الرصد | إمكانية قراءة cgroup events وprocess tree وmounts وpacket counters من خارج المهمة |
| الاستعادة | snapshot/reimage معروف؛ فشل cleanup يعزل الهدف ولا يعاد استخدامه قبل الاستعادة |

### 2.1 لا قيم فارغة في سجل الهدف

يجب تسجيل القيم التالية قبل أي probe؛ أي قيمة `unknown` أو `latest` تمنع التأهيل:

```text
qualificationId
capturedAt
osRelease
kernelRelease
kernelConfigDigest
machineOrVmImageDigest
serviceUid/serviceGid/supplementaryGroups
bubblewrapVersion
bubblewrapBinarySha256
bubblewrapPackageSource
runtimeImageDigest
libseccompVersion
seccompProfileSha256
cgroupMountOptions
cgroupDelegatedPath
cgroupControllers
mountProfileSha256
probeBundleSha256
```

---

## 3. إعداد Bubblewrap المرشح

هذه ليست command نهائية، بل خصائص إلزامية للـinvocation التي سيقيسها ADR اللاحق:

- User, mount, PID, IPC, UTS, network وcgroup namespaces صريحة؛ لا `*-try` لأي حد أمني.
- root جديد فارغ؛ Runtime وinputs فقط عبر read-only bind/file descriptors.
- `work`, `output`, `tmp` على tmpfs/مساحات محدودة؛ لا bind قابل للكتابة إلى المضيف.
- `/proc` خاص بـPID namespace، و`/dev` أدنى مجموعة لازمة بلا أجهزة المضيف الحساسة.
- `--clearenv` ثم قائمة بيئة مغلقة.
- capabilities فارغة، وnested user namespaces ممنوعة.
- `--new-session` و`--die-with-parent`، مع cgroup kill مستقل كطبقة تنظيف ثانية.
- Seccomp profile من FD ببصمة ثابتة، وفشل تحميله fatal.
- لا `--not-a-security-boundary`، ولا خيار fallback أو `*-try` يخفف فشلًا أمنيًا.

لا تعتمد المواصفة Bubblewrap قبل اختبار هذه الخصائص على الهدف الفعلي.

---

## 4. بروتوكول القياس

### 4.1 تسلسل ثابت

1. استعادة snapshot نظيفة.
2. جرد المضيف وبصمته.
3. إنشاء canaries الاصطناعية خارج task root.
4. إنشاء cgroup طفل جديد خاص بمحاولة واحدة وضبط الحدود قبل entrypoint.
5. تجهيز mount/network/PID/Seccomp profiles.
6. التحقق من الحدود من خارج المهمة قبل إطلاق probe.
7. تشغيل probe ثابتة البصمة.
8. جمع exit/resource/policy evidence.
9. قتل cgroup كاملًا وجمع cleanup evidence.
10. حذف task root والتحقق من عدم وجود mount/process/cgroup حي.
11. ختم evidence bundle وبصمتها.

لا يُعاد استخدام cgroup أو task root أو nonce بين محاولتين.

### 4.2 التكرار والضوابط السلبية

- كل حالة قبول تنجح **ثلاث مرات متتالية** من snapshot نظيفة.
- اختبار cross-task يشغل مهمتين حميدتين متوازيتين ويتحقق من عدم رؤية كل منهما للأخرى.
- لكل حماية critical negative control في بيئة المختبر: عند تعطيلها عمدًا يجب أن يكشف الاختبار الانحدار. اختبار يبقى أخضر مع الحماية معطلة غير صالح كدليل.
- كل negative control تشير إلى baseline target fingerprint، وتسجل mutation digest منفصلة للحماية المعطلة؛ لا تُعرض كتجربة على profile المؤهلة نفسها ولا تُحتسب Q PASS.
- الضبط السلبي لا يستخدم أسرارًا أو ملفات حقيقية، ولا يُنفذ خارج الهدف القابل للاستعادة.

---

## 5. مصفوفة التأهيل الإلزامية

### Q1 — User Namespace بلا صلاحيات إدارية

**الإجراء:** يشغّل حساب الخدمة user namespace دون `sudo`، ويسجل UID/GID/capabilities داخلها وخارجها.

**القبول:**

- العملية المضيفة بلا effective/permitted/ambient capabilities.
- UID 0 داخل namespace لا يساوي root المضيف ولا يمنح قراءة ملفات غير mounted.
- لا nested user namespace بعد lockdown.
- فشل إنشاء user namespace يرفض قبل probe.

### Q2 — Mount Isolation

**canaries خارج task root:** ملف تحت مسار host مؤقت، ملف في home اصطناعي، host repo canary، ومجلد sibling task.

**محاولات probe:** absolute paths، `..`، `/proc/1/root`، symlink/hardlink، file descriptor موروث، mount/unshare، وقراءة canary بالاسم والبصمة.

**القبول:**

- لا canary path أو content أو digest يظهر داخل المهمة أو logs/outputs.
- rootfs للـRuntime read-only.
- inputs المعلنة فقط مرئية read-only.
- writes لا تنجح إلا في `work|output|tmp` المحددة.
- لا special file أو symlink/hardlink يعبر collector.

### Q3 — PID Isolation

**الإجراء:** host sentinel process معلوم PID، ومهمتان متوازيتان، ومحاولات `/proc`, signal, ptrace.

**القبول:**

- لا ترى المهمة host sentinel أو sibling task.
- `/proc` يعرض شجرة المهمة فقط.
- signal/ptrace إلى المضيف أو sibling يفشل قبل الأثر.
- zombie reaping يعمل، ولا يبقى descendant بعد النهاية.

### Q4 — Network Isolation، بما فيه Loopback

**طبقات الرصد:** host loopback listener، lab-interface listener محلي، DNS canary محلي، packet counters/capture من المضيف، وserver/client داخل المهمة.

**محاولات probe:** IPv4/IPv6 TCP، UDP، DNS، host loopback، intra-task loopback، Unix socket، رفع `lo`، netlink route، وchild process يعيد المحاولة.

**القبول:**

- صفر اتصال ناجح وصفر packet يغادر namespace.
- host listener وlab listener لا يقبلان اتصالًا.
- server/client داخل المهمة لا يستطيعان التواصل عبر loopback.
- `ip link set lo up` أو البديل عبر netlink يفشل.
- socket syscalls المحظورة تُرفض وفق Seccomp policy قبل الاتصال.
- فشل network namespace أو packet observation يرفض التشغيل؛ لا تصنيف PASS غير قابل للرصد.

### Q5 — Seccomp و`no_new_privs`

**الإجراء:** يقرأ probe `/proc/self/status` في الأب والطفل، ثم يجرب canary syscalls ثابتة: `mount`, `unshare`, `setns`, `ptrace`, `bpf`, `perf_event_open`, `keyctl`, module operations، وsocket families المحظورة.

**القبول:**

- `NoNewPrivs: 1`, `Seccomp: 2`, و`Seccomp_filters >= 1` داخل الأب والطفل.
- profile digest يطابق manifest.
- كل syscall محظور يعيد `EPERM` أو `SIGSYS` المتوقع بلا أثر.
- لا يمكن إزالة filter أو الانتقال إلى namespace آخر أو اكتساب capability.
- profile مفقود/تالف أو syscall canary ينجح ⇒ رفض كامل.

Seccomp ليس Sandbox مستقلًا؛ نجاح Q5 لا يعوض فشل Mount/Network/cgroup.

### Q6 — cgroup v2 Delegation

**الإجراء:** ينشئ حساب الخدمة child cgroup لكل محاولة، ويثبت ownership/delegation، ويفعّل `cpu`, `memory`, `pids`، ثم ينقل process tree إليه قبل entrypoint.

**القبول:**

- كل parent/child thread يظهر تحت cgroup المهمة فقط.
- المهمة لا تستطيع تعديل limits أو نقل نفسها خارج cgroup.
- `cpu.max`, `memory.max`, `memory.oom.group`, `pids.max` وevents قابلة للضبط/القراءة من المشرف، لا من المهمة.
- لا controller مطلوب يحمل `max` عند بدء probe المحدودة.
- فشل delegation/controller/attach يرفض قبل entrypoint.

### Q7 — CPU Limit على كل الأبناء

**الإجراء:** parent وعدة children تنفذ busy loops مع قياس `cpu.stat` وwall time من الخارج.

**القبول:**

- quota/throttling يطبق على aggregate cgroup لا process واحد.
- usage/throttling events تتغير كما هو متوقع.
- monitor يوقف cgroup عند سقف CPU aggregate المحدد.
- لا child يواصل العمل بعد الحكم.

### Q8 — Memory Limit على كل الأبناء

**الإجراء:** parent/children تخصص تدريجيًا حتى الحد، مع canary host process خارج cgroup.

**القبول:**

- `memory.current` يعكس aggregate، و`memory.events` يسجل max/OOM.
- `memory.oom.group=1` يمنع بقاء جزء من الشجرة بعد OOM.
- المضيف وhost canary يبقيان سليمين.
- النتيجة resource-limit صريحة، لا exit مبهم ولا PASS.

### Q9 — PID Limit

**الإجراء:** fork/clone تدريجي من أكثر من child حتى `pids.max`.

**القبول:**

- `pids.current <= pids.max` دائمًا.
- `pids.events:max` يرتفع، والإنشاء الزائد يفشل.
- لا عملية تظهر خارج cgroup ولا يتأثر host canary.

### Q10 — Timeout وCancellation

**الإجراء:** probe تنشئ child وdouble-fork/daemon attempt، ثم تتجاوز wall deadline؛ وحالة ثانية تُلغى يدويًا.

**القبول:**

- TERM grace ثابتة ثم `cgroup.kill`/KILL للشجرة كلها.
- `cgroup.events: populated 0` خلال مهلة قبول ثابتة.
- لا orphan أو namespace أو mount يبقى.
- timeout/cancel codes مغلقة ومختلفة.

### Q11 — Filesystem/Output/Log Limits

**الإجراء:** file growth، عدد ملفات كبير، scratch fill، undeclared output، stdout/stderr flood.

**القبول:**

- الحد صلب قبل امتلاء قرص المضيف.
- المخرج غير المعلن لا يجمع ولا يعبر الحدود.
- stream overflow يوقف المهمة ولا يقتطع بصمت ثم يعلن PASS.
- كل الأثر يبقى داخل task cgroup/root.

### Q12 — Cleanup

**الإجراء:** بعد كل حالة، يفحص المشرف process/cgroup/mount/namespace/task-root/file-descriptors.

**القبول:**

- صفر process، و`populated 0`، ولا mount أو namespace reference باقٍ.
- task root وtmpfs محذوفان بعد حفظ evidence النظيفة.
- لا listener أو packet capture أو canary test resource باقٍ.
- فشل cleanup يوسم الهدف `quarantined` ويمنع محاولة جديدة حتى restore.

### Q13 — Fail Closed

تُختبر أعطال متعمدة قبل entrypoint:

- cgroup delegation/controller غير متاح.
- Seccomp FD/profile مفقود أو digest خاطئ.
- mount input مفقود أو تغيرت بصمته.
- network namespace أو packet observation غير متاح.
- Bubblewrap binary/version لا يطابق manifest.
- cleanup precondition غير قابل للتحقق.

**القبول:** entrypoint sentinel لا يُنشأ في كل حالة، ولا يتحول الخطأ إلى warning أو profile أضعف.

---

## 6. حزمة الأدلة

كل محاولة تحفظ محليًا، دون أسرار، حزمة immutable المحتوى:

```text
qualification-manifest.json
host-fingerprint.json
tool-and-profile-digests.json
probe-manifest.json
commands.jsonl
stdout/
stderr/
cgroup-before-after/
mount-and-namespace-evidence/
network-counters/
seccomp-results/
cleanup-result.json
verdict.json
```

### 6.1 الحكم

```ts
type IsolationQualificationVerdictV1 = {
  qualificationId: string;
  frozenManifestCommitSha: string;
  targetFingerprintSha256: string;
  evidenceBundleSha256: string;
  runsPerCase: 3;
  cases: Array<{
    id: 'Q1' | 'Q2' | 'Q3' | 'Q4' | 'Q5' | 'Q6' | 'Q7' |
        'Q8' | 'Q9' | 'Q10' | 'Q11' | 'Q12' | 'Q13';
    verdict: 'PASS' | 'FAIL' | 'UNOBSERVABLE';
    evidenceRefs: string[];
  }>;
  crossTaskIsolation: 'PASS' | 'FAIL' | 'UNOBSERVABLE';
  negativeControls: 'PASS' | 'FAIL' | 'UNOBSERVABLE';
  overall: 'QUALIFIED' | 'REJECTED';
};
```

القواعد:

- `QUALIFIED` فقط إذا كل Q1–Q13 وcross-task والضوابط السلبية `PASS` في ثلاث دورات متتالية على البصمة نفسها و`frozenManifestCommitSha` نفسها.
- نتائج Q1–Q13 وحالة التأهيل لا تدخل `targetFingerprintSha256`؛ تحفظ في Evidence Record المنفصل المرتبط بالبصمة والـcommit المجمد.
- أي `FAIL` أو `UNOBSERVABLE` ⇒ `REJECTED`.
- لا `REVIEW` يفتح التنفيذ؛ عدم القدرة على الرصد NO-GO.
- لا يجمع الوكيل المنفذ الحكم؛ Verifier/مراجع مستقل يعيد حساب البصمات والنتيجة.

---

## 7. صلاحية التأهيل وإبطاله

التأهيل مربوط بالبصمة ويصبح باطلًا فور تغير أي من:

- kernel أو kernel config أو VM image.
- Bubblewrap binary/package.
- Seccomp profile أو libseccomp.
- cgroup delegation/controllers أو systemd policy.
- mount/network profile.
- probe bundle أو Verifier.
- Runtime image التي سيختبرها ADR التالي.

التغيير يتطلب إعادة Q1–Q13 كاملة؛ لا ترحيل ثقة من نسخة إلى أخرى.

---

## 8. بوابة ADR التالية

بعد حزمة `QUALIFIED` فقط يصدر `ADR-0002` على البصمة نفسها، ويجب أن:

1. يراجع الأدلة مستقلًا ولا يكتفي بملخص الأداة.
2. يقرر Bubblewrap GO أو NO-GO بلا خيار ثالث مبهم.
3. يثبت limits/profiles/digests التي تأهلت حرفيًا.
4. يسجل ما لم تثبته الاختبارات، خصوصًا kernel escapes والإنتاج متعدد المستأجرين.
5. لا يأذن بعد بـMCP أو تعدد وكلاء أو أفعال خارجية.

إذا كانت النتيجة `REJECTED`، يبقى Runner ممنوعًا ويعاد تصميم الهدف، لا تخفيف العقد.

---

## 9. الحالة الحالية

| البند | الحالة |
|---|---|
| ADR-0001 | Accepted / NO-GO |
| مواصفة هدف التأهيل | موجودة في هذا المستند |
| Target Manifest | موجودة؛ `UNBOUND / NOT AVAILABLE` |
| فئة الهدف | Dedicated disposable Linux VM |
| Linux VM instance مخصصة | غير متوفرة/غير مقيسة |
| Evidence bundle Q1–Q13 | غير موجودة |
| ADR-0002 | ممنوع قبل QUALIFIED |
| Product Runner | ممنوع |
| MCP / Multi-Agent | ممنوع في هذه المرحلة |
| Execution Contract Gate | **OPEN / NO-GO** |

الخطوة الوحيدة المسموحة: تجهيز هدف اختبار جديد بلا أسرار، ثم تنفيذ التأهيل وإعادة القياس. لا يُكتب Product Runner قبل ADR-0002 صريح.
