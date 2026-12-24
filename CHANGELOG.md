# Changelog

All notable changes to Celasay, newest first. Every line is a real pull request merged on `main`;
nothing here is listed unless it exists in `git log`. Format based on Keep a Changelog. This project
does **not** follow SemVer contracts yet: versions below mark audit checkpoints, not API stability.
The licence stays proprietary ([`LICENSE.md`](LICENSE.md)), so `0.1.0-audit` is a repository tag,
not a product release.

## How to read this file

- Each entry is `PR number` + merge commit. Reproduce any row with `git log --oneline | grep <sha>`
  or by opening the PR link.
- Entries are grouped by merge date. Earlier history is deliberately grouped, not re-labelled with
  features it did not have.
- This file records changes, not claims of quality: capability claims live in the README table and
  only count when they carry evidence.

## [Unreleased] — after `v0.1.1` (2026-12-13 → 2026-12-24)

Merged on `main` after the `v0.1.1` tag (`e16d45f`). Not a release: the tag still points at `e16d45f`.

### 2026-12-24
- Gap closures G3–G7/G2a/G1 + Phase 1 (8 commits) — live checks G13–G14 pending human review ([#296](https://github.com/celiaelazamey-arch/celasay/pull/296), `e4375ff`)
- feat(evidence): المرحلة 4 — وسم ادعاء↔مصدر للقراءة فقط (§10) ([#295](https://github.com/celiaelazamey-arch/celasay/pull/295), `47b2599`)

### 2026-12-23
- CI: توحيد مفتاح concurrency بين push وpull_request ([#292](https://github.com/celiaelazamey-arch/celasay/pull/292), `f472b4d`)
- SA-1 PR-1: نواة SystemSnapshot النقية واختباراتها (v3+v4+v5) ([#291](https://github.com/celiaelazamey-arch/celasay/pull/291), `20f1e5a`)
- المرحلة 3 (§10): حالة مهمة موحدة قابلة للاستئناف ([#290](https://github.com/celiaelazamey-arch/celasay/pull/290), `58d3611`)
- المرحلة 2 (استكمال): حلقة بطاقة الخطة الفعلية واختبار سلوكها عند التفعيل ([#289](https://github.com/celiaelazamey-arch/celasay/pull/289), `d4d5aa4`)
- المرحلة 2 (§10): بطاقة خطة التنفيذ واعتماد مرتبط بنسخة الخطة خلف علم مطفأ افتراضيًا ([#288](https://github.com/celiaelazamey-arch/celasay/pull/288), `f95d698`)
- Phase 1: optional tool effect/approval contract (additive, domain A) ([#287](https://github.com/celiaelazamey-arch/celasay/pull/287), `b87d069`)
- Phase 0: calm empty state + connectors menu + development plan §10 (domain A) ([#286](https://github.com/celiaelazamey-arch/celasay/pull/286), `20e5e01`)
- feat(agent): search_drive_index loop tool over the Drive semantic index ([#285](https://github.com/celiaelazamey-arch/celasay/pull/285), `681136d`)

### 2026-12-22
- fix(connectors): fail-closed gates, honest modal states, unified OAuth cards ([#284](https://github.com/celiaelazamey-arch/celasay/pull/284), `1e15c9d`)
- fix(hikmah): استبعاد مجلدات .probe-* المخفية من ماسح رسم الاعتماديات (البند 5) ([#281](https://github.com/celiaelazamey-arch/celasay/pull/281), `1483ebf`)
- fix(test): إصلاح حزمة بايثون على main بعد دمج #278 (حارس تقسيم الوظائف) ([#279](https://github.com/celiaelazamey-arch/celasay/pull/279), `8445eb0`)
- ci(postgres): بوابة postgres-isolation الحيّة في CI (REQUIRE_PGVECTOR=1) ([#278](https://github.com/celiaelazamey-arch/celasay/pull/278), `eebdc91`)
- feat(quotas): add independent workspaceQuotas server client (Phase 2B, unwired) ([#276](https://github.com/celiaelazamey-arch/celasay/pull/276), `a328d5a`)
- docs(evidence): record Phase 2A 22/22 on prod fjv (owner SQL check) + fix retrievalEval frozen report (803 files) ([#275](https://github.com/celiaelazamey-arch/celasay/pull/275), `4277327`)
- Phase 2A: workspace_quotas (migration 22) + atomic consume_workspace_quota RPC (no HTTP route) ([#274](https://github.com/celiaelazamey-arch/celasay/pull/274), `2f336d1`)
- docs(evidence): record fjvwinhmqrgpegcpkwwb account_entitlements verification (21/21) ([#273](https://github.com/celiaelazamey-arch/celasay/pull/273), `a5ae998`)

### 2026-12-21
- feat(security): Phase 1 account entitlements and admin boundary ([#272](https://github.com/celiaelazamey-arch/celasay/pull/272), `4e6b08a`)
- fix(auth): harden production OAuth redirect origins + regenerate artefacts ([#269](https://github.com/celiaelazamey-arch/celasay/pull/269), `991a08b`)
- chore(docs): regenerate STATE-DOSSIER-AR.md and retrieval-eval after #266 ([#268](https://github.com/celiaelazamey-arch/celasay/pull/268), `40076e8`)
- chore(deps): bump the npm-updates group across 1 directory with 6 updates ([#266](https://github.com/celiaelazamey-arch/celasay/pull/266), `d629aca`)
- fix(eval): exclude .github/workflows/ from retrieval eval corpus hash ([#267](https://github.com/celiaelazamey-arch/celasay/pull/267), `5e57338`)
- chore(deps): bump celiaelazamey-arch/celasay/.github/workflows/env-gate-probe.yml in the actions-updates group ([#259](https://github.com/celiaelazamey-arch/celasay/pull/259), `6de6ff8`)
- fix(agent): unblock #263 + chore(deps): fast-check 5.0.0 + fix(google-drive): metadata-scope gate (wave 0 + wave 1) ([#264](https://github.com/celiaelazamey-arch/celasay/pull/264), `e6aaac4`)

### 2026-12-20
- fix(auth): canonicalize production OAuth callback origin ([#265](https://github.com/celiaelazamey-arch/celasay/pull/265), `20e5343`)
- fix(ops): schedule queue drain hourly with batch 5 per owner decision ([#262](https://github.com/celiaelazamey-arch/celasay/pull/262), `486ba5a`)
- fix(security): graft #251 framing and deadline hardening onto mainline body guard ([#261](https://github.com/celiaelazamey-arch/celasay/pull/261), `d3cfcf6`)
- fix(deps): land actions bump replica + hold typescript majors ([#258](https://github.com/celiaelazamey-arch/celasay/pull/258), `b1ed8b0`)
- chore(deps): bump the npm-updates group with 10 updates ([#254](https://github.com/celiaelazamey-arch/celasay/pull/254), `c1a97b1`)
- chore(deps): bump the actions-updates group with 3 updates ([#253](https://github.com/celiaelazamey-arch/celasay/pull/253), `ae7f443`)
- feat(drive): metadata.readonly scope + probe-gated pinned folder ([#257](https://github.com/celiaelazamey-arch/celasay/pull/257), `84f5e1f`)
- feat(drive): wire semantic index + search UI (the missing caller) ([#256](https://github.com/celiaelazamey-arch/celasay/pull/256), `d812007`)

### 2026-12-19
- docs(status): close Dec-07 corrections, live-count review doc, record drain enable ([#255](https://github.com/celiaelazamey-arch/celasay/pull/255), `c3f5b06`)
- security: enforce actual JSON request body limits ([#252](https://github.com/celiaelazamey-arch/celasay/pull/252), `62ae93c`)
- chore(release-evidence): unify arena/a7bb9432-celasay evidence & dossier ([#250](https://github.com/celiaelazamey-arch/celasay/pull/250), `61ba586`)

### 2026-12-18
- fix(launcher): clarify first card opens Research workspace ([#248](https://github.com/celiaelazamey-arch/celasay/pull/248), `1470105`)
- fix(security): close 2026-12-18 audit P1 — clientKey order, offline preflight, changelog, AAL2 plan ([#247](https://github.com/celiaelazamey-arch/celasay/pull/247), `20d5bb3`)
### 2026-12-17
- docs(verification): add synthetic OAuth test report 2026-12-17 ([#246](https://github.com/celiaelazamey-arch/celasay/pull/246), `a32e053`)
- Hide workspace during session revalidation ([#245](https://github.com/celiaelazamey-arch/celasay/pull/245), `81823eb`)

### 2026-12-16
- fix(hero): responsive layout for RTL/LTR and workspace sidebar ([#241](https://github.com/celiaelazamey-arch/celasay/pull/241), `b353aa5`)
- feat(retrieval): improve local G2 recall and latency ([#240](https://github.com/celiaelazamey-arch/celasay/pull/240), `34226fa`)

### 2026-12-15
- docs(ops): سُلّم ملفا إثبات بوابة البيئة إلى main + تسجيل إغلاق P0-1 (a–c) ([#239](https://github.com/celiaelazamey-arch/celasay/pull/239), `6994547`)

### 2026-12-14
- docs(one-pager): correct executed suite counts with measured commands ([#238](https://github.com/celiaelazamey-arch/celasay/pull/238), `48d8b50`)
- docs(charter): document the 422 review path without new endpoints ([#237](https://github.com/celiaelazamey-arch/celasay/pull/237), `2d63fb2`)
- fix(review): render bold spans containing inline code and italics ([#236](https://github.com/celiaelazamey-arch/celasay/pull/236), `46e0510`)
- fix(review): keep source paragraphs separate and render inline code in headings ([#235](https://github.com/celiaelazamey-arch/celasay/pull/235), `9ed1c77`)
- docs(review): display constructive review report on /system ([#234](https://github.com/celiaelazamey-arch/celasay/pull/234), `083bced`)
- feat(guards): constructive critique, shadow guards and external-source register ([#233](https://github.com/celiaelazamey-arch/celasay/pull/233), `02654d5`)
- feat(learn+system): ستة مسارات تعلم Python + لوحة تقييم تنافسي + تحديث جولة مانوس الحي ([#231](https://github.com/celiaelazamey-arch/celasay/pull/231), `0f88f87`)

### 2026-12-13
- chore(git): تجاهل ملف مساحة العمل الشخصي — وإصلاح أثره على البوابة المحلية ([#230](https://github.com/celiaelazamey-arch/celasay/pull/230), `fe36ca1`)

## [0.1.1] — 2026-12-13

Hardening pass after the first audit tag: the completion audit landed as a permanent tool, the
deploy pipeline was repaired and then guarded, MFA and the Supabase unification package were
merged, and the dependency baseline moved with TypeScript held at `~6.0.3`.

### 2026-12-13
- docs(changelog): سدّ فجوة 19 PR مُدمجاً (#207–#227) — قسم 0.1.1 ([#229](https://github.com/celiaelazamey-arch/celasay/pull/229), `e16d45f`)
- test(ci): حارس التبعيات لكل job في سير العمل — صفر مخالفات بعد المسح الكامل ([#228](https://github.com/celiaelazamey-arch/celasay/pull/228), `42865da`)
- fix(deploy): تثبيت الحزم قبل خطة ما قبل النشر — إصلاح سقوط Deploy production ([#227](https://github.com/celiaelazamey-arch/celasay/pull/227), `c2cd11a`)
- chore(deps): تحديث 8 من 9 حزم مع إبقاء TypeScript ~6.0.3 (يستبدل #223) ([#226](https://github.com/celiaelazamey-arch/celasay/pull/226), `aa6ceae`)
- chore(deps): bump the npm-updates group across 1 directory with 9 updates ([#223](https://github.com/celiaelazamey-arch/celasay/pull/223), `aa6ceae`)
- docs(supabase): دمج حزمة التوحيد بعد توليد الأدلة (يستبدل #221) ([#225](https://github.com/celiaelazamey-arch/celasay/pull/225), `e781a00`)
- docs(supabase): حزمة توحيد مشروعَي Supabase — مسار يدوي آمن نحو الإنتاج ([#221](https://github.com/celiaelazamey-arch/celasay/pull/221), `e781a00`)
- feat(auth): دمج MFA بعد حل التعارضات — تغطية وصلحت العتبة وحارس أُصلح (يستبدل #211) ([#224](https://github.com/celiaelazamey-arch/celasay/pull/224), `ae33576`)
- feat(auth): MFA rebuilt on main with the three review gaps closed (supersedes #177) ([#211](https://github.com/celiaelazamey-arch/celasay/pull/211), `ae33576`)
- docs(verification): audit the tree across Node and Python, fix four gate defects ([#207](https://github.com/celiaelazamey-arch/celasay/pull/207), `a90a211`)
- feat(gates): دمج تدقيق #207 بعد حل التعارضات — بوابة precommit الموفَّقة + حرس محدَّثون ([#222](https://github.com/celiaelazamey-arch/celasay/pull/222), `a90a211`)
- feat(quran+legends): جسرا surahquran ومرآة العظماء — محركا بايثون ببوابات تحقق ([#220](https://github.com/celiaelazamey-arch/celasay/pull/220), `0dd87eb`)
- chore(deps): bump the actions-updates group with 2 updates ([#213](https://github.com/celiaelazamey-arch/celasay/pull/213), `3c2c77f`)
- feat(audit): مقياس اكتمال النظام — 13 بُعداً + دليل مُقاس (96.71%) ([#219](https://github.com/celiaelazamey-arch/celasay/pull/219), `d93429d`)
- feat(tenants): stage verified-account onboarding, database checks and agent limits ([#218](https://github.com/celiaelazamey-arch/celasay/pull/218), `bb21136`)
- fix(auth): isolate local workspaces and reject stale account sync ([#217](https://github.com/celiaelazamey-arch/celasay/pull/217), `3c9093c`)
- feat(hikmah): integrate charter, Sunnah register and evidence panel ([#216](https://github.com/celiaelazamey-arch/celasay/pull/216), `ee4dfb6`)
- feat(automations): honest counters and a digest that reads real mail (rebuilt #206) ([#210](https://github.com/celiaelazamey-arch/celasay/pull/210), `9d5723e`)

### 2026-12-12
- feat(tooling): npm run gate runs the CI list locally; make the artefact check read-only ([#215](https://github.com/celiaelazamey-arch/celasay/pull/215), `dcf404c`)
- fix(tools): one route set for the protected-routes ratio, exemption printed not subtracted ([#212](https://github.com/celiaelazamey-arch/celasay/pull/212), `4708a4f`)
- feat(audit): branch triage, honest README, changelog, 40-task eval & Production PASS gate ([#209](https://github.com/celiaelazamey-arch/celasay/pull/209), `e3b37b4`)

## [0.1.0-audit] — 2026-12-12

First annotated tag on `main` (`0a759da`). Production served the same SHA at tag time
(`/api/health` → `commitSha`).

### 2026-12-12
- feat(benchmark): CELIA Phase 1 — local completion and code-edit regression gates ([#208](https://github.com/celiaelazamey-arch/celasay/pull/208), `0a759da`)
- fix(ui): full-bleed orbit mark, calmer launcher header ([#205](https://github.com/celiaelazamey-arch/celasay/pull/205), `010ca9d`)

### 2026-12-11
- feat(ui): unify Celasay identity around the orbit mark ([#204](https://github.com/celiaelazamey-arch/celasay/pull/204), `2e06238`)
- feat(crypto): crypto inventory, non-disruptive TOKEN_ENCRYPTION_KEY rotation & CI secret guard ([#203](https://github.com/celiaelazamey-arch/celasay/pull/203), `0b0e56d`)
- feat(phase-8): end-to-end 3-tier local completion benchmark, promotion gate & rollback ([#202](https://github.com/celiaelazamey-arch/celasay/pull/202), `86e49a0`)
- feat(phase-7): local tool router, verified exemplar recall & runtime safety gates (0 API) ([#201](https://github.com/celiaelazamey-arch/celasay/pull/201), `fac344f`)
- feat(phase-6): measured adaptive model routing with shadow audit, scoped canary & holdout split guard ([#200](https://github.com/celiaelazamey-arch/celasay/pull/200), `8ebe5ce`)
- feat(stages-1-5): CI secret isolation, Al-Jabr patch & export gate, honest routing, Golden Runner v1 & capability/context guards ([#199](https://github.com/celiaelazamey-arch/celasay/pull/199), `ce79d4a`)

### 2026-12-10
- docs(env): read-only proof by function whitelist + auto-apply detection in the prod audit ([#198](https://github.com/celiaelazamey-arch/celasay/pull/198), `b59930b`)
- fix(migrations): recover hand-applied hardening migrations + prod read-only audit ([#197](https://github.com/celiaelazamey-arch/celasay/pull/197), `6b1d50c`)
- docs(env): §12 مقاسة من /api/health الإنتاج (بتّات فقط، بلا قيم) ([#196](https://github.com/celiaelazamey-arch/celasay/pull/196), `dda3fb5`)
- fix(env-guard): حارس أقوى — وصول غير مباشر، رفض التعداد، وإثبات صفّ الجدول ([#195](https://github.com/celiaelazamey-arch/celasay/pull/195), `f15c239`)
- fix(tools): unbreak ingest preflight + stale cost-cap probe, وثيقة تحقق كاملة 2026-12-10 ([#194](https://github.com/celiaelazamey-arch/celasay/pull/194), `d42dc63`)
- feat(seo): add Google Search Console verification, robots.txt, and sitemap.xml ([#193](https://github.com/celiaelazamey-arch/celasay/pull/193), `eadbf3b`)
- docs: align official production url to working https://celasay.vercel.app/ ([#192](https://github.com/celiaelazamey-arch/celasay/pull/192), `96117db`)
- docs: add executive investor one-pager 2027 for celasay.pro ([#191](https://github.com/celiaelazamey-arch/celasay/pull/191), `3468346`)
- docs: add executive pitch deck 2027 for celasay.pro ([#190](https://github.com/celiaelazamey-arch/celasay/pull/190), `554d1c5`)
- feat(ui): deliver Manus-grade UI polish with live execution stepper and glassmorphic starters ([#189](https://github.com/celiaelazamey-arch/celasay/pull/189), `902fa21`)
- feat(security): activate 2027 zero-cost cyber shield with red-teaming and request body guards ([#188](https://github.com/celiaelazamey-arch/celasay/pull/188), `810b8ba`)
- feat(competitive): 4 verified gates, Manus-grade dark workspace UI, and wide research engine ([#187](https://github.com/celiaelazamey-arch/celasay/pull/187), `64663a0`)
- feat: add resilient Auto failover and beginner retry UI ([#186](https://github.com/celiaelazamey-arch/celasay/pull/186), `f19ace2`)
- feat: add beginner-friendly Celasay task launcher ([#185](https://github.com/celiaelazamey-arch/celasay/pull/185), `14093cd`)
- fix: block stale tabs after verified purge ([#184](https://github.com/celiaelazamey-arch/celasay/pull/184), `dd2da05`)
- fix: make GPT-6 chat payload reasoning-compatible ([#183](https://github.com/celiaelazamey-arch/celasay/pull/183), `102c617`)
- feat: add privacy-safe connector operational metrics ([#182](https://github.com/celiaelazamey-arch/celasay/pull/182), `19af720`)
- feat: activate safe workspace integrations and harden runtime boundaries ([#181](https://github.com/celiaelazamey-arch/celasay/pull/181), `bd2caac`)
- fix: honor the production deploy halt secret ([#180](https://github.com/celiaelazamey-arch/celasay/pull/180), `62d349e`)

### 2026-12-09
- feat: complete controlled purge safeguards ([#179](https://github.com/celiaelazamey-arch/celasay/pull/179), `2b8bfa5`)
- feat: establish advisory intent, evidence, and task lifecycle foundation ([#178](https://github.com/celiaelazamey-arch/celasay/pull/178), `dd17f4d`)
- feat: بوابة دخول dot-grid + #111 + تحقق مانوس + Learning Core خامل ([#176](https://github.com/celiaelazamey-arch/celasay/pull/176), `453bc26`)
- fix(auth): تنبيه انقطاع الخدمة (503) يُعرض خارج النموذج المخفي ([#175](https://github.com/celiaelazamey-arch/celasay/pull/175), `6741595`)
- docs: مزامنة عدّ الاختبارات الحي مع الواقع (1484 في 110 ملفًا) ([#174](https://github.com/celiaelazamey-arch/celasay/pull/174), `6a396db`)
- chore(repo): توحيد Node المحلي وتنظيف artifacts وتحديث التوثيق ([#173](https://github.com/celiaelazamey-arch/celasay/pull/173), `6321007`)
- feat(ui): إظهار الحراس والأدلة في الواجهة — بدل دفنها في تبويب المحطة ([#172](https://github.com/celiaelazamey-arch/celasay/pull/172), `37676f4`)
- refine(stale): تضييق إنذار الحالة القديمة بعقد معلن — لا بإضعاف الحارس ([#171](https://github.com/celiaelazamey-arch/celasay/pull/171), `eee962d`)
- feat(wiring): وصل ما بُني بما يعمل — كود ميت بتغطية اختبار، لا ميزة ([#170](https://github.com/celiaelazamey-arch/celasay/pull/170), `0648ae7`)
- feat(conflict): حراس الصراع الأربعة — تذبذب، منع مفرط، حالة قديمة، انحراف خطة ([#169](https://github.com/celiaelazamey-arch/celasay/pull/169), `5c5718a`)
- feat(core): عزل مخرجات الأدوات + تحقق الخطة والصلاحيات + معيار CVAB ([#168](https://github.com/celiaelazamey-arch/celasay/pull/168), `57b81fa`)
- feat(memory): ذاكرة قرار المجلس — سياق لا أرشيف ([#167](https://github.com/celiaelazamey-arch/celasay/pull/167), `fe89ff4`)
- feat(evidence): نتيجة فحص المخرجات تصل للواجهة + دليل قابل للتكرار ([#166](https://github.com/celiaelazamey-arch/celasay/pull/166), `935c4d2`)
- feat(router): توزيع النماذج على مقاعد المجلس + خطة «أسرار 2026» ([#165](https://github.com/celiaelazamey-arch/celasay/pull/165), `b08bc86`)
- feat(council): المجلس الاستشاري — ثلاثة مقاعد وقرار معلَّل بقاعدة مكتوبة ([#164](https://github.com/celiaelazamey-arch/celasay/pull/164), `f62dd37`)

### 2026-12-08
- feat(motion): استوديو الموشن — عشر حركات وثلاثة قوالب، وخمسة مسارات معلنة غير مبنية ([#163](https://github.com/celiaelazamey-arch/celasay/pull/163), `5847179`)
- feat(purge) + docs(theories): «احذف بياناتي» والخريطة النظرية الـ33 ([#162](https://github.com/celiaelazamey-arch/celasay/pull/162), `72083a5`)
- State dossier: automation and self-governance, measured from the workflows ([#161](https://github.com/celiaelazamey-arch/celasay/pull/161), `e6663eb`)
- State dossier: streamed line counting, measured against the old path ([#160](https://github.com/celiaelazamey-arch/celasay/pull/160), `119e2f1`)
- State dossier: --diff, the census delta between any two refs ([#159](https://github.com/celiaelazamey-arch/celasay/pull/159), `93653db`)
- State dossier: request-flow map derived from the code ([#158](https://github.com/celiaelazamey-arch/celasay/pull/158), `e4bf4f3`)
- State dossier: the repository as a country, generated from the tree ([#157](https://github.com/celiaelazamey-arch/celasay/pull/157), `54caeb4`)
- Deploy agent: stdlib Python Vercel deployment agent + idempotency-aware retry + Actions integration ([#156](https://github.com/celiaelazamey-arch/celasay/pull/156), `a538ff4`)
- Deploy gate: read the store we actually read, fail closed, and report runtime readiness ([#155](https://github.com/celiaelazamey-arch/celasay/pull/155), `f7c495e`)
- Deploy consent: server-issued, identity-bound, single-use — NOT FOR MERGE YET ([#154](https://github.com/celiaelazamey-arch/celasay/pull/154), `4ac2e5f`)
- Vercel deploy: authorize before asking for approval ([#153](https://github.com/celiaelazamey-arch/celasay/pull/153), `23de773`)
- Docs: deployment is evidenced, availability is not verified ([#152](https://github.com/celiaelazamey-arch/celasay/pull/152), `45ce58e`)
- Vercel deploy: require explicit human confirmation before production ([#151](https://github.com/celiaelazamey-arch/celasay/pull/151), `2996340`)
- Ingest preflight: know what is impossible before starting ([#150](https://github.com/celiaelazamey-arch/celasay/pull/150), `73f03e2`)
- test:postgres: an unmeasured run must not exit 1 ([#149](https://github.com/celiaelazamey-arch/celasay/pull/149), `ce0930a`)
- Owner-settings gate: an unread check is not a clean pass ([#148](https://github.com/celiaelazamey-arch/celasay/pull/148), `fdf2cb6`)
- Docs: record the measured root cause of pending-migration ([#147](https://github.com/celiaelazamey-arch/celasay/pull/147), `7259097`)
- Health: classify probe failure instead of only naming it ([#146](https://github.com/celiaelazamey-arch/celasay/pull/146), `aaf0c54`)
- Sentinel: close stale incidents on recovery, and publish subsystem states where they can be read ([#145](https://github.com/celiaelazamey-arch/celasay/pull/145), `c5c72fe`)
- Vercel: fix the dashboard link, and a scope check that accepted anything without a URL character ([#144](https://github.com/celiaelazamey-arch/celasay/pull/144), `ba5acc7`)
- Deploy: empty commit so the new token is actually exercised ([#143](https://github.com/celiaelazamey-arch/celasay/pull/143), `e7083a7`)
- Deploy: send the measured team id, so a full-account token is not sent blind ([#142](https://github.com/celiaelazamey-arch/celasay/pull/142), `fe053d5`)
- Deploy path: four measured defects, and the scope limit that no identifier fixes ([#141](https://github.com/celiaelazamey-arch/celasay/pull/141), `95607a4`)

### 2026-12-07
- docs(known-limits): سلسلة التشغيلات الستة والبصمة القاطعة ([#139](https://github.com/celiaelazamey-arch/celasay/pull/139), `2e73714`)
- feat(deploy): مسار Deploy Hook بلا توكن — الحل الذي لا يعتمد على صلاحيات التوكن ([#138](https://github.com/celiaelazamey-arch/celasay/pull/138), `e103862`)
- fix(deploy): الـslug الحقيقي للفريق + ترتيب فريق←slug←جذر ([#137](https://github.com/celiaelazamey-arch/celasay/pull/137), `82b787c`)
- fix(deploy): '' من parseArgs كان يمنع السقوط على VERCEL_TEAM_ID ([#136](https://github.com/celiaelazamey-arch/celasay/pull/136), `ff51b00`)
- fix(deploy): تمرير VERCEL_TEAM_ID — توكن Vercel مقيّد بفريق (السبب الجذري مُثبَت) ([#135](https://github.com/celiaelazamey-arch/celasay/pull/135), `f1e1687`)
- feat(deploy): التشخيص عبر annotations (سجلات Actions غير مقروءة من هنا) ([#134](https://github.com/celiaelazamey-arch/celasay/pull/134), `9a40e14`)
- feat(deploy): تشخيص صريح لنطاق توكن Vercel + ملخص تشغيل مقروء ([#133](https://github.com/celiaelazamey-arch/celasay/pull/133), `0fc48d2`)
- fix(deploy): ملاذ أخير عبر defaultTeamId (reason=project-not-found:[none]) ([#132](https://github.com/celiaelazamey-arch/celasay/pull/132), `d487ccc`)
- fix(deploy): حلّ مشروع Vercel عبر القائمة + teamId (reason=project-http-404) ([#131](https://github.com/celiaelazamey-arch/celasay/pull/131), `69db3d0`)
- fix(deploy): repoId إلزامي في gitSource — يُقرأ من link.repoId ([#130](https://github.com/celiaelazamey-arch/celasay/pull/130), `d449c32`)
- fix(deploy): مسار نشر إنتاجي حتمي لا يعتمد على تكامل Git وحده ([#129](https://github.com/celiaelazamey-arch/celasay/pull/129), `e9729bb`)
- docs(status): تثبيت فارق النشر 20→23 في تقرير الحالات ([#128](https://github.com/celiaelazamey-arch/celasay/pull/128), `1277756`)
- docs(status): تقرير عربي — مكتمل / لم يكتمل / لم يبدأ بنسب وأدلة ([#127](https://github.com/celiaelazamey-arch/celasay/pull/127), `ef5b277`)
- fix(vercel): unblock main deploys with non-overlapping prefix globs + ignoreCommand ([#126](https://github.com/celiaelazamey-arch/celasay/pull/126), `9224eae`)
- fix(vercel): suppress non-main previews via globstar, harden /api/vercel & add deploy_gate.py ([#125](https://github.com/celiaelazamey-arch/celasay/pull/125), `9dfa1f2`)
- docs: stop the README suite count from going stale (+ tour hero polish) ([#124](https://github.com/celiaelazamey-arch/celasay/pull/124), `5c48ce6`)
- feat(manus-tour): verify the attached Manus interface tour with stdlib Python and publish it ([#123](https://github.com/celiaelazamey-arch/celasay/pull/123), `76e9b22`)
- docs(evidence): الترحيلان 11 و12 حيّان ومتحقَّقان + مجدول التصريف — إغلاق الدورة ([#122](https://github.com/celiaelazamey-arch/celasay/pull/122), `a6c8b5a`)
- feat(observability): مقاييس الكاش والطابور في /api/health + تنبيهات Sentinel (الاتجاه أ) ([#121](https://github.com/celiaelazamey-arch/celasay/pull/121), `43e4683`)
- docs(review): وسم تحكم المتصفح ➖ بقرار معماري — صفر فجوة P1 قابلة للتنفيذ ([#120](https://github.com/celiaelazamey-arch/celasay/pull/120), `6ef2970`)
- feat(queue): طابور المهام للوضع غير المتصل — إغلاق فجوة P1 الرابعة ([#119](https://github.com/celiaelazamey-arch/celasay/pull/119), `b601538`)
- feat(memory): الذاكرة الدلالية للاستجابات (pgvector) — إغلاق فجوة P1 الثالثة ([#118](https://github.com/celiaelazamey-arch/celasay/pull/118), `ee09ed0`)
- feat(agent): المرحلة 3 — Verify ← Fix (تصحيح ذاتي بمحاولة واحدة) وإغلاق دورة الوكيل ([#117](https://github.com/celiaelazamey-arch/celasay/pull/117), `6a2f167`)
- feat(agent): المرحلة 2 — تحميل الأدوات الكسول (inspect_tool + كاش داخل الدورة) ([#116](https://github.com/celiaelazamey-arch/celasay/pull/116), `c5a0ff6`)
- feat(agent): حلقة Tool Calling حقيقية — المرحلة 1 (plan ← execute ← verify) ([#115](https://github.com/celiaelazamey-arch/celasay/pull/115), `7446793`)
- feat(security): حارس تنقية PII قبل استدعاءات LLM (إغلاق فجوة P1 #1) ([#114](https://github.com/celiaelazamey-arch/celasay/pull/114), `b853d4f`)
- docs: record production purge migration verification ([#113](https://github.com/celiaelazamey-arch/celasay/pull/113), `e617b2d`)
- Add release readiness and privacy groundwork ([#110](https://github.com/celiaelazamey-arch/celasay/pull/110), `cc986d2`)
- feat(batch): a delivery report that states its own limits ([#109](https://github.com/celiaelazamey-arch/celasay/pull/109), `68697ab`)
- feat(batch): the first command that does the work, with a report you can defend ([#108](https://github.com/celiaelazamey-arch/celasay/pull/108), `f94a1f0`)
- revert: the system is not for sale ([#107](https://github.com/celiaelazamey-arch/celasay/pull/107), `73f5b86`)
- fix(buyer): remove the print engine the page invented ([#106](https://github.com/celiaelazamey-arch/celasay/pull/106), `80dd8cd`)
- docs(buyer): the page leads with what is not working yet ([#105](https://github.com/celiaelazamey-arch/celasay/pull/105), `4e110ca`)
- test(ui): 17 characterisation tests for the app shell (53.1% -> 75.0%) ([#104](https://github.com/celiaelazamey-arch/celasay/pull/104), `bfe6618`)
- fix: three red gates that existed only off-CI (test count, worktrees, stale numbers) ([#103](https://github.com/celiaelazamey-arch/celasay/pull/103), `f295d21`)

### 2026-12-06
- test(ui+agent): coverage counts the components, the SSE contract pinned, and a gate for B3 ([#102](https://github.com/celiaelazamey-arch/celasay/pull/102), `b34dbc1`)
- test(auth): make the dialog's decisions testable without a browser ([#101](https://github.com/celiaelazamey-arch/celasay/pull/101), `570da93`)
- تحديث حالة النشر: الإنتاج لحق 0b9d352 (والبوابة تبقى حمراء لـccf9611) ([#100](https://github.com/celiaelazamey-arch/celasay/pull/100), `802c9d6`)
- خطة تنفيذية لما بقي غير منفَّذ (أربع موجات بمعايير قبول) ([#99](https://github.com/celiaelazamey-arch/celasay/pull/99), `ccf9611`)
- تطبيق سياسة الاحتفاظ حيًا + تفعيل pg_cron (retention_policy) ([#98](https://github.com/celiaelazamey-arch/celasay/pull/98), `0b9d352`)
- سياسة احتفاظ بالبيانات: ترحيل مقيس على Postgres + حدّ الجدولة معلن ([#97](https://github.com/celiaelazamey-arch/celasay/pull/97), `b323a78`)
- تقييم حتمي لمخرجات الوكيل: 24 مهمة · 580 تحقّقًا · صفر فشل ([#96](https://github.com/celiaelazamey-arch/celasay/pull/96), `d0d0397`)
- إثبات سلوكي لمحدِّد المعدّل (أداة + 18 اختبارًا) وإغلاق بند R2 ([#95](https://github.com/celiaelazamey-arch/celasay/pull/95), `5908926`)
- docs(honesty): retrieval changes relevance, not token count ([#94](https://github.com/celiaelazamey-arch/celasay/pull/94), `751d0b2`)
- feat(agent): relevance-based file context + caller-pinned sampling (temperature/top_p/seed) ([#93](https://github.com/celiaelazamey-arch/celasay/pull/93), `a490198`)
- test(quality): measure the tools CI depends on + cover all 22 connector routes in e2e ([#92](https://github.com/celiaelazamey-arch/celasay/pull/92), `b8779a8`)
- docs(evidence): production is behind main because of Vercel's deploy quota, not code ([#91](https://github.com/celiaelazamey-arch/celasay/pull/91), `835a3d2`)
- ops(ci): measured propagation budget for post-deploy verification ([#90](https://github.com/celiaelazamey-arch/celasay/pull/90), `1dee4dc`)
- docs(cells): re-land Arabic suite package docs on top of the coverage work (supersedes #87) ([#89](https://github.com/celiaelazamey-arch/celasay/pull/89), `8bf6c3a`)
- test(quality): coverage gate + UI seed-data coverage, G1 closed with live SHA evidence ([#88](https://github.com/celiaelazamey-arch/celasay/pull/88), `7cf96a1`)
- feat(cells): Arabic cell suite v0.2.0 with Python mirrors ([#86](https://github.com/celiaelazamey-arch/celasay/pull/86), `10cc109`)
- test(supabase): cover api/supabase/route.ts to 100% across all V8 metrics (+8 tests) ([#84](https://github.com/celiaelazamey-arch/celasay/pull/84), `b2476e2`)
- test(fuzz): add fast-check property-based tests (14 properties / 3,600 cases) ([#83](https://github.com/celiaelazamey-arch/celasay/pull/83), `56e12c2`)
- feat(agent): add prompt isolation, output verifier, stream caps, and BYOK customModel guard ([#82](https://github.com/celiaelazamey-arch/celasay/pull/82), `04c1188`)
- test(auth): cover supabaseBrowserAuth.ts to 100% lines (+19 tests) ([#81](https://github.com/celiaelazamey-arch/celasay/pull/81), `9b0066c`)
- test(auth): add V8 coverage tooling and 32 auth gate/route branch tests ([#80](https://github.com/celiaelazamey-arch/celasay/pull/80), `f654a12`)
- docs(security): reflect live disable_signup=true in SECURITY.md ([#79](https://github.com/celiaelazamey-arch/celasay/pull/79), `97b2412`)
- chore(ci,docs): require commitSha in post-deploy-verify and update 2026-12-06 evidence ([#78](https://github.com/celiaelazamey-arch/celasay/pull/78), `9e364a3`)
- fix(ci): restrict welcome.yml to issues:opened and fix v3.1.0 inputs ([#76](https://github.com/celiaelazamey-arch/celasay/pull/76), `14b8056`)
- chore(hardening): 2027 auth parity, deploy-SHA health gate, and verify_real v2 ([#75](https://github.com/celiaelazamey-arch/celasay/pull/75), `6f7d327`)
- fix(verify): Supabase signup is readable; MANUAL becomes UNVERIFIED ([#74](https://github.com/celiaelazamey-arch/celasay/pull/74), `515969e`)
- feat(auth): sign-up tab follows the server's disable_signup flag ([#73](https://github.com/celiaelazamey-arch/celasay/pull/73), `8fca31d`)
- fix(connectors): allowlist ?connector_error= like ?auth_error= ([#72](https://github.com/celiaelazamey-arch/celasay/pull/72), `eef6610`)

### 2026-12-05
- fix(auth): allowlist ?auth_error= before it can reach the dialog ([#71](https://github.com/celiaelazamey-arch/celasay/pull/71), `2a2dc0a`)
- fix(auth): a 503 no longer looks like an ordinary sign-in form ([#70](https://github.com/celiaelazamey-arch/celasay/pull/70), `a31ef08`)
- docs(owner-settings): admin role is not write scope — the 403 is re-measured ([#69](https://github.com/celiaelazamey-arch/celasay/pull/69), `d1b36ce`)
- test(e2e): assert what only a browser can see on the sign-in gate ([#68](https://github.com/celiaelazamey-arch/celasay/pull/68), `2e7a9ce`)
- feat(ops): read-only owner-settings check (npm run verify:owner-settings) ([#67](https://github.com/celiaelazamey-arch/celasay/pull/67), `a605aa7`)
- docs(readme): point evaluators at the evidence pack from the first screen ([#66](https://github.com/celiaelazamey-arch/celasay/pull/66), `383c181`)
- docs(licensing): publish the owner's business contact ([#65](https://github.com/celiaelazamey-arch/celasay/pull/65), `fd56309`)
- feat(licensing): safe commercial enquiry channel (no payment data in the repo) ([#64](https://github.com/celiaelazamey-arch/celasay/pull/64), `e7648ef`)
- docs(compliance): buyer/auditor evaluation pack built on existing evidence ([#63](https://github.com/celiaelazamey-arch/celasay/pull/63), `16930fc`)
- docs: owner settings runbook (private reporting, topics, main ruleset) ([#62](https://github.com/celiaelazamey-arch/celasay/pull/62), `3f73bc8`)
- docs(license): proprietary notice (all rights reserved) + matching disclosures ([#61](https://github.com/celiaelazamey-arch/celasay/pull/61), `61675b7`)
- feat(proof): one shareable artefact for the retry claim ([#60](https://github.com/celiaelazamey-arch/celasay/pull/60), `6bdcf03`)
- F9c: prove the lost-response retry through the real route ([#59](https://github.com/celiaelazamey-arch/celasay/pull/59), `9ee1c68`)
- test(ci): guard sentinel against github-script v9 breaking changes ([#58](https://github.com/celiaelazamey-arch/celasay/pull/58), `2a60a5d`)
- chore(deps): bump the actions-updates group with 4 updates ([#57](https://github.com/celiaelazamey-arch/celasay/pull/57), `5e75fdc`)
- F9b: carry the claim idempotency key through HTTP and the client ([#56](https://github.com/celiaelazamey-arch/celasay/pull/56), `0cd6967`)
- docs(one-pager): deepen positioning (profiles, day-in-the-life, FAQ, engagement) ([#55](https://github.com/celiaelazamey-arch/celasay/pull/55), `7fef435`)
- docs: one-pager with measured numbers (closes the positioning track) ([#54](https://github.com/celiaelazamey-arch/celasay/pull/54), `f7536fd`)
- F9a: actor-scoped idempotency key for claim (RPC layer only) ([#53](https://github.com/celiaelazamey-arch/celasay/pull/53), `52ead14`)
- feat(proof): إثبات الجاهزية المُولَّد من الشجرة (8/8 + حارس عدم الانحراف) ([#52](https://github.com/celiaelazamey-arch/celasay/pull/52), `7483ec5`)
- feat(connectors): F8 — توحيد google-drive/status (312/312) ([#51](https://github.com/celiaelazamey-arch/celasay/pull/51), `29eeb38`)
- audit(github-free): كل كبيرة وصغيرة — CodeQL، حصة Actions/Vercel، devcontainer، SHA، OAuth (282/282) ([#50](https://github.com/celiaelazamey-arch/celasay/pull/50), `dcc1c35`)
- docs+lint(batch-4): developer rules + multi-model gateway pattern (capability extraction) ([#49](https://github.com/celiaelazamey-arch/celasay/pull/49), `f52d7cf`)
- feat(dropbox): consolidate the P1 renewal pattern (resolveDropboxAccessToken + account read) ([#48](https://github.com/celiaelazamey-arch/celasay/pull/48), `953e903`)
- feat(linear): first data-consumer surface (assigned issues) with token-renewal wiring ([#47](https://github.com/celiaelazamey-arch/celasay/pull/47), `5f68693`)
- fix(critique): extended review — dead sentinel + sealed-empty edge case (PR #46) ([#46](https://github.com/celiaelazamey-arch/celasay/pull/46), `33c7251`)
- fix(review): critique P1–P4 — callback rate limits, CLI guard, env table, deferral note ([#45](https://github.com/celiaelazamey-arch/celasay/pull/45), `718e6ee`)
- feat(connectors): Dropbox connector (capability follow-up — new connector) ([#44](https://github.com/celiaelazamey-arch/celasay/pull/44), `0b71d51`)
- docs(governance): docs-style + MCP security + PR security audit (capability batch 3) ([#43](https://github.com/celiaelazamey-arch/celasay/pull/43), `bebb444`)
- chore(governance): repo governance assets (capability batch 2) ([#41](https://github.com/celiaelazamey-arch/celasay/pull/41), `b927870`)
- feat(ops): automated post-deploy verification (capability batch 1) ([#40](https://github.com/celiaelazamey-arch/celasay/pull/40), `6884e36`)
- feat(connectors): Linear connector (OAuth2 + PKCE, rotating refresh pair) ([#39](https://github.com/celiaelazamey-arch/celasay/pull/39), `251a5e3`)
- docs(readme): one-click Deploy to Vercel button ([#38](https://github.com/celiaelazamey-arch/celasay/pull/38), `d868958`)
- feat(health): honest GitHub/Notion presence bits + production redeploy trigger ([#37](https://github.com/celiaelazamey-arch/celasay/pull/37), `6234974`)
- feat(connectors): GitHub account connector on the 2027 modular spec ([#36](https://github.com/celiaelazamey-arch/celasay/pull/36), `9302b91`)
- refactor(connectors): shared user_connectors store + modular connector spec (S3) ([#35](https://github.com/celiaelazamey-arch/celasay/pull/35), `3209394`)
- refactor(connectors): unified OAuth state validation layer (shared, tested) ([#34](https://github.com/celiaelazamey-arch/celasay/pull/34), `7cc033e`)
- fix(connectors): critique round on Notion — diagnostics, honest disconnect, contract drift ([#33](https://github.com/celiaelazamey-arch/celasay/pull/33), `274a360`)
- feat(connectors): Notion connector per the unified contract ([#32](https://github.com/celiaelazamey-arch/celasay/pull/32), `f498db1`)
- docs: PR verification checklist + connector expansion contract (2027 governance) ([#31](https://github.com/celiaelazamey-arch/celasay/pull/31), `5086ba9`)
- docs(ui): label Google Drive as a live integration (honesty labels) ([#30](https://github.com/celiaelazamey-arch/celasay/pull/30), `6c069ab`)
- feat(health): per-variable config diagnostics in ?deep=true (booleans only) ([#29](https://github.com/celiaelazamey-arch/celasay/pull/29), `3dd425d`)
- feat(health): admin-gated ?deep=true probe + postMessage guard-rail tests (P3-c) ([#28](https://github.com/celiaelazamey-arch/celasay/pull/28), `f71ea57`)
- chore(db): document workspace_files sequence privilege revoke (P3-b) ([#27](https://github.com/celiaelazamey-arch/celasay/pull/27), `81ae171`)
- docs+tools: التحقق الحقيقي 100% — قرار GO مع سلسلة حلول بديلة موثقة ([#26](https://github.com/celiaelazamey-arch/celasay/pull/26), `f913964`)
- docs: add production verification report ([#25](https://github.com/celiaelazamey-arch/celasay/pull/25), `fa324df`)
- Prepare Celasay for production release ([#24](https://github.com/celiaelazamey-arch/celasay/pull/24), `43165e0`)
- chore(branding): update app display name to celasay.pro (non-breaking) ([#23](https://github.com/celiaelazamey-arch/celasay/pull/23), `9162525`)
- security(connectors): move Google OAuth revoke token from URL query to POST body ([#22](https://github.com/celiaelazamey-arch/celasay/pull/22), `f064a44`)

### 2026-12-04
- feat(connectors): Google Drive incremental consent (drive.file) + AES-256-GCM encryption ([#21](https://github.com/celiaelazamey-arch/celasay/pull/21), `4549a06`)
- feat(security): @supabase/ssr HttpOnly cookies + proxy.ts CSP nonce ([#20](https://github.com/celiaelazamey-arch/celasay/pull/20), `a7c5f26`)
- fix: security, Supabase message ordering, Vercel status, and SSE hardening ([#19](https://github.com/celiaelazamey-arch/celasay/pull/19), `7518f56`)
- refactor(redis): shared Upstash client in src/lib/redis.ts (upstash-redis-js skill) ([#18](https://github.com/celiaelazamey-arch/celasay/pull/18), `c1a2a06`)
- feat(2027): Path A security hardening + Path C 2027 readiness (Next 16.5, React 19.3, zero vulns) ([#17](https://github.com/celiaelazamey-arch/celasay/pull/17), `5c56e9c`)
- Security-01: atomic Supabase session isolation ([#16](https://github.com/celiaelazamey-arch/celasay/pull/16), `0ceed20`)
- Make sign-in mandatory ([#15](https://github.com/celiaelazamey-arch/celasay/pull/15), `bc65ef0`)
- Set up Supabase CLI and move the schema into migrations ([#14](https://github.com/celiaelazamey-arch/celasay/pull/14), `1d4b658`)
- Add sign-in button and wire the auth modal into the app ([#13](https://github.com/celiaelazamey-arch/celasay/pull/13), `21ff943`)
- Switch Supabase project to fjvwinhmqrgpegcpkwwb ([#12](https://github.com/celiaelazamey-arch/celasay/pull/12), `cb7c0f1`)
- fix(agent): prevent sending OpenRouter key to OpenAI endpoint ([#11](https://github.com/celiaelazamey-arch/celasay/pull/11), `44fa0bf`)
- feat(auth): Supabase Auth UI, REST client, and server-side ownership ([#10](https://github.com/celiaelazamey-arch/celasay/pull/10), `7fb2a89`)

### 2026-12-03
- feat: parallel external LLM execution for Battle mode ([#9](https://github.com/celiaelazamey-arch/celasay/pull/9), `694acb7`)
- feat: SSE streaming responses for /api/agent and chat UI ([#8](https://github.com/celiaelazamey-arch/celasay/pull/8), `e7b7a1a`)
- fix: honest Vercel status check and agent fallbackReason ([#7](https://github.com/celiaelazamey-arch/celasay/pull/7), `30efdbc`)
- feat: ZIP export, preview error guard, API tests, and CI secrets ([#6](https://github.com/celiaelazamey-arch/celasay/pull/6), `78e59ea`)
- UI declutter pass: cleaner, less crowded frontend ([#5](https://github.com/celiaelazamey-arch/celasay/pull/5), `55aa540`)
- أمن + صدق + إصلاح أخطاء + خط أساس هندسي (نتائج المراجعة الشاملة) ([#4](https://github.com/celiaelazamey-arch/celasay/pull/4), `967abc1`)
- feat: Vercel Speed Insights, Supabase DB persistence & 12-app Cloud Sync ([#3](https://github.com/celiaelazamey-arch/celasay/pull/3), `a41a2e0`)
- feat: GitHub & Vercel Cloud Integration Pipeline ([#2](https://github.com/celiaelazamey-arch/celasay/pull/2), `5290f42`)
- feat: Complete Arena Agent Mode Clone & Cloud Workspace ([#1](https://github.com/celiaelazamey-arch/celasay/pull/1), `fbc705b`)

## Provenance

Generated from the GitHub API (270 merged PRs with a merge timestamp, counted 2026-12-24) and
cross-checked against `git log` on `main`; every listed SHA resolves to a commit. Re-run
`node tools/changelogCheck.mjs` (add `--network` to compare the row count with GitHub) to see
whether a PR has merged without a changelog entry.
