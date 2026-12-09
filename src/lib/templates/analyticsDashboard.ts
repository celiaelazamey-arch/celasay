import { PreviewTemplates } from '@/lib/templates/repoHealth';

/** SaaS analytics dashboard templates (intent: "dashboard" and fallback). */
export function buildAnalyticsTemplates(prompt: string): PreviewTemplates {
  // This value is inserted into an HTML text node, not an attribute or script.
  const promptText = prompt.slice(0, 55)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>لوحة تحليلات SaaS · celasay.pro</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <div class="dash">
    <header class="top">
      <div>
        <h1>لوحة التحليلات والأداء المباشر</h1>
        <span>تحديث فوري · ${promptText}</span>
      </div>
      <div class="range-btns">
        <button class="rbtn active" data-mult="1">7 أيام</button>
        <button class="rbtn" data-mult="4">30 يوماً</button>
        <button class="rbtn" data-mult="12">سنوي</button>
      </div>
    </header>
    <section class="kpis" id="kpiGrid"></section>
    <section class="chart-card">
      <h3>نمو الاستخدام والعمليات الذكية</h3>
      <div class="bars" id="barsChart"></div>
    </section>
  </div>
  <script src="app.js"></script>
</body>
</html>`;

  const css = `body{margin:0;font-family:system-ui,sans-serif;background:#090b11;color:#f8fafc;padding:24px}.dash{max-width:960px;margin:0 auto}.top{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;margin-bottom:22px}h1{font-size:1.35rem;margin:0 0 4px}.top span{font-size:.82rem;color:#94a3b8}.range-btns{display:flex;gap:6px;background:#131722;padding:5px;border-radius:10px;border:1px solid #252d40}.rbtn{background:transparent;color:#94a3b8;border:0;padding:6px 12px;border-radius:7px;cursor:pointer;font-weight:600}.rbtn.active{background:#6366f1;color:#fff}.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:14px;margin-bottom:22px}.kpi{background:#131722;border:1px solid #252d40;padding:18px;border-radius:14px}.kpi span{font-size:.82rem;color:#94a3b8}.kpi strong{display:block;font-size:1.75rem;margin:8px 0 4px}.kpi em{font-style:normal;font-size:.78rem;color:#34d399}.chart-card{background:#131722;border:1px solid #252d40;padding:22px;border-radius:16px}h3{margin:0 0 18px;font-size:1rem}.bars{display:grid;grid-template-columns:repeat(7,1fr);gap:12px;align-items:end;height:190px;padding-top:20px}.bar-col{display:flex;flex-direction:column;align-items:center;gap:8px;height:100%;justify-content:flex-end}.bar-fill{width:100%;max-width:44px;background:linear-gradient(180deg,#818cf8,#4f46e5);border-radius:8px 8px 3px 3px;transition:height .3s ease}.bar-lbl{font-size:.75rem;color:#94a3b8}`;

  const js = `const baseKpis = [
  { label: 'إجمالي العمليات النشطة', val: 1240, prefix: '', change: '+18.4%' },
  { label: 'المستخدمون النشطون', val: 385, prefix: '', change: '+12.1%' },
  { label: 'الإيرادات المقدرة', val: 9420, prefix: '$', change: '+24.7%' },
  { label: 'معدل سرعة الاستجابة', val: 99, prefix: '%', change: 'مثالي' }
];
const days = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'];
const baseBars = [42, 64, 58, 81, 73, 95, 88];

function render(mult = 1) {
  document.getElementById('kpiGrid').innerHTML = baseKpis.map(k => \`
    <div class="kpi">
      <span>\${k.label}</span>
      <strong>\${k.prefix === '$' ? '$' + (k.val * mult).toLocaleString() : k.prefix === '%' ? k.val + '%' : (k.val * mult).toLocaleString()}</strong>
      <em>\${k.change}</em>
    </div>
  \`).join('');

  document.getElementById('barsChart').innerHTML = days.map((d, i) => {
    const h = Math.min(100, Math.round(baseBars[i] * (mult === 1 ? 0.85 : mult === 4 ? 0.95 : 1)));
    return \`<div class="bar-col">
      <div class="bar-fill" style="height:\${h}%"></div>
      <span class="bar-lbl">\${d}</span>
    </div>\`;
  }).join('');
}

document.querySelectorAll('.rbtn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.rbtn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    render(Number(btn.dataset.mult));
  });
});
render(1);`;

  return { html, css, js };
}