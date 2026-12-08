import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * عقد رمز الخروج للبوابات الاختيارية.
 *
 * المحور: الأداة الاختيارية يجب أن تُفرّق بين ثلاث حالات تقنيًا لا لفظيًا:
 *   0 = قاست ونجحت · 1 = قاست وفشلت · 2 = لم تُقس.
 * وكان `test:postgres` ينفجر بـ`throw` ورمز 1 عند غياب `POSTGRES_BIN`، فيقرأ
 * الأمر «قاس وفشل» وهو لم يبدأ. الحارس هنا يقيس الرمز فعلياً بتشغيل الملف،
 * لا يبحث عن كلمة في نصه — حارس على النص لا يفشل حين يتغير المنطق.
 */

const run = (env: Record<string, string | undefined>) => {
  try {
    execFileSync('node', ['tests/postgres-isolation.mjs'], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
      stdio: 'pipe',
    });
    return { code: 0, out: '' };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? -1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` };
  }
};

describe('test:postgres — اختياري لا يعني لا شيء', () => {
  it('غياب POSTGRES_BIN ⟵ 2 (لم يُقس) وليس 1 (فشل)', () => {
    const r = run({ POSTGRES_BIN: '' });
    expect(r.code).toBe(2);
    expect(r.out).toContain('SKIPPED');
    expect(r.out).toContain('NOT a pass');
  });

  it('لا يعرض Stack Trace حين يغيب الإعداد', () => {
    const r = run({ POSTGRES_BIN: '' });
    expect(r.out).not.toContain('at file://');
    expect(r.out).not.toContain('Error: Set POSTGRES_BIN');
  });

  it('مسار بلا pg_ctl ⟵ 1 مع سبب مسمّى', () => {
    const r = run({ POSTGRES_BIN: '/definitely-not-here' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('has no pg_ctl');
  });

  it('الصيغ الثلاث معلنة في نص الملف نفسه', () => {
    const src = readFileSync('tests/postgres-isolation.mjs', 'utf8');
    // لو حُذف أحد المسارات الثلاثة سقط هذا الحارس.
    expect(src).toContain('process.exit(2)');
    expect(src).toContain('process.exit(1)');
    expect(src).toContain('existsSync');
    expect(src).not.toMatch(/if \(!bin\) throw/);
  });
});
