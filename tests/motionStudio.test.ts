import { describe, it, expect } from 'vitest';
import {
  MOTION_MAX_MS,
  MOTION_MIN_MS,
  MOTION_PRESETS,
  clampDuration,
  matchMotionPreset,
  renderMotionSnippet,
} from '../src/lib/motionPresets';
import {
  MOTION_STUDIO_TEMPLATES,
  buildMotionStudioTemplates,
  matchMotionTemplate,
} from '../src/lib/templates/motionStudio';
import { detectIntent } from '../src/lib/agentEngine';
import { bundlePreviewHtml } from '../src/lib/previewBundle';
import type { WorkspaceFile } from '../src/types/arena';

/**
 * عقد «استوديو الموشن». الاختبارات هنا ليست ذوقًا جماليًا: تقيس ثلاثة أشياء
 * قابلة للفشل — أن الكتالوج مغلق ومتّسق، أن الاختيار حتمي لا عشوائي، وأن
 * القالب يعمل داخل المعاينة المعزولة **بلا شبكة**.
 */

const filesOf = (t: { html: string; css: string; js: string }): WorkspaceFile[] => [
  { path: 'index.html', language: 'html', content: t.html },
  { path: 'styles.css', language: 'css', content: t.css },
  { path: 'app.js', language: 'javascript', content: t.js },
] as WorkspaceFile[];

describe('كتالوج الموشن — عقد مغلق ومتّسق', () => {
  it('عشر حركات، بمعرّفات فريدة', () => {
    expect(MOTION_PRESETS).toHaveLength(10);
    expect(new Set(MOTION_PRESETS.map((p) => p.id)).size).toBe(10);
  });

  it('كل حركة لها بديل صريح لتقليل الحركة', () => {
    // الموشن بلا بديل يفصل ذوي prefers-reduced-motion عن المحتوى. العقد
    // يجعله إلزاميًا، وهذا الاختبار يمنع إضافة قالب ناقص لاحقًا.
    for (const preset of MOTION_PRESETS) {
      expect(['static', 'instant', 'opacity-only']).toContain(preset.reduced);
    }
  });

  it('كل مدة داخل النطاق المعلن', () => {
    for (const preset of MOTION_PRESETS) {
      expect(preset.durationMs).toBeGreaterThanOrEqual(MOTION_MIN_MS);
      expect(preset.durationMs).toBeLessThanOrEqual(MOTION_MAX_MS);
    }
  });

  it('القصّ يمنع المدد الشاذة في الاتجاهين', () => {
    expect(clampDuration(5)).toBe(MOTION_MIN_MS);
    expect(clampDuration(99_000)).toBe(MOTION_MAX_MS);
    expect(clampDuration(Number.NaN)).toBeGreaterThan(0);
    expect(clampDuration(420)).toBe(420);
  });
});

describe('الاختيار من النصّ — حتمي، لا تخمين', () => {
  it('يفهم العربية والإنجليزية', () => {
    expect(matchMotionPreset('اعمل أنيميشن كتابة حرفية')?.id).toBe('typewriter');
    expect(matchMotionPreset('add a count up counter')?.id).toBe('count-up');
    expect(matchMotionPreset('ظهور صاعد للبطاقة')?.id).toBe('fade-rise');
  });

  it('لا يطابق داخل كلمة أخرى', () => {
    // `scale` داخل `scale-model` و`عد` داخل `معدات` كانت ستختار قالبًا لم يُطلب.
    expect(matchMotionPreset('build a scale-model of the plant')).toBeNull();
    expect(matchMotionPreset('راجع المعدات')).toBeNull();
  });

  it('يطابق على حدود الكلمات العربية', () => {
    expect(matchMotionPreset('محتاج حركة نبض')?.id).toBe('pulse-ring');
  });

  it('يعيد null حين لا يوجد قالب مطابق بدل اختيار عشوائي', () => {
    expect(matchMotionPreset('اكتب تقريرًا عن المبيعات')).toBeNull();
  });

  it('طلب بلا قالب صريح يحصل على القالب الافتراضي لا على خطأ', () => {
    expect(matchMotionTemplate('اعمل حاجة حلوة').id).toBe('cards');
    expect(matchMotionTemplate('عداد تنازلي').id).toBe('countdown');
    expect(matchMotionTemplate('عناوين كبيرة').id).toBe('titles');
  });
});

describe('المقتطف المولَّد — CSS سليم ومحصّن', () => {
  it('يحتوي المدة والتخفيف والبديل', () => {
    const preset = MOTION_PRESETS.find((p) => p.id === 'stagger-cards')!;
    const css = renderMotionSnippet(preset, '.x');
    expect(css).toContain('520ms');
    expect(css).toContain(preset.easing);
    expect(css).toContain('prefers-reduced-motion: reduce');
    expect(css).toContain('animation: none');
  });

  it('يُعطّل أي محاولة حقن عبر المحدّد', () => {
    // تمرير نصّ خام إلى CSS من مدخل مستخدم هو كيف تُصنع ورقة أنماط تنفّذ ما
    // لا يريده صاحبها.
    const css = renderMotionSnippet(MOTION_PRESETS[0], 'body{}:root{--x:1}');
    expect(css).not.toContain('body{}:root');
    expect(css).toContain('body:root');
  });

  it('كل قالب في الكتالوج يولّد keyframes مطابقة لمعرّفه', () => {
    for (const preset of MOTION_PRESETS) {
      const css = renderMotionSnippet(preset);
      expect(css).toContain(`@keyframes ${preset.id}-anim`);
    }
  });
});

describe('القوالب الثلاثة داخل المعاينة المعزولة', () => {
  it('ثلاثة قوالب فقط، وكلها مربوطة بقالب حركي معلن', () => {
    expect(MOTION_STUDIO_TEMPLATES).toHaveLength(3);
    for (const t of MOTION_STUDIO_TEMPLATES) {
      expect(MOTION_PRESETS.some((p) => p.id === t.preset.id)).toBe(true);
    }
  });

  it('كل قالب يبني ملفات ثلاث يعرفها مسار المعاينة', () => {
    for (const t of MOTION_STUDIO_TEMPLATES) {
      const built = buildMotionStudioTemplates(t.id);
      expect(built.html).toContain('index.html'.length ? '<!DOCTYPE html>' : '');
      expect(built.html).toContain('styles.css');
      expect(built.html).toContain('app.js');
      expect(built.css).toContain(t.preset.id);
      expect(built.template.id).toBe(t.id);
    }
  });

  it('القالب المبني يحترم prefers-reduced-motion في CSS وفي JS', () => {
    const built = buildMotionStudioTemplates('cards');
    expect(built.css).toContain('prefers-reduced-motion: reduce');
    expect(built.js).toContain('prefers-reduced-motion: reduce');
  });

  it('العدّاد يقرأ الرقم من data- لا من نصّ ثابت', () => {
    const built = buildMotionStudioTemplates('countdown');
    expect(built.html).toContain('data-to="42"');
    expect(built.js).toContain("getAttribute('data-to')");
  });

  it('المعاينة المعزولة: صفر شبكة، والحركة تعمل بـCSS فقط', () => {
    const built = buildMotionStudioTemplates('titles');
    const doc = bundlePreviewHtml(filesOf(built));
    // الحارس الشبكي للمعاينة: CSP يمنع أي connect/script خارجي.
    expect(doc).toContain("connect-src 'none'");
    expect(doc).toContain("default-src 'none'");
    // لا طلبات شبكة في كود القالب نفسه.
    for (const forbidden of ['fetch(', 'XMLHttpRequest', 'WebSocket', 'import(']) {
      expect(built.js).not.toContain(forbidden);
    }
  });
});

describe('النية: الطلب يصل إلى مسار الموشن', () => {
  it.each([
    'اعمل أنيميشن للبطاقات',
    'محتاج حركة انتقال ناعمة',
    'add a motion animation to the hero',
    'اعمل transition للصفحة',
  ])('«%s» ⇒ motion', (prompt) => {
    expect(detectIntent(prompt)).toBe('motion');
  });

  it('المزامنة وغيرها لا تُسرق إلى الموشن', () => {
    expect(detectIntent('زامن الجلسة مع السحابة')).not.toBe('motion');
    expect(detectIntent('اعمل لوحة تحليلات')).toBe('dashboard');
  });
});
