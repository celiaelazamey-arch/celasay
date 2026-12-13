import registerJson from '@/data/surahquran.json';

/**
 * طبقة الوصول لسجل surahquran — بيانات مرجعية وروابط فقط.
 *
 * المصدر الوحيد للحقيقة: src/data/surahquran.json (يُبنى من لقطة المصدر بأمر
 * `python3 tools/surahquran_engine.py --from-md ...`، وتثبّت بوابة
 * `--check` + tests/test_surahquran_engine.py انحرافه). لا نصوص آيات ولا نصوص
 * تفسير هنا — عزو وروابط قراءة على surahquran.com وحسب.
 *
 * خوارزمية «آية اليوم» هنا **مطابقة حرفيًا** لخوارزمية الأداة البايثونية
 * (tests/surahquran.test.ts يثبت التطابق بتشغيل الطرفين على نفس التواريخ):
 * رقم تسلسلي = (أيام UTC منذ 1970-01-01) mod مجموع الآيات + 1، يُمشى على
 * جدول السور حتى يقع على (سورة، آية). حتمية كاملة: نفس التاريخ = نفس المرجع.
 */

export type Revelation = 'مكية' | 'مدنية';

export interface Surah {
  number: number;
  name: string;
  revelation: Revelation;
  revelationRaw: string;
  ayahs: number;
  page: number;
  url: string;
}

export interface Riwayah {
  id: string;
  title: string;
  indexUrl: string;
  surahUrlPattern: string;
  patternBasis: string;
}

export interface TafsirBook {
  id: string;
  title: string;
  indexUrl: string;
  kind: 'book' | 'hub' | 'irab';
  surahUrlPattern: string | null;
  patternBasis: string;
}

export interface LinkEntry {
  id: string;
  title: string;
  url: string;
}

export interface SurahquranRegister {
  meta: {
    site: string;
    sourcePage: string;
    capturedAt: string;
    captureMethod: string;
    captureEvidence: string;
    generatedBy: string;
    updateCommand: string;
    checkCommand: string;
    scope: string;
    totalAyahs: number;
    revelationNote: string;
  };
  riwayat: Riwayah[];
  surahs: Surah[];
  tafsir: TafsirBook[];
  audio: LinkEntry[];
  core: LinkEntry[];
  services: LinkEntry[];
}

export interface VerseOfDay {
  date: string;
  epochDay: number;
  ordinal: number;
  surah: { number: number; name: string };
  ayah: number;
  ref: string;
  url: string;
}

export interface Totals {
  surahs: number;
  ayahs: number;
  makkah: number;
  madinah: number;
  riwayat: number;
  tafsirBooks: number;
  capturedAt: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export const surahquran = registerJson as unknown as SurahquranRegister;

/** تاريخ UTC اليوم بصيغة YYYY-MM-DD — حتمي عبر البيئات (الخادم UTC على Vercel). */
export function todayISO(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function sumAyahs(register: SurahquranRegister = surahquran): number {
  return register.surahs.reduce((sum, surah) => sum + surah.ayahs, 0);
}

export function totals(register: SurahquranRegister = surahquran): Totals {
  const makkah = register.surahs.filter((s) => s.revelation === 'مكية').length;
  return {
    surahs: register.surahs.length,
    ayahs: sumAyahs(register),
    makkah,
    madinah: register.surahs.length - makkah,
    riwayat: register.riwayat.length,
    tafsirBooks: register.tafsir.filter((t) => t.kind === 'book').length,
    capturedAt: register.meta.capturedAt,
  };
}

export function surahByNumber(
  number: number,
  register: SurahquranRegister = surahquran
): Surah {
  const surah = register.surahs.find((s) => s.number === number);
  if (!surah) throw new RangeError(`surah ${number} is outside 1..114`);
  return surah;
}

/** رابط السورة داخل باب الرواية: القالب {n} من اللقطة المرصودة. */
export function riwayahSurahUrl(riwayah: Riwayah, surahNumber: number): string {
  return riwayah.surahUrlPattern.replace('{n}', String(surahNumber));
}

/** رابط تفسير السورة: القالب {page} (صفحة بداية السورة) — والبديل فهرس الكتاب. */
export function tafsirSurahUrl(book: TafsirBook, surah: Surah): string {
  return book.surahUrlPattern
    ? book.surahUrlPattern.replace('{page}', String(surah.page))
    : book.indexUrl;
}

/**
 * آية اليوم: مرجع ورابط قراءة فقط (لا نص آية — النص محفوظ لأصحابه).
 * تاريخ UTC حتمي؛ التاريخ غير صالح يرمي خطأ بدل التمرير الصامت.
 */
export function verseOfDay(
  dateISO: string,
  register: SurahquranRegister = surahquran
): VerseOfDay {
  if (!DATE_RE.test(dateISO)) {
    throw new RangeError(`date must be YYYY-MM-DD, got ${dateISO}`);
  }
  const [year, month, day] = dateISO.split('-').map(Number);
  const utc = Date.UTC(year, month - 1, day);
  const probe = new Date(utc);
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new RangeError(`not a real calendar date: ${dateISO}`);
  }
  const epochDay = Math.floor(utc / DAY_MS);
  const total = sumAyahs(register);
  const ordinal = (epochDay % total) + 1;
  let walked = 0;
  for (const surah of register.surahs) {
    walked += surah.ayahs;
    if (ordinal <= walked) {
      const ayah = ordinal - (walked - surah.ayahs);
      return {
        date: dateISO,
        epochDay,
        ordinal,
        surah: { number: surah.number, name: surah.name },
        ayah,
        ref: `${surah.number}:${ayah}`,
        url: surah.url,
      };
    }
  }
  throw new Error('ordinal out of range — register totals disagree');
}
