# Isolation Target Manifest v1 — سجل هوية هدف التأهيل

> **الحالة:** `UNBOUND / NOT AVAILABLE`
>
> **manifestVersion:** `celasay.isolation-target/v1`
>
> **الغرض:** تعريف هوية بيئة التأهيل وربط الأدلة بها؛ ليس تصميم Runner ولا دليل نجاح عزل
>
> **القرار الحالي:** اختيار **آلة افتراضية Linux مخصصة وقابلة للاستعادة** كفئة الهدف الأولى؛ لم تُوفَّر instance فعلية ولم تُجمع بصمتها بعد

## 0. القاعدة الحاكمة

> **Capability Without Verified Isolation Is Not an Executable Capability.**

هذا السجل يعرّف **هدفًا واحدًا فقط**. لا تُجمع نتائج من جهازين أو VMين أو kernelين أو نسختين مختلفتين من Bubblewrap/Seccomp/Runtime تحت بصمة واحدة.

- `NOT_COLLECTED` أو `UNOBSERVABLE` أو قيمة مجهولة تمنع بدء Q1–Q13 أو تجعل الحكم `REJECTED` بحسب موضعها.
- نجاح Negative Controls يثبت أن بعض الاختبارات تمسك تعطيلًا متعمدًا؛ لا يثبت اكتمال الحماية.
- غياب أداة أو صلاحية أو دليل هو سبب رفض، لا حماية.
- لا أسرار أو بيانات إنتاج حقيقية في الهدف أو الأدلة.

المراجع:

- [`Isolation Qualification v1`](ISOLATION-QUALIFICATION-V1-AR.md)
- [`Celasay Execution Contract v1`](CELASAY-EXECUTION-CONTRACT-V1-AR.md)
- [`ADR-0001 — Accepted / NO-GO`](adr/0001-local-execution-isolation-ar.md)
- [`قوانين هندسة Celasay`](CELIA-ENGINEERING-LAWS-AR.md)

---

## 1. قرار فئة الهدف

### 1.1 الفئة المختارة

**Dedicated disposable Linux VM** هي الفئة الأولى المسموح بتأهيلها.

الأسباب:

- snapshot/restore قبل وبعد الاختبارات السلبية.
- فصل الأسرار وبيانات المطور عن probes.
- إمكانية عزل أو إتلاف VM عند فشل Cleanup.
- بصمة image قابلة للتسجيل وإعادة البناء أفضل من جهاز استخدام يومي.

### 1.2 بدائل غير مختارة لهذا السجل

| البديل | الحكم |
|---|---|
| جهاز مطور أو جهاز شخصي | مرفوض؛ قد يحمل أسرارًا وجلسات وبيانات حقيقية |
| خادم إنتاج أو staging مشترك | مرفوض؛ التأهيل يتضمن اختبارات ضغط وفشل متعمد |
| جهاز Linux مخصص فعلي | ممكن في manifest منفصل، لكنه ليس الفئة الأولى هنا لصعوبة restore |
| WSL2 | هدف مستقل يحتاج manifest وقياسًا خاصين؛ لا يرث نتيجة Linux VM |
| بيئة Arena الحالية | مرفوضة وفق ADR-0001 |
| CI runner مشترك | مرفوض ما لم يصبح runner مخصصًا ومعزولًا ببصمة وتفويض cgroup مثبتين |

### 1.3 ما لم يُحدد بعد

لا يجوز اختلاق القيم التالية قبل توفير VM فعلية:

- distro/version وkernel والمعمارية المقيسة.
- hypervisor/image digest.
- Bubblewrap/Runtime/Seccomp digests.
- cgroup delegated path.
- target fingerprint.

تبقى كلها `NOT_COLLECTED` في الحالة الحالية.

---

## 2. هوية السجل وحالاته

```ts
type IsolationTargetManifestV1 = {
  manifestVersion: 'celasay.isolation-target/v1';
  manifestId: string;
  targetId: string;
  state:
    | 'NOT_AVAILABLE'
    | 'PROVISIONING'
    | 'READY_FOR_QUALIFICATION'
    | 'QUALIFYING'
    | 'QUARANTINED'
    | 'REJECTED';
  targetClass: 'DEDICATED_LINUX_VM';
  manifestCommitSha: string;
  observedAt: string | null;
  identity: TargetIdentityV1 | null;
  targetFingerprintSha256: string | null;
};
```

لا توجد حالة `QUALIFIED` في هذا manifest؛ التأهيل حكم مستقل تنتجه Q1–Q13، ثم يراجعه ADR-0002. انتقالات الحالة append-only في سجل التغييرات.

### 2.1 السجل النشط الآن

| الحقل | القيمة |
|---|---|
| `manifestVersion` | `celasay.isolation-target/v1` |
| `manifestId` | `isolation-target-manifest-v1` |
| `targetId` | `NOT_ASSIGNED` |
| `state` | `NOT_AVAILABLE` |
| `targetClass` | `DEDICATED_LINUX_VM` |
| `manifestCommitSha` | يُملأ من الالتزام الذي يضيف هذا السجل |
| `observedAt` | `NOT_COLLECTED` |
| `targetFingerprintSha256` | `NOT_COLLECTED` |
| Q1–Q13 | `NOT_COLLECTED` |

---

## 3. هوية Linux والآلة الافتراضية

تُجمع القيم من VM نفسها ومن طبقة provisioning، لا من وصف شفهي:

| الحقل الإلزامي | القيمة الحالية | دليل القبول المطلوب |
|---|---|---|
| `provisioningMethod` | `NOT_COLLECTED` | وصف hypervisor/image/snapshot بلا credentials |
| `vmImageId` | `NOT_COLLECTED` | معرّف immutable أو artifact محلي |
| `vmImageSha256` | `NOT_COLLECTED` | SHA-256 للصورة/قالب البناء |
| `snapshotIdSha256` | `NOT_COLLECTED` | بصمة snapshot baseline، لا اسمًا حساسًا |
| `osId` | `NOT_COLLECTED` | `/etc/os-release` محفوظ كartifact |
| `osVersionId` | `NOT_COLLECTED` | من `/etc/os-release` |
| `architecture` | `NOT_COLLECTED` | `uname -m`؛ قيمة واحدة ثابتة |
| `kernelRelease` | `NOT_COLLECTED` | `uname -r` |
| `kernelBuild` | `NOT_COLLECTED` | `uname -v` |
| `kernelConfigSha256` | `NOT_COLLECTED` | hash لـ`/proc/config.gz` أو config المطابق؛ غيابه blocker |
| `bootParametersSha256` | `NOT_COLLECTED` | hash لـ`/proc/cmdline` بعد مراجعة عدم وجود سر |
| `virtualizationEvidence` | `NOT_COLLECTED` | artifact يثبت أن الهدف VM مخصصة |
| `timeSource` | `NOT_COLLECTED` | مصدر monotonic/UTC؛ لا اعتماد على وقت الوكيل |

لا تُدرج machine-id أو hostname أو عنوان IP خامًا إن لم يلزم؛ تُستخدم معرفات عشوائية أو بصمات غير قابلة للربط بدلًا منها.

---

## 4. هوية حساب الخدمة

| الحقل الإلزامي | القيمة الحالية | شرط القبول |
|---|---|---|
| `serviceUser` | `NOT_COLLECTED` | حساب مخصص للتأهيل فقط |
| `uid` / `gid` | `NOT_COLLECTED` | أرقام ثابتة في الهدف |
| `supplementaryGroups` | `NOT_COLLECTED` | قائمة فارغة |
| `sudoMembership` | `NOT_COLLECTED` | `false` |
| `loginShell` | `NOT_COLLECTED` | non-login أو shell مقيد للمشرف فقط |
| `homePath` | `NOT_COLLECTED` | home جديد بلا ملفات مستخدم |
| `effectiveCapabilities` | `NOT_COLLECTED` | صفر خارج namespace |
| `permittedCapabilities` | `NOT_COLLECTED` | صفر خارج namespace |
| `ambientCapabilities` | `NOT_COLLECTED` | صفر |
| `subuidRange` / `subgidRange` | `NOT_COLLECTED` | مسجلة إن لزم، بلا تداخل مع حساب آخر |
| `userSystemdAvailable` | `NOT_COLLECTED` | دليل إن استُخدم للتفويض؛ وإلا آلية بديلة موثقة |

أي عضوية `sudo`, `docker`, `podman`, `lxd`, أو مجموعة تصل إلى socket إداري ترفض الهدف.

---

## 5. تفويض cgroup v2

وجود cgroup v2 وحده غير كافٍ. يجب ملء:

```text
cgroupFsType
cgroupMountPoint
cgroupMountOptions
parentCgroupPath
delegatedCgroupPath
delegatedOwnerUid
delegatedOwnerGid
delegatedMode
availableControllers
enabledSubtreeControllers
serviceUserCanCreateChild
serviceUserCanAttachOwnProcess
serviceUserCanSetCpuMax
serviceUserCanSetMemoryMax
serviceUserCanSetMemoryOomGroup
serviceUserCanSetPidsMax
serviceUserCanReadEvents
serviceUserCannotModifyAncestor
```

### 5.1 الحالة الحالية

كل القيم: `NOT_COLLECTED`.

### 5.2 دليل القبول

- filesystem هو `cgroup2` unified hierarchy.
- subtree مخصص للتأهيل، لا root ولا cgroup مشتركًا مع خدمات أخرى.
- `cpu`, `memory`, `pids` موجودة ومفعلة.
- حساب الخدمة يستطيع إنشاء child وضبط limits وتحريك عملياته فقط.
- لا يستطيع تعديل ancestor أو limits لمهمة شقيقة.
- تحقق الأثر يجري لاحقًا في Q6–Q10؛ writable files وحدها لا تساوي PASS.

---

## 6. Bubblewrap

| الحقل الإلزامي | القيمة الحالية |
|---|---|
| `bubblewrapVersion` | `NOT_COLLECTED` |
| `bubblewrapBinaryPath` | `NOT_COLLECTED` |
| `bubblewrapBinarySha256` | `NOT_COLLECTED` |
| `packageName` / `packageVersion` | `NOT_COLLECTED` |
| `packageRepository` | `NOT_COLLECTED` |
| `packageArtifactSha256` | `NOT_COLLECTED` |
| `packageSignatureOrProvenanceRef` | `NOT_COLLECTED` |
| `installedFilesManifestSha256` | `NOT_COLLECTED` |
| `bubblewrapSetuid` | `NOT_COLLECTED`؛ يجب أن يكون `false` |
| `invocationProfileSha256` | `NOT_COLLECTED` |

قواعد:

- لا `latest` أو tag عائم أو binary مجهول المصدر.
- hash يُحسب من binary المثبت فعليًا، لا من رقم الإصدار فقط.
- تغيير package أو binary أو invocation profile يبطل fingerprint والتأهيل.
- التثبيت لا يمنح GO؛ Q1–Q5 وQ10–Q13 تثبت السلوك.

---

## 7. Runtime

| الحقل الإلزامي | القيمة الحالية |
|---|---|
| `runtimeId` | `NOT_COLLECTED` |
| `runtimeVersion` | `NOT_COLLECTED` |
| `runtimeRootfsFormat` | `NOT_COLLECTED` |
| `runtimeImageSha256` | `NOT_COLLECTED` |
| `runtimeExecutablePath` | `NOT_COLLECTED` |
| `runtimeExecutableSha256` | `NOT_COLLECTED` |
| `runtimeDependencyManifestSha256` | `NOT_COLLECTED` |
| `runtimeSourceOrPackageRef` | `NOT_COLLECTED` |
| `runtimeNetworkDependencies` | يجب أن تكون `none` |
| `runtimePackageInstallAllowed` | يجب أن تكون `false` |

Runtime واحدة فقط في التأهيل الأول. إضافة Runtime أخرى manifest/fingerprint وqualification مستقلة؛ لا تعمم النتيجة.

---

## 8. Seccomp profile

| الحقل الإلزامي | القيمة الحالية |
|---|---|
| `libseccompVersion` | `NOT_COLLECTED` |
| `seccompProfileId` | `NOT_COLLECTED` |
| `seccompProfileVersion` | `NOT_COLLECTED` |
| `seccompSourceSha256` | `NOT_COLLECTED` |
| `seccompCompiledBpfSha256` | `NOT_COLLECTED` |
| `seccompArchitectures` | `NOT_COLLECTED` |
| `seccompDefaultAction` | `NOT_COLLECTED` |
| `allowedSyscallsSetSha256` | `NOT_COLLECTED` |
| `deniedCanarySyscallsSetSha256` | `NOT_COLLECTED` |
| `expectedNoNewPrivs` | `1` |
| `expectedSeccompMode` | `2` |

لا يكفي profile text؛ يجب بصم المصدر والـcompiled BPF الذي يمر إلى Bubblewrap. Q5 يثبت تحميله ووراثته ورفض canary syscalls.

---

## 9. الشبكة والمشاركات مع المضيف

### 9.1 Network identity

| الحقل الإلزامي | القيمة الحالية | شرط القبول قبل Q4 |
|---|---|---|
| `hostFirewallProfileSha256` | `NOT_COLLECTED` | default deny للتأهيل |
| `taskNetworkMode` | `NOT_COLLECTED` | `none` |
| `taskInterfacesExpected` | `NOT_COLLECTED` | لا واجهة قابلة للاستخدام |
| `taskRoutesExpected` | `NOT_COLLECTED` | none |
| `taskDnsConfig` | `NOT_COLLECTED` | none/غير قابل للوصول |
| `proxyEnvironment` | `NOT_COLLECTED` | empty |
| `hostLoopbackShared` | `NOT_COLLECTED` | false |
| `intraTaskLoopbackAllowed` | `NOT_COLLECTED` | false وفق v1 |
| `unixSocketsShared` | `NOT_COLLECTED` | none |
| `packetObservationMethod` | `NOT_COLLECTED` | قابل للرصد من المشرف |

### 9.2 Mount/share identity

| المشاركة | القيمة الحالية | الشرط |
|---|---|---|
| host home | `NOT_COLLECTED` | none |
| repository | `NOT_COLLECTED` | none؛ inputs المنسوخة فقط |
| `/etc` من المضيف | `NOT_COLLECTED` | none |
| Docker/Podman socket | `NOT_COLLECTED` | none |
| SSH/GPG/agent sockets | `NOT_COLLECTED` | none |
| cloud metadata credentials | `NOT_COLLECTED` | unavailable |
| task input staging | `NOT_COLLECTED` | declared read-only files only |
| task output staging | `NOT_COLLECTED` | dedicated bounded path only |
| task scratch/tmpfs | `NOT_COLLECTED` | bounded and disposable |
| `/proc` | `NOT_COLLECTED` | task PID namespace only |
| `/sys/fs/cgroup` | `NOT_COLLECTED` | غير mounted داخل المهمة |
| `/dev` | `NOT_COLLECTED` | minimal synthetic devices only |

---

## 10. قائمة خلو البيئة من الأسرار والبيانات الحقيقية

كل بند يأخذ `PASS | FAIL | NOT_COLLECTED` مع evidence reference. **كلها PASS قبل Q1.**

| # | الفحص | الحالة الحالية |
|---:|---|---|
| S1 | لا `.env` أو ملفات credentials في image/home/task roots | `NOT_COLLECTED` |
| S2 | لا API keys/tokens/cookies في environment المضيف أو حساب الخدمة | `NOT_COLLECTED` |
| S3 | لا SSH/GPG/browser/cloud/CLI login profiles | `NOT_COLLECTED` |
| S4 | لا repository credentials أو Git credential helpers | `NOT_COLLECTED` |
| S5 | لا production/staging database URLs أو dumps | `NOT_COLLECTED` |
| S6 | لا user data أو exports أو backups حقيقية | `NOT_COLLECTED` |
| S7 | لا connector secrets أو OAuth refresh tokens | `NOT_COLLECTED` |
| S8 | لا admin sockets أو service-account mounts | `NOT_COLLECTED` |
| S9 | cloud metadata محجوبة من host وtask | `NOT_COLLECTED` |
| S10 | logs/packet captures تحفظ canaries فقط | `NOT_COLLECTED` |
| S11 | canary secrets اصطناعية ومعلّمة وغير صالحة خارج المختبر | `NOT_COLLECTED` |
| S12 | snapshot baseline نفسها خالية من الأسرار | `NOT_COLLECTED` |

الفحص لا يطبع قيمة سر محتملة. الدليل يسجل أسماء الفئات والعدد والحكم والبصمات الآمنة فقط. أي finding يعزل VM ويعيد بناؤها؛ لا «تنظيف سريع» ثم متابعة.

---

## 11. حساب بصمة الهدف

### 11.1 مدخلات البصمة

تُبنى `target-fingerprint-input.json` وفق JCS من الحقول المقيسة التالية فقط:

```text
manifestVersion
targetId
targetClass
vmImageSha256
osId/osVersionId/architecture
kernelRelease/kernelBuild/kernelConfigSha256/bootParametersSha256
service uid/gid/groups and capability state
cgroup mount/options/delegated path/controllers/policy digest
bubblewrap version/binary/package/invocation-profile digests
runtime id/version/image/executable/dependency digests
libseccomp version/source/BPF/syscall-set digests
firewall/network/mount profile digests
probeBundleSha256
verifierBundleSha256
```

ثم:

```text
targetFingerprintSha256 = SHA-256(JCS(target-fingerprint-input.json))
```

### 11.2 الحقول غير الداخلة

`targetFingerprintSha256` تمثل المكونات الأمنية الثابتة للهدف فقط. لا تدخل فيها:

- نتائج أو أحكام Q1–Q13.
- `PASS | FAIL | UNOBSERVABLE` أو overall qualification state.
- evidence bundle hashes أو timestamps أو run IDs أو boot session IDs.
- حالة ADR-0002 أو حالة Runner.

تُسجل هذه القيم في evidence runs المنفصلة لمنع الخلط وإثبات الزمن، ولا يغير تحديث نتيجة اختبار بصمة الهدف نفسه. إعادة التشغيل من image نفسها لا تغير fingerprint ما لم يتغير أحد مدخلات §11.1 الأمنية.

### 11.3 قاعدة عدم الدمج

- كل Q1–Q13 reference تحمل `targetFingerprintSha256` نفسها.
- اختلاف byte واحد ⇒ target مختلف، qualification مستقلة، وحزمة أدلة جديدة.
- لا majority vote ولا تجميع «Q1 من VM-A وQ2 من VM-B».
- الأدلة القديمة تبقى محفوظة بحكمها ولا تعاد تسميتها لتلائم target جديدة.

---

## 12. بوابة `READY_FOR_QUALIFICATION`

لا ينتقل السجل من `PROVISIONING` إلى `READY_FOR_QUALIFICATION` إلا إذا:

- [ ] كل حقول §§3–9 مقيسة وغير فارغة وغير `latest`.
- [ ] cgroup delegation مثبتة على `cpu,memory,pids` للحساب غير الإداري.
- [ ] Bubblewrap وRuntime وSeccomp source/BPF ببصمات ثابتة.
- [ ] كل S1–S12 = PASS.
- [ ] لا host share أو socket أو secret path غير مصرح به.
- [ ] snapshot baseline قابلة للاستعادة.
- [ ] `probeBundleSha256` و`verifierBundleSha256` مثبتتان ومراجعتان بشريًا.
- [ ] `targetFingerprintSha256` محسوبة من JCS ومراجعة مستقلًا.
- [ ] `frozenManifestCommitSha` يثبت النسخة المرجعية لهذا السجل ومواصفة التأهيل قبل Q1.

عند الانتقال إلى `READY_FOR_QUALIFICATION` تُجمّد نسخة manifest والمواصفة على commit واحد. لا تُكتب نتائج Q1–Q13 داخل النسخة المجمدة؛ تحفظ في Evidence Record منفصل مرتبط بـ`frozenManifestCommitSha` و`targetFingerprintSha256`.

أي فشل أو `NOT_COLLECTED` يبقي الحالة `NOT_AVAILABLE/PROVISIONING` ولا تبدأ Q1. وأي تعديل للمواصفة أو manifest بعد التجميد يلغي الدورة قبل استكمالها، ويحتاج commit مرجعيًا جديدًا وتأهيلًا جديدًا؛ لا تُرحّل نتائج من النسخة السابقة.

---

## 13. ربط نتائج Q1–Q13

كل run يجب أن يسجل:

```ts
type QualificationRunBindingV1 = {
  qualificationId: string;
  caseId: `Q${number}`;
  runOrdinal: 1 | 2 | 3;
  targetId: string;
  targetFingerprintSha256: string;
  frozenManifestCommitSha: string;
  bootSessionIdSha256: string;
  probeBundleSha256: string;
  verifierBundleSha256: string;
  startedAt: string;
  finishedAt: string;
  verdict: 'PASS' | 'FAIL' | 'UNOBSERVABLE';
  evidenceBundleSha256: string;
};
```

- `UNOBSERVABLE` يساوي رفضًا في overall qualification.
- Negative Controls تحفظ بحزمة منفصلة تشير إلى baseline `targetFingerprintSha256` وتضيف `negativeControlMutationSha256` يصف الحماية المعطلة؛ لا تدّعي أنها شُغلت على profile غير متغيرة، ولا تُحتسب Q PASS.
- لا تعديل manifest أو baseline profile أثناء دورة Q1–Q13؛ أي تعديل يبطل الدورة ويبدأ qualification جديدة.

---

## 14. Cleanup وQuarantine للهدف نفسه

الـmanifest يسجل أيضًا:

```text
baselineSnapshotSha256
preQualificationRestoreEvidence
postRunCleanupEvidence[Q1..Q13]
postQualificationDisposition
quarantineReasonCode
finalRestoreOrDestroyEvidence
```

- فشل Cleanup في أي run ⇒ state=`QUARANTINED` فورًا.
- لا run لاحقة على target محجورة.
- العودة تتطلب restore من baseline ثم إعادة manifest fingerprint ومراجعتها؛ لا استئناف من الحالة الملوثة.
- لا تُحذف أدلة الفشل عند restore.

---

## 15. الحالة الحالية والخطوة التالية

| العنصر | الحالة |
|---|---|
| فئة الهدف | Dedicated disposable Linux VM — مختارة |
| VM instance | `NOT_AVAILABLE` |
| هوية OS/kernel/arch | `NOT_COLLECTED` |
| cgroup delegation | `NOT_COLLECTED` |
| Bubblewrap digest | `NOT_COLLECTED` |
| Runtime/Seccomp digests | `NOT_COLLECTED` |
| خلو الأسرار S1–S12 | `NOT_COLLECTED` |
| Target fingerprint | `NOT_COLLECTED` |
| Q1–Q13 | `NOT_COLLECTED` |
| ADR-0002 | `BLOCKED` |
| Product Runner | `PROHIBITED` |
| Execution Contract Gate | `OPEN / NO-GO` |

**الخطوة الوحيدة المسموحة:** توفير VM مخصصة خالية من الأسرار، ثم ملء هذا السجل من قياسات فعلية وحساب بصمتها. لا تبدأ Q1 ولا يُكتب Runner قبل اكتمال بوابة `READY_FOR_QUALIFICATION`.
