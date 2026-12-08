import { describe, expect, it } from 'vitest';
import { rankFiles } from '@/lib/repoRetrieval';

/**
 * L2 (اختيار السياق): أي ملف يدخل رسالة النموذج. هذه الطبقة تعمل فعلياً على
 * العربية عبر الجذوع، لكن حدّها المقيس أن المطابقة *معجمية*: إن لم يشترك
 * السؤال مع أي ملف في كلمة أو جذع، تصير كل الدرجات صفراً ويعود الترتيب
 * الأصلي — أي يختار السياق ترتيب القائمة لا الصلة.
 *
 * الأرقام هنا مقيسة من التشغيل نفسه (`npx vitest run tests/layersL2.test.ts`)،
 * ومكمّلة بـ `python3 tools/layers.py` للطبقات الحتمية الأخرى.
 */
const files = [
  { path: 'a-notes.md', content: 'ملاحظات عامة عن المشروع' },
  { path: 'z-training.md', content: 'طريقة تدريب النماذج على البيانات العربية' },
  { path: 'm-arabic.md', content: 'اللغة العربية وتطبيع الحروف' },
];

describe('L2 — lexical retrieval reaches the Arabic file through its stem', () => {
  it('ranks the relevant file first when the question shares a stem (تدريب ← تدريب)', () => {
    const { order, scores } = rankFiles(files, 'كيف يتم تدريب النماذج');
    expect(order[0]).toBe(1);
    expect(scores[1]).toBeGreaterThan(scores[0]);
  });

  it('still ranks the relevant file first when the question is a bare nominal (النماذج)', () => {
    expect(rankFiles(files, 'النماذج').order[0]).toBe(1);
  });

  it('leaves partial matches ranked below full matches instead of dropping them', () => {
    const { scores } = rankFiles(files, 'اللغة العربية');
    expect(scores[2]).toBeGreaterThan(scores[1]); // 3.5 (باديء) > 0.5 (جزئي)
  });
});

describe('L2 — the measured limit: no shared token, no signal', () => {
  it('scores every file zero on a paraphrase and silently falls back to list order', () => {
    const { order, scores } = rankFiles(files, 'طبقات الفهم في الذكاء الاصطناعي');
    expect(scores).toEqual([0, 0, 0]);
    expect(order).toEqual([0, 1, 2]); // ترتيب القائمة، لا الصلة
  });

  it('breaks ties deterministically by path so the choice never depends on luck', () => {
    const tie = [
      { path: 'z.md', content: 'اللغة العربية' },
      { path: 'm.md', content: 'اللغة العربية' },
    ];
    expect(rankFiles(tie, 'العربية').order).toEqual([1, 0]); // m.md قبل z.md
    expect(rankFiles(tie, 'العربية').order).toEqual(rankFiles(tie, 'العربية').order);
  });
});
