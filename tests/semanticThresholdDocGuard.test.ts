import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

/**
 * حارس المستند الثالث: `docs/SEMANTIC-CACHE-THRESHOLD-AR.md`.
 *
 * الفرق عن حارس L3: هذا المستند يحمل **42 رقم تشابه**، ومصدر الحقيقة ليس
 * دالة نادِها من الاختبار، بل مسبار مستقل (`npm run probe:semantic`) يستهلك
 * نفس كود الإنتاج. فالاختبار يشغّل المسبار ويقارن كل رقم منشور بالقياس الحقيقي.
 *
 * السبب: عند أول تطبيق لهذا الحارس كانت ثلاثة أرقام خاطئة في المستند —
 * `5/16` بدل `6/16` عند العتبة 0.99، و«ثلاثة أجزاء من الألف» لفرق هو `0.0187`.
 * لا شيء كان سيكشفها: المستند يبدو متسقًا لأنه يكرر رقمه الخاطئ في ثلاثة مواضع.
 */

const DOC = resolve(__dirname, '../docs/SEMANTIC-CACHE-THRESHOLD-AR.md');

type SweepPoint = { threshold: number; falsePasses: number; equivalentsServed: number };
type Probe = {
  counts: { pairs: number; equivalent: number; trap: number };
  separation: { maxTrap: number; minEquivalentServed: number };
  atCurrentThreshold: {
    falsePasses: { id: string; similarity: number }[];
    recallGaps: { id: string; similarity: number }[];
    equivalentsServed: number;
  };
  thresholdSweep: SweepPoint[];
  bestThresholdWithoutFalsePass: SweepPoint & { threshold: number };
  rows: { id: string; kind: string; similarity: number }[];
};

function runProbe(): { probe: Probe; gateLine: string } {
  // `--baseline` يُفعّل وضع البوابة صراحةً. بدونه يخرج المسبار بـ `2` حين
  // يجد فخاخاً مخدومة — وهذا سلوكه المقصود (رمز «ثقب في القياس»)، لا خطأ.
  // استدعاؤه بلا البوابة داخل اختبار كان يجعل الاختبار يسقط على قياس سليم.
  const baseline = resolve(__dirname, '../tests/fixtures/semanticLayerBaseline.json');
  const raw = execFileSync(
    'npm',
    ['run', 'probe:semantic', '--silent', '--', '--json', '--baseline', baseline],
    { encoding: 'utf8', cwd: resolve(__dirname, '..'), maxBuffer: 32 * 1024 * 1024 }
  );
  const gateLine = raw.slice(0, raw.indexOf('{')).trim();
  return { probe: JSON.parse(raw.slice(raw.indexOf('{'))) as Probe, gateLine };
}

const { probe, gateLine } = runProbe();
const doc = readFileSync(DOC, 'utf8');

/** يقرأ صفوف جدول Markdown كأعمدة نصية، بلا رأس ولا فاصل. */
function tableRows(): string[][] {
  return doc
    .split('\n')
    .filter((l) => l.trim().startsWith('|'))
    .map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()))
    .filter((cells) => !cells.every((c) => /^:?-{2,}:?$/.test(c)));
}

describe('عتبة الكاش الدلالي — المستند يطابق المسبار', () => {
  it('بوابة الانحدار نفسها سليمة — لا نقيس على خط أساس منحرف', () => {
    // لو انحرف خط الأساس، قدّر الحارس أرقاماً صحيحة والمسبار يقيس شيئاً آخر.
    expect(gateLine).toContain('regression gate OK');
  });

  it('عدّ المجموعة كما يُعلن في المقدمة', () => {
    expect(probe.counts).toEqual({ pairs: 42, equivalent: 16, trap: 26 });
    expect(doc).toContain('42 زوجاً (16 متكافئة · 26 فخاً)');
    expect(doc).toContain('| أزواج إجمالاً | 42 |');
    expect(doc).toContain('| متكافئة (يجب أن تمرّ) | 16 | 10 مخدومة (62.5%) · 6 مفقودة |');
    expect(doc).toContain('| فخاخ (يجب أن تُرفض) | 26 | 24 مرفوضة · **2 مخدومة خطأً** |');
  });

  it('كل رقم في جدول التمرير الخاطئ يساوي القياس', () => {
    const rows = tableRows().filter((c) => /^T\d{2}$/.test(c[0]));
    expect(rows.length, 'جدول التمرير الخاطئ مفقود').toBeGreaterThan(0);
    const measured = new Map(probe.atCurrentThreshold.falsePasses.map((r) => [r.id, r.similarity]));
    expect(rows.map((r) => r[0]).sort()).toEqual([...measured.keys()].sort());
    for (const [id, sim] of rows) {
      expect(Number(sim), `${id} في المستند`).toBeCloseTo(measured.get(id)!, 4);
    }
  });

  it('كل رقم في جدول فجوات الاسترجاع يساوي القياس', () => {
    const rows = tableRows().filter((c) => /^E\d{2}$/.test(c[0]));
    expect(rows.length, 'جدول فجوات الاسترجاع مفقود').toBeGreaterThan(0);
    const measured = new Map(probe.atCurrentThreshold.recallGaps.map((r) => [r.id, r.similarity]));
    expect(rows.map((r) => r[0]).sort()).toEqual([...measured.keys()].sort());
    for (const [id, sim] of rows) {
      expect(Number(sim), `${id} في المستند`).toBeCloseTo(measured.get(id)!, 4);
    }
  });

  it('جدول مسح العتبات مطابق للمسح المقيس', () => {
    const rows = tableRows().filter((c) => /^\d\.\d+/.test(c[0]) && c.length === 3);
    expect(rows.length, 'جدول العتبات مفقود').toBe(3);

    for (const [label, falsePasses, served] of rows) {
      const t = Number(label.replace(/\s*\(الحالية\).*$/, ''));
      const [gotServed] = served.split('/').map((x) => Number(x.trim()));

      // 0.92 هي العتبة الحالية، ولا تظهر كمرشح في المسح (المرشحات = درجات
      // مقاسة + 0.0001). تُقارن بالحالة الحالية مباشرةً لا بالمسح.
      const measured =
        t === 0.92
          ? {
              falsePasses: probe.atCurrentThreshold.falsePasses.length,
              equivalentsServed: probe.atCurrentThreshold.equivalentsServed,
            }
          : probe.thresholdSweep.find((s) => Math.abs(s.threshold - t) < 1e-9);

      expect(measured, `العتبة ${t} لا مصدر لها`).toBeTruthy();
      expect(Number(falsePasses), `تمرير خاطئ عند ${t}`).toBe(measured!.falsePasses);
      expect(gotServed, `متكافئة مخدومة عند ${t}`).toBe(measured!.equivalentsServed);
    }
  });

  it('نقطتا الفصل منشورتان كما هما', () => {
    // المصدر الوحيد لوجود هذه الجملة هو §1 من المستند؛ الشكل محفوظ حرفيًا.
    expect(doc).toContain(
      `أعلى فخ ${probe.separation.maxTrap.toFixed(4)} فوق أدنى متكافئة مخدومة ${probe.separation.minEquivalentServed.toFixed(4)}`
    );
    // والنقطتان نفسهما مذكورتان في جدول الفخاخ.
    const trapRows = tableRows().filter((c) => c[0] === 'T22' || c[0] === 'T23');
    expect(trapRows.length).toBe(2);
    for (const [id, sim] of trapRows) {
      expect(Number(sim)).toBe(Number(probe.rows.find((r) => r.id === id)!.similarity.toFixed(4)));
    }
  });

  it('أفضل عتبة بلا تمرير خاطئ: 0.9387 تخدم 9', () => {
    const best = probe.bestThresholdWithoutFalsePass;
    expect(best.falsePasses).toBe(0);
    expect(best.equivalentsServed).toBe(9);
    expect(doc).toContain(`${best.threshold} يوقف التمرير الخاطئ لكنه يخدم 9 من 16`);
  });

  it('الفرق 0.0187 لا يُسمى «ثلاثة أجزاء من الألف»', () => {
    // الرقم المنشور سابقًا: «ثلاثة أجزاء من الألف» لفرق 0.9387 − 0.92.
    // المقيس 18.7 جزءًا. اختبار الوحدة، لا الذاكرة.
    const gap = 0.9387 - 0.92;
    expect(gap).toBeCloseTo(0.0187, 4);
    expect(Math.round(gap * 1000)).toBe(19); // 18.7 مقرَّبة
    expect((doc.match(/ثلاثة أجزاء من الألف/g) ?? []).length, 'الوصف الخاطئ عاد').toBe(0);
    expect(doc).toContain('18.7 جزءًا من الألف');
    expect(doc).toContain('1.5 جزء من');
  });

  it('كل درجة في المستند موجودة في القياس — لا رقم مُختلق', () => {
    const measured = new Set(probe.rows.map((r) => r.similarity.toFixed(4)));
    const published = [...doc.matchAll(/0\.\d{4}/g)].map((m) => m[0]);
    const unknown = published.filter((v) => !measured.has(v));

    // استثناءات مقصودة، ولا تُترك بلا تحقق — بل تُتحقق رياضيًا أدناه.
    //   · العتبات: ليست درجات تشابه.
    //   · فروق محسوبة: 0.0187 = 0.9387 − 0.92 · 0.0015 = 0.9386 − 0.9371
    const derived: Record<string, number> = {
      '0.0187': 0.9387 - 0.92,
      '0.0015': probe.separation.maxTrap - probe.separation.minEquivalentServed,
      '0.9200': 0.92,
      '0.9387': probe.bestThresholdWithoutFalsePass.threshold,
      '0.9900': 0.99,
    };
    for (const [text, value] of Object.entries(derived)) {
      expect(Number(text), `الرقم المشتق ${text} لا يطابق حسابه`).toBeCloseTo(value, 4);
    }
    expect(unknown.filter((v) => !(v in derived)), 'أرقام تشابه لا مصدر لها').toEqual([]);
  });
});
