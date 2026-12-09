# ADR-0001: عزل التنفيذ المحلي — رفض Bubblewrap وRootless Podman على البيئة الحالية

- **الحالة:** Accepted — **NO-GO على بيئة التشغيل الحالية**
- **التاريخ:** 2026-12-09
- **اعتماد المالك:** مؤكد صراحةً بتاريخ 2026-12-09
- **النطاق:** اختيار آلية عزل لـ`Celasay Execution Contract v1` فقط
- **القرار:** رفض Bubblewrap وRootless Podman على الهدف الحالي؛ لا Runner ولا تشغيل كود غير موثوق
- **المواصفة الأم:** [`../CELASAY-EXECUTION-CONTRACT-V1-AR.md`](../CELASAY-EXECUTION-CONTRACT-V1-AR.md)
- **المرحلة التالية المسموحة:** ملء [`Isolation Target Manifest v1`](../ISOLATION-TARGET-MANIFEST-V1-AR.md) لهدف جديد بلا أسرار، ثم تطبيق [`Isolation Qualification v1`](../ISOLATION-QUALIFICATION-V1-AR.md)

## 1. قاعدة القرار

> غياب القدرة على إثبات العزل يعني غياب الإذن بالتنفيذ، وليس السماح بالتنفيذ بوضع أضعف.

وجود namespace primitive أو timeout تطبيقي لا يكفي. الخيار المقبول يجب أن يفرض معًا:

- Mount وPID وNetwork isolation.
- شبكة خارجية وloopback محظورين وفق العقد.
- Seccomp مثبتًا مع `no_new_privs`.
- cgroup v2 مفوضًا وقابلًا لفرض CPU وMemory وPIDs على شجرة المهمة.
- قتل كل الأبناء عند timeout/cancel.
- رفض التشغيل قبل الإطلاق إذا تعذر أي حد.

هذا ADR لا يختبر أمان أداة غير مثبتة، ولا يحول نجاح primitives منفردة إلى إثبات Sandbox كامل.

---

## 2. البدائل

### A. Bubblewrap + Seccomp + cgroup v2

**النقاط المؤيدة:** أداة منخفضة المستوى بلا daemon؛ تبني mount namespace بجذر فارغ، وتدعم user/PID/IPC/network/UTS namespaces، وبيئة ممسوحة، وقراءة برنامج seccomp من FD، وإسقاط capabilities، و`--die-with-parent`.

**الحد الحاسم:** Bubblewrap لا يمنحنا تلقائيًا cgroup مفوضًا ولا يثبت حدود CPU/Memory/PIDs. كما أن `--unshare-net` وحده ليس برهانًا على سياسة «لا loopback»؛ يلزم اختبار invocation النهائي بعد إسقاط capabilities وتثبيت Seccomp.

### B. Rootless Podman

**النقاط المؤيدة:** lifecycle وصور وrootfs وإعدادات موارد أسهل من تجميعها يدويًا.

**الحد الحاسم:** يحتاج إعداد host سابقًا، وPodman ومساعدي UID/GID، وتخزين/شبكة rootless، ويظل فرض الموارد معتمدًا على cgroup v2 والتفويض الفعلي. اسم «rootless» لا يثبت توفر controllers أو limits.

### C. بناء Namespaces يدويًا

مستبعد قبل المقارنة النهائية: primitives متاحة جزئيًا، لكن التجربة أثبتت أن mount namespace الخام ما زال يرى ملفات المضيف. تجميع pivot-root/mounts/capabilities/seccomp/cgroups يدويًا يوسّع مساحة الأخطاء الأمنية والصيانة دون ميزة لازمة لـv1.

---

## 3. البيئة المستهدفة التي قِيست

القياس تم داخل بيئة العمل الحالية دون تثبيت حزم، ودون `sudo`، ودون تعديل cgroups أو ملفات النظام:

| الخاصية | النتيجة المقيسة |
|---|---|
| OS | Debian GNU/Linux 12 (bookworm) |
| Kernel | Linux `6.1.158+`, x86_64 |
| الهوية | `uid=1001(user)`؛ لا effective/permitted capabilities |
| PID 1 | systemd |
| User systemd bus | غير متاح: `Failed to connect to bus: No medium found` |
| cgroup | cgroup v2 على `/sys/fs/cgroup`؛ controllers: `cpuset cpu io memory hugetlb pids` |
| cgroup الحالي | `/sys/fs/cgroup/user` مملوك `root:root` وغير قابل للكتابة للمستخدم |
| delegated child cgroup | لا يوجد |
| Bubblewrap | غير مثبت |
| Podman | غير مثبت |
| Docker | غير مثبت |
| Rootless helpers | `newuidmap`, `newgidmap`, `pasta`, `slirp4netns`, `fuse-overlayfs` غير مثبتة |
| subuid/subgid | مدخل المستخدم موجود (`65536` UID/GID) لكن helpers غائبة |
| libseccomp | `2.5.4` مثبتة كمكتبة؛ لا يثبت وجود filter على المهمة |

المستخدم عضو في مجموعة `sudo`، لكن العملية المقيسة بلا capabilities. النموذج المستقبلي يجب أن يعمل بحساب خدمة مخصص بلا مجموعات إضافية، لا أن يعتمد على عضوية المجموعة الحالية.

---

## 4. الأدلة القابلة لإعادة التشغيل

### 4.1 الجرد

```bash
id
uname -a
cat /etc/os-release
command -v bwrap podman docker systemd-run unshare setpriv prlimit
cat /proc/self/cgroup
findmnt -T /sys/fs/cgroup -o TARGET,FSTYPE,OPTIONS -n
cat /sys/fs/cgroup/cgroup.controllers
cg=$(awk -F: '$1=="0" {print $3}' /proc/self/cgroup)
stat -c '%A %U:%G %n' "/sys/fs/cgroup${cg}"/{cgroup.procs,cgroup.subtree_control,cpu.max,memory.max,pids.max}
```

**النتيجة:** cgroup v2 موجود وcontrollers موجودة، لكن المسار وملفات التحكم مملوكة لـroot وغير writable، ولا child subtree مفوض. وجود الملفات وحده لا يسمح بفرض حد لكل مهمة.

### 4.2 User/Mount/PID/Network namespace primitives

```bash
unshare --user --map-root-user sh -c 'id -u; readlink /proc/self/ns/user'
unshare --user --map-root-user --mount sh -c 'readlink /proc/self/ns/mnt'
unshare --user --map-root-user --mount --pid --fork --mount-proc \
  sh -c 'echo pid=$$; find /proc -maxdepth 1 -type d -regex "/proc/[0-9]+" | wc -l'
unshare --user --map-root-user --net sh -c 'readlink /proc/self/ns/net; cat /proc/net/dev'
```

**النتيجة:** نجحت primitives دون صلاحيات إدارية: UID داخل user namespace صار 0، وتغيرت namespace IDs، وPID namespace عرض 3–4 عمليات فقط، وnetwork namespace احتوى `lo` بلا route فعالة عند البدء.

هذا **ليس قبولًا**؛ القياسات التالية تبين الفجوات.

### 4.3 Mount namespace الخام لا يعزل الملفات

```bash
unshare --user --map-root-user --mount --pid --fork --mount-proc sh -c '
  test -r /etc/passwd && echo host_passwd_readable=true
  test -r /home/user/celasay/README.md && echo host_repo_readable=true
'
```

النتيجة المقيسة:

```text
host_passwd_readable=true
host_repo_readable=true
```

إذن namespaces الخام لا تحقق Mount Isolation. Bubblewrap قد يبني جذرًا فارغًا وbinds محددة، لكن binary غير موجود، لذلك لم يُختبر ذلك على الهدف.

### 4.4 Network namespace يعزل المضيف مبدئيًا، لكنه لا يثبت حظر loopback

تم إنشاء listener حميد على `127.0.0.1` في namespace المضيف، ثم جرت محاولة الاتصال من user+network namespace جديدة:

```text
isolated connect_ex=101 (ENETUNREACH)
host listener accepted=false
```

ومحاولة loopback داخل namespace نفسها أعادت `101` طالما `lo` غير مرفوعة. لكن العملية داخل user+network namespace الخام امتلكت capabilities في namespace، واستطاعت:

```bash
ip link set lo up
```

ثم نجح اتصال داخل loopback:

```text
loopback_after_link_up_connect_ex=0
```

الاستنتاج: إنشاء network namespace وحده لا يحقق سياسة v1. يلزم إثبات أن invocation النهائي يسقط capabilities ويمنع إعادة رفع `lo` ويمنع socket/connect وفق السياسة. لا يوجد Bubblewrap/Podman مثبت لاختبار ذلك الآن.

### 4.5 `no_new_privs` ممكن، وSeccomp غير مثبت

```bash
setpriv --no-new-privs sh -c "grep '^NoNewPrivs:' /proc/self/status"
grep -E '^(NoNewPrivs|Seccomp|Seccomp_filters):' /proc/self/status
```

النتيجة:

```text
NoNewPrivs: 1                 # داخل probe المنفصل
NoNewPrivs: 0                 # العملية الحالية
Seccomp: 0
Seccomp_filters: 0
```

يثبت ذلك إمكان تعيين `no_new_privs` في probe فقط. لا يثبت تحميل BPF filter أو وراثته أو منعه syscall بعينه. لا توجد أداة مثبتة لاختبار ملف Seccomp نهائي.

### 4.6 cgroup وsystemd delegation

```bash
cg=$(awk -F: '$1=="0" {print $3}' /proc/self/cgroup)
test -w "/sys/fs/cgroup${cg}/cgroup.subtree_control"
test -w "/sys/fs/cgroup${cg}/cpu.max"
test -w "/sys/fs/cgroup${cg}/memory.max"
test -w "/sys/fs/cgroup${cg}/pids.max"
systemd-run --user --scope --quiet true
```

النتيجة: كل ملفات cgroup المطلوبة `not-writable`، و`systemd-run --user` فشل لغياب user bus. لذلك لا يمكن إنشاء cgroup لكل مهمة أو ضبط CPU/Memory/PIDs من هذا الحساب في هذه البيئة.

---

## 5. مصفوفة شروط القبول

| الاختبار | Bubblewrap على الهدف الحالي | Rootless Podman على الهدف الحالي | الحكم |
|---|---|---|---|
| User Namespaces بلا admin | primitive نجحت؛ الأداة غائبة | primitive نجحت؛ الأداة/helpers غائبة | غير كافٍ |
| Mount Isolation | غير قابل للاختبار؛ الخام يرى المضيف | غير قابل للاختبار | **FAIL/UNVERIFIED** |
| PID Isolation | primitive نجحت؛ invocation غير مختبر | غير قابل للاختبار | UNVERIFIED |
| Network خارجي | primitive بلا route؛ الأداة غير مختبرة | غير قابل للاختبار | UNVERIFIED |
| Loopback محظور | الخام يمكنه رفع `lo` ثم الاتصال | غير قابل للاختبار | **FAIL/UNVERIFIED** |
| Seccomp مثبت | `Seccomp:0`، binary غائب | binary غائب | **FAIL** |
| `no_new_privs` | يمكن ضبطه منفردًا فقط | غير قابل للاختبار | UNVERIFIED |
| cgroup v2 CPU | لا delegation/write | لا delegation/write | **FAIL** |
| cgroup v2 Memory | لا delegation/write | لا delegation/write | **FAIL** |
| cgroup v2 PIDs | لا delegation/write | لا delegation/write | **FAIL** |
| Timeout يقتل الشجرة | لا per-task cgroup | لا per-task cgroup | **FAIL/UNVERIFIED** |
| Fail Closed | يمكن اتخاذ قرار الرفض الآن | يمكن اتخاذ قرار الرفض الآن | **PASS للقرار فقط** |

لا خيار يحقق كل الشروط. وبموجب قاعدة العقد، النجاح الجزئي لا يسمح بتشغيل أضعف.

---

## 6. المقارنة الهندسية

| المعيار | Bubblewrap | Rootless Podman |
|---|---|---|
| التعقيد التشغيلي النظري | أقل، أداة منخفضة المستوى بلا daemon | أعلى: engine + storage + helpers + config |
| بناء rootfs أدنى | صريح عبر tmpfs وro-binds | صورة حاوية وسياسات mounts |
| Seccomp | profile cBPF عبر FD؛ يحتاج توليدًا واختبارًا | profile عبر engine؛ يحتاج engine واختبارًا |
| قتل الأبناء | `--die-with-parent` مفيد لكنه لا يغني عن cgroup | lifecycle أسهل، لكنه لا يغني عن delegation |
| الشبكة none | network namespace + profile دقيق واختبار loopback | `--network=none` يحتاج تحققًا فعليًا |
| الموارد | خارج مسؤولية Bubblewrap؛ يلزم cgroup manager | واجهة أسهل، لكن controllers غير المفوضة لا تعمل بالسحر |
| ملاءمة v1 بعد تجهيز هدف جديد | **المرشح الأول** لبساطته | احتياطي إن ثبتت موثوقية الموارد والاعتماديات |
| الحكم على الهدف الحالي | مرفوض | مرفوض |

Bubblewrap يبقى المرشح المفضل **لهدف Linux جديد مُجهّز**، لا اختيارًا معتمدًا في هذه البيئة. لا تنتقل هذه الأفضلية النظرية إلى إذن بالتنفيذ.

---

## 7. القرار

### القرار المعتمد

1. **رفض Bubblewrap على البيئة الحالية**: غير مثبت، وcgroup غير مفوض، وSeccomp/loopback/mount profile غير قابلة للاختبار.
2. **رفض Rootless Podman على البيئة الحالية**: غير مثبت؛ helpers وuser bus مفقودة، وcgroup غير مفوض.
3. **رفض namespaces اليدوية**: القراءة من المضيف بقيت ممكنة في probe الخام، ومساحة الخطأ أكبر.
4. **عدم كتابة Runner**، وعدم تشغيل كود غير موثوق، وعدم إضافة fallback يعتمد `timeout`/`rlimit` فقط.
5. تبقى **Execution Contract Gate — OPEN**.

هذا NO-GO ليس رفضًا دائمًا للأداتين؛ هو حكم على الهدف المقيس فقط. أي جهاز Linux أو WSL2 أو CI runner آخر هدف مستقل ويحتاج ADR/قياسًا جديدًا، ولا يرث نتيجة هذه البيئة.

---

## 8. شروط إعادة فتح القرار على هدف مخصص

لا يُكتب Runner حتى يقدم الهدف الجديد الأدلة التالية مجتمعة:

1. Bubblewrap مثبت بإصدار ودليل مصدر ثابتين؛ لا tag عائم.
2. حساب خدمة مخصص بلا `sudo` أو supplementary groups أو أسرار.
3. cgroup v2 subtree مفوض للحساب مع `cpu`, `memory`, `pids`، ويمكن إنشاء child لكل مهمة وضبط الحدود وقراءة أحداث OOM/PID.
4. invocation تجريبي يبني root فارغًا، ويدخل Runtime/inputs عبر read-only mounts محددة، ويثبت غياب ملفات المضيف غير المعلنة.
5. PID namespace لا ترى المضيف، وprocess tree تُقتل كاملة عند parent death وtimeout.
6. Network namespace بلا اتصال خارجي أو host loopback أو intra-task loopback، حتى بعد محاولة رفع `lo` أو إنشاء socket من طفل.
7. capabilities فارغة داخل المهمة، وnested user namespaces ممنوعة.
8. `NoNewPrivs: 1` و`Seccomp: 2` داخل المهمة، وcanary syscalls ممنوعة بأثر مرصود (`SIGSYS`/`EPERM`) قبل الأثر.
9. CPU/Memory/PIDs تتجاوز الحدود في اختبارات سلبية وتُوقف داخل cgroup المهمة دون إيذاء المضيف.
10. فشل أي إعداد mount/seccomp/cgroup/network يرفض قبل إطلاق entrypoint.

بعدها يصدر ADR لاحق يختار Bubblewrap اختيارًا مشروطًا على ذلك الهدف. إن فشل شرط واحد، يبقى القرار NO-GO.

---

## 9. مراجع upstream المستخدمة في المقارنة

المراجع تشرح capabilities، ولا تُستخدم بدل القياس المحلي:

- Bubblewrap manual، جذر tmpfs وnamespaces و`--clearenv` و`--seccomp` وcapability drop و`--die-with-parent`: <https://github.com/containers/bubblewrap/blob/10041dc38b56305317862a0f69d61f8f2113f774/bwrap.xml>
- Rootless Podman prerequisites، إعداد host وsubuid/subgid وnetwork helpers: <https://github.com/podman-container-tools/podman/blob/d02e1c02c80453963bb76e7ee5e7a9f647612d05/docs/tutorials/rootless_tutorial.md>
- Linux cgroup v2، controllers وdelegation وواجهات CPU/Memory/PIDs: <https://github.com/torvalds/linux/blob/2152c755f76a9170218a098f79e2b081a08b1d6c/Documentation/admin-guide/cgroup-v2.rst>
- Linux Seccomp، وأنه ليس Sandbox وحده، وشرط `no_new_privs` دون `CAP_SYS_ADMIN`: <https://github.com/torvalds/linux/blob/9e9bd8f8ac02012176f9da75823c030e2c5f4bbc/Documentation/userspace-api/seccomp_filter.rst>

---

## 10. أثر القرار

- لا اعتماديات جديدة ولا تكلفة ولا خدمة خارجية.
- لا تغيير في سلوك التطبيق أو عقود التنفيذ الحالية.
- لا Runner ولا harness ينفّذ user code.
- الأدلة الحالية تحفظ نتيجة مفيدة: بعض Linux namespace primitives تعمل، لكن حدود الموارد والعزل المركب غير قابلة للإثبات هنا.
- الخطوة التالية المسموحة هي تحديد **هدف اختبار مخصص بلا أسرار** يستطيع تفويض cgroup v2 وتثبيت Bubblewrap، لا بناء منفذ على البيئة الحالية.
