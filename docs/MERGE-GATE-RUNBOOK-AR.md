# دليل بوابة الدمج — انضباط الإصدار وفق ADR-001 ككود

> تاريخ آخر تحديث: 2026-12-23 · فرع العمل: `arena/5df0a317-celasay`

هذا الدليل يُترجم قرارات **ADR-001** (الحوكمة، وفشل-مغلق CI، وانضباط الإصدار)
إلى أدوات مُختبرة مملوكة للمستودع، تُطبَّق على **كامل طابور الـ PRs** لا على
واحد فقط. كل أداة **للقراءة فقط** (تستدعي `gh` فقط) ولا تدفع ولا تدمج؛ الدمج
يبقى قرارًا بشريًا صريحًا للمالك وفق `AGENT_CONSTITUTION.md` المادة ٧.

## القرارات المُطبَّقة (من `docs/adr/adr-001-governance.md`)

- **٣ — بروتوكول التزامن وإعادة التشغيل:** عند دمج `main` في فرع PR يتغيّر الـ
  SHA، فأي تشغيل سابق (مثل تشغيل push مُلغى) يخرج من السياق؛ وأي `rerun
  --failed` يستهدف تشغيل push الجديد على الـ SHA الجديد، ويجب التحقق من SUCCESS
  لـ rollup قبل الدمج.
- **٤ — سلامة المصنوعات:** التوليد عبر المولّدات الرسمية فقط؛ `precommit
  --check` أخضر.
- **٧ — تقدّم البوابات:** D1→D4؛ `planCardEnabled` يبقى `false` حتى وجود دليل.

## الأدوات

| الأداة | الغرض | الاستخدام |
|---|---|---|
| `tools/prStackGate.mjs` | تحقق fail-closed لطابور PRs كامل | `node tools/prStackGate.mjs --manifest docs/adr/pr-stack-manifest.json` أو `--pr 293` |
| `tools/prStackManifest.mjs` | تحقق مخطط/اتساق `pr-stack-manifest.json` | `node tools/prStackManifest.mjs docs/adr/pr-stack-manifest.json` |
| `tools/mergeGate.mjs` | تحقق جاهزية دمج PR واحد | `node tools/mergeGate.mjs 293` |
| `tools/ghGateShared.mjs` | منطق القرار النقي (مُختبر) | — يُستورد من الأدوات |

سكربتات npm المقابلة: `npm run gate:pr-stack` · `npm run gate:manifest` ·
`npm run gate:merge -- <PR#>`.

## منطق القرار (مُختبر في `tests/prStackGate.test.ts` وملفيهما)

للـ PR أن يكون `READY` يجب أن يتحقق **جميع** التالي:

1. `state == OPEN`
2. `mergeable == MERGEABLE`
3. `mergeStateStatus == CLEAN` (لا `BEHIND`/`BLOCKED`/...)
4. تشغيل push على head SHA:
   - `success` → مقبول.
   - `failure` → `rerun --failed` مطلوب.
   - `cancelled` / `timed_out` / `action_required` → **غير كافٍ**؛ إعادة تشغيل
     كاملة لاستبداله بتشغيل أخضر على الـ SHA الجديد (قرار ٣).
   - غائب → لا دليل على أخضر.

تشغيل `pull_request` على head SHA يجب أن يكون `success` أيضًا (البوابة التحكيمية).

## حلقة العمل الموصى بها قبل دمج أي PR

1. `git fetch origin main && git merge --no-ff origin/main` على فرع الرأس (أو
   `bash runbooks/pr293-merge-gate.sh` بـ `CONFIRM=1`).
2. انتظار نجاح تشغيل `pull_request` على الـ SHA الجديد.
3. `node tools/mergeGate.mjs <PR#>` — إن لم يكن `READY`، صلّح السبب المذكور
   وأعد.
4. `node tools/prStackManifest.mjs docs/adr/pr-stack-manifest.json` — للتأكد من
   سلامة المانيفست.
5. الدمج العادي (`gh pr merge --merge`) بلا `--admin`، بعد موافقة المالك.

## بوابة CI المضافة

`.github/workflows/merge-gate.yml` (إضافي، لا يمسّ CI القائم) يشغّل
`tools/prStackGate.mjs --pr <رقم PR>` على كل PR إلى `main`، فيفشل الفحص إن لم
يكن الـ PR جاهزًا. ملاحظة: `/.github/` مملوك لـ `@celiaelazamey-arch` (CODEOWNERS)
فهذا الـ PR يحتاج تبصّر المالك.
