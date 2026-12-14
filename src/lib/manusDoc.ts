/**
 * manusDoc.ts — البيانات الحتمية لصفحة «جولة Manus» (/manus-tour).
 *
 * مصدرها ملف المستند المرفق والمحفوظ كما هو:
 *   public/docs/manus-interface-tour-2026-12-07.pdf
 * وأرقامها مستخرجة لا مكتوبة يدوياً:
 *   python3 tools/manus_pdf_inventory.py --pdf public/docs/manus-interface-tour-2026-12-07.pdf \
 *     --out src/data/manusPdfReport.json
 *
 * مبدأ الصدق في هذه الوحدة:
 *   - ما ورد في المستند له `evidence` (صفحة + عبارة كما طابقتها الأداة).
 *   - ما لم يرد له `evidence: null` ويُعرض بوسم «غير متحقَّق» بدل تصويره
 *     كأنه منقول من المستند.
 *   - لا يوجد في الملف أي نص منقول من لقطة شاشة طرف ثالث. تسميات مثل
 *     «Quote» أو أسماء صفحات مكتوبة كما هي **اقتباس إحالة** (أقل من سطر،
 *     لغرض التوثيق) مع ذكر المصدر؛ وكل ما عداها تسميات وظيفية من صياغتنا.
 *     نتائج حارس النقل في تقرير الأداة (`scope_audit.verdict === 'allow'`).
 *
 * هذه الوحدة نقيّة (لا React، لا `window`، لا شبكة) وقابلة للاختبار مباشرة.
 */

import pdfReport from '@/data/manusPdfReport.json';

export type ZoneId = 'sidebar' | 'conversation' | 'computer';
export type ArchitectureId = 'screen' | 'conversation' | 'screen-composer';
export type FileName = 'chrome' | 'conversation' | 'composer' | 'board' | 'back';
export type VerdictId = 'derived' | 'quoted' | 'nonvisual';

export interface TourZone {
  id: ZoneId;
  order: number;
  title: string;
  eyebrow: string;
  body: string;
}

export interface ComponentRow {
  id: string;
  /** تسمية وظيفية من صياغتنا (وليس نصاً منقولاً). */
  label: string;
  /** القسم/المجموعة التي يظهر فيها بحسب الوصف. */
  group: string;
  /** صفحة المستند المرفق التي ورد فيها الدليل، أو null. */
  page: number | null;
  /** العبارة التي طابقتها أداة الاستخراج، أو null. */
  evidence: string | null;
  verified: boolean;
}

export interface VerdictRow {
  id: VerdictId;
  claim: string;
  verdict: 'derived' | 'quoted' | 'nonvisual';
  proof: string;
  limits: string;
}

export interface TourPage {
  index: number;
  pdf_object: number;
  kind: string;
  heading: string;
  chars: number;
  runs: number;
  draw_ops: number;
  links: number;
  images: number;
  max_font_size: number;
}

export const SOURCE_PDF = 'public/docs/manus-interface-tour-2026-12-07.pdf';
export const TOOL_COMMAND =
  'python3 tools/manus_pdf_inventory.py --pdf public/docs/manus-interface-tour-2026-12-07.pdf --out src/data/manusPdfReport.json';

export interface PdfReportShape {
  pages: TourPage[];
  inventory: { id: string; label: string; found_page: number | null; evidence: string | null; status: string }[];
  labels: { verified: { id: string; page: number | null }[]; unverified: { id: string }[] };
  labels_total: number;
  inventory_described: number;
  scope_audit: { verdict: string; blocking: unknown[]; advisories: { token: string; page: string; found: string }[] };
  document_page: number;
  document_page_score: number;
  totals: { pages: number; chars: number; images: number };
}

export const REPORT = pdfReport as unknown as PdfReportShape;

/** مناطق الشاشة الثلاث بترتيب القراءة العربية؛ الأرقام رقمية بلا دلالة غير الترتيب. */
export const ZONES: TourZone[] = [
  {
    id: 'sidebar',
    order: 1,
    eyebrow: 'المجموعة الأولى',
    title: 'الشريط الجانبي',
    body: 'تنقّل بين المهام والمكتبة والأدوات والمشاريع في خمس مجموعات واضحة، وقائمة مهام إحداها محددة.',
  },
  {
    id: 'conversation',
    order: 2,
    eyebrow: 'العمود الأوسط والأوسع',
    title: 'مساحة المحادثة',
    body: 'الرسائل والردود وأدوات الإجابة، ثم حقل كتابة التعليمات أسفل الشاشة.',
  },
  {
    id: 'computer',
    order: 3,
    eyebrow: 'اللوحة اليمنى',
    title: 'لوحة الكمبيوتر',
    body: 'مشاهدة ما ينفّذه المساعد في المتصفح، مع أدوات التشغيل وحالة المهمة.',
  },
];

export const ARCHITECTURE = [
  {
    id: 'screen',
    title: 'الشاشة ثلاث مناطق',
    body: 'شريط جانبي إلى يمين الصفحة العربية، مساحة محادثة في الوسط، ولوحة كمبيوتر إلى اليسار.',
    page: 2,
  },
  {
    id: 'conversation',
    title: 'من الكتابة إلى الإرسال',
    body: 'حقل واسع بنص إرشادي، مرفق واختصارات وخيار سحابي وميكروفون وزر إرسال، ثم تنبيه مراجعة.',
    page: 5,
  },
  {
    id: 'screen-composer',
    title: 'مشاهدة التنفيذ',
    body: 'تبويب اللوحة وزر إغلاقه وتبويب جديد، سطر مصدر المتصفح، منطقة عرض، تحكّم تشغيل وحالة اكتمال.',
    page: 6,
  },
] as const;

/** شريطا الحالة يظهران في اللقطة، ولا نملك هذه الملفات — المرجع إحالة فقط. */
export const ENVIRONMENT_NOTES = [
  {
    title: 'إطار المتصفح',
    body: 'علامات تبويب وزر جديد، شريط عنوان بالرابط، رجوع وتقدّم وتحديث ومفضلة وأدوات، ثم تصغير وتكبير وإغلاق.',
    page: 7,
  },
  {
    title: 'شريط نظام التشغيل',
    body: 'الطقس وزر البدء ومربع البحث وأيقونات التطبيقات، ثم الاتصال والصوت والطاقة والوقت والتاريخ.',
    page: 7,
  },
] as const;

export const VERDICTS: VerdictRow[] = [
  {
    id: 'derived',
    claim: 'البنية الخماسية للشريط الجانبي، وثلاث مناطق للشاشة، ومخطط حقل الرسالة',
    verdict: 'derived',
    proof: 'مستخلص من صفحات المستند 2–7 بواسطة الأداة، وكل صف في الجرد يحمل صفحته.',
    limits: 'وصف تخطيطي فقط: لا يثبت وجود مكوّنات غير مرسومة، ولا سلوك أي زر عند التفاعل.',
  },
  {
    id: 'quoted',
    claim: 'تسميات قصيرة مثل اسم التفاصيل الحرفي (Quote) وأسماء الصفحات',
    verdict: 'quoted',
    proof: 'اقتباس إحالة أقل من سطر، مع ذكر المصدر (المستند المرقّم في الحزمة).',
    limits: 'ليست مادة لنا: لا تُعاد كتابتها كنصوص واجهة في المنتج، ولا تُستخدم كصورة أو شعار.',
  },
  {
    id: 'nonvisual',
    claim: 'جدول «2000 مكوّن» وما يشبهه',
    verdict: 'nonvisual',
    proof: 'صفحة محدّدة في المستند تعلن أن اللقطة لا تُثبت جدولاً شاملاً؛ الأداة تعيد الجرد 59/70.',
    limits: 'الغياب ليس إثباتاً للعدم: هو فقط خارج نطاق هذه اللقطة.',
  },
];

/** ما يقوله المستند صراحة عن حدود الوصف. */
export const SCOPE_LIMITS = [
  'كل ما في هذا الجرد مرئي في مستند واحد، ولا يُثبت مكوّنات أخرى داخل المنتج.',
  'لا يصف سلوك الأزرار ولا الصفحات بعد تسجيل الدخول والتنقل.',
  'اللوحة اليمنى في النسخة الإنجليزية تظهر على يسار الشاشة العربية — الترتيب يتبع اليمين إلى اليسار في الاتجاه العربي.',
] as const;

/**
 * طبقة «التحديث الحي» — مصدر ثانٍ مستقل عن مستند الـPDF: وقائع منشورة
 * في صفحتين رسميتين حيّتين (إعلان Manus 2.0 وصفحة الأسعار) جُلبتا
 * بتاريخ اللقطة وسُجّلتا في docs/evidence/manus-2-live-capture-2026-12-13.md.
 * طبقة الـPDF أعلاه لم تُلمَس: حارس manus:check يفرض بقاء تقريرها
 * قابلًا لإعادة الإنتاج من المستند بايتًا ببايت.
 */
export interface LiveUpdateRow {
  id: string;
  areaAr: string;
  claimAr: string;
  sourceUrl: string;
}

export const LIVE_UPDATE_CAPTURED_AT = '2026-12-13';
export const LIVE_UPDATE_EVIDENCE =
  'docs/evidence/manus-2-live-capture-2026-12-13.md';

export const LIVE_UPDATE_2026: LiveUpdateRow[] = [
  {
    id: 'cascade',
    areaAr: 'Cascade — محرك الوكلاء',
    claimAr:
      'محرك وكلاء داخلي يجلب القدرات المتخصصة فقط عند حاجة العمل. تدّعي مانوس في إحدى تكويناتها المختبرة: رموز أقل بـ23.2% وزمن أقل بـ28.2% وكلفة أقل بـ32% من نظامها السابق (ادعاء ناشر لا قياس مستقل).',
    sourceUrl: 'https://manus.im/blog/introducing-manus-2-0',
  },
  {
    id: 'cloud-computer',
    areaAr: 'Cloud Computer — حاسوب دائم قابل للشراء',
    claimAr:
      'بيئة مخصصة دائمة تُشترى للمشاريع التي تتجاوز جهازًا واحدًا: خادم لعبة متعددة اللاعبين يبقى حيًّا بعد إغلاق الحاسوب، أو منزل دائم لأتمتة تعمل على مدار الساعة.',
    sourceUrl: 'https://manus.im/blog/introducing-manus-2-0',
  },
  {
    id: 'automations',
    areaAr: 'Automations — أتمتات مشغّلة بحدث',
    claimAr:
      'من مهام مجدولة بوقت محدد فقط إلى سير عمل يبدأ عند حدث في خدمة متصلة: بريد جديد، رسالة Slack، تحديث Notion، حدث تقويم، أو تغيّر أداء إعلاني — بتعليمات في برومبت واحد.',
    sourceUrl: 'https://manus.im/blog/introducing-manus-2-0',
  },
  {
    id: 'studio',
    areaAr: 'Manus Studio — مساحة عمل سطح المكتب',
    claimAr:
      'تطبيق سطح المكتب صار مساحة عمل مشتركة بين الإنسان والوكيل: مستندات وجداول وPDF وشرائح ومواقع وكود وألعاب وفيديو، ولا يجلب إلا القدرات التي يتطلبها المشروع.',
    sourceUrl: 'https://manus.im/blog/introducing-manus-2-0',
  },
  {
    id: 'video-editor',
    areaAr: 'Video Editor وAlchemy',
    claimAr:
      'خط زمني بقطع منفصلة (مقاطع وصور ونص ورسوم متحركة وصوت) تُبدَّل الأغنية أو اللقطة فيها وتُصدَّر دون إعادة توليد كامل؛ ووضع Alchemy يسلّم الإخراج الإبداعي للوكيل (فيديو وكود معًا).',
    sourceUrl: 'https://manus.im/blog/introducing-manus-2-0',
  },
  {
    id: 'game-dev',
    areaAr: 'Game Dev — ألعاب تُنشر وتُلعب جماعيًّا',
    claimAr:
      'بناء لعبة من قالب قابل للعب ثم نشرها برابط، وتحرير العناصر يدويًّا؛ وفي تعدد اللاعبين تُشترى Cloud Computer من داخل التجربة (Configure ← Multiplayer ← Select Cloud Computer ← Buy one).',
    sourceUrl: 'https://manus.im/blog/introducing-manus-2-0',
  },
  {
    id: 'computer-use',
    areaAr: 'Remote Control وComputer Use',
    claimAr:
      'أمر صوتي من الهاتف يجعل مانوس يعمل على حاسوبك في مساحة مرئية مصرّحًا بها (ملفات ومتصفح وتطبيقات معتمدة) وأنت تشاهد الشاشة حيًّا من هاتفك.',
    sourceUrl: 'https://manus.im/blog/introducing-manus-2-0',
  },
  {
    id: 'cue',
    areaAr: 'Cue — وكلاء شخصيون بهوية كاملة',
    claimAr:
      'تطبيق مستقل على الهاتف وسطح المكتب: لكل وكيل بريده وهاتفه ومحفظته وحاسوبه فيصرف داخل ميزانية يضعها المستخدم؛ وفرق وكلاء في محادثة مجموعة واحدة تتوزع العمل. الوصول المبكر مجاني بدعوة.',
    sourceUrl: 'https://manus.im/blog/introducing-manus-2-0',
  },
  {
    id: 'pricing-free',
    areaAr: 'الأسعار الحية — Free',
    claimAr:
      '‏300 نقطة في اليوم على Manus 2.0 Lite، مع 3 مهام متزامنة وأتمتتين — لمهام بحث ومواقع وشرائح بسيطة (من جلب صفحة الأسعار الرسمية).',
    sourceUrl: 'https://manus.im/pricing',
  },
  {
    id: 'pricing-pro',
    areaAr: 'الأسعار الحية — Pro',
    claimAr:
      '‏4,000 نقطة شهريًّا: Manus 2.0 و2.0 Max، وWide Research عبر مئات المصادر، ونطاقات مخصصة للمواقع، وتوليد صور وفيديو متقدم، وManus Flex (أحضر مفاتيحك الخاصة)، و20 مهمة و20 أتمتة.',
    sourceUrl: 'https://manus.im/pricing',
  },
  {
    id: 'pricing-max',
    areaAr: 'الأسعار الحية — Max',
    claimAr:
      '‏40,000 نقطة شهريًّا: كل مزايا Pro إضافة إلى الدفع حسب الاستخدام عند نفاد النقاط، ووصول مبكر للميزات التجريبية، ودعم أولوية.',
    sourceUrl: 'https://manus.im/pricing',
  },
  {
    id: 'pricing-team',
    areaAr: 'الأسعار الحية — فرق ومؤسسات',
    claimAr:
      'قسم Team/Enterprise في صفحة الأسعار الرسمية مع رابط SSO في مركز المساعدة، وروابط تذييل للتكاملات (Slack وMy Browser ووثائق API ومركز الثقة).',
    sourceUrl: 'https://manus.im/pricing',
  },
];

/** حدود طبقة التحديث الحي المعلنة على لسان نفسها. */
export const LIVE_UPDATE_SCOPE = [
  'مصدر حي من صفحتين رسميتين (إعلان Manus 2.0 بتاريخ 28 سبتمبر 2026 وصفحة الأسعار) جُلبتا في 2026-12-13 وسُجلتا في وثيقة اللقطة — طبقة ثانية مستقلة، وطبقة مستند الـPDF وحارس manus:check لم يُلمَسا.',
  'أرقام الدولار في صفحة الأسعار عدادات متحركة لم يظهر منها رقم في النص المسترجَع، فلم تُسجَّل كأرقام أولية في أي صف أعلاه (التغطيات الثانوية تذكر فئات 20/40/200 دولارًا — موسومة ثانوية في اللقطة).',
  'أرقام Cascade توفيرًا (23.2% رموز، 28.2% زمنًا، 32% كلفة) ادعاءات ناشر في «إحدى التكوينات المختبرة» لا قياسات مستقلة، وتُعرض هنا بوصفها ادعاءً منسوبًا.',
  'هذه وقائع تسويقية منشورة لا تجربة منتج: لا تثبت سلوك أي زر بعد تسجيل الدخول، ولا تتجاوز ما أعلنته الصفحتان الرسميتان عند الجلب.',
] as const;

/** مُشتق من الفهرس النصي في المستند: وضع كل مكوّن بحسب صفحته. */
export const PAGE_KINDS = [
  { page: 1, kind: 'غلاف' },
  { page: 2, kind: 'مخطط الشاشة' },
  { page: 3, kind: 'الشريط الجانبي' },
  { page: 4, kind: 'المحادثة' },
  { page: 5, kind: 'حقل الرسالة' },
  { page: 6, kind: 'لوحة الكمبيوتر' },
  { page: 7, kind: 'المتصفح وحدود الوصف' },
] as const;

/**
 * المجموعة الوظيفية لكل معرّف **في تصميم الصفحة**: أي منطقة في الشاشة
 * ينتمي إليها المكوّن. هذه خريطة تصميم لا ادعاء توثيق — والتوثيق يبقى في
 * `page`/`evidence` القادمين من التقرير. المعرّفات الغائبة عن الخريطة
 * تسقط إلى «المحادثة» افتراضياً، والاختبار يثبت أن كل صف له مجموعة معروفة.
 */
export const GROUP_OF: Record<string, string> = {
  // منطقة المحادثة: من عنوان مساحة العمل حتى تنبيه المراجعة.
  conversation: 'conversation',
  logo: 'sidebar',
  search: 'sidebar',
  'sidebar-toggle': 'sidebar',
  'new-task': 'sidebar',
  library: 'sidebar',
  'my-manus': 'sidebar',
  'plugins-skills': 'sidebar',
  automations: 'sidebar',
  computers: 'sidebar',
  explore: 'sidebar',
  websites: 'sidebar',
  slides: 'sidebar',
  video: 'sidebar',
  'new-badge': 'sidebar',
  projects: 'sidebar',
  'new-project': 'sidebar',
  tasks: 'sidebar',
  'task-list': 'sidebar',
  'active-task': 'sidebar',
  'active-highlight': 'sidebar',
  'user-name': 'sidebar',
  account: 'sidebar',
  'account-status': 'sidebar',
  notifications: 'sidebar',
  'weather-icon': 'sidebar',
  'weather-card': 'sidebar',
  'group-title': 'sidebar',
  'workspace-title': 'conversation',
  'workspace-caret': 'conversation',
  'version-select': 'conversation',
  tools: 'conversation',
  share: 'conversation',
  reports: 'conversation',
  'add-tool': 'conversation',
  options: 'conversation',
  'user-bubble': 'conversation',
  'manus-bubble': 'conversation',
  'lite-badge': 'conversation',
  quote: 'conversation',
  copy: 'conversation',
  'quote-new-task': 'conversation',
  'ask-side-chat': 'conversation',
  retry: 'conversation',
  'manus-more': 'conversation',
  rate: 'conversation',
  timestamp: 'conversation',
  'work-time': 'conversation',
  composer: 'conversation',
  attach: 'conversation',
  cloud: 'conversation',
  mic: 'conversation',
  send: 'conversation',
  disclaimer: 'conversation',
  'computer-tab': 'computer',
  'new-tab': 'computer',
  fullscreen: 'computer',
  split: 'computer',
  screen: 'computer',
  play: 'computer',
  progress: 'computer',
  live: 'computer',
  done: 'computer',
  back: 'chrome',
  forward: 'chrome',
  reload: 'chrome',
  'address-bar': 'chrome',
  bookmark: 'chrome',
  'browser-menu': 'chrome',
  minimize: 'chrome',
  maximize: 'chrome',
  close: 'chrome',
  tabstrip: 'chrome',
  'page-title': 'chrome',
  'scrollbar': 'chrome',
  taskbar: 'chrome',
  'os-search': 'chrome',
  'app-launcher': 'chrome',
  'network': 'chrome',
  volume: 'chrome',
  power: 'chrome',
  clock: 'chrome',
  date: 'chrome',
  'desktop-icon': 'chrome',
};

export const GROUP_LABELS: Record<string, string> = {
  sidebar: 'الشريط الجانبي',
  conversation: 'المحادثة وحقل الرسالة',
  computer: 'لوحة الكمبيوتر',
  chrome: 'المتصفح والنظام (إحالة)',
};

export function buildComponentRows(): ComponentRow[] {
  return REPORT.inventory.map((row) => ({
    id: row.id,
    label: row.label,
    group: GROUP_OF[row.id] ?? 'conversation',
    page: row.found_page,
    evidence: row.evidence,
    verified: row.status === 'described',
  }));
}

export const COMPONENT_ROWS = buildComponentRows();
export const VERIFIED_COUNT = COMPONENT_ROWS.filter((row) => row.verified).length;
export const UNVERIFIED_ROWS = COMPONENT_ROWS.filter((row) => !row.verified);

/**
 * ملخّص الاتجاهين في الجدول النهائي: عدد بنود كل نوع في `VERDICTS` هو
 * المصدر الوحيد للعداد المعروض في أعلى الصفحة — لا يُكتب الرقم يدوياً.
 */
export function verifyTally(): { derived: number; quoted: number; nonvisual: number } {
  return {
    derived: VERDICTS.filter((row) => row.verdict === 'derived').length,
    quoted: VERDICTS.filter((row) => row.verdict === 'quoted').length,
    nonvisual: VERDICTS.filter((row) => row.verdict === 'nonvisual').length,
  };
}

export function rowsByGroup(): { group: string; label: string; rows: ComponentRow[] }[] {
  return Object.entries(GROUP_LABELS).map(([group, label]) => ({
    group,
    label,
    rows: COMPONENT_ROWS.filter((row) => row.group === group),
  }));
}

/**
 * ما يُنزَّل عند الضغط على «تنزيل نسخة قابلة للمراجعة»: مستند HTML صغير
 * مبنيّ من نفس البيانات أعلاه. UTF-8، RTL، بلا أي أصل خارجي (لا CSS ولا JS
 * ولا صور) فلا يحتاج شبكة ولا يفتح سطحاً جديداً.
 */
export function buildExportDocument(): string {
  const esc = (value: string) =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const pages = REPORT.pages
    .map(
      (page) =>
        `<tr><td>${page.index}</td><td>${esc(page.heading)}</td><td>${page.chars}</td><td>${page.draw_ops}</td></tr>`
    )
    .join('');
  const components = COMPONENT_ROWS.map(
    (row) =>
      `<tr><td>${esc(row.label)}</td><td>${esc(GROUP_LABELS[row.group] ?? row.group)}</td><td>${
        row.verified ? `ص ${row.page}` : 'غير متحقَّق'
      }</td></tr>`
  ).join('');
  return [
    '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">',
    '<title>جولة Manus — نسخة للمراجعة</title>',
    '<style>body{font-family:system-ui,sans-serif;max-width:52rem;margin:2rem auto;padding:0 1rem;color:#182230;line-height:1.8}table{border-collapse:collapse;width:100%;margin:1rem 0}td,th{border:1px solid #cbd5e1;padding:.4rem .6rem;text-align:right;font-size:.9rem}th{background:#f1f5f9}.tag{display:inline-block;border:1px solid #94a3b8;border-radius:999px;padding:0 .5rem;font-size:.75rem}</style>',
    '</head><body>',
    '<h1>جولة في واجهة Manus — نسخة قابلة للمراجعة</h1>',
    `<p class="tag">المصدر: ${esc(SOURCE_PDF)} · أداة: tools/manus_pdf_inventory.py</p>`,
    `<p>صفحات: ${REPORT.totals.pages} · محارف مستخرجة: ${REPORT.totals.chars} · صور مضمّنة: ${REPORT.totals.images} · حارس النقل: ${esc(REPORT.scope_audit.verdict)}</p>`,
    '<h2>فهرس الصفحات</h2>',
    `<table><thead><tr><th>#</th><th>عنوان الصفحة</th><th>محارف</th><th>عمليات رسم</th></tr></thead><tbody>${pages}</tbody></table>`,
    `<h2>المكوّنات (${VERIFIED_COUNT}/${COMPONENT_ROWS.length} لها دليل نصي)</h2>`,
    `<table><thead><tr><th>المكوّن</th><th>المجموعة</th><th>الدليل</th></tr></thead><tbody>${components}</tbody></table>`,
    '<h2>الحدود</h2><ul>',
    ...SCOPE_LIMITS.map((line) => `<li>${esc(line)}</li>`),
    '</ul>',
    '<p>هذا الملف مُنشأ آلياً من بيانات التقرير؛ لا يحتوي نصاً منقولاً من لقطة طرف ثالث ولا صوراً.</p>',
    '</body></html>',
  ].join('\n');
}

/** اختيار «المستند كما هو»: أعلى درجة (محارف + 2×رسم) — نفس قاعدة الأداة. */
export function pickDocumentPage(
  pages: { index: number; chars: number; draw_ops: number }[]
): number {
  if (pages.length === 0) return 1;
  let best = pages[0];
  let bestScore = best.chars + 2 * best.draw_ops;
  for (const page of pages.slice(1)) {
    const score = page.chars + 2 * page.draw_ops;
    if (score > bestScore) {
      best = page;
      bestScore = score;
    }
  }
  return best.index;
}
