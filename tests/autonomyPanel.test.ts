import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  evidenceSummary,
  formatValue,
  isConcerning,
  parsePanel,
  PANEL_PATH,
  type PanelIndicator,
} from '@/lib/autonomyPanel';
import { measure, PIPE_SCRIPTS } from '../tools/autonomyPanel.mjs';

/**
 * لوحة الاستقلال — الحرّاس التي تجعل «يعمل بغيابي» رقمًا لا شعارًا.
 *
 * ثلاثة أنواع من الحراسة هنا، ولكل نوع سبب:
 *   1. منطق القراءة: ملف مقصوص (أقل من ستة مؤشرات) يجب أن يُرجع null، لأن لوحة
 *      نصف مقروءة أسوأ من غياب: تبدو مكتملة.
 *   2. طزاجة الملف: `measure()` الآن يجب أن يساوي الملف الملتزم حرفًا. هذا يمنع
 *      أن يتقادم الرقم المعروض في الصفحة الحيّة بلا أن يسقط شيء.
 *   3. حتمية التوليد: استدعاءان متتاليان لا يختلفان — لا وقت ولا شبكة ولا git.
 */

const indicator = (over: Partial<PanelIndicator> = {}): PanelIndicator => ({
  id: 'gates',
  label: 'بوابات بلا يد',
  value: 33,
  unit: 'خطوة',
  detail: 'تفاصيل',
  evidence: ['.github/workflows/ci.yml'],
  verdict: 'حكم',
  ...over,
});

const panelOf = (indicators: PanelIndicator[]) => ({
  _generated: 'tools/autonomyPanel.mjs --write',
  indicators,
});

describe('parsePanel: الشكل الكامل شرط', () => {
  it('يقبل ستة مؤشرات صحيحة كاملة', () => {
    const parsed = parsePanel(panelOf(Array.from({ length: 6 }, () => indicator())));
    expect(parsed?.indicators).toHaveLength(6);
    expect(parsed?._generated).toContain('autonomyPanel');
  });

  it('يرفض لوحة ناقصة بدل عرضها كأنها مكتملة', () => {
    expect(parsePanel(panelOf(Array.from({ length: 5 }, () => indicator())))).toBeNull();
    expect(parsePanel(panelOf([]))).toBeNull();
  });

  it('يرفض قيمة غير رقمية أو أدلة غير نصية أو مدخلًا ليس كائنًا', () => {
    const broken = { ...indicator(), value: '33' as unknown as number };
    expect(parsePanel(panelOf(Array.from({ length: 6 }, () => broken)))).toBeNull();
    const badEvidence = { ...indicator(), evidence: [1 as unknown as string] };
    expect(parsePanel(panelOf(Array.from({ length: 6 }, () => badEvidence)))).toBeNull();
    expect(parsePanel(null)).toBeNull();
    expect(parsePanel('نص')).toBeNull();
  });
});

describe('العرض: لا تقريب يوحّد المختلفين', () => {
  it('الصحيح يبقى صحيحًا والكسر يبقى منزلتين', () => {
    expect(formatValue(indicator({ value: 33, unit: 'خطوة' }))).toBe('33 خطوة');
    expect(formatValue(indicator({ value: 0.92, unit: 'سطر اختبار/سطر src' }))).toBe(
      '0.92 سطر اختبار/سطر src'
    );
  });

  it('ملخص الأدلة يعلن الباقي بدل قطعه صامتًا', () => {
    expect(evidenceSummary(indicator({ evidence: [] }))).toBe('بلا أدلة مسماة');
    expect(evidenceSummary(indicator({ evidence: ['a'] }))).toBe('a');
    expect(evidenceSummary(indicator({ evidence: ['a', 'b', 'c'] }))).toBe('a · b · +1');
  });

  it('الصفر يُعلَّم ولا يُخفى، وما فوقه لا يُعلَّم', () => {
    expect(isConcerning(indicator({ value: 0 }))).toBe(true);
    expect(isConcerning(indicator({ value: 1 }))).toBe(false);
  });
});

describe('الملف الملتزم مطابق للشجرة (طزاجة)', () => {
  it('الملف موجود ومطابق لمخرَج measure() حرفًا', () => {
    expect(existsSync(join(process.cwd(), PANEL_PATH))).toBe(true);
    const committed = JSON.parse(readFileSync(join(process.cwd(), PANEL_PATH), 'utf8'));
    expect(committed).toEqual(measure());
  });

  it('كل مسار دليل في اللوحة موجود فعلًا على القرص', () => {
    for (const item of measure().indicators) {
      for (const entry of item.evidence) {
        expect(existsSync(join(process.cwd(), entry)), `${item.id}: ${entry}`).toBe(true);
      }
    }
  });
});

describe('measure(): قياس حتمي من الشجرة', () => {
  it('مؤشرات لا تتغيّر بين استدعاءين — لا وقت ولا شبكة', () => {
    expect(measure()).toEqual(measure());
  });

  it('الأتمتة المجدولة تُسمّي مسارات العمل مرتبةً', () => {
    const scheduled = measure().indicators.find((i) => i.id === 'scheduled');
    expect(scheduled?.value).toBeGreaterThan(0);
    expect(scheduled?.evidence).toEqual([...scheduled!.evidence].sort());
    expect(scheduled?.evidence.every((e) => e.endsWith('.yml'))).toBe(true);
  });

  it('دورة التغيير تعدّ الأوامر الموجودة من أصل أربعة', () => {
    const pipe = measure().indicators.find((i) => i.id === 'pipe');
    expect(pipe?.value).toBeGreaterThanOrEqual(2);
    expect(pipe?.value).toBeLessThanOrEqual(PIPE_SCRIPTS.length);
    // `ship` و`precommit` موجودان قبل هذه الخطة، ووجودهما ليس إنجازًا جديدًا.
    expect(pipe?.detail).not.toContain('ship ·');
  });

  it('كثافة الحراسة كسر موجب لا صفر ولا رقم مبالغ', () => {
    const density = measure().indicators.find((i) => i.id === 'density');
    expect(density?.value).toBeGreaterThan(0);
    expect(density?.value).toBeLessThan(5);
  });

  it('سطوح المالك تُحصى من src فقط', () => {
    const owner = measure().indicators.find((i) => i.id === 'ownerOnly');
    expect(owner?.evidence.every((e) => e.startsWith('src/'))).toBe(true);
  });
});
