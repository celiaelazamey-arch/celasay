import { describe, it, expect } from 'vitest';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { detectIntent, createIntentDetector } from '@/lib/cells/intent';
import { ALL_PACKS, DEFAULT_PACKS } from '@/lib/cells/lexicon';

/**
 * L3 baseline — يقيس قواعد النية الحالية قبل أي توسيع للمعجم.
 *
 * ثلاث نتائج مختلفة تُخلط عادةً تحت كلمة «دقة»، ولا يجوز خلطها هنا:
 *
 *   unknown-gap     ← كلمة مفتاحية غائبة. خسارة صافية: فشل آمن لكن بلا فائدة.
 *   wrong-intent    ← القواعد أطلقت نية أخرى. **أخطر من unknown**: لو استُهلكت
 *                     النية للتوجيه، فالتوجيه خاطئ بثقة.
 *   trap-*          ← حالات صُمّمت لتكشف الأولوية والنفي. نجاحها الآن لا يعني
 *                     استقرارها بعد التوسيع.
 *
 * المجموعة مكتوبة يدوياً (لا رسائل مستخدمين). لا تُعدَّل توقعاتها لتُرضي
 * القواعد الحالية، ولا تُعدَّل لتُرضي التوسيع القادم: التوقّع هو النية المقصودة
 * من الكاتب، والتقرير يقيس المسافة إليها.
 */

const FIXTURE = resolve(__dirname, 'fixtures/intentFixturesL3.json');
const BASELINE = resolve(__dirname, 'fixtures/intentFixturesL3Baseline.json');
const AFTER = resolve(__dirname, 'fixtures/intentFixturesL3After.json');

/**
 * خط الأساس **لا يُسجَّل فوقه** في كل تشغيل عادي، وإلا صار «الحالي» هو
 * المرجع فاختفى الانحدار. الكتابة تحتاج طلباً صريحاً:
 *   L3_WRITE_BASELINE=1 npx vitest run tests/intentBaselineL3.test.ts
 * وهذا الطلب مبرَّر فقط عند تغيير مقصود في المجموعة أو المعجم مع مراجعة.
 */
const WRITE = process.env.L3_WRITE_BASELINE === '1';
/** لقطة «بعد» للمرآة بايثون: تُكتب بأمر صريح بعد قبول أثر التعديل. */
const WRITE_AFTER = process.env.L3_WRITE_AFTER === '1';

type Case = { id: string; family: string; text: string; expected: string; why: string };

const fixture = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
  priorityOrder: string[];
  cases: Case[];
};

function measure(packs: typeof DEFAULT_PACKS, detect: (t: string) => { intent: string; matched: string | null; pack: string | null }) {
  const rows = fixture.cases.map((c) => {
    const r = detect(c.text);
    return {
      id: c.id,
      family: c.family,
      text: c.text,
      expected: c.expected,
      got: r.intent,
      matched: r.matched,
      pack: r.pack,
      outcome:
        r.intent === c.expected
          ? 'correct'
          : r.intent === 'unknown'
            ? 'unknown'
            : 'wrong-intent',
    };
  });
  const n = rows.length;
  const count = (o: string) => rows.filter((r) => r.outcome === o).length;
  return {
    packs: packs.map((p) => p.id),
    total: n,
    correct: count('correct'),
    unknown: count('unknown'),
    wrongIntent: count('wrong-intent'),
    unknownRate: Math.round((count('unknown') / n) * 1000) / 1000,
    wrongRate: Math.round((count('wrong-intent') / n) * 1000) / 1000,
    recall: Math.round(((n - count('unknown')) / n) * 1000) / 1000,
    // الأسرة التي تقيس شيئاً مختلفاً تُفصل: خلطها في رقم واحد يخفي الأخطر.
    byFamily: Object.fromEntries(
      [...new Set(rows.map((r) => r.family))].sort().map((f) => {
        const sub = rows.filter((r) => r.family === f);
        return [
          f,
          {
            total: sub.length,
            correct: sub.filter((r) => r.outcome === 'correct').length,
            unknown: sub.filter((r) => r.outcome === 'unknown').length,
            wrongIntent: sub.filter((r) => r.outcome === 'wrong-intent').length,
          },
        ];
      })
    ),
    rows,
  };
}

describe('L3 — خط الأساس قبل التوسيع', () => {
  const current = measure(DEFAULT_PACKS, detectIntent);

  it('يسجّل خط الأساس على الحزم الافتراضية (msa + egyptian)', () => {
    if (WRITE) {
      writeFileSync(BASELINE, JSON.stringify({ measuredAt: new Date().toISOString(), ...current }, null, 2) + '\n');
      console.log('L3 baseline written:', BASELINE);
    }
    console.log(
      `L3 BASELINE: total=${current.total} correct=${current.correct} ` +
        `unknown=${current.unknown} (${current.unknownRate}) wrong=${current.wrongIntent} (${current.wrongRate})`
    );
    expect(current.total).toBe(fixture.cases.length);
    expect(current.correct + current.unknown + current.wrongIntent).toBe(current.total);
  });

  it('لا انحدار مقابل خط الأساس المحفوظ — والانحدار يشمل النيات الخاطئة', () => {
    if (WRITE || !existsSync(BASELINE)) return; // أول تشغيل فقط يكتب
    const base = JSON.parse(readFileSync(BASELINE, 'utf8')) as {
      correct: number;
      wrongIntent: number;
      rows: { id: string; outcome: string }[];
    };
    const regressions: string[] = [];
    if (current.correct < base.correct) regressions.push(`correct ${base.correct} → ${current.correct}`);
    if (current.wrongIntent > base.wrongIntent) regressions.push(`wrong-intent ${base.wrongIntent} → ${current.wrongIntent}`);

    // كلمة مفتاحية جديدة قد تسحب حالة كانت صحيحة إلى نية أخرى — أخطر من unknown.
    const flipped = current.rows
      .filter((r) => r.outcome !== 'correct')
      .filter((r) => base.rows.find((b) => b.id === r.id)?.outcome === 'correct')
      .map((r) => `${r.id} كان صحيحاً صار ${r.outcome}`);
    expect([...regressions, ...flipped], 'L3 regression vs stored baseline').toEqual([]);
  });

  it('المجموعة تقيس فعلاً شيئاً — التمييز لا الفشل', () => {
    // كان هذا الاختبار يطلب unknown>0 و wrongIntent>0 «لإثبات وجود إشارة».
    // بعد إغلاق الحالات صار صفراً، والمطلب كان خاطئاً من أصله: قياس جيّد
    // يُثبت تمييزه بأن **يرفض** نصاً لا نية له، لا بأن يفشل في نص له نية.
    expect(current.correct).toBeGreaterThan(0);
    const probe = detectIntent('طقس اليوم جميل');
    expect(probe.intent).toBe('unknown');
    expect(detectIntent('انشر التعديلات').intent).toBe('deploy');
  });

  it('جدول المستند يطابق القياس — لا «رقم صحيح في عمود خاطئ»', () => {
    // سبب وجود هذا الاختبار: جدول المقارنة في المستند ظل يعرض قيم خط الأساس
    // في عمود «بعد» لأربع حالات (T03 · G01 · D01 · D02) بعد أن أُغلقت فعلًا.
    // لم يفشل أي اختبار، لأن الجدول كان نصاً لا يقرأه أحد. رقم صحيح في عمود
    // خاطئ أسوأ من رقم ناقص: يبدو مُتحقَّقًا منه.
    const docPath = resolve(__dirname, '../docs/L3-EXPANDED-BASELINE-AR.md');
    const doc = readFileSync(docPath, 'utf8');

    // صفوف الجدول المرقّمة فقط: | ID | النص | المقصود | قبل | بعد | الحكم |
    const rows = [...doc.matchAll(/^\|\s*([A-Z]\d{2})\s*\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|([^|]*)\|$/gm)];
    expect(rows.length, 'لم أجد جدول المقارنة في المستند').toBeGreaterThanOrEqual(34);

    const actual = new Map(current.rows.map((r) => [r.id, r.got]));
    const mismatches: string[] = [];
    for (const m of rows) {
      const id = m[1].trim();
      const expectedInDoc = m[3].replace(/[`\s]/g, '');
      const gotInDoc = m[5].replace(/[`\s*]/g, '').replace(/\(.*$/, '');
      const measured = actual.get(id);
      if (!measured) continue;
      if (expectedInDoc !== current.rows.find((r) => r.id === id)?.expected) {
        mismatches.push(`${id}: عمود «المقصود» في المستند ${expectedInDoc} ≠ ${current.rows.find((r) => r.id === id)?.expected}`);
      }
      if (gotInDoc !== measured) mismatches.push(`${id}: عمود «بعد» ${gotInDoc} ≠ المقيس ${measured}`);
    }
    expect(mismatches, 'مستند L3 يخالف القياس').toEqual([]);
  });

  it('الأرقام المنقولة لها أثر في الشجرة (30/34 · 0.925 ليست دقة)', () => {
    // «30/34» محطة مقيسة حقيقية: تُثبت بوجود أرضية 0.9 في ذلك الالتزام.
    // وهذا الاختبار يمنع أن يُنقل الرقم مُعادًا إلى 0.925 كأنه «الدقة».
    const floor = JSON.parse(readFileSync(resolve(__dirname, '../tests/fixtures/intentFixturesL3After.json'), 'utf8'));
    expect(floor.correct).toBe(34);
    expect(floor.wrongIntent).toBe(0);

    const baselineSrc = readFileSync(resolve(__dirname, '../src/lib/cells/evals/baseline.ts'), 'utf8');
    // الأرضية أدنى من المقيس دائمًا — إن تساويا فقد صار الهامش صفرًا.
    const declaredFloor = Number(/intent:\s*([0-9.]+)/.exec(baselineSrc)?.[1]);
    expect(declaredFloor).toBeGreaterThan(0);
    expect(declaredFloor).toBeLessThan(1);
  });

  it('الفخاخ موجودة ومتميِّزة: 12 حالة تحكم كلها صحيحة', () => {
    const traps = current.rows.filter((r) => r.family.startsWith('trap-') || r.family === 'greeting-guard');
    expect(traps.length).toBe(12);
    // كان يشترط فشلاً واحداً على الأقل. الشرط كان يخلط «المجموعة تكشف عيباً»
    // بـ«المجموعة تُثبت الحماية» — والثاني هو المطلوب بعد الإغلاق.
    expect(traps.filter((r) => r.outcome !== 'correct')).toEqual([]);
  });

  it('توسيع الحزم إلى الخليج والشام لا يُغيّر التصنيف — قياس لا افتراض', () => {
    // CLAUDE.md/README يقولان إن PACKS الدافعة msa+egyptian. الآن نقيس أثر
    // توسيعها بدل أن ندّعي أنه محايد أو نافعاً.
    // نفس المصنع (createIntentDetector) بحزم أكثر — لا نسخة ثانية من المنطق.
    const expanded = measure(ALL_PACKS, createIntentDetector(ALL_PACKS));
    console.log(
      `L3 with gulf+levantine: correct=${expanded.correct} unknown=${expanded.unknown} wrong=${expanded.wrongIntent}`
    );
    const delta = expanded.correct - current.correct;
    console.log(`L3 delta from extra packs: ${delta >= 0 ? '+' : ''}${delta}`);
    // لا ندّعي اتجاهاً: نثبت فقط أن القياس أُجري وأن الفرق موثّق.
    expect(expanded.total).toBe(current.total);
  });
});

describe('الوثيقة تقول الحقيقة', () => {
  const DOC = resolve(__dirname, '../docs/L3-EXPANDED-BASELINE-AR.md');

  it('المستند يحمل الرقمين: قبل (أرشيف) وبعد (النتيجة)', () => {
    const doc = readFileSync(DOC, 'utf8');
    const before = JSON.parse(readFileSync(BASELINE, 'utf8')) as {
      total: number;
      correct: number;
      unknown: number;
      wrongIntent: number;
    };
    const after = JSON.parse(readFileSync(AFTER, 'utf8')) as { correct: number; wrongIntent: number };
    // «قبل» و«بعد» معاً: رقم واحد يجعل المقارنة ادّعاءً بلا مرجع.
    expect(doc).toContain(`${before.correct} → **${after.correct}** صحيحاً`);
    expect(doc).toContain(`${before.wrongIntent} → **${after.wrongIntent}** نية خاطئة`);
    expect(doc).toContain(`${before.correct} (0.559)`);
  });

  it('أرقام المستند تطابق القياس المحفوظ', () => {
    // وثيقة تصف رقماً قديماً أسوأ من وثيقة صامتة: تعطي ثقة بلا أساس.
    const doc = readFileSync(DOC, 'utf8');
    const base = JSON.parse(readFileSync(BASELINE, 'utf8')) as {
      total: number;
      correct: number;
      unknown: number;
      wrongIntent: number;
    };
    expect(doc, 'case count').toContain(`${base.total} حالة`);
    expect(doc, 'correct').toContain(`صحيح:          ${base.correct} (`);
    expect(doc, 'unknown').toContain(`unknown:        ${base.unknown} (`);
    expect(doc, 'wrong-intent').toContain(`نية خاطئة:      ${base.wrongIntent} (`);
  });

  it('كل نية خاطئة مذكورة بالاسم في جدول الفخاخ', () => {
    // الجدول يوثّق ما يفشل، لا كل فخّ. مطالبته بكل الحالات تجعلها تُحدَّث
    // آلياً بلا معنى؛ مطالبتها بالفاشل فقط تجعل الصمت مستحيلاً.
    const doc = readFileSync(DOC, 'utf8');
    const rows = JSON.parse(readFileSync(BASELINE, 'utf8')).rows as {
      id: string;
      outcome: string;
    }[];
    const failing = rows.filter((r) => r.outcome === 'wrong-intent');
    expect(failing.length).toBeGreaterThan(0);
    for (const row of failing) {
      expect(doc, `${row.id} is wrong-intent but undocumented`).toContain(row.id);
    }
  });
});

describe('بعد تعديل الأولوية والنفي', () => {
  const current = measure(DEFAULT_PACKS, detectIntent);

  it('النتيجة النهائية: 34 صحيح · 0 unknown · 0 نية خاطئة', () => {
    // أرقام مقيسة، مثبّتة بالاسم: أي انحراف يظهر فوراً.
    // 30/2/2 بعد الدفعتين الأوليين، ثم أغلق T03 (سؤال المقارنة) وG01 (حارس
    // التحية) وD01/D02 (عبارتان مركبتان بدل كلمتين مفردتين).
    expect(current.correct).toBe(34);
    expect(current.unknown).toBe(0);
    expect(current.wrongIntent).toBe(0);
  });

  it('لا تدهور في أي اتجاه: صحيح أعلى، نية خاطئة أقل', () => {
    const base = JSON.parse(readFileSync(BASELINE, 'utf8')) as { correct: number; unknown: number; wrongIntent: number };
    console.log(
      `L3 AFTER: correct=${current.correct} unknown=${current.unknown} wrong=${current.wrongIntent} ` +
        `(قبل: ${base.correct}/${base.unknown}/${base.wrongIntent})`
    );
    expect(current.wrongIntent).toBeLessThanOrEqual(base.wrongIntent);
    expect(current.correct).toBeGreaterThan(base.correct);
  });

  it('حالات الضبط لم تُخسر: كل ما كان صحيحاً في خط الأساس ما زال صحيحاً', () => {
    const base = JSON.parse(readFileSync(BASELINE, 'utf8')) as {
      rows: { id: string; outcome: string }[];
    };
    const lost = base.rows
      .filter((b) => b.outcome === 'correct' && !['T01', 'T02', 'T03', 'T04'].includes(b.id))
      .filter((b) => current.rows.find((r) => r.id === b.id)?.outcome !== 'correct')
      .map((b) => b.id);
    // فقدان حالة ضبط مقابل مكسب في الفخاخ هو مقايضة، لا تحسين.
    expect(lost).toEqual([]);
  });

  it('حارس النفي لا يوقف الطلب غير المنفي', () => {
    // «عايز» و«محتاج» بلا نفي يسبقهما طلبٌ صريح — أول تطبيق للحارس أوقفهما
    // وأسقط الحالات الذهبية. هذا الاختبار يمنع عودته.
    expect(detectIntent('عايز ابني صفحة تسجيل دخول').intent).toBe('build');
    expect(detectIntent('عايز افصل الفاتورة').intent).toBe('build');
    expect(detectIntent('مش عايز اعمل حاجة').intent).toBe('unknown');
    // «محتاج» صارت كلمة مفتاحية في الدفعة الثانية (D06)، وبلا نفي تبقى طلباً.
    expect(detectIntent('محتاج تقرير بالمبيعات').intent).toBe('build');
    expect(detectIntent('مش محتاج ابني حاجة جديدة').intent).toBe('unknown');
  });

  it('أداة الاستفهام تبقى في المسار الثاني: ازاي/كيف لم تُطفأ', () => {
    expect(detectIntent('ازاي اعمل زرار').intent).toBe('explain');
    expect(detectIntent('فهمني ازاي انشر على فيركسل').intent).toBe('explain');
    expect(detectIntent('مش عارف ليه بيقفل').intent).toBe('explain');
  });

  it('تسجّل لقطة «بعد» للمرآة بايثون عند الطلب فقط', () => {
    if (!WRITE_AFTER) return;
    writeFileSync(AFTER, JSON.stringify({ measuredAt: new Date().toISOString(), ...current }, null, 2) + '\n');
    console.log('L3 after-snapshot written:', AFTER);
  });
});
