import {
  MOTION_PRESETS,
  clampDuration,
  matchMotionPreset,
  renderMotionSnippet,
  type MotionPreset,
  type MotionPresetId,
} from '@/lib/motionPresets';
import type { PreviewTemplates } from '@/lib/templates/repoHealth';

/**
 * قوالب «استوديو الموشن» — ثلاثة قوالب مبنية على كتالوج `motionPresets.ts`.
 *
 * لماذا ثلاثة لا سبعة؟ لأن ما يمكن تصديقه داخل المعاينة المعزولة هو **حركة
 * الويب وحدها**. `Manim` يحتاج بايثون، و`librosa` يحتاج صوتًا، و`Blender MCP`
 * يحتاج برنامجًا سطح مكتبيًا يعمل على جهاز، و`Rapier` يحتاج حزمة npm. أي قالب
 * يدّعي هذه الأربعة هنا سيكون وهمًا في ملف يُقرأ كثمرة عمل. الثلاثة الباقية
 * مذكورة بصراحة في `docs/MOTION-STUDIO-AR.md` كمسارات غير مبنية.
 *
 * كل قالب يُرجع `PreviewTemplates` نفسها التي يتوقعها المحرك، فيمرّ عبر نفس
 * مسار المعاينة المعزولة بلا تغيير في المنظومة.
 */

export type MotionTemplateId = 'cards' | 'countdown' | 'titles';

export interface MotionStudioTemplate {
  id: MotionTemplateId;
  nameAr: string;
  preset: MotionPreset;
}

function byId(id: MotionPresetId): MotionPreset {
  const found = MOTION_PRESETS.find((p) => p.id === id);
  if (!found) throw new Error(`motion-preset-missing: ${id}`);
  // الثابت يُهيّأ من الكتالوج نفسه؛ لو حُذف القالب يومًا يسقط البناء هنا بدل
  // أن يُشحن قالب بلا تعريف حركي.
  return found;
}

/** الربط المعلن بين القالب والقالب الحركي — لا اختيار عشوائي ولا ضمني. */
export const MOTION_STUDIO_TEMPLATES: readonly MotionStudioTemplate[] = [
  { id: 'cards', nameAr: 'تتابع البطاقات', preset: byId('stagger-cards') },
  { id: 'countdown', nameAr: 'عدّاد تنازلي', preset: byId('count-up') },
  { id: 'titles', nameAr: 'عناوين صاعدة', preset: byId('fade-rise') },
];

/**
 * اختيار القالب من نصّ المستخدم: الرقم أو الاسم إن ذُكر، وإلا الافتراضي.
 * لا تخمين دلالي هنا — المطابقة على الكلمات المعلنة في الكتالوج فقط.
 */
export function matchMotionTemplate(prompt: string): MotionStudioTemplate {
  const q = prompt.toLowerCase();
  const preset = matchMotionPreset(prompt);
  if (preset) {
    const linked = MOTION_STUDIO_TEMPLATES.find((t) => t.preset.id === preset.id);
    if (linked) return linked;
  }
  if (/count|عداد|عدّ|رقم|timer/.test(q)) return MOTION_STUDIO_TEMPLATES[1];
  if (/title|عنوان|عناوين|heading|hero/.test(q)) return MOTION_STUDIO_TEMPLATES[2];
  return MOTION_STUDIO_TEMPLATES[0];
}

const CSS_BASE = `:root{--bg:#080a10;--card:#12151f;--line:#242c3d;--ink:#f4f6fb;--dim:#93a0b8;--accent:#818cf8}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(1200px 600px at 50% -10%,#1b2340 0%,var(--bg) 60%);color:var(--ink);font-family:system-ui,'Segoe UI',Tahoma,sans-serif;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:28px}
.scene{width:100%;max-width:860px}
.eyebrow{font-size:.72rem;letter-spacing:.14em;text-transform:uppercase;color:var(--accent);margin:0 0 10px}
h1{font-size:clamp(1.4rem,3.2vw,2.1rem);margin:0 0 6px;line-height:1.25}
.sub{margin:0 0 26px;color:var(--dim);font-size:.9rem}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px}
.num{font-variant-numeric:tabular-nums;font-size:clamp(2.6rem,9vw,4.4rem);font-weight:800;letter-spacing:-.02em;margin:0}
.caption{color:var(--dim);font-size:.82rem;margin:8px 0 0}
.replay{margin-top:22px;background:var(--accent);color:#0b0d14;border:0;border-radius:10px;padding:10px 16px;font-weight:700;cursor:pointer;font-family:inherit}
.replay:focus-visible{outline:2px solid #fff;outline-offset:2px}
.stack{display:grid;gap:12px}
.row{display:flex;align-items:center;gap:14px;font-size:.86rem}
.bar{flex:1;height:8px;border-radius:99px;background:linear-gradient(90deg,var(--accent),#38bdf8);max-width:var(--w,60%)}`;

/**
 * سكربت واحد للقوالب الثلاثة: إعادة تشغيل، وعدّاد يقرأ من `data-`، واحترام
 * `prefers-reduced-motion`. الكتابة بلا مكتبات لأن المعاينة تعمل بـCSP يمنع
 * أي `connect-src`، فأي حزمة خارجية لا تُحمَّل أصلًا.
 */
const JS_BASE = `(function () {
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  // العدّاد: القيمة النهائية من data-to، والمدة من data-duration (أو 900ms).
  var counter = document.querySelector('[data-count]');
  function runCounter() {
    if (!counter) return;
    var to = Number(counter.getAttribute('data-to') || '0');
    var duration = Number(counter.getAttribute('data-duration') || '900');
    if (!isFinite(to)) return;
    if (reduced.matches) { counter.textContent = String(to); return; }
    var start = performance.now();
    function frame(now) {
      var t = Math.min(1, (now - start) / duration);
      counter.textContent = String(Math.round(to * t));
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  var replay = document.querySelector('[data-replay]');
  if (replay) {
    replay.addEventListener('click', function () {
      var targets = document.querySelectorAll('[data-motion]');
      if (reduced.matches) {
        // الحركة رفاهية والمحتوى حق: في وضع التقليل نُظهر ولا نحرّك.
        targets.forEach(function (el) { el.style.opacity = '1'; });
        runCounter();
        return;
      }
      targets.forEach(function (el) {
        el.style.animation = 'none';
        void el.offsetWidth; // إجبار المتصفح على إعادة حساب التنسيق
        el.style.animation = '';
      });
      runCounter();
    });
  }

  runCounter();
})();`;

/**
 * يُنتج القالب المطلوب. `presetOverride` اختياري: إن مُرّر يُستبدل به قالب
 * الحركة الافتراضي، وإن لم يُمرّر يبقى ربط القالب الثابت بلا تخمين.
 */
export function buildMotionStudioTemplates(
  prompt = '',
  presetOverride?: MotionPresetId
): PreviewTemplates & { template: MotionStudioTemplate } {
  const template = presetOverride
    ? (MOTION_STUDIO_TEMPLATES.find(
        (t) => t.preset.id === presetOverride || t.id === (presetOverride as unknown as MotionTemplateId)
      ) ?? matchMotionTemplate(prompt))
    : matchMotionTemplate(prompt);
  const preset = template.preset;
  const snippet = renderMotionSnippet(preset, '[data-motion]');
  const stamp = `/* ${template.nameAr} · ${preset.nameAr} (${preset.id}) · ${clampDuration(preset.durationMs)}ms */`;

  const body = BODY_BY_TEMPLATE[template.id](template);

  return {
    html: `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${template.nameAr} · استوديو الموشن</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
${body}
  <script src="app.js"></script>
</body>
</html>`,
    css: `${stamp}\n${CSS_BASE}\n${snippet}`,
    js: JS_BASE,
    template,
  };
}

const BODY_BY_TEMPLATE: Record<MotionTemplateId, (t: MotionStudioTemplate) => string> = {
  cards: (t) => `  <main class="scene">
    <p class="eyebrow">Motion Studio · ${t.preset.id}</p>
    <h1>${t.nameAr}</h1>
    <p class="sub">${t.preset.movesAr}</p>
    <div class="grid">
      <article class="card" data-motion style="animation-delay:0ms">
        <strong>التخطيط</strong>
        <p class="caption">مسار واحد واضح بدل خيارات مفتوحة.</p>
      </article>
      <article class="card" data-motion style="animation-delay:80ms">
        <strong>التنفيذ</strong>
        <p class="caption">كل حركة من كتالوج مقيس، لا من وصف عام.</p>
      </article>
      <article class="card" data-motion style="animation-delay:160ms">
        <strong>التحقق</strong>
        <p class="caption">المدة والتخفيف وبديل تقليل الحركة.</p>
      </article>
    </div>
    <button class="replay" data-replay type="button">أعد التشغيل</button>
  </main>`,

  countdown: (t) => `  <main class="scene">
    <p class="eyebrow">Motion Studio · ${t.preset.id}</p>
    <h1>${t.nameAr}</h1>
    <p class="sub">${t.preset.movesAr}</p>
    <div class="card" data-motion>
      <p class="num" data-count data-to="42" data-duration="900">0</p>
      <p class="caption">القيمة النهائية من \`data-to\` والمدة من \`data-duration\` — لا رقم مكتوب في السكربت.</p>
    </div>
    <button class="replay" data-replay type="button">أعد التشغيل</button>
  </main>`,

  titles: (t) => `  <main class="scene">
    <p class="eyebrow">Motion Studio · ${t.preset.id}</p>
    <h1 data-motion style="animation-delay:0ms">عنوان يظهر كاملًا أولًا</h1>
    <p class="sub" data-motion style="animation-delay:110ms">ثم سطر الشرح — بلا انزلاق مفاجئ ولا وميض.</p>
    <div class="card" data-motion style="animation-delay:220ms">
      <div class="stack">
        <div class="row"><span>السرعة</span><span class="bar" style="--w:72%"></span></div>
        <div class="row"><span>الوضوح</span><span class="bar" style="--w:88%"></span></div>
        <div class="row"><span>الاحترام</span><span class="bar" style="--w:100%"></span></div>
      </div>
      <p class="caption">كل صفّ يتحرك مرة واحدة بترتيب معلوم، لا عشوائي.</p>
    </div>
    <button class="replay" data-replay type="button">أعد التشغيل</button>
  </main>`,
};
