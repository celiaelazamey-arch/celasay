# Celasay · Arena Agent Mode (`celiaelazamey-arch/celasay`)

نسخة إنتاجية متكاملة من منصة **Arena Agent Mode** للوكلاء المستقلين، منشورة مباشرة على **`https://celasay.vercel.app`** ومتزامنة بالكامل مع **GitHub** و **Vercel Speed Insights** و **Supabase PostgreSQL** ومنظومة التطبيقات السحابية.

---

## الروابط السحابية المتكاملة (Live Cloud Ecosystem)

| الخدمة | الحالة | الرابط / المعرّف |
|---|---|---|
| **Vercel Production** | Live + Speed Insights | `https://celasay.vercel.app` |
| **GitHub Repository** | Synced (`main`) | `https://github.com/celiaelazamey-arch/celasay` |
| **Supabase PostgreSQL 17** | Active & Migrated | Project Ref: `yqzhgogmtscoqejuxplv` |
| **Linear Engineering** | Active (`CEL-12`) | `https://linear.app/celia-s/issue/CEL-12` |
| **Notion Hub** | Synced | `https://app.notion.com/p/Celasay-Arena-Agent-Hub-42bf7e409712813b9ca8e09e2f16d25f` |
| **Google Drive Workspace** | Synced Folder | `https://drive.google.com/drive/folders/1y8nFV2qckekaqpzeeM9PxpgLz1IuYhZK` |
| **Google Docs Guide** | Synced | `https://docs.google.com/document/d/1y_kMIKpju3P1p1RxkJIqW0FOVZ1ri-TWLjXRSpFOaqc/edit` |
| **Google Sheets Tracker** | Synced | `https://docs.google.com/spreadsheets/d/1QVaZbNczSGEXNJDUxxP5ZJ0FGoRWhHgofrxlYZQgs94/edit` |
| **Google Slides Deck** | Synced | `https://docs.google.com/presentation/d/1tDKJL-j3JhBRRzfb7rE3WBBxR9orsVUQDbZplg9Ggk4/edit` |
| **Dropbox Backup** | Synced | `/Celasay-Workspace` |

---

## المميزات الرئيسية (Key Features)

1. **وضع الوكيل المستقل (Autonomous Agent Mode)**:
   - عرض خطوات التفكير (Reasoning Accordion) واستدعاءات الأدوات البرمجية (`write_file`, `read_file`, `bash`, `call_connector_tool`).
   - بناء وتحديث التطبيقات التفاعلية مباشرة داخل استوديو المعاينة الحية.
2. **وضع المقارنة والتصويت (Side-by-Side Battle Mode)**:
   - مقارنة وكيلين جنباً إلى جنب بشكل مجهول الهوية والتصويت للأفضل لكشف أسماء النماذج.
3. **استوديو مساحة العمل المتكامل (Split-Screen Workspace Studio)**:
   - **المعاينة الحية (Live Preview)** + **محرر الملفات والكود** + **مزامنة GitHub** + **الطرفية التفاعلية**.
4. **مزامنة سحابية مع Supabase PostgreSQL**:
   - حفظ الجلسات والرسائل وملفات العمل عبر `/api/supabase` في الجداول `agent_sessions` و `agent_messages` و `workspace_files`.
5. **مراقبة الأداء الحية عبر Vercel Speed Insights**:
   - مدمج رسمياً عبر `@vercel/speed-insights/next` داخل `src/app/layout.tsx`.

---

## التشغيل المحلي (Local Development)

```bash
npm install
npm run dev
```

يعمل التطبيق على العنوان `http://0.0.0.0:3000`.
