import { describe, expect, it } from 'vitest';

import {
  CACHE_SIMILARITY_THRESHOLD,
  EMBEDDING_DIMENSIONS,
  ActiveMemoryStore,
  computeLocalEmbedding,
  cosineSimilarity,
  isSemanticMatch,
  lightStemWord,
  normalizeForEmbedding,
} from '@/lib/semanticMemory';

const sim = (a: string, b: string) => cosineSimilarity(computeLocalEmbedding(a), computeLocalEmbedding(b));

describe('التضمين المحلي — تطبيع عربي حتمي', () => {
  it('يوحّد التشكيل والتطويل وصور الألف والتاء المربوطة', () => {
    expect(normalizeForEmbedding('كَيْفَ أَبْنِي مَوْقِعاً؟')).toBe('كيف ابني موقعا');
    expect(normalizeForEmbedding('إِنَّ الْبَرْنَامَجَ جَاهِزٌ')).toBe('ان البرنامج جاهز');
    expect(normalizeForEmbedding('مصطفى')).toBe('مصطفي');
    expect(normalizeForEmbedding('مدرسة')).toBe('مدرسه');
  });

  it('يوحّد الأرقام العربية-الهندية وعلامات الترقيم والمسافات', () => {
    expect(normalizeForEmbedding('عندي ٣ ملفات')).toBe('عندي 3 ملفات');
    expect(normalizeForEmbedding('Hello,   World!!')).toBe('hello world');
  });

  it('تجذيع خفيف: «ال» واللواحق الشائعة بلا مساس باللاتينية', () => {
    expect(lightStemWord('الموقع')).toBe('موقع');
    expect(lightStemWord('موقعاً'.replace('ً', ''))).toBe('موقع');
    expect(lightStemWord('وكتاب')).toBe('كتاب');
    expect(lightStemWord('المشاريع')).toBe('مشاريع');
    // الكلمات القصيرة واللاتينية لا تُمس:
    expect(lightStemWord('بيت')).toBe('بيت');
    expect(lightStemWord('landing')).toBe('landing');
    expect(lightStemWord('pages')).toBe('pages');
  });
});

describe('computeLocalEmbedding — 128 بُعداً مُطبَّع L2', () => {
  it('الطول والأبعاد والتطبيع صحيحة', () => {
    const vector = computeLocalEmbedding('كيف أبني موقع الكتروني احترافي');
    expect(vector).toHaveLength(EMBEDDING_DIMENSIONS);
    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
    expect(norm).toBeCloseTo(1, 6);
  });

  it('حتمي: نفس النص ⟵ نفس المتجه تماماً (بلا عشوائية)', () => {
    const a = computeLocalEmbedding('اشرح لي الفرق بين الكاش والذاكرة');
    const b = computeLocalEmbedding('اشرح لي الفرق بين الكاش والذاكرة');
    expect(a).toEqual(b);
  });

  it('النص الفارغ أو غير الحرفي يعيد أصفاراً (لا NaN)', () => {
    const zero = computeLocalEmbedding('   !!!   ');
    expect(zero).toHaveLength(EMBEDDING_DIMENSIONS);
    expect(zero.every((v) => v === 0)).toBe(true);
    expect(cosineSimilarity(zero, zero)).toBe(0);
  });
});

describe('cosineSimilarity — حراسة الأبعاد والقيم الصفرية', () => {
  it('نفس المتجه = 1، والمتجهات المتعامدة = 0', () => {
    const v = computeLocalEmbedding('مرحبا بالعالم');
    expect(cosineSimilarity(v, v)).toBeCloseTo(1, 10);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
  });

  it('اختلاف الأبعاد أو الصفر يعيد 0 بلا NaN', () => {
    expect(cosineSimilarity([1, 2], [1, 2, 3])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
    expect(Number.isNaN(cosineSimilarity([0, 0], [1, 1]))).toBe(false);
  });
});

describe('دقة التضمين العربي/الإنجليزي (قياسات مثبَّتة)', () => {
  it('الفروق الشكلية فقط ⟵ تطابق شبه تام (يخدمه الكاش)', () => {
    expect(sim('كَيْفَ أَبْنِي مَوْقِعاً؟', 'كيف ابني موقعا')).toBeGreaterThan(0.99);
    expect(sim('كيف أبني موقع الكتروني', 'كيف أبني موقع الكتروني')).toBeCloseTo(1, 10);
    expect(sim('How do I build a landing page?', 'how do i build a landing page')).toBeCloseTo(1, 10);
  });

  it('إعادة صياغة خفيفة تبقى تحت العتبة عمداً (لا نخمّن)', () => {
    const paraphrase = sim('كيف أبني موقع الكتروني', 'كيف ابني موقعا الكترونيا');
    expect(paraphrase).toBeGreaterThan(0.7); // تشابه معتبر
    expect(paraphrase).toBeLessThan(CACHE_SIMILARITY_THRESHOLD); // لكنه لا يُخدَم من الكاش
  });

  it('مواضيع مختلفة ⟵ تشابه منخفض', () => {
    expect(sim('كيف أبني موقع الكتروني', 'ما هو الطقس في القاهرة اليوم')).toBeLessThan(0.3);
    expect(sim('how do i build a landing page', 'explain quantum tunneling in solids')).toBeLessThan(0.35);
  });

  it('عبارات خطرة (كلمة مفتاحية مختلفة) تبقى دون العتبة — لا إجابة خاطئة', () => {
    const dangerous = [
      ['build a landing page', 'delete a landing page'],
      ['احذف كل الملفات', 'احذف بعض الملفات'],
      ['اشرح الاغلاقات في جافاسكريبت', 'اشرح الوعود في جافاسكريبت'],
      ['كيف أبني موقع الكتروني احترافي', 'كيف أحذف موقع الكتروني احترافي'],
    ];
    for (const [a, b] of dangerous) {
      expect(sim(a, b), `${a} ⟷ ${b}`).toBeLessThan(CACHE_SIMILARITY_THRESHOLD);
    }
  });

  it('isSemanticMatch يطبّق العتبة الصارمة 0.92', () => {
    expect(CACHE_SIMILARITY_THRESHOLD).toBe(0.92);
    const base = computeLocalEmbedding('كيف أبني موقع الكتروني');
    // نفس الكلمات بفروق شكلية فقط ⟵ مطابقة:
    expect(isSemanticMatch(base, computeLocalEmbedding('كَيْفَ أَبْنِي مَوْقِعَ الكتروني؟'))).toBe(true);
    expect(isSemanticMatch(base, computeLocalEmbedding('ما هو الطقس في القاهرة'))).toBe(false);
  });
});

describe('ActiveMemoryStore — حسم التعارضات والاسترجاع النشط بسقف < 350 حرفاً', () => {
  it('حسم تعارض القرارات: القرار الأحدث ينسخ القديم، واسترجاع النشط فقط بنسبة 100% وبصفر تسريب', () => {
    const store = new ActiveMemoryStore();

    store.addEntry({
      id: 'dec-1',
      topic: 'theme_color',
      content: 'اعتمدنا اللون الأزرق الأولي #2563eb لجميع عناصر النظام',
      timestamp: 1000,
    });

    // قرار أحدث ينسخ ويلغي القرار القديم
    store.addEntry({
      id: 'dec-2',
      topic: 'theme_color',
      content: 'إلغاء الأزرق نهائياً؛ القرار المعتمد هو اللون الأخضر #10b981 فقط',
      timestamp: 2000,
      supersedesId: 'dec-1',
    });

    const old = store.getEntry('dec-1');
    const fresh = store.getEntry('dec-2');
    expect(old?.status).toBe('superseded');
    expect(fresh?.status).toBe('active');

    const result = store.recallActiveContext('ما هو اللون المعتمد لواجهة التطبيق في القرارات؟', {
      maxContextChars: 350,
    });

    expect(result.activeCount).toBe(1);
    expect(result.supersededFiltered).toBe(1);
    expect(result.leakDetected).toBe(false);
    expect(result.recallAccuracy).toBe(1.0);
    expect(result.contextPayload).toContain('#10b981');
    expect(result.contextPayload).not.toContain('#2563eb');
    expect(result.contextChars).toBeLessThan(350);
  });

  it('الاسترجاع وسط الضوضاء (Needle in a Haystack): استخراج القرار النشط من بين 16 رسالة ضوضاء بسقف صارم < 350 حرفاً', () => {
    const store = new ActiveMemoryStore();

    // ضخ 16 قراراً ورسالة عشوائية في مواضيع مختلفة لتكوين بيئة ضوضاء كبيرة
    const noiseTopics = [
      ['database_provider', 'استخدام PostgreSQL على Supabase مع تفعيل RLS'],
      ['cache_layer', 'اعتماد Upstash Redis للحدود السريعة'],
      ['auth_strategy', 'دعم مصادقة الجلسات مع تشفير التوكن'],
      ['css_tooling', 'الاعتماد على Tailwind CSS و PostCSS'],
      ['node_runtime', 'التشغيل على بيئة Node v24 LTS الصارمة'],
      ['deployment_target', 'النشر التلقائي عبر خوادم Vercel Serverless'],
      ['offline_queue', 'معالجة الطوابير عبر مسار queue/drain'],
      ['audit_log', 'تسجيل العمليات الحساسة في جدول التدقيق المستقل'],
      ['font_family', 'استخدام خط Cairo لدعم العربية الأصيلة'],
      ['motion_effects', 'تقليل الحركات للمستخدمين مع prefers-reduced-motion'],
      ['backup_policy', 'أخذ نسخ احتياطية يومية غير قابلة للتعديل'],
      ['api_version', 'تثبيت إصدار v1 لواجهات برمجة التطبيقات'],
      ['csp_header', 'منع تنفيذ السكربتات المضمنة غير المصرح بها'],
      ['csrf_protection', 'التحقق من ترويسة x-csrf-token في كل طلب'],
      ['timeout_limit', 'سقف مهلة الطلبات 12 ثانية كحد أقصى'],
      ['model_fallback', 'التحويل التلقائي لمزود بديل عند تعطل الأساسي'],
    ];

    let t = 100;
    for (const [topic, content] of noiseTopics) {
      store.addEntry({
        id: `noise-${topic}`,
        topic,
        content,
        timestamp: t++,
      });
    }

    // إدراج القرار المستهدف (الإبرة في كومة القش)
    store.addEntry({
      id: 'needle-decision',
      topic: 'theme_color',
      content: 'القرار الحاسم للمظهر: اللون الأخضر الزمردي #10b981 فقط لا غير',
      timestamp: 2000,
    });

    expect(store.getAllEntries().length).toBe(17);

    // استعلام دقيق عن لون المظهر
    const result = store.recallActiveContext('ما هو لون المظهر المعتمد في القرارات؟', {
      maxContextChars: 350,
      maxItems: 3,
    });

    expect(result.recalled.some((e) => e.topic === 'theme_color')).toBe(true);
    expect(result.contextPayload).toContain('#10b981');
    expect(result.contextChars).toBeLessThan(350);
    expect(result.leakDetected).toBe(false);
    expect(result.recallAccuracy).toBe(1.0);
  });
});
