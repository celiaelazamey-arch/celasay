# البوابات — GATES

كل ما يُسمّى «بوابة» في هذا المستودع، وأين يُشغَّل، و بأي أمر. لا بوابة بلا صف هنا؛
هذا الملف هو الفهرس، والملفات المُشار إليها هي المصدر الحيّ.

## 0) أربعة مشغّلات — من يشغّل ماذا

| المشغّل | الأمر | الطبيعة |
|---|---|---|
| خطّاف/أداة التجهيز | `npm run precommit` (و`node tools/precommit.mjs --check` للحكم) | **إصلاح**: مولِّدات `--write` تُحدِّث الملفات المتعهَّدة، ثم يُحاكم تغيّرها بالمحتوى |
| الشاحن | `npm run ship -- --msg …` (=`tools/auto_ship.py`) | **بوابة10** عند الالتزام + ماسح Zero-Leak مرتين + precommit كخطوة |
| مُشغّل البوابات المشترك | `node tools/gate.mjs` (قائمة `STEPS`) | نفس أوامر CI تشغَّل محلياً — و`tests/gateCoverage.test.ts` يمنع انحرافها عن `ci.yml` |
| بوابات بايثون الموحَّدة | `python3 tools/gates/run-all.py` ([13]) | **9 بوابات check-only** في مكان واحد؛ `--list` للعرض |

## 1) بوابات النشر — `tools/auto_ship.py` (10)

| # | الأمر | تُثبت |
|---|---|---|
| (ممرّ) | Zero-Leak scan (قبل وبعد) | لا قيمة سرّية في أي ملف متغيّر |
| 1 | `npm run lint` | ESLint |
| 2 | `npm run typecheck` | `tsc --noEmit` |
| 3 | `npm test` | Vitest كاملاً |
| 4 | `npm run verify:python` | ماسح ساكن (`verify_real --static-only --no-write`) |
| 5 | `python3 tools/theories_gate.py --check` | 31 مبدأ هندسة مسنودة بملفات |
| 6 | `node tools/readinessScore.mjs --json --execute` | جاهزية من قياس حيّ (تحت5% نقص = فشل) |
| 7 | `python3 tools/nation_builder.py --write` | ملف الدولة مولَّد من الشجرة |
| 8 | `npm run build` | بناء Next |
| 9 | `python3 tools/secret_waiver_audit.py` | سجل التنازلات حيّ (لا بائت ولا ناقص) |
| 10 | `node tools/precommit.mjs --check` | كل المتعهَّد حاليّ بالمحتوى |

## 2) بوابات Node — `tools/gate.mjs` `STEPS`

المصدر الوحيد للقائمة هو `STEPS` في `gate.mjs` (تُقرأ من `ci.yml` وتُقارن في
`tests/gateCoverage.test.ts`): audit · lint · typecheck · vitest · coverage ·
hikmah · readiness:check · capabilities:check · changelog:check · eval:competitive ·
artefacts:check · envParity · readinessScore node:test · nodeTestSuite ·
nation --check · theories:check · python:check · env_matrix_audit · manus:check ·
gate:semantic · proof:retry (+`git diff`) · proof:verify (+`git diff`) ·
gate:cvab (+`git diff`) · golden (+`git diff`) · build · README-count · …
التفاصيل النصية في `STEPS` نفسها — لا نسخة ثانية تُنسخ يدوياً.

## 3) بوابات بايثون الموحَّدة — `python3 tools/gates/run-all.py`

| # | البوابة | الأمر |
|---|---|---|
| 1 | verify_real (static) | `tools/verify_real.py --static-only --no-write` |
| 2 | theories gate | `tools/theories_gate.py --check` |
| 3 | state dossier | `tools/nation_builder.py --check` |
| 4 | secret waiver ledger | `tools/secret_waiver_audit.py` |
| 5 | environment matrix | `tools/env_matrix_audit.py` |
| 6 | nexus map | `tools/nexus_map.py --check` |
| 7 | nexus contracts | `tools/nexus_check.py` |
| 8 | manus tour report | `tools/manus_pdf_inventory.py …` |
| 9 | python unittests | `python3 -m unittest discover -s tests -p 'test_*.py'` |

خارج الموحِّد **بسبب معلن** (لا إغفال): `hikmah --check` (ترتبط بتسلسل precommit:
تُحدِّث الألبوم بـ`--write` ثم يفحص `gate.mjs`؛ الاستقلالية تُعطي stale)، وأوضاع
`--write` (إصلاح precommit — نسخ `--check` كلها أعلاه)، و`layers.py`/`probe:local`
(أدوات استكشاف وفحص حيّ لا بوابات ثابتة).
`tests/gateParity.test.ts` يمنع انحراف هذا الجدول عن المشغّلين الثلاثة.

## 4) بوابات الإصلاح (تُشغَّل عبر `npm run precommit` — لا تُحسب تحقّقاً مستقلاً)

مولِّدات `--write` بملفات تعهُّد: nexus map · readiness block (README) · theories ·
manus tour · state dossier · retry-proof · output-verification · cvab · golden ·
constructive-review — يُحاكم كلٌّ منها بتغيّر الملفات المراقَبة (بصمة محتوى، لا git)؛
والفحصان `nexus check` + `capability table` يُحاكمان برمز الخروج.

## 5) إضافة بوابة — القواعد

1. **Node/mixed:** أضف الصف إلى `ci.yml` **و**`tools/gate.mjs STEPS` بنفس الاسم
   والترتيب (أو تُسقط `gateCoverage`).
2. **Python:** أضفها إلى `GATES` في `tools/gates/run-all.py` **و**هذا الجدول §3.
3. أي تعديل على `src/` أو الأدوات يستدعي `npm run precommit` كاملاً قبل النشر
   (بما فيه تحديث صف العدّ §9 في `docs/VERIFICATION-REPORT-2026-12-12-AR.md`
   إن زاد عدد الاختبارات — حارس `test_verification_report_guard` يسقطه).
