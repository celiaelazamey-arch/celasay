import { DEFAULT_BRANCH, DEFAULT_REPO } from '@/data/arenaData';

export interface PreviewTemplates {
  html: string;
  css: string;
  js: string;
}

/** Repo-health dashboard templates (intent: "repo"). */
export function buildRepoHealthTemplates(): PreviewTemplates {
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>Repo Health · ${DEFAULT_REPO}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="wrap">
    <header class="head">
      <div>
        <span class="pill">GitHub · Vercel · Supabase</span>
        <h1>لوحة فحص وتطوير المستودع <code>celasay</code></h1>
      </div>
      <div class="score-box">
        <span>جاهزية الإنتاج</span>
        <strong id="scoreVal">96%</strong>
      </div>
    </header>
    <div class="grid">
      <div class="card">
        <h3>1. البنية المعمارية (Next.js + TypeScript)</h3>
        <p>تم إعداد نظام App Router مع واجهات برمجية للوكيل الذكي ومزامنة GitHub المباشرة.</p>
        <span class="ok">✓ مكتمل ومفعل</span>
      </div>
      <div class="card">
        <h3>2. تكامل قاعدة البيانات (Supabase)</h3>
        <p>مخطط الجداول <code>supabase/schema.sql</code> جاهز لحفظ الجلسات والملفات والتصويتات.</p>
        <span class="ok">✓ جاهز للتنفيذ</span>
      </div>
      <div class="card">
        <h3>3. النشر المستمر (Vercel CI/CD)</h3>
        <p>متوافق كلياً مع Vercel مع ضبط ترويسات الأمان ودعم المعاينات الفورية للفروع.</p>
        <button id="runAuditBtn" class="btn">تشغيل فحص الجودة الآن</button>
      </div>
    </div>
    <pre id="auditLog" class="log">$ gh repo view ${DEFAULT_REPO} --json name,defaultBranchRef
✓ Branch ${DEFAULT_BRANCH} synced cleanly with origin</pre>
  </div>
  <script src="app.js"></script>
</body>
</html>`;

  const css = `body{margin:0;font-family:system-ui,sans-serif;background:#0a0c12;color:#f1f5f9;padding:28px}.wrap{max-width:920px;margin:0 auto}.head{display:flex;justify-content:space-between;align-items:center;background:#131722;border:1px solid #252b3d;padding:20px 24px;border-radius:16px;margin-bottom:20px}h1{font-size:1.35rem;margin:8px 0 0}code{color:#818cf8}.pill{font-size:.75rem;background:rgba(99,102,241,.15);color:#a5b4fc;padding:4px 10px;border-radius:99px}.score-box{text-align:center;background:#0f172a;padding:12px 18px;border-radius:12px;border:1px solid #10b98144}.score-box span{display:block;font-size:.75rem;color:#94a3b8}.score-box strong{font-size:1.7rem;color:#34d399}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px;margin-bottom:20px}.card{background:#131722;border:1px solid #252b3d;border-radius:14px;padding:18px}h3{font-size:1rem;margin:0 0 8px;color:#e2e8f0}p{font-size:.88rem;color:#94a3b8;line-height:1.6;margin:0 0 14px}.ok{font-size:.8rem;color:#34d399;font-weight:600}.btn{background:#6366f1;color:#fff;border:0;padding:8px 14px;border-radius:8px;cursor:pointer;font-weight:600}.log{background:#06080d;border:1px solid #1e293b;padding:16px;border-radius:12px;color:#a5f3fc;font-family:monospace;font-size:.82rem;line-height:1.6;direction:ltr;text-align:left}`;

  const js = `const btn = document.getElementById('runAuditBtn');
const log = document.getElementById('auditLog');
const score = document.getElementById('scoreVal');
if (btn && log) {
  btn.addEventListener('click', () => {
    log.textContent += "\\n$ npm run build && git status\\n✓ 0 TypeScript errors · All routes compiled · Ready for PR";
    if (score) score.textContent = "100%";
  });
}`;

  return { html, css, js };
}