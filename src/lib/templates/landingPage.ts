import { PreviewTemplates } from '@/lib/templates/repoHealth';

/** Product landing page templates (intent: "landing"). */
export function buildLandingTemplates(): PreviewTemplates {
  const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <title>celasay.pro Cloud AI · منصة الجيل القادم</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <nav class="nav">
    <strong>✦ celasay.pro AI</strong>
    <div class="toggle-wrap">
      <span>شهري</span>
      <button id="billingToggle" class="switch" aria-label="toggle billing"><span class="knob"></span></button>
      <span>سنوي <em>(خصم 25%)</em></span>
    </div>
  </nav>
  <section class="hero">
    <h1>أطلق وكلاء الذكاء الاصطناعي لمشاريعك في دقائق</h1>
    <p>منصة سحابية موحدة تجمع كتابة الكود، المعاينة الفورية، والتكامل مع GitHub و Vercel و Supabase.</p>
  </section>
  <section class="pricing" id="pricingGrid"></section>
  <script src="app.js"></script>
</body>
</html>`;

  const css = `body{margin:0;font-family:system-ui,sans-serif;background:#080a10;color:#f8fafc;padding:24px}.nav{max-width:960px;margin:0 auto 44px;display:flex;justify-content:space-between;align-items:center;background:#121622;padding:14px 22px;border-radius:14px;border:1px solid #242c42}.toggle-wrap{display:flex;align-items:center;gap:10px;font-size:.86rem}em{color:#34d399;font-style:normal}.switch{width:46px;height:24px;border-radius:99px;background:#334155;border:0;position:relative;cursor:pointer}.knob{position:absolute;top:3px;right:3px;width:18px;height:18px;border-radius:50%;background:#fff;transition:.2s}.switch.annual{background:#6366f1}.switch.annual .knob{transform:translateX(-22px)}.hero{text-align:center;max-width:680px;margin:0 auto 40px}h1{font-size:2.1rem;margin-bottom:12px}p{color:#94a3b8;line-height:1.7}.pricing{max-width:960px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:18px}.plan{background:#121622;border:1px solid #242c42;border-radius:18px;padding:24px}.plan.featured{border-color:#6366f1;box-shadow:0 0 30px rgba(99,102,241,.18)}.price{font-size:2.2rem;font-weight:800;margin:14px 0}.plan ul{padding-right:18px;color:#cbd5e1;line-height:1.9;font-size:.9rem}.cta{width:100%;margin-top:16px;padding:10px;border-radius:10px;border:0;background:#6366f1;color:#fff;font-weight:700;cursor:pointer}`;

  const js = `let annual = false;
const plans = [
  { name: 'المطور (Starter)', m: 0, features: ['وكيل ذكي أساسي', 'معاينة حية فورية', 'مزامنة مستودع واحد'] },
  { name: 'الاحترافي (Pro)', m: 29, featured: true, features: ['وكلاء غير محدودين', 'مقارنة النماذج Side-by-Side', 'تكاملات Google و Vercel و Supabase'] },
  { name: 'المؤسسات (Enterprise)', m: 99, features: ['نشر سحابي خاص', 'صلاحيات الفرق المتقدمة', 'دعم فني مخصص 24/7'] }
];
function render() {
  document.getElementById('pricingGrid').innerHTML = plans.map(p => {
    const price = annual ? Math.round(p.m * 0.75) : p.m;
    return \`<div class="plan \${p.featured ? 'featured' : ''}">
      <h3>\${p.name}</h3>
      <div class="price">$\${price}<span style="font-size:.85rem;color:#94a3b8">/شهرياً</span></div>
      <ul>\${p.features.map(f => \`<li>\${f}</li>\`).join('')}</ul>
      <button class="cta" onclick="alert('تم تفعيل باقة ' + '\${p.name}')">ابدأ الآن</button>
    </div>\`;
  }).join('');
}
document.getElementById('billingToggle').addEventListener('click', e => {
  annual = !annual;
  e.currentTarget.classList.toggle('annual', annual);
  render();
});
render();`;

  return { html, css, js };
}