import entries from '@/data/sunnah.json';
import { normalizeRequest } from '@/lib/quranCharter';

type Entry = (typeof entries)[number];
export function reference(entry: Entry) {
  return `${entry.book === 'bukhari' ? 'صحيح البخاري' : 'صحيح مسلم'}، رقم ${entry.number}`;
}

// Number in the edition file name is NOT necessarily the Arabic citation number.
export function sourceUrl(entry: Entry) {
  return `https://github.com/fawazahmed0/hadith-api/blob/df57907be35291c91ad6a6691180e22ca9920784/editions/ara-${entry.book}/${entry.sourceId}.json`;
}

// Match the entire reference or topic, never the nearest embedding. Normalization
// applies only to the query. Neither the quoted text nor its source is generated.
export function sunnahAnswer(prompt: string, lang: 'ar' | 'en'): string | null {
  const text = normalizeRequest(prompt).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632))
    .replace(/\s+/g, ' ').trim().replace(/[؟?.!]+$/, '').trim();
  const ref = /^(?:(?:اعرض|اذكر|هات|اكتب|اعطني|show) (?:لي )?)?(?:نص )?(?:حديثا? )?(?:صحيح |sahih )?(البخاري|مسلم|bukhari|muslim)\s*[:#،,]?\s*(?:حديث |hadith )?(?:رقم )?(\d+)$/.exec(text);
  const topic = /^(?:(?:اعرض|اذكر|هات|اكتب|اعطني) (?:لي )?)?حديث(?:ا)? (?:صحيحا? )?(?:عن |في )?(.+)$/.exec(text);
  if (ref || topic) {
    const book = ref && (['البخاري', 'bukhari'].includes(ref[1]) ? 'bukhari' : 'muslim');
    const item = entries.find(e => ref
      ? e.book === book && e.number === Number(ref[2])
      : normalizeRequest(e.topic) === topic?.[1]);
    if (item) {
      const label = lang === 'ar' ? 'مقتطف من الحديث' : 'Arabic excerpt';
      return `${label} — ${reference(item)}\n\n«${item.excerpt}»\n\n${lang === 'ar' ? 'تطبيق برمجي مقترح، وليس من الحديث' : 'Engineering application, not part of the hadith'}: ${lang === 'ar' ? item.application : item.instruction}`;
    }
  }
  // Avoid treating ordinary Arabic adjectives such as «تطبيق حديث» as citations.
  if (!ref && !topic && !/(?:^|[^\p{L}])(?:(?:ال)?احاديث|الحديث النبوي|حديثا? (?:النبي|الرسول|شريف|صحيح|عن|رقم)|(?:صحه|تخريج|نص|شرح|صح|هذا|هل|اعطني|اذكر|هات|اريد|اكتب|اعرض) (?:لي )?(?:ال)?حديثا?|(?:قال|يقول) (?:النبي|الرسول|رسول الله)|صحيح (?:مسلم|البخاري)|البخاري|مسلم\s*[:#]?\s*\d+|hadiths?|hadeeth|ahadith|bukhari|sahih muslim|muslim\s*[:#]?\s*\d+|prophet (?:say|said))(?!\p{L})/u.test(text)) return null;
  return lang === 'ar'
    ? 'لا أستطيع توثيق المطلوب من السجل المحلي المحدود. هذا ليس حكمًا على صحة الحديث أو ضعفه. راجع المصدر أو مختصًا، أو اطلب مقتطفًا مثل «صحيح البخاري 69» أو «حديث عن الرفق».'
    : 'I cannot verify this request from the limited local register. This is not a judgment on authenticity. Consult a specialist or request an excerpt such as “Sahih Muslim 2594”.';
}
