# قواعد المطورين والأنماط المعمارية — الدفعة 4 من استخراج القدرات

> **المصدران**: `continue` (`.continue/rules/` — قواعد المطورين) و`celia.ch` (`litellm_config.yaml` + البنية العلوية — الأنماط المعمارية).
> **القاعدة المطبَّقة هنا**: النص الإنجليزي الأصلي للقواعد يُنقل **حرفياً** كما هو، مع شرح عربي وتوثيق «التطبيق الحي».

---

## أولاً: قواعد المطورين (من `continue`)

### القاعدة 1 — لا أنواع `any` (no-any-types)

النص الأصلي حرفياً:

> Avoid using the `any` type wherever possible. Use unknown or find the correct type. The only acceptable place to use any is when typecasting for test mocks, and even then it's better to avoid and provide a proper mock.

**المعنى**: يُمنع `any` في كل مكان ممكن؛ البديل `unknown` أو النوع الصحيح. الاستثناء الوحيد (وحتى هو غير مفضّل): تحويل الأنواع في mock-ات الاختبارات.

**التطبيق الحي في هذا المستودع**:

1. تفعيل القاعدة كبوابة lint: `@typescript-eslint/no-explicit-any: 'error'` على `src/**` في `eslint.config.mjs` (مع إبقاء استثناء الاختبارات الموثّق كما ينص الأصل).
2. لحظة التبني: صفر استخدامات `any` في `src/` و`tests/` و`tools/` — القاعدة **قفلت** حالة قائمة بدل أن تُصلح انتهاكاً.

### القاعدة 2 — مبادئ البرمجة (programming-principles)

النص الأصلي حرفياً:

> Use functional programming paradigms whenever possible. Modifying existing classes or creating singletons where needed is acceptable. but otherwise, use functions.

**المعنى**: البرمجة الوظيفية أولاً؛ الدوال لا الأصناف. الاستثناء: تعديل أصناف قائمة أو إنشاء singleton عند الحاجة فقط.

**التطبيق الحي**: مبدأ موجَّه للمستودع (لا مفتاح lint له) — يُحتكم إليه في المراجعات النقدية (Critique Protocol) ضمن عدسات التقييم: أي صنف جديد يجب أن يبرّر نفسه (أو يُعاد صياغته دوالاً).

---

## ثانياً: الأنماط المعمارية (من `celia.ch`)

البنية المرجعية: **بوابة واحدة متعددة النماذج** (LiteLLM Gateway) كما في `litellm_config.yaml`:

1. **الاسم المستعار للنموذج → محول المزوّد**: `model_name` منطقي (مثل `gemini-2.5-pro`) يُخفي المزوّد الحقيقي (`gemini/...`) — المستهلك لا يعرف المزوّد أبداً.
2. **الأسرار عبر البيئة فقط**: `api_key: os.environ/GEMINI_API_KEY` — لا قيمة مكتوبة في أي ملف إعداد (انضباط الأسرار الموثّق في `mcp-security-guidelines.md`).
3. **توجيه متعدد المزوّدين** (Gemini/Groq/HF/Ollama) خلف البوابة الواحدة — إضافة مزوّد = سطر إعداد + متغير بيئة، لا تغيير معماري.
4. **الحياد في وضع الحافة**: واجهة واحدة (`/v1/chat/completions`-style) أمام النماذج جميعها.

**التطبيق الحي في celasay**:

- طبقة المزوّدين الحيّة (`liveLlmProviders: ["openai","gemini","openrouter"]`) تتبع النمط ذاته: أسماء منطقية + أسرار عبر البيئة فقط (تحقّق `/api/health` يعكسها).
- **توسعة Groq/HF تبقى مؤجَّلة** (تحتاج مفاتيح وقراراً) — لكن مسارها موثَّق الآن بهذا النمط: عند التفعيل تُضاف كـ «اسم مستعار → محول → `os.environ/…`» دون أي إعادة بناء.
- بنية MCP الحاوية (least-privilege, localhost-only, human-in-the-loop) موثّقة أصلاً في `mcp-security-guidelines.md` — لا تكرار هنا.

---

## سجل التحقق

| البند | الحالة | الدليل |
|---|---|---|
| `no-any-types` مفعَّلة على `src/**` | ✅ حي | `eslint.config.mjs` — lint يمر بصفر مشاكل |
| صفر `any` عند التبني | ✅ حي | فحص `grep` شامل: 0 وقوعات في `src/ tests/ tools/` |
| `programming-principles` | ✅ موثّق | مبدأ مراجعة في Critique Protocol |
| نمط البوابة متعددة النماذج | ✅ موثّق | هذا المستند + `capability-extraction-plan.md` |
| توسعة Groq/HF | ⏳ مؤجّلة | كما هو موثّق — تحتاج مفاتيح وقراراً |
