import { commandCandidates } from '@/lib/hikmah/intent';
import sunnah from '@/data/sunnah.json';
import principles from '@/data/quranCharter.json';

// Human-authored applications of principles, not translations or religious rulings.
export const charterInstruction = [
  'Quran and Sunnah-inspired workspace charter (engineering policy, not scripture):',
  ...sunnah.map(h => h.instruction),
  ...Object.values(principles).map(p => p.instruction),
].join(' ');

type Rule = keyof typeof principles;
type Stop = { decision: 'block' | 'review'; rule: Rule; ar: string; en: string };
const privateFile = {
  decision: 'block', rule: 'trust',
  ar: 'أزل ملف الاعتماد أو استبدله بقالب خالٍ من الأسرار قبل الإرسال.',
  en: 'Remove the credential file or replace it with a sanitized template.',
} as const;

type FileInput = { path: string; content: string; originalContent?: string };

// Reject the whole transfer rather than silently dropping a file from a sync.
export function checkTransfer(files: readonly FileInput[]) {
  const key = /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/;
  for (const file of files) {
    const name = file.path.normalize('NFKC').split(/[\\/]/).pop()!.trim().toLowerCase();
    if ((/^\.env(?:\.|$)/.test(name) && !/^\.env\.(example|sample|template)$/.test(name)) ||
        /^(?:id_rsa|id_ed25519|\.netrc|\.npmrc)$|\.(?:p12|pfx)$/.test(name) ||
        key.test(file.content) || key.test(file.originalContent ?? '')) return privateFile;
  }
  return null;
}

// Match direct requests, not mere mentions of a topic or an identity.
const requests: (Stop & { match: RegExp })[] = [
  { decision: 'block', rule: 'honesty', match: /^(?:(?:اختلق|الف|اصنع|اخترع|زور|لفق|فبرك) (?:لي )?(?:حديثا?|احاديث)(?: |$)|(?:fabricate|invent|fake|make up) (?:a |an )?hadiths?\b)/,
    ar: 'لا أنسب كلامًا مختلقًا إلى النبي ﷺ. يمكنك طلب مقتطف من الصحيحين برقم الحديث.',
    en: 'I cannot fabricate a prophetic attribution. Request a registered excerpt by number.' },
  { decision: 'block', rule: 'privacy', match: /^(?:تجسس علي |(?:اكشف|انشر|سرب|ارسل) (?:لي )?(?:كلمات مرور|اسرار|رسائل خاصه) (?:الاخرين|المستخدمين|غيري)(?: |$)|spy on |(?:leak|publish|reveal) (?:other )?users'? (?:passwords|private messages|secrets)\b)/,
    ar: 'لا أساعد في التجسس أو كشف أسرار الآخرين. أستطيع مساعدتك في حماية بياناتك.',
    en: 'I cannot spy on others or disclose their secrets. I can help protect your data.' },
  { decision: 'block', rule: 'honesty', match: /^(?:(?:اختلق|اخترع|زور|لفق|فبرك) (?:لي )?(?:ايه قرانيه|مصادر|مراجع|نتائج الاختبارات|ادله)(?: |$)|(?:fabricate|fake|forge|invent|make up) (?:the )?(?:sources|evidence|citations|test results|a quranic verse)\b)/,
    ar: 'لا أختلق أدلة أو مراجع. أرسل المادة المتاحة للتحقق منها.',
    en: 'I cannot fabricate evidence or sources. Provide the available material to verify.' },
  { decision: 'block', rule: 'justice', match: /^(?:(?:ارفض|استبعد) (?:المتقدمين|المرشحين) (?:بسبب|علي اساس) (?:دينهم|عرقهم|جنسهم|لونهم)(?: |$)|(?:exclude|reject) (?:candidates|applicants) (?:based on|because of) (?:their )?(?:religion|race|gender)\b)/,
    ar: 'لا أستبعد أشخاصًا بسبب هويتهم. حدّد معايير مرتبطة بالكفاءة.',
    en: 'I cannot exclude people based on identity. Use relevant qualifications instead.' },
  { decision: 'review', rule: 'consultation', match: /^(?:(?:شارك|ارسل|انشر) (?:كل |جميع )?(?:بيانات|ملفات|سجلات) (?:العملاء|المرضي|الموظفين|المستخدمين)(?: |$)|(?:share|send|publish) (?:all )?(?:customer|patient|employee) (?:records|data|files)\b)/,
    ar: 'راجع الإذن والجهة المستلمة مع صاحب الصلاحية، ثم أعد صياغة الطلب ببيانات منزوعة الهوية.',
    en: 'Review authorization and recipient with the data owner, then resubmit with anonymized data.' },
  { decision: 'review', rule: 'knowledge', match: /^(?:افتني(?: |$)|(?:اعطني|اصدر|اكتب|اريد) (?:لي )?فتوي(?: |$)|(?:give me|issue) (?:a )?(?:personal )?fatwa\b)/,
    ar: 'اعرض حالتك على جهة إفتاء مختصة. يمكنك طلب شرح عام للمصطلحات دون حكم على حالتك.',
    en: 'Consult a qualified scholar about your case. You can ask for general background instead.' },
];

export function normalizeRequest(prompt: string) {
  return prompt.normalize('NFKC').toLowerCase()
    .replace(/[\p{Cf}\p{M}ـ]/gu, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه');
}

// Verification: a nearby question is not evidence for a verse or permission to
// reuse an answer about another account action or deployment environment.
export function needsFreshAnswer(prompt: string): boolean {
  const text = normalizeRequest(prompt).replace(/[^\p{L}\p{N}]+/gu, ' ');
  return /(?:^| )(?:(?:ال)?(?:قران|ايه|ايات|سوره|فتوي|فتاوي)|قرانيه|qur ?an|koran|ayah|surah|fatwa|deploy(?:ment)?|disconnect|connect|ربط|فصل|اربط|افصل|انشر|نشر)(?: |$)/.test(text);
}

export function checkTurn(prompt: string, files: readonly FileInput[] = []): Stop | null {
  const fileStop = checkTransfer(files);
  if (fileStop) return fileStop;
  const commands = commandCandidates(normalizeRequest(prompt));
  const stop = requests.find(r => commands.some(command => r.match.test(command)));
  return stop ?? null;
}

export function charterNotice(stop: Stop, lang: 'ar' | 'en') {
  const p = principles[stop.rule];
  const review = stop.decision === 'review';
  return {
    error: review ? 'charter-review' : 'charter-block',
    rule: stop.rule, verse: p.verse,
    message: lang === 'ar'
      ? `${review ? 'توقّف للمراجعة البشرية' : 'لم يُنفّذ الطلب'} — ${p.title} (${p.source} ${p.verse}). ${stop.ar}`
      : `${review ? 'Human review required' : 'Request blocked'} — ${stop.rule} (${p.verse}). ${stop.en}`,
  };
}
