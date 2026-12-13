import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { legendsByRank, legendsMirror, totals } from '@/lib/legendsMirror';

/**
 * حارس مرآة العظماء من جهة الواجهة.
 *
 * طبقتا صدق معلنَتان لا مخلوطتان، وحارس لكل منهما:
 *   1. الادعاء كما نُشر (publishedClaims) — يُنقل حرفيًا بما فيه ما هو محل
 *      نظر تحريري؛ اختبار هنا يثبت أنه لم يُنقَّح صامتًا.
 *   2. التطبيق الهندسي — كل درس مرساته ملف وعلامة، وبوابة الأداة البايثونية
 *      --check تمرّ على الشجرة نفسها وتفشل عند أول انزلاق (جزئي/غائب).
 */

const ROOT = process.cwd();
const python = process.platform === 'win32' ? 'python' : 'python3';

// After editing, compare against the reviewed capture before updating this digest.
const REGISTER_SHA256 = '2d383cb5d849bd2bfc5db19139bc29426bea144202e2059c76daba62c4a7a94e';

describe('بوابة الأداة البايثونية على الشجرة الملتزمة', () => {
  it('python3 tools/legends_mirror.py --check تنجح (إعادة بناء + مرساة كل درس)', () => {
    const out = execFileSync(python, ['tools/legends_mirror.py', '--check'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(out).toContain('legends mirror: OK');
  });

  it('البصمة المثبَّتة مطابقة للسجل الملتزم', () => {
    const out = execFileSync(python, ['tools/legends_mirror.py', '--digest'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(out.trim()).toBe(REGISTER_SHA256);
  });

  it('--lessons تعلن 12 درسًا كلها «مطبَّق» في هذه الشجرة', () => {
    const out = execFileSync(python, ['tools/legends_mirror.py', '--lessons', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    const rows = JSON.parse(out) as { status: string; anchor: string }[];
    expect(rows).toHaveLength(12);
    for (const row of rows) {
      expect(row.status).toBe('مطبَّق');
      expect(existsSync(`${ROOT}/${row.anchor}`)).toBe(true);
    }
  });
});

describe('السجل الملتزم يحقق العقد نفسه', () => {
  it('12 عظيمًا بترتيب 1..12، وكل واحد باسميْه وادعاءاته ودرسه ومرساته', () => {
    const legends = legendsByRank();
    expect(legends).toHaveLength(12);
    expect(legends.map((l) => l.rank)).toEqual([...Array(12)].map((_, i) => i + 1));
    for (const legend of legends) {
      expect(legend.nameAr.trim()).not.toBe('');
      expect(legend.nameEn.trim()).not.toBe('');
      expect(legend.publishedClaims.length).toBeGreaterThan(0);
      expect(legend.sourceUrl).toBe(legendsMirror.meta.source);
      expect(legend.lesson.principle.trim()).not.toBe('');
      expect(legend.lesson.application.trim()).not.toBe('');
      expect(legend.lesson.anchor.path.trim()).not.toBe('');
      expect(legend.lesson.anchor.marker.trim()).not.toBe('');
    }
  });

  it('ملف اللقطة المُشار إليه موجود ويعيد بناء السجل', () => {
    expect(existsSync(`${ROOT}/${legendsMirror.meta.captureEvidence}`)).toBe(true);
    expect(readFileSync(`${ROOT}/${legendsMirror.meta.captureEvidence}`, 'utf8')).toContain(
      'LEGEND:ada-lovelace'
    );
  });

  it('الأمران المعلنان في السجل هما أمر التحقق وأمر التحديث', () => {
    expect(legendsMirror.meta.checkCommand).toBe('python3 tools/legends_mirror.py --check');
    expect(legendsMirror.meta.updateCommand).toBe('python3 tools/legends_mirror.py --update');
    expect(totals()).toEqual({
      legends: 12,
      lessons: 12,
      anchors: 12,
      capturedAt: '2026-12-13',
      sourcePublished: '2021-08-17',
    });
  });
});

describe('الادعاء كما نُشر لا يُنقَّح صامتًا', () => {
  it('الادعاءات المثيرة للنظر تبقى حرفيًا كما وردت في المقال', () => {
    const claims = legendsMirror.legends.flatMap((l) => l.publishedClaims).join(' ');
    expect(claims).toContain('90% من التطبيقات في العالم مكتوبة بلغة C');
    expect(claims).toContain('أول لغة تعمل بنظام Object Oriented programming');
    expect(claims).toContain('مخترع نظام تشغيل الويندوز');
  });

  it('نطاق السجل يعلن أنه ادعاءات + اجتهادات لا سير موثقة', () => {
    expect(legendsMirror.meta.scope).toContain('كما نُشرت');
    expect(legendsMirror.meta.scope).toContain('لا سير موثقة');
    expect(legendsMirror.meta.correctionsNote).toContain('LEGENDS-MIRROR-AR.md');
  });
});
