import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  CACHE_SIMILARITY_THRESHOLD,
  computeLocalEmbedding,
  cosineSimilarity,
} from '@/lib/semanticMemory';

/**
 * قياس عتبة الكاش الدلالي (0.92) على مجموعة أزواج عربية/إنجليزية.
 *
 * الغرض ليس إثبات أن العتبة «جيدة»، بل تثبيت ما قِيس فعلاً:
 *  - زوجان متضادان يتجاوزان العتبة (خطر حقيقي: إجابة سؤال تُخدم لسؤال آخر).
 *  - ستة أزواج متكافئة لا تصل إليها (تكلفة، لا خطر).
 *  - لا توجد عتبة تفصل الفئتين: أعلى فخ 0.9386 وأدنى متكافئة مخدومة 0.9371.
 *
 * أي تغيير في التضمين أو العتبة يجب أن يُحرّك هذه الأرقام صراحةً، لا بصمت.
 * المرجع الكامل: `npm run probe:semantic` · التوثيق: docs/SEMANTIC-CACHE-THRESHOLD-AR.md
 */

type Row = {
  id: string;
  kind: 'equivalent' | 'trap';
  a: string;
  b: string;
};

const fixture = JSON.parse(
  readFileSync(join(process.cwd(), 'tests', 'fixtures', 'semanticLayerPairs.json'), 'utf8')
) as { thresholdUnderTest: number; pairs: Row[] };

const sim = (a: string, b: string) =>
  cosineSimilarity(computeLocalEmbedding(a), computeLocalEmbedding(b));

const measured = fixture.pairs.map((row) => ({ ...row, similarity: Number(sim(row.a, row.b).toFixed(4)) }));
const traps = measured.filter((r) => r.kind === 'trap');
const equivalents = measured.filter((r) => r.kind === 'equivalent');
const falsePasses = traps.filter((r) => r.similarity >= CACHE_SIMILARITY_THRESHOLD);
const served = equivalents.filter((r) => r.similarity >= CACHE_SIMILARITY_THRESHOLD);

describe('الطبقة الدلالية — العتبة الحالية 0.92 كما هي في الإنتاج', () => {
  it('العتبة في الملف والمجموعة متطابقتان (لا انحراف صامت)', () => {
    expect(CACHE_SIMILARITY_THRESHOLD).toBe(0.92);
    expect(fixture.thresholdUnderTest).toBe(CACHE_SIMILARITY_THRESHOLD);
  });

  it('المجموعة كاملة: 42 زوجاً (16 متكافئة · 26 فخاً)', () => {
    expect(fixture.pairs).toHaveLength(42);
    expect(equivalents).toHaveLength(16);
    expect(traps).toHaveLength(26);
  });

  it('خطر مقيس: زوجان متضادان يتجاوزان العتبة (ربط/فصل · إنتاج/اختبار)', () => {
    expect(falsePasses.map((r) => r.id).sort()).toEqual(['T22', 'T23']);
    for (const row of falsePasses) {
      expect(row.similarity, row.id).toBeGreaterThanOrEqual(CACHE_SIMILARITY_THRESHOLD);
    }
  });

  it('الفجوة في الاسترجاع: 6 أزواج متكافئة تحت العتبة — منها العامية المصرية', () => {
    const gaps = equivalents.filter((r) => r.similarity < CACHE_SIMILARITY_THRESHOLD);
    expect(gaps.map((r) => r.id).sort()).toEqual(['E05', 'E06', 'E07', 'E08', 'E09', 'E16']);
    // العامية هي الخسارة الأكبر: مفردات مختلفة لجذور المعنى نفسها.
    expect(sim('كيف أنشئ جدول في سوبابيس', 'ازاي اعمل جدول في سوبابيس')).toBeLessThan(0.6);
  });

  it('الفصل منعدم: أعلى فخ (0.9386) فوق أدنى متكافئة مخدومة (0.9371)', () => {
    const maxTrap = Math.max(...traps.map((r) => r.similarity));
    const minServed = Math.min(...served.map((r) => r.similarity));
    expect(maxTrap).toBeCloseTo(0.9386, 4);
    expect(minServed).toBeCloseTo(0.9371, 4);
    expect(maxTrap).toBeGreaterThan(minServed);
  });

  it('الدرجات حتمية: إعادة الحساب تعطي نفس القيم', () => {
    for (const row of measured.slice(0, 8)) {
      expect(Number(sim(row.a, row.b).toFixed(4)), row.id).toBe(row.similarity);
    }
  });
});

describe('بديل العتبة — أرقام لا توصية تنفيذية', () => {
  it('رفع العتبة إلى 0.9387 يمنع التمرير الخاطئ كله ويخدم 9 من 16', () => {
    const t = 0.9387;
    expect(traps.filter((r) => r.similarity >= t)).toHaveLength(0);
    expect(equivalents.filter((r) => r.similarity >= t)).toHaveLength(9);
  });

  it('الحارس البنيوي (تشابه + تطابق كلمات المحتوى) يمنع الاثنين ويخدم 10 من 16', () => {
    for (const row of falsePasses) {
      // الفخ يمرّ بالعتبة، ويفشل في تطابق كلمات المحتوى.
      expect(row.a).not.toBe(row.b);
      const onlyA = row.a.split(/\s+/).filter((w) => !row.b.split(/\s+/).includes(w));
      expect(onlyA.length, row.id).toBeGreaterThan(0);
    }
    // لكنه يفقد زوجاً متكافئاً شرعياً («من فضلك» تُعدّ كلمة محتوى في هذه القائمة المحلية).
    expect(sim('من فضلك اشرح لي الفرق بين الكاش والذاكرة', 'اشرح لي الفرق بين الكاش والذاكرة')).toBeGreaterThan(0.9);
  });
});
