# فهرس الحالة — أي وثيقة أقرأ؟

- **آخر تحديث:** 2026-12-29 · **المرجع الحالي:** كتلة الجاهزية المولَّدة في [`README.md`](../README.md) + [`ONE-PAGER.md`](ONE-PAGER.md) (آخر قياس مُنفَّذ).
- **القاعدة:** التقارير المؤرَّخة محفوظة لا تُحذَف؛ أرقامها لقطات قياس، لا أوصاف للشجرة اليوم. لا ادّعاء بلا ملف وأمر يعيد إنتاجه.

| السؤال | الوثيقة المعتمدة |
|---|---|
| ما حالة النظام الآن؟ | [`README.md`](../README.md) (مولَّد) · [`ONE-PAGER.md`](ONE-PAGER.md) · [`compliance/README.md`](compliance/README.md) |
| ما الذي يُنفَّذ بالترتيب؟ | [`EXECUTION-PLAN-FROM-HERE-AR.md`](EXECUTION-PLAN-FROM-HERE-AR.md) §0-أ |
| ما الفاصل بين النظام والإنتاج، وما يُسحب من مصدر رسمي؟ | [`PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md`](PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md) · `npm run gate:sources` |
| ما الذي فشل، وما حدوده؟ | [`KNOWN-LIMITS.md`](KNOWN-LIMITS.md) |
| ادعاء ← دليل ← أمر ← حدّ | [`compliance/README.md`](compliance/README.md) · [`../SECURITY.md`](../SECURITY.md) |
| ما المطلوب من المالك؟ | [`OWNER-SETTINGS.md`](OWNER-SETTINGS.md) · [`EXECUTION-PLAN-FROM-HERE-AR.md`](EXECUTION-PLAN-FROM-HERE-AR.md) §6 |
| كيف أضيف مستندًا أو أشحن؟ | [`../CONTRIBUTING.md`](../CONTRIBUTING.md) · [`../AGENTS.md`](../AGENTS.md) |
| ما خطة دمج طبقات LLM · RAG · Agent · Agentic AI؟ | [`LLM-RAG-AGENT-AGENTIC-INTEGRATION-PLAN-AR.md`](LLM-RAG-AGENT-AGENTIC-INTEGRATION-PLAN-AR.md) (منفّذة كوديًا خلف أعلام مطفأة افتراضيًا؛ التفعيل الإنتاجي بقرار مالك) |
| كيف نستفيد من PredictiveWorks DeepGraph؟ | [`DEEP-GRAPH-INTEGRATION-PLAN-AR.md`](DEEP-GRAPH-INTEGRATION-PLAN-AR.md) (الموجات 0–3 منفّذة: أولوية رسم خلف `FF_GRAPH_PRIOR` مغلق افتراضيًا + تحليلات Hikmah ظلية وتلوين خريطة؛ الموجة 4 مشروطة) |
| أين إشعارات الطرف الثالث وتدقيق الرخص؟ | [`../THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md) · [`evidence/thirdPartyLicenseAudit.json`](evidence/thirdPartyLicenseAudit.json) |
| أين سجلّ المصادر الخارجية؟ | [`EXTERNAL-SOURCE-REGISTER-AR.md`](EXTERNAL-SOURCE-REGISTER-AR.md) · `python3 tools/externalSourceGuard.py --check` |

**تقارير تاريخية (محفوظة، لا تُحدَّث أرقامها):** [`STATUS-REPORT-AR.md`](STATUS-REPORT-AR.md) · [`FULL-AUDIT-2026-12-05.md`](FULL-AUDIT-2026-12-05.md) · [`VERIFICATION-REPORT-2026-12-12-AR.md`](VERIFICATION-REPORT-2026-12-12-AR.md) · [`RABBANI-LAWS-CRITIQUE-AR.md`](RABBANI-LAWS-CRITIQUE-AR.md) · [`SAFE-COMPLETION-PLAN-AR.md`](SAFE-COMPLETION-PLAN-AR.md).

**ثلاثة أوامر إعادة قياس:**

```sh
node tools/readinessScore.mjs --json
npm test
npm run artefacts:check
```
