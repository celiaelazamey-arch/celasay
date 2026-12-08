/**
 * motionPresets.ts — عقد «استوديو الموشن»: كتالوج حتمي لحركات الويب.
 *
 * **المشكلة التي يحلّها:** الطلب العام («اعمل أنيميشن جامد») يُنتج كودًا لا
 * يمكن تقييمه ولا إعادته: مدة عشوائية، تخفيف عشوائي، ونتيجة تُعجب مرة ولا
 * تتكرر. الفيديو نفسه (Video ShotCraft) يحلّها بقوالب مسمّاة؛ وهذا الملف
 * يطبّق الفكرة داخل `celasay` بلا اعتمادية واحدة.
 *
 * **القرارات المعمارية الثلاثة:**
 * 1. **العقد أولًا:** `MotionPreset` يحدّد الحقول المسموحة (مدة، تخفيف، حركة،
 *    احترام تقليل الحركة). أي قالب خارج هذا العقد لا يُشحن.
 * 2. **المسافة الممنوعة:** الموشن بلا نص بديل يفصل ذوي `prefers-reduced-motion`
 *    عن المحتوى. لذلك `reduced` إلزامي في العقد لا خيارًا.
 * 3. **أرقام مقيّدة:** المدة تُقصّ إلى نطاق معلن، لأن قالبًا بمدة 40 ثانية
 *    يبدو «مبهرًا» في العرض ويجعل الصفحة غير قابلة للاستخدام.
 *
 * **الحدّ:** هذه حركات CSS/JS خالصة تعمل داخل المعاينة المعزولة
 * (`connect-src 'none'`). ليست فيديو، ولا تنتج ملف MP4، ولا تعرف شيئًا عن
 * الصوت (librosa) ولا المشاهد ثلاثية الأبعاد (Rapier/Blender) — تلك مسارات
 * أخرى لم تُبنَ، وادّعاؤها هنا سيكون كذبًا.
 */

export type MotionPresetId =
  | 'fade-rise'
  | 'stagger-cards'
  | 'count-up'
  | 'typewriter'
  | 'scale-in'
  | 'slide-reveal'
  | 'pulse-ring'
  | 'parallax-tilt'
  | 'grid-cascade'
  | 'morph-blob';

export interface MotionPreset {
  id: MotionPresetId;
  /** اسم عربي للعرض في الواجهة والوثائق. */
  nameAr: string;
  /** الاسم كما يطلبه المستخدم أو الوكيل — يقبل العربية والإنجليزية. */
  aliases: readonly string[];
  /** ما الذي يتحرك، بجملة واحدة صادقة. */
  movesAr: string;
  /** مدة إرشادية بالمللي ثانية، داخل النطاق المسموح. */
  durationMs: number;
  /** دالة التخفيف (CSS easing) — لا تُترك للنموذج. */
  easing: string;
  /** هل يملك بديلًا حين يطلب النظام تقليل الحركة؟ */
  reduced: 'static' | 'instant' | 'opacity-only';
}

/** حدود صريحة: أقل من هذا لا يُرى، وأكثر منه يجعل الصفحة تبدو معلّقة. */
export const MOTION_MIN_MS = 120;
export const MOTION_MAX_MS = 1_200;

export const MOTION_PRESETS: readonly MotionPreset[] = [
  {
    id: 'fade-rise',
    nameAr: 'ظهور صاعد',
    aliases: ['fade', 'fade-in', 'صعود', 'ظهور', 'fade rise'],
    movesAr: 'يظهر العنصر من شفافية صفر ويرتفع 12 بكسل إلى موضعه.',
    durationMs: 420,
    easing: 'cubic-bezier(.22,.61,.36,1)',
    reduced: 'opacity-only',
  },
  {
    id: 'stagger-cards',
    nameAr: 'تتابع البطاقات',
    aliases: ['stagger', 'cards', 'بطاقات', 'تتابع'],
    movesAr: 'تدخل البطاقات واحدة بعد أخرى بفارق 80 مللي ثانية.',
    durationMs: 520,
    easing: 'cubic-bezier(.22,.61,.36,1)',
    reduced: 'static',
  },
  {
    id: 'count-up',
    nameAr: 'عدّ تصاعدي',
    aliases: ['count', 'counter', 'عداد', 'عد'],
    movesAr: 'يُعدّ الرقم من صفر إلى قيمته النهائية بخطوات متساوية.',
    durationMs: 900,
    easing: 'linear',
    reduced: 'instant',
  },
  {
    id: 'typewriter',
    nameAr: 'كتابة حرفية',
    aliases: ['typewriter', 'typing', 'كتابة', 'طابعة'],
    movesAr: 'يُكشف النص حرفًا حرفًا بمؤشّر وميض.',
    durationMs: 1_000,
    easing: 'steps(1, end)',
    reduced: 'instant',
  },
  {
    id: 'scale-in',
    nameAr: 'تكبير داخل',
    aliases: ['scale', 'zoom', 'تكبير', 'زوم'],
    movesAr: 'يكبر العنصر من 0.92 إلى 1 مع ثبات الشفافية.',
    durationMs: 340,
    easing: 'cubic-bezier(.34,1.56,.64,1)',
    reduced: 'opacity-only',
  },
  {
    id: 'slide-reveal',
    nameAr: 'كشف جانبي',
    aliases: ['slide', 'reveal', 'انزلاق', 'كشف'],
    movesAr: 'ينزلق العنصر من الحافة مع قناع كشف يتبعه.',
    durationMs: 480,
    easing: 'cubic-bezier(.16,1,.3,1)',
    reduced: 'static',
  },
  {
    id: 'pulse-ring',
    nameAr: 'حلقة نابضة',
    aliases: ['pulse', 'ring', 'نبض', 'حلقة'],
    movesAr: 'تتسع حلقة شفافة حول العنصر وتتلاشى دوريًا.',
    durationMs: 1_200,
    easing: 'ease-out',
    reduced: 'static',
  },
  {
    id: 'parallax-tilt',
    nameAr: 'ميل بتوازي',
    aliases: ['parallax', 'tilt', 'ميل', 'توازي'],
    movesAr: 'يميل العنصر بدرجات محدودة يتبعها ظلّ خفيف.',
    durationMs: 260,
    easing: 'ease-out',
    reduced: 'static',
  },
  {
    id: 'grid-cascade',
    nameAr: 'شلال الشبكة',
    aliases: ['cascade', 'grid', 'شلال', 'شبكة'],
    movesAr: 'تظهر خلايا الشبكة بترتيب قطري متتابع.',
    durationMs: 620,
    easing: 'cubic-bezier(.22,.61,.36,1)',
    reduced: 'static',
  },
  {
    id: 'morph-blob',
    nameAr: 'كتلة متحوّلة',
    aliases: ['blob', 'morph', 'كتلة', 'تحول'],
    movesAr: 'تتحوّل كتلة خلفية بين نصف قطرين ببطء خلف المحتوى.',
    durationMs: 1_100,
    easing: 'ease-in-out',
    reduced: 'static',
  },
];

export function clampDuration(ms: number): number {
  if (!Number.isFinite(ms)) return MOTION_PRESETS[0].durationMs;
  return Math.min(MOTION_MAX_MS, Math.max(MOTION_MIN_MS, Math.round(ms)));
}

/**
 * الاختيار من نصّ المستخدم: مطابقة **على حدود الكلمات** لا على الاحتواء.
 *
 * السبب: `scale` داخل `scale-model` و`عد` داخل `معدات` كلتاهما مطابقة كاذبة
 * تختار قالبًا لم يُطلب. الأطول أولًا (أطول مرادف يفوز) لأن «fade rise» يجب
 * أن تسبق «fade» وحدها.
 */
export function matchMotionPreset(prompt: string): MotionPreset | null {
  const q = ` ${prompt.toLowerCase()} `;
  let best: { preset: MotionPreset; length: number } | null = null;
  for (const preset of MOTION_PRESETS) {
    for (const alias of [preset.id, preset.nameAr, ...preset.aliases]) {
      const needle = alias.toLowerCase();
      // `-` و`_` يُعاملان كحروف كلمة: `scale-model` كلمة مركّبة واحدة، لا
      // «scale» منفصلة. الاختبار كشف أن تركهما خارج الحدود يجعل `scale`
      // تُطابق داخل `scale-model` — وهو بالضبط ما وُجد هذا الحدّ لمنعه.
      const bounded = new RegExp(
        `(^|[^\\p{L}\\p{N}_-])${escapeRegex(needle)}($|[^\\p{L}\\p{N}_-])`,
        'u'
      );
      if (bounded.test(q) && (!best || needle.length > best.length)) {
        best = { preset, length: needle.length };
      }
    }
  }
  return best?.preset ?? null;
}

function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * مقتطف CSS/JS جاهز للصق في أي ملف — بأرقام القالب لا بأرقام النموذج.
 *
 * `name` و`selector` مُرمَّزان قبل الإدراج: الاسم يدخل تعليقًا، والمحدّد يدخل
 * CSS. تمرير نصّ خام إلى CSS من مدخل مستخدم هو كيف تُصنع ورقة أنماط تُنفّذ
 * ما لا يريده صاحبها.
 */
export function renderMotionSnippet(preset: MotionPreset, selector = '.motion-target'): string {
  const safeSelector = selector.replace(/[{};<>"'`\\]/g, '');
  const safeName = preset.nameAr.replace(/[{}<>`\\]/g, '');
  const ms = clampDuration(preset.durationMs);
  return [
    `/* ${safeName} · ${preset.id} · ${ms}ms · ${preset.reduced} under prefers-reduced-motion */`,
    `${safeSelector}{`,
    `  animation: ${preset.id}-anim ${ms}ms ${preset.easing} both;`,
    `}`,
    `@keyframes ${preset.id}-anim{`,
    keyframesFor(preset.id),
    `}`,
    `@media (prefers-reduced-motion: reduce){`,
    `  ${safeSelector}{`,
    `    animation: none;`,
    reducedFallback(preset),
    `  }`,
    `}`,
  ].join('\n');
}

function keyframesFor(id: MotionPresetId): string {
  switch (id) {
    case 'fade-rise':
      return '  from{opacity:0;transform:translateY(12px)} to{opacity:1;transform:none}';
    case 'stagger-cards':
      return '  from{opacity:0;transform:translateY(16px) scale(.98)} to{opacity:1;transform:none}';
    case 'count-up':
      return '  from{opacity:0} to{opacity:1}';
    case 'typewriter':
      return '  from{clip-path:inset(0 100% 0 0)} to{clip-path:inset(0 0 0 0)}';
    case 'scale-in':
      return '  from{transform:scale(.92)} to{transform:scale(1)}';
    case 'slide-reveal':
      return '  from{transform:translateX(-24px);opacity:0} to{transform:none;opacity:1}';
    case 'pulse-ring':
      return '  0%{box-shadow:0 0 0 0 rgba(99,102,241,.45)} 70%{box-shadow:0 0 0 14px rgba(99,102,241,0)} 100%{box-shadow:0 0 0 0 rgba(99,102,241,0)}';
    case 'parallax-tilt':
      return '  from{transform:perspective(600px) rotateX(6deg)} to{transform:none}';
    case 'grid-cascade':
      return '  from{opacity:0;transform:translateY(10px)} to{opacity:1;transform:none}';
    case 'morph-blob':
      return '  0%{border-radius:38% 62% 55% 45%} 50%{border-radius:55% 45% 38% 62%} 100%{border-radius:38% 62% 55% 45%}';
  }
}

function reducedFallback(preset: MotionPreset): string {
  switch (preset.reduced) {
    case 'opacity-only':
      // الحركة تُحذف والشفافية تبقى: المحتوى ظاهر بلا انزلاق.
      return '    opacity:1;transform:none;';
    case 'instant':
      return '    opacity:1;';
    case 'static':
      return '    opacity:1;transform:none;';
  }
}
