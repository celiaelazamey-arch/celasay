import { PreviewTemplates } from '@/lib/templates/repoHealth';

export interface CloudOrganizerResult extends PreviewTemplates {
  itemsCount: number;
}

interface OrganizerItem {
  title: string;
  sub: string;
  tag: string;
}

const DRIVE_ITEMS: OrganizerItem[] = [
  { title: '01_Engineering / celasay.pro-Architecture-v2.pdf', sub: 'تم النقل من الجذر · 4.2 MB', tag: 'هندسة البرمجيات' },
  { title: '02_Design_Assets / celasay-UI-Kit.fig', sub: 'تم التصنيف تلقائياً · 18.6 MB', tag: 'تصميم الواجهات' },
  { title: '03_Database / Supabase-Migration-Plan.docx', sub: 'مرتبط مع مستودع GitHub · 840 KB', tag: 'قواعد البيانات' },
  { title: '04_Reports / Q4-Product-Roadmap.xlsx', sub: 'جداول Google Sheets · محدث اليوم', tag: 'إدارة المنتج' },
];

const EMAIL_ITEMS: OrganizerItem[] = [
  { title: 'إشعار نشر ناجح على Vercel لمشروع celasay.pro', sub: 'من: Vercel Bot · اليوم 10:15 ص', tag: 'عاجل · إنتاج' },
  { title: 'مراجعة طلب السحب (PR) وتكامل واجهة الوكيل', sub: 'من: GitHub Notifications · أمس', tag: 'مراجعة كود' },
  { title: 'اجتماع تخطيط خارطة الطريق الأسبوعي', sub: 'تقويم Google · غداً 02:00 م (بتوقيت القاهرة)', tag: 'اجتماع قادم' },
  { title: 'تحديث وثائق المشروع في Notion', sub: 'من: فريق المنتج · منذ يومين', tag: 'توثيق' },
];

/** Cloud organizer / email digest templates (intents: "drive" | "email"). */
export function buildCloudOrganizerTemplates(isDrive: boolean): CloudOrganizerResult {
  const itemsData = isDrive ? DRIVE_ITEMS : EMAIL_ITEMS;

  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>${isDrive ? 'منظم ملفات Google Drive' : 'الملخص التنفيذي للبريد والاجتماعات'}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="container">
    <header class="top">
      <div>
        <span class="badge">${isDrive ? 'Google Drive · Dropbox Sync' : 'Gmail · Google Calendar · Notion'}</span>
        <h1>${isDrive ? 'مساحة الملفات السحابية المنظمة' : 'الملخص التنفيذي لأهم رسائل واجتماعات الأسبوع'}</h1>
      </div>
      <input id="filterInput" class="search" placeholder="ابحث بالاسم أو الوسم..." />
    </header>
    <div id="itemsList" class="list"></div>
  </div>
  <script src="app.js"></script>
</body>
</html>`;

  const css = `body{margin:0;font-family:system-ui,sans-serif;background:#0b0e14;color:#f8fafc;padding:26px}.container{max-width:880px;margin:0 auto}.top{display:flex;flex-wrap:wrap;gap:14px;justify-content:space-between;align-items:center;margin-bottom:22px;background:#141923;padding:18px 22px;border-radius:16px;border:1px solid #262f40}h1{font-size:1.25rem;margin:6px 0 0}.badge{font-size:.75rem;color:#34d399;background:rgba(16,185,129,.14);padding:3px 10px;border-radius:99px}.search{background:#0b0e14;border:1px solid #334155;color:#fff;padding:9px 14px;border-radius:10px;min-width:220px}.list{display:grid;gap:12px}.item{display:flex;justify-content:space-between;align-items:center;background:#141923;border:1px solid #262f40;padding:15px 18px;border-radius:13px}.meta strong{display:block;margin-bottom:4px;font-size:.96rem}.meta span{font-size:.82rem;color:#94a3b8}.tag{font-size:.76rem;padding:4px 10px;border-radius:99px;background:#1e293b;color:#a5b4fc}`;

  const js = `const data = ${JSON.stringify(itemsData)};
const listEl = document.getElementById('itemsList');
const inputEl = document.getElementById('filterInput');

function render(q = '') {
  const filtered = data.filter(d => d.title.toLowerCase().includes(q.toLowerCase()) || d.tag.includes(q));
  listEl.innerHTML = filtered.map(d => \`
    <div class="item">
      <div class="meta">
        <strong>\${d.title}</strong>
        <span>\${d.sub}</span>
      </div>
      <span class="tag">\${d.tag}</span>
    </div>
  \`).join('');
}
render();
if (inputEl) inputEl.addEventListener('input', e => render(e.target.value));`;

  return { html, css, js, itemsCount: itemsData.length };
}