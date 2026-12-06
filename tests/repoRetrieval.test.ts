import { describe, expect, it } from 'vitest';
import { rankFiles, selectRelevantFiles } from '@/lib/repoRetrieval';

/**
 * الاسترجاع قرار سياق: أي ملف يدخل رسالة النموذج وأي ملف يُستبعد. لذلك
 * الاختبارات هنا تثبّت ثلاث خصائص لا الشكل: (1) الحتمية، (2) أن الميزانية
 * لا تُتجاوز أبداً، (3) أن غياب المطابقة يعيد السلوك السابق حرفياً.
 */

type File = { path: string; content: string };

const file = (path: string, content = ''): File => ({ path, content });

const BUDGET = { maxFiles: 3, maxChars: 100, perFileChars: 40, scanChars: 500 };

describe('rankFiles', () => {
  it('returns the original order when the query is empty or too short to be meaningful', () => {
    const files = [file('b.ts', 'beta'), file('a.ts', 'alpha')];
    for (const query of ['', '   ', 'x']) {
      const { order, scores } = rankFiles(files, query);
      expect(order).toEqual([0, 1]);
      expect(scores.every((s) => s === 0)).toBe(true);
    }
  });

  it('ranks a file matched by name above one matched only in its body', () => {
    const files = [
      file('notes.md', 'connector retry policy explained at length'),
      file('connector.ts', 'export const x = 1'),
    ];
    const { order } = rankFiles(files, 'connector');
    expect(order[0]).toBe(1);
  });

  it('ranks by body relevance when the path says nothing', () => {
    const files = [
      file('a.md', 'unrelated prose'),
      file('b.md', 'the arabic normalizer strips diacritics'),
      file('c.md', 'arabic arabic arabic'),
    ];
    const { order, scores } = rankFiles(files, 'arabic');
    expect(order.slice(0, 2)).toEqual([2, 1]);
    expect(scores[0]).toBe(0);
  });

  it('is deterministic and breaks ties by path, never by insertion luck', () => {
    const files = [file('z.ts', 'same text'), file('a.ts', 'same text')];
    const first = rankFiles(files, 'same text').order;
    const second = rankFiles(files, 'same text').order;
    expect(first).toEqual(second);
    expect(files[first[0]].path).toBe('a.ts');
  });

  it('finds Arabic matches through the existing stemmer, not raw substring only', () => {
    const files = [file('x.md', 'لوحة التحكم بالتحليلات'), file('y.md', 'نص لا علاقة له')];
    const { order } = rankFiles(files, 'التحليلات');
    expect(order[0]).toBe(0);
  });
});

describe('selectRelevantFiles', () => {
  it('never exceeds maxFiles, maxChars, or perFileChars', () => {
    const files = Array.from({ length: 10 }, (_, i) =>
      file(`f${i}.ts`, `connector ${i} `.repeat(50))
    );
    const report = selectRelevantFiles(files, 'connector', BUDGET);
    expect(report.files.length).toBeLessThanOrEqual(BUDGET.maxFiles);
    expect(report.totalChars).toBeLessThanOrEqual(BUDGET.maxChars);
    for (const entry of report.files) {
      expect(entry.content.length).toBeLessThanOrEqual(BUDGET.perFileChars);
    }
  });

  it('keeps the pre-retrieval behaviour when nothing matches (original order, same slices)', () => {
    const files = [file('a.ts', 'x'.repeat(50)), file('b.ts', 'y'.repeat(50))];
    const report = selectRelevantFiles(files, 'zzz-not-present', BUDGET);
    expect(report.files.map((f) => f.path)).toEqual(['a.ts', 'b.ts']);
    expect(report.matched).toBe(0);
    expect(report.files[0].content).toBe('x'.repeat(40));
    expect(report.files[0].truncated).toBe(true);
  });

  it('promotes a relevant file that used to be cut off by the file cap', () => {
    // الملف ذو الصلة في المرتبة الأخيرة: القصّ الأعمى السابق كان يُسقطه كلياً.
    const files = [
      ...Array.from({ length: 5 }, (_, i) => file(`noise${i}.ts`, `nothing here ${i}`)),
      file('billing.ts', 'stripe invoice refund handling'),
    ];
    const report = selectRelevantFiles(files, 'invoice refund', { ...BUDGET, maxFiles: 1 });
    expect(report.files).toHaveLength(1);
    expect(report.files[0].path).toBe('billing.ts');
    expect(report.matched).toBe(1);
    expect(report.omitted).toBe(files.length - 1);
  });

  it('marks truncation only when content was actually cut', () => {
    const short = file('short.ts', 'tiny');
    const long = file('long.ts', 'z'.repeat(500));
    const report = selectRelevantFiles([short, long], '', BUDGET);
    expect(report.files.find((f) => f.path === 'short.ts')?.truncated).toBe(false);
    expect(report.files.find((f) => f.path === 'long.ts')?.truncated).toBe(true);
  });

  it('skips empty files instead of spending budget on them', () => {
    const report = selectRelevantFiles([file('empty.ts', ''), file('full.ts', 'abc')], '', BUDGET);
    expect(report.files.map((f) => f.path)).toEqual(['full.ts']);
    expect(report.totalChars).toBe(3);
  });

  it('handles an empty workspace without throwing', () => {
    const report = selectRelevantFiles([], 'anything', BUDGET);
    expect(report).toEqual({ files: [], totalChars: 0, matched: 0, omitted: 0 });
  });

  it('scores a path match above a body-only match even under a tight budget', () => {
    const files = [
      file('body.ts', 'connector'),
      file('connector-notes.ts', 'irrelevant prose'),
    ];
    const report = selectRelevantFiles(files, 'connector', { ...BUDGET, maxFiles: 1 });
    expect(report.files[0].path).toBe('connector-notes.ts');
  });
});
