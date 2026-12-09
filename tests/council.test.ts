import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  COUNCIL_SEATS,
  assembleSession,
  councilBrief,
  councilSummary,
  decideCouncil,
  extractObjections,
  simulatedOpinion,
} from '../src/lib/council';
import type { CouncilOpinion } from '../src/types/arena';

/**
 * عقد «المجلس الاستشاري». أهمّ ما يُقاس هنا ليس عدد المقاعد بل **اختلاف
 * ما يُرسل لكل مقعد**: مجلس يرى فيه الثلاثة نفس السياق هو رأي واحد مطبوع
 * ثلاث مرات، وهذا الفرق بين ميزة وزينة.
 */

const opinionFor = (
  seat: 'architect' | 'auditor' | 'designer',
  content: string,
  simulated = false
): CouncilOpinion => ({
  seat,
  seatNameAr: seat,
  seatNameEn: seat,
  content,
  simulated,
  source: simulated ? 'builtin-template' : 'test-model',
});

const cleanSeats = () => [
  opinionFor('architect', 'بنية بسيطة تكفي.'),
  opinionFor('auditor', 'الهوية قبل أي كتابة.'),
  opinionFor('designer', 'النتيجة قبل الإعدادات.'),
];

afterEach(() => vi.unstubAllEnvs());

describe('المقاعد الثلاثة — أدوار لا أسماء', () => {
  it('ثلاثة مقاعد بمعرّفات فريدة وترتيب معلن', () => {
    expect(COUNCIL_SEATS).toHaveLength(3);
    expect(new Set(COUNCIL_SEATS.map((s) => s.id)).size).toBe(3);
    expect([...COUNCIL_SEATS].sort((a, b) => a.order - b.order).map((s) => s.id)).toEqual([
      'architect',
      'auditor',
      'designer',
    ]);
  });

  it('المدقق وحده يملك حق الإيقاف', () => {
    // خطأ أمني لا يُصلَح بـ«تجربة مستخدم أفضل»: سلطة الحسم ليست متساوية.
    const blockers = COUNCIL_SEATS.filter((s) => s.canBlock).map((s) => s.id);
    expect(blockers).toEqual(['auditor']);
  });

  it('كل مقعد يرى بريّفًا مختلفًا — وهذه هي الخاصية التي تصنع مجلسًا', () => {
    const prompt = 'أضف تصدير ZIP لمساحة العمل';
    const briefs = COUNCIL_SEATS.map((s) => councilBrief(s, prompt, { files: ['src/a.ts'] }));
    expect(new Set(briefs).size).toBe(3);
    for (const brief of briefs) {
      expect(brief).toContain(prompt);
      expect(brief).toContain('[blocking]');
    }
    // كل مقعد يحمل تركيزه وحده، لا تركيز غيره.
    for (const seat of COUNCIL_SEATS) {
      const brief = councilBrief(seat, prompt);
      const others = COUNCIL_SEATS.filter((s) => s.id !== seat.id);
      for (const other of others) {
        expect(brief).not.toContain(other.focusAr);
      }
    }
  });

  it('البريّف يقصّ الطلب الطويل ولا يرسله كاملًا', () => {
    const brief = councilBrief(COUNCIL_SEATS[0], 'ا'.repeat(9_000));
    expect(brief.length).toBeLessThan(4_000);
  });
});

describe('استخراج الاعتراضات — بالوسم لا بالنبرة', () => {
  it('يقرأ الوسوم الثلاثة فقط', () => {
    const found = extractObjections(
      'auditor',
      'كلام عادي\n[blocking] لا تكتب مفتاح الخدمة في الواجهة.\n[condition] حدّد سقف الحجم.\n[note] التسمية أوضح.'
    );
    expect(found.map((o) => o.severity)).toEqual(['blocking', 'condition', 'note']);
    expect(found[0].text).toContain('مفتاح الخدمة');
  });

  it('نصّ بلا وسم لا يُنتج اعتراضًا (وإن بدا قاطعًا)', () => {
    // استنتاج الشدّة من النبرة يجعل القرار رهن صياغة النموذج لا رهن حكمه.
    expect(extractObjections('architect', 'هذا سيء جدًا ولا يجب فعله إطلاقًا.')).toEqual([]);
  });

  it('سقف ستة اعتراضات لكل مقعد', () => {
    const many = Array.from({ length: 20 }, (_, i) => `[blocking] اعتراض ${i}`).join('\n');
    expect(extractObjections('auditor', many)).toHaveLength(6);
  });

  it('وسم فارغ لا يُحتسب', () => {
    expect(extractObjections('auditor', '[blocking]   ')).toEqual([]);
  });
});

describe('حسم المجلس — قاعدة معلنة لا تصويت', () => {
  it('بلا اعتراضات ⇒ يُنفَّذ', () => {
    const decided = decideCouncil(cleanSeats(), []);
    expect(decided.decision).toBe('proceed');
  });

  it('اعتراض مانع من المدقق ⇒ موقوف، والسبب يذكر سلطة الإيقاف', () => {
    const decided = decideCouncil(cleanSeats(), [
      { seat: 'auditor', severity: 'blocking', text: 'تسريب مفتاح' },
    ]);
    expect(decided.decision).toBe('blocked');
    expect(decided.rationaleAr).toContain('حق الإيقاف');
  });

  it('اعتراض مانع من غير المدقق ⇒ موقوف أيضًا، لكن السبب مختلف', () => {
    const decided = decideCouncil(cleanSeats(), [
      { seat: 'designer', severity: 'blocking', text: 'شاشة بلا مخرج' },
    ]);
    expect(decided.decision).toBe('blocked');
    expect(decided.rationaleAr).toContain('لا يملك حق الإيقاف');
  });

  it('شرط فقط ⇒ يُنفَّذ بشروط ويُعدّ الشروط', () => {
    const decided = decideCouncil(cleanSeats(), [
      { seat: 'architect', severity: 'condition', text: 'سجّل الحدود' },
      { seat: 'designer', severity: 'note', text: 'التسمية' },
    ]);
    expect(decided.decision).toBe('proceed-with-conditions');
    expect(decided.rationaleAr).toContain('1 شرط');
  });

  it('ملاحظة وحدها لا توقف شيئًا', () => {
    const decided = decideCouncil(cleanSeats(), [
      { seat: 'designer', severity: 'note', text: 'تفصيل' },
    ]);
    expect(decided.decision).toBe('proceed');
  });

  it('مجلس ناقص ⇒ غير مكتمل، ولا يُسمّى الصمت موافقة', () => {
    const decided = decideCouncil([cleanSeats()[0]], []);
    expect(decided.decision).toBe('incomplete');
    expect(decided.rationaleAr).toContain('1 من 3');
  });
});

describe('الجلسة الكاملة', () => {
  it('تجمّع الاعتراضات من الآراء وترتّب المقاعد', () => {
    const session = assembleSession('مشكلة', [
      opinionFor('designer', 'ملاحظة [note] صغيرة'),
      opinionFor('architect', 'خطة [condition] شرط'),
      opinionFor('auditor', 'خطر [blocking] مانع'),
    ]);
    expect(session.opinions.map((o) => o.seat)).toEqual(['architect', 'auditor', 'designer']);
    expect(session.objections).toHaveLength(3);
    expect(session.decision).toBe('blocked');
  });

  it('تعدّ الآراء الحقيقية والقالبية بصراحة', () => {
    const session = assembleSession('مشكلة', [
      opinionFor('architect', 'أ', false),
      opinionFor('auditor', 'ب', true),
      opinionFor('designer', 'ج', true),
    ]);
    expect(session.liveSeats).toBe(1);
    expect(session.simulatedSeats).toBe(2);
    expect(councilSummary(session, 'ar')).toContain('من قالب موسوم: **2**');
  });

  it('الملخّص يعرض القرار وسببه بالإنجليزية أيضًا', () => {
    const session = assembleSession('x', cleanSeats());
    expect(councilSummary(session, 'en')).toContain('Council decision: Proceed');
    expect(councilSummary(session, 'ar')).toContain('قرار المجلس: يُنفَّذ');
  });
});

describe('الرأي القالبي — صادق حتى في الغياب', () => {
  it('كل مقعد قالبي يوسم نفسه ويحمل ملاحظة صريحة', () => {
    for (const seat of COUNCIL_SEATS) {
      const opinion = simulatedOpinion(seat, 'طلب');
      expect(opinion.simulated).toBe(true);
      expect(opinion.source).toBe('builtin-template');
      expect(opinion.noteAr).toBeTruthy();
      expect(opinion.content.length).toBeGreaterThan(20);
    }
  });

  it('القالب لا يدّعي تحليلًا لملفات المستخدم', () => {
    for (const seat of COUNCIL_SEATS) {
      const opinion = simulatedOpinion(seat, 'طلب');
      expect(`${opinion.noteAr}`).toContain('قالب');
    }
  });
});
