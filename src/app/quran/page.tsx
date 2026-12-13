import React from 'react';
import Link from 'next/link';
import {
  surahquran,
  totals,
  verseOfDay,
  riwayahSurahUrl,
  tafsirSurahUrl,
  surahByNumber,
  todayISO,
} from '@/lib/surahquran';

/**
 * صفحة «فهرس القرآن · جسر surahquran.com» — تعرض ما في السجل المرجعي فقط.
 *
 * قاعدتا الصفحة أختا قاعدتَي /system:
 * 1. لا رقم بلا ملف — كل عدد هنا يُقرأ من src/data/surahquran.json، وكل رابط
 *    يعود إلى surahquran.com (المصدر المُلتقط في docs/evidence/).
 * 2. الغياب يُعلَن — «آية اليوم» هنا **مرجع ورابط** لا نص آية: النص محفوظ
 *    لأصحابه، وهذه الصفحة فهارس وإحالات. أنماط الروابط موسومة: مرصودة من
 *    صفوف المصدر أو مشتقة من نفس القالب — لا تُروَّج المشتق كمرصود.
 */

export const dynamic = 'force-dynamic';

const CARD =
  'rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#12151e] p-5 space-y-3';
const MUTED = 'text-[11px] text-zinc-500 dark:text-zinc-400';
const LINK_CARD =
  'block rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 hover:border-emerald-500/60 transition-colors';
const PILL_OBSERVED =
  'text-[9px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold';
const PILL_DERIVED =
  'text-[9px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 font-semibold';

function PatternPill({ basis }: { basis: string }) {
  return (
    <span className={basis.startsWith('observed') ? PILL_OBSERVED : PILL_DERIVED}>
      {basis.startsWith('observed') ? 'نمط مرصود' : basis === 'hub-index' ? 'فهرس مركزي' : 'نمط مشتق (نفس القالب)'}
    </span>
  );
}

function VerseOfDayCard({ today }: { today: string }) {
  const verse = verseOfDay(today);
  const ibnKathir = surahquran.tafsir.find((t) => t.id === 'tafsir-ibn-kathir')!;
  const tafsirUrl = tafsirSurahUrl(ibnKathir, surahByNumber(verse.surah.number));
  return (
    <section id="verse-of-the-day" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">آية اليوم · مرجع حتمي</h2>
        <span className={MUTED}>
          تاريخ UTC <bdi dir="ltr">{today}</bdi> · المرجع <bdi dir="ltr">{verse.ref}</bdi>
        </span>
      </div>
      <p className="text-sm leading-7">
        <b className="text-emerald-700 dark:text-emerald-300">{verse.surah.name}</b> — الآية رقم{' '}
        <bdi dir="ltr">{verse.ayah}</bdi> (الترتيب العام <bdi dir="ltr">{verse.ordinal}</bdi> من{' '}
        <bdi dir="ltr">{totals().ayahs}</bdi>).
      </p>
      <p className="text-sm leading-7">
        <a href={verse.url} target="_blank" rel="noreferrer" className="underline">
          اقرأ السورة على surahquran.com
        </a>
        {' · '}
        <a href={tafsirUrl} target="_blank" rel="noreferrer" className="underline">
          تفسير ابن كثير للصفحة نفسها
        </a>
      </p>
      <p className={`${MUTED} leading-relaxed`}>
        المرجع محسوب حتميًا من جدول السور (أيام UTC منذ 1970-01-01 mod مجموع الآيات + 1) —
        نفس التاريخ يعطي نفس المرجع في كل بيئة، وبلا عشوائية. لا نص آية معروض هنا:
        البيانات في هذا الموقع فهارس وروابط وحسب.
      </p>
    </section>
  );
}

function CatalogSection({
  id,
  title,
  intro,
  entries,
}: {
  id: string;
  title: string;
  intro: string;
  entries: { id: string; title: string; url: string; patternBasis?: string }[];
}) {
  return (
    <section id={id} className={CARD}>
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="text-sm leading-7">{intro}</p>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map((entry) => (
          <a key={entry.id} href={entry.url} target="_blank" rel="noreferrer" className={LINK_CARD}>
            <span className="block text-sm font-bold">{entry.title}</span>
            {entry.patternBasis && (
              <span className="mt-1 inline-block">
                <PatternPill basis={entry.patternBasis} />
              </span>
            )}
          </a>
        ))}
      </div>
    </section>
  );
}

function SurahTable() {
  const t = totals();
  return (
    <section id="surahs" className={CARD}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">فهرس السور · {t.surahs} سورة</h2>
        <span className={MUTED}>
          {t.ayahs} آية · مكية {t.makkah} · مدنية {t.madinah} (كما نشره المصدر)
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-right text-xs text-zinc-500 dark:text-zinc-400">
              <th className="p-2">م</th>
              <th className="p-2">السورة</th>
              <th className="p-2">النوع</th>
              <th className="p-2">الآيات</th>
              <th className="p-2">الصفحة</th>
              <th className="p-2">قراءة · تفسير</th>
            </tr>
          </thead>
          <tbody>
            {surahquran.surahs.map((surah) => {
              const ibn = surahquran.tafsir.find((x) => x.id === 'tafsir-ibn-kathir')!;
              return (
                <tr key={surah.number} className="border-t border-zinc-100 dark:border-zinc-800">
                  <td className="p-2 tabular-nums">
                    <bdi dir="ltr">{surah.number}</bdi>
                  </td>
                  <td className="p-2 font-semibold">
                    <a href={surah.url} target="_blank" rel="noreferrer" className="underline">
                      {surah.name}
                    </a>
                  </td>
                  <td className="p-2">{surah.revelationRaw}</td>
                  <td className="p-2 tabular-nums">
                    <bdi dir="ltr">{surah.ayahs}</bdi>
                  </td>
                  <td className="p-2 tabular-nums">
                    <bdi dir="ltr">{surah.page}</bdi>
                  </td>
                  <td className="p-2 text-xs">
                    <a href={surah.url} target="_blank" rel="noreferrer" className="underline">
                      حفص
                    </a>
                    {' · '}
                    <a
                      href={riwayahSurahUrl(surahquran.riwayat.find((r) => r.id === 'warsh')!, surah.number)}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      ورش
                    </a>
                    {' · '}
                    <a href={tafsirSurahUrl(ibn, surah)} target="_blank" rel="noreferrer" className="underline">
                      ابن كثير
                    </a>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function QuranIndexView({ today }: { today: string }) {
  const t = totals();
  return (
    <main
      dir="rtl"
      className="min-h-screen bg-zinc-50 dark:bg-[#0b0d12] text-zinc-900 dark:text-zinc-100 p-6 md:p-12"
    >
      <div className="max-w-4xl mx-auto space-y-8">
        <header className="space-y-3">
          <Link href="/system" className="text-xs text-brand-red-500 hover:underline">
            ← حالة الحراس
          </Link>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight">
            فهرس القرآن · جسر surahquran.com
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 leading-relaxed">
            {t.surahs} سورة و{t.ayahs} آية و{t.riwayat} روايات و{t.tafsirBooks} كتب تفسير — كلها
            بيانات مرجعية وروابط إلى surahquran.com، مُلتقطة في{' '}
            <code className="text-[10px]">{surahquran.meta.captureEvidence}</code> ({t.capturedAt})،
            ومبنية في <code className="text-[10px]">src/data/surahquran.json</code>. لا نصوص آيات
            ولا نصوص تفسير هنا — النص محفوظ لأصحابه.
          </p>
        </header>

        <VerseOfDayCard today={today} />

        <CatalogSection
          id="riwayat"
          title={`الروايات · ${surahquran.riwayat.length} روايات`}
          intro="كل رواية لها فهرس سور كامل على المصدر. النمط الموسوم «مرصود» أُخذ من صفوف حقيقية في اللقطة، و«مشتق» وُسّع من نفس قالب الموقع دون إعادة رصده لكل رواية."
          entries={surahquran.riwayat.map((r) => ({
            id: r.id,
            title: r.title,
            url: r.indexUrl,
            patternBasis: r.patternBasis,
          }))}
        />

        <CatalogSection
          id="tafsir"
          title={`التفاسير · ${t.tafsirBooks} كتب`}
          intro="روابط فهارس التفاسير كما تظهر في تنقل المصدر، مع الإعراب وفهرس «تفسير سور القرآن» المركزي. روابط كل سورة داخل التفسير مشتقة من القالب المرصود (صفحة بداية السورة)."
          entries={surahquran.tafsir.map((x) => ({
            id: x.id,
            title: x.title,
            url: x.indexUrl,
            patternBasis: x.patternBasis,
          }))}
        />

        <CatalogSection
          id="audio"
          title="المكتبة الصوتية"
          intro="روابط التلاوات والقراء والإذاعات كما ينظّمها المصدر — إحالات فقط، لا ملفات صوتية في هذا المستودع."
          entries={surahquran.audio}
        />

        <CatalogSection
          id="core-and-services"
          title="مخدمات قرآنية ومصادر مرافقة"
          intro="الخدمات التفاعلية للمصدر (الحفظ، الاختبار، آية اليوم، المتشابهات، المعجم) مع مصادر مرافقة (الأجزاء، الأحزاب، الصفحات، التجويد، الترجمات، فضائل السور)."
          entries={[...surahquran.services, ...surahquran.core]}
        />

        <SurahTable />

        <footer
          className={`${MUTED} leading-relaxed border-t border-zinc-200 dark:border-zinc-800 pt-4 space-y-2`}
        >
          <p>
            حدود معلنة: نوع النزول معروض كما نشره المصدر حرفيًا — فيه ثلاث اختلافات عن أغلب
            المراجع المقنّنة (النور 24، والفلق والناس 113 و114)، ولا تُصحَّح صامتًا؛ التفاصيل في{' '}
            <code className="text-[10px]">docs/QURAN-SOURCES-AR.md</code>.
          </p>
          <p>
            البوابة: <code className="text-[10px]">python3 tools/surahquran_engine.py --check</code>{' '}
            — تعيد بناء السجل من اللقطة بايتًا ببايت وتفشل عند أي انحراف. التحديث من الحيّ:{' '}
            <code className="text-[10px]">{surahquran.meta.updateCommand}</code> (يحتاج شبكة إلى
            surahquran.com، وهو مسار غير مُختبَر في بيئة البناء).
          </p>
        </footer>
      </div>
    </main>
  );
}

export default function QuranPage() {
  return <QuranIndexView today={todayISO()} />;
}
