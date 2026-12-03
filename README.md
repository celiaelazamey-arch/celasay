# Celasay · Arena Agent Mode (`celiaelazamey-arch/celasay`)

نسخة متكاملة من منصة **Arena Agent Mode** للوكلاء المستقلين، متزامنة ومهيأة للنشر المباشر عبر **GitHub** و **Vercel** و **Supabase**.

---

## المميزات الرئيسية (Key Features)

1. **وضع الوكيل المستقل (Autonomous Agent Mode)**:
   - عرض خطوات التفكير (Reasoning Accordion) واستدعاءات الأدوات البرمجية (`write_file`, `read_file`, `bash`, `call_connector_tool`).
   - بناء وتحديث التطبيقات التفاعلية مباشرة داخل استوديو المعاينة الحية.
2. **وضع المقارنة والتصويت (Side-by-Side Battle Mode)**:
   - مقارنة وكيلين جنباً إلى جنب بشكل مجهول الهوية والتصويت للأفضل لكشف أسماء النماذج.
3. **استوديو مساحة العمل المتكامل (Split-Screen Workspace Studio)**:
   - **المعاينة الحية (Live Preview)**: تشغيل فوري للتطبيقات مع التبديل بين سطح المكتب والتابلت والجوال وتنزيل النسخة المستقلة.
   - **محرر الملفات والكود (Code & Files)**: شجرة ملفات مع تعديل حي ينعكس لحظياً على المعاينة.
   - **مزامنة GitHub وعرض الفروقات (GitHub Sync & Diff)**: اتصال مباشر ببيانات المستودع `celiaelazamey-arch/celasay` وعرض سجل التعديلات.
   - **الطرفية التفاعلية (Interactive Terminal)**: تنفيذ أوامر الفحص والاستعراض مباشرة.
4. **لوحة صدارة النماذج (Arena Leaderboard)**:
   - تصنيفات Elo التفاعلية عبر فئات الوكلاء والبرمجة واللغة العربية والرؤية.
5. **مركز التطبيقات المتصلة (12 MCP Connectors)**:
   - إدارة وتفعيل التكامل مع: `GitHub`, `Vercel`, `Supabase`, `Linear`, `Google Drive`, `Gmail`, `Google Calendar`, `Notion`, `Dropbox`, `Google Docs`, `Google Sheets`, `Google Slides`.
6. **دعم ثنائي اللغة والأنماط**:
   - واجهة عربية كاملة (RTL) وإنجليزية (LTR) مع الوضع الليلي والنهاري، وإمكانية ربط مفاتيح `OpenRouter` أو `OpenAI` أو `Google Gemini`.

---

## التشغيل المحلي (Local Development)

```bash
npm install
npm run dev
```

يعمل التطبيق على العنوان `http://0.0.0.0:3000`.

## قاعدة البيانات والنشر (Supabase & Vercel)

- **Supabase**: قم بتشغيل الملف [`supabase/schema.sql`](supabase/schema.sql) داخل محرر SQL في مشروع Supabase الخاص بك.
- **Vercel**: المستودع مجهز بالكامل للنشر التلقائي بمجرد ربطه بحسابك على Vercel.
