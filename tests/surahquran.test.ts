import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import {
  riwayahSurahUrl,
  sumAyahs,
  surahByNumber,
  surahquran,
  tafsirSurahUrl,
  totals,
  verseOfDay,
} from '@/lib/surahquran';

/**
 * حارس سجل surahquran من جهة الواجهة.
 *
 * ثلاث طبقات صدق (كلها قابلة لإعادة التشغيل بلا شبكة):
 *   1. بوابة الأداة البايثونية --check تمرّ على الشجرة نفسها (إعادة بناء من
 *      اللقطة بايتًا ببايت + ثوابت البنية).
 *   2. تطابق الطرفين: خوارزمية «آية اليوم» في TypeScript والبايثون تعطيان
 *      نفس المرجع لنفس التاريخ — فلا تفترقان بصمت.
 *   3. قيم ذهبية مثبَّتة هنا بمعزل عن الأداة: حتى لو انحرف الطرفان معًا
 *      يكشف الثبات المكتوب يدويًا.
 */

const ROOT = process.cwd();
const python = process.platform === 'win32' ? 'python' : 'python3';

const VERSE_GOLDENS: [string, string, number][] = [
  ['1970-01-01', '1:1', 1],
  ['2026-01-01', '13:40', 40],
  ['2026-12-13', '17:64', 64],
  ['2026-12-14', '17:65', 65],
  ['2027-01-01', '17:83', 83],
];

describe('بوابة الأداة البايثونية على الشجرة الملتزمة', () => {
  it('python3 tools/surahquran_engine.py --check تنجح وتعيد البناء من اللقطة', () => {
    const out = execFileSync(python, ['tools/surahquran_engine.py', '--check'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(out).toContain('surahquran register: OK');
  });
});

describe('تطابق الطرفين: آية اليوم بايثون = TypeScript', () => {
  it.each(VERSE_GOLDENS.map(([d]) => [d]))('نفس المرجع ليوم %s', (dateISO) => {
    const out = execFileSync(
      python,
      ['tools/surahquran_engine.py', '--verse-of-day', '--date', dateISO, '--json'],
      { cwd: ROOT, encoding: 'utf8' }
    );
    const fromPython = JSON.parse(out) as { ref: string; ordinal: number; ayah: number };
    const fromTs = verseOfDay(dateISO);
    expect(fromTs.ref).toBe(fromPython.ref);
    expect(fromTs.ordinal).toBe(fromPython.ordinal);
    expect(fromTs.ayah).toBe(fromPython.ayah);
  });
});

describe('آية اليوم — قيم ذهبية وحتمية', () => {
  it.each(VERSE_GOLDENS)('%s → %s', (dateISO, ref, ayah) => {
    const result = verseOfDay(dateISO);
    expect(result.ref).toBe(ref);
    expect(result.ayah).toBe(ayah);
    expect(result.url).toBe(`https://surahquran.com/${ref.split(':')[0]}.html`);
    expect(verseOfDay(dateISO)).toEqual(result);
  });

  it('اليوم التالي يمشي آية واحدة، والبداية الحقبية هي الآية 1:1', () => {
    const first = verseOfDay('2026-12-13');
    expect(verseOfDay('2026-12-14').ordinal).toBe(first.ordinal + 1);
    expect(verseOfDay('1970-01-01')).toMatchObject({ surah: { number: 1 }, ayah: 1, epochDay: 0 });
  });

  it.each(['2026-13-01', '2026-02-30', '13-12-2026', '2026/12/13', ''])(
    'يرمي على تاريخ غير صالح: %s',
    (bad) => expect(() => verseOfDay(bad)).toThrow(RangeError)
  );
});

describe('السجل الملتزم يحقق العقد نفسه', () => {
  it('114 سورة · 6236 آية · أرقام 1..114 · صفحات لا تتناقص', () => {
    const { surahs, meta } = surahquran;
    expect(surahs).toHaveLength(114);
    expect(surahs.map((s) => s.number)).toEqual([...Array(114)].map((_, i) => i + 1));
    expect(sumAyahs()).toBe(6236);
    expect(meta.totalAyahs).toBe(6236);
    const pages = surahs.map((s) => s.page);
    expect(pages).toEqual([...pages].sort((a, b) => a - b));
    for (const surah of surahs) {
      expect(surah.url).toBe(`https://surahquran.com/${surah.number}.html`);
      expect(surah.name.trim()).not.toBe('');
    }
  });

  it('الكتالوجات كاملة والروابط كلها تحت المصدر', () => {
    expect(surahquran.riwayat).toHaveLength(8);
    expect(surahquran.tafsir.filter((t) => t.kind === 'book')).toHaveLength(8);
    expect(surahquran.tafsir.filter((t) => t.kind === 'hub')).toHaveLength(1);
    expect(surahquran.tafsir.filter((t) => t.kind === 'irab')).toHaveLength(1);
    expect(surahquran.audio).toHaveLength(6);
    expect(surahquran.core).toHaveLength(12);
    expect(surahquran.services).toHaveLength(13);
    for (const entry of [
      ...surahquran.audio,
      ...surahquran.core,
      ...surahquran.services,
    ]) {
      // مقارنة بالمصدر الفعلي عبر تحليل الرابط لا بمقطع نصّي: فحص
      // startsWith('https://surahquran.com') يمرّ مع 'surahquran.com.attacker'
      // (تحذير CodeQL incomplete-url-substring-sanitization)، والمقارنة
      // بالـ origin أدقّ وأقوى في العقد نفسه.
      expect(new URL(entry.url).origin).toBe('https://surahquran.com');
    }
  });

  it('ملف اللقطة المُشار إليه موجود في الشجرة', () => {
    expect(existsSync(`${ROOT}/${surahquran.meta.captureEvidence}`)).toBe(true);
    expect(readFileSync(`${ROOT}/${surahquran.meta.captureEvidence}`, 'utf8')).toContain('TABLE:fahras');
  });

  it('الأمران المعلنان في السجل هما أمر التحقق وأمر التحديث', () => {
    expect(surahquran.meta.checkCommand).toBe('python3 tools/surahquran_engine.py --check');
    expect(surahquran.meta.updateCommand).toBe('python3 tools/surahquran_engine.py --update');
  });
});

describe('روابط الروايات والتفاسير لكل سورة', () => {
  it('حفص: {n} · ورش مرصود · والنمط المشتق يوسع نفسه القالب', () => {
    const hafs = surahquran.riwayat.find((r) => r.id === 'hafs')!;
    const warsh = surahquran.riwayat.find((r) => r.id === 'warsh')!;
    const qaloon = surahquran.riwayat.find((r) => r.id === 'qaloon')!;
    expect(riwayahSurahUrl(hafs, 1)).toBe('https://surahquran.com/1.html');
    expect(riwayahSurahUrl(warsh, 36)).toBe('https://surahquran.com/warsh/36.html');
    expect(riwayahSurahUrl(qaloon, 36)).toBe('https://surahquran.com/qaloon/36.html');
    expect(warsh.patternBasis).toContain('observed');
    expect(qaloon.patternBasis).toContain('derived');
  });

  it('ابن كثير يربط بصفحة بداية السورة (المرصودة) وكتاب م مشتق — والبديل فهرس الكتاب', () => {
    const ibn = surahquran.tafsir.find((t) => t.id === 'tafsir-ibn-kathir')!;
    const mokhtasar = surahquran.tafsir.find((t) => t.id === 'tafsir-mokhtasar')!;
    const hub = surahquran.tafsir.find((t) => t.kind === 'hub')!;
    expect(tafsirSurahUrl(ibn, surahByNumber(3))).toBe('https://surahquran.com/tafsir-ibn-kathir/50.html');
    expect(tafsirSurahUrl(mokhtasar, surahByNumber(3))).toBe('https://surahquran.com/tafsir-mokhtasar/50.html');
    expect(tafsirSurahUrl(hub, surahByNumber(3))).toBe(hub.indexUrl);
  });

  it('surahByNumber يرفض الأرقام خارج 1..114', () => {
    expect(surahByNumber(114).name).toBe('الناس');
    expect(() => surahByNumber(0)).toThrow(RangeError);
    expect(() => surahByNumber(115)).toThrow(RangeError);
  });

  it('totals تُقرأ من السجل لا من ثوابت مكتوبة', () => {
    expect(totals()).toEqual({
      surahs: 114,
      ayahs: 6236,
      makkah: 85,
      madinah: 29,
      riwayat: 8,
      tafsirBooks: 8,
      capturedAt: '2026-12-13',
    });
  });
});
