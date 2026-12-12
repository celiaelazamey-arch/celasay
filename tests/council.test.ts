import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  COUNCIL_SEATS,
  assembleSession,
  assignSeatModels,
  buildDeliberationPacket,
  councilBrief,
  councilSummary,
  decideCouncil,
  extractObjections,
  simulatedOpinion,
  sanitizePriorDecisions,
  MAX_PRIOR_DECISIONS,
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

describe('توزيع النماذج على المقاعد — اختيار المستخدم أولًا', () => {
  const allAvailable = { openai: true, gemini: true, anthropic: true };
  const noneAvailable = { openai: false, gemini: false, anthropic: false };

  it('ثلاثة نموذجين مختلفين على الأقل حين تتوفر المفاتيح', () => {
    const routed = assignSeatModels(COUNCIL_SEATS, {
      requestedModelId: 'auto',
      available: allAvailable,
    });
    expect(routed).toHaveLength(3);
    expect(new Set(routed.map((r) => r.modelId)).size).toBeGreaterThanOrEqual(2);
    expect(routed.every((r) => r.routed)).toBe(true);
  });

  it('اختيار المستخدم الصريح يعلو على التفضيل — كل المقاعد على نموذجه', () => {
    const routed = assignSeatModels(COUNCIL_SEATS, {
      requestedModelId: 'gemini-3.6-flash',
      available: allAvailable,
    });
    expect(routed.map((r) => r.modelId)).toEqual([
      'gemini-3.6-flash',
      'gemini-3.6-flash',
      'gemini-3.6-flash',
    ]);
    expect(routed.every((r) => r.routed === false)).toBe(true);
  });

  it('مزوّد غائب ⇢ auto بدل فشل المقعد', () => {
    const routed = assignSeatModels(COUNCIL_SEATS, {
      requestedModelId: 'auto',
      available: { openai: true, gemini: false, anthropic: false },
    });
    const auditor = routed.find((r) => r.seat === 'auditor');
    expect(auditor?.modelId).toBe('gpt-6-luna');
    const designer = routed.find((r) => r.seat === 'designer');
    expect(designer?.modelId).toBe('auto');
    expect(designer?.routed).toBe(false);
  });

  it('لا مزوّد إطلاقًا ⇢ كل المقاعد auto (مجلس قالب موسوم)', () => {
    const routed = assignSeatModels(COUNCIL_SEATS, {
      requestedModelId: 'auto',
      available: noneAvailable,
    });
    expect(routed.every((r) => r.modelId === 'auto' && r.routed === false)).toBe(true);
  });

  it('التوزيع حتمي: نفس المدخلات ⇒ نفس المخرجات', () => {
    const a = assignSeatModels(COUNCIL_SEATS, { requestedModelId: 'auto', available: allAvailable });
    const b = assignSeatModels(COUNCIL_SEATS, { requestedModelId: 'auto', available: allAvailable });
    expect(a).toEqual(b);
  });
});

describe('ذاكرة القرار — سياق لا أرشيف', () => {
  const prior = [
    {
      decision: 'blocked' as const,
      rationale: 'اعتراض مانع من المدقق الأمني — حق الإيقاف.',
      prompt: 'أضف تصدير ZIP',
      decidedAt: '2026-12-09T00:00:00.000Z',
    },
  ];

  it('البريّف يحمل القرار السابق وسببه حين يُمرَّر', () => {
    const brief = councilBrief(COUNCIL_SEATS[0], 'أعد المحاولة', { priorDecisions: prior });
    expect(brief).toContain('blocked');
    expect(brief).toContain('حق الإيقاف');
    expect(brief).toContain('رُفع المانع');
  });

  it('بلا قرار سابق لا يُضاف أي سطر ذاكرة (لا سياق مختلق)', () => {
    const brief = councilBrief(COUNCIL_SEATS[0], 'سؤال');
    expect(brief).not.toContain('القرار السابق');
  });

  it('يُمرَّر قرار واحد فقط — التاريخ الطويل يُغرق الطلب', () => {
    const many = [...prior, ...prior, ...prior];
    const brief = councilBrief(COUNCIL_SEATS[0], 'سؤال', { priorDecisions: many });
    // السطر المكرَّر هو سطر القرار نفسه («في هذه الجلسة:») لا كل ذكر للكلمة.
    expect(brief.match(/القرار السابق في هذه الجلسة/g)).toHaveLength(1);
  });

  it('وسم خاطئ أو سبب فارغ يُسقَط — لا يدخل سياقًا لا معنى له', () => {
    const bad = sanitizePriorDecisions([
      { decision: 'approved', rationale: 'x', prompt: '', decidedAt: '' },
      { decision: 'blocked', rationale: '', prompt: '', decidedAt: '' },
      { decision: 'blocked', rationale: 'سبب حقيقي', prompt: 'p', decidedAt: '' },
    ]);
    expect(bad).toHaveLength(1);
    expect(bad[0].rationale).toBe('سبب حقيقي');
  });

  it('القصّ يحدث في الدالة: لا سبب طويل ولا طلب طويل', () => {
    const [trimmed] = sanitizePriorDecisions([
      { decision: 'blocked', rationale: 'س'.repeat(500), prompt: 'p'.repeat(500), decidedAt: 'x' },
    ]);
    expect(trimmed.rationale.length).toBeLessThanOrEqual(240);
    expect(trimmed.prompt.length).toBeLessThanOrEqual(120);
  });

  it('سقف خمسة قرارات', () => {
    const many = Array.from({ length: 20 }, () => ({
      decision: 'proceed',
      rationale: 'سبب',
      prompt: 'p',
      decidedAt: '',
    }));
    expect(sanitizePriorDecisions(many)).toHaveLength(MAX_PRIOR_DECISIONS);
    expect(MAX_PRIOR_DECISIONS).toBe(5);
  });

  // الجولة الثانية — التمرير التداولي. المبدأ: مقعد يرى رأي زميله يناقضه
  // بالدليل؛ مقعد لا يراه يعطي الرأي نفسه بصياغة أخرى. الاختبار يقيس الأثر في
  // الـprompt نفسه، لا وجود الخيار في التوقيع.
  describe('جولة المداولة الثانية', () => {
    const peer = {
      fromSeat: 'architect' as const,
      fromSeatNameAr: 'المعماري',
      fromSeatNameEn: 'The Architect',
      summary: 'يكفي ملف واحد لهذا التغيير.',
      simulated: false,
    };

    it('الجولة الأولى لا تذكر زملاء — لا سطر إضافي', () => {
      const brief = councilBrief(COUNCIL_SEATS[1], 'مشكلة');
      expect(brief).not.toContain('الجولة الأولى');
      expect(brief).not.toContain(peer.summary);
    });

    it('الجولة الثانية تُمرّر الرأي وتطلب النقد لا التلخيص', () => {
      const brief = councilBrief(COUNCIL_SEATS[1], 'مشكلة', {
        deliberationPacket: [peer],
      });
      expect(brief).toContain(peer.summary);
      expect(brief).toContain('نقدها لا تلخيصها');
      // اللسان يحدّد السلوك: «أكملها» تُنتج إعادة صياغة لا نقدًا.
      expect(brief).not.toContain('أكملها');
    });

    it('رأي قالبي يُوسم بأنه قالب — المستخدم يعرف مصدره', () => {
      const brief = councilBrief(COUNCIL_SEATS[1], 'مشكلة', {
        deliberationPacket: [{ ...peer, simulated: true }],
      });
      expect(brief).toContain('قالب لا نموذج');
    });

    it('جولة ثانية بلا آراء تُعلَن خطأً ولا تمرّ صامتة', () => {
      const brief = councilBrief(COUNCIL_SEATS[1], 'مشكلة', { deliberationPacket: [] });
      expect(brief).toContain('لم تُمرَّر آراء');
      expect(brief).not.toContain('نقدها لا تلخيصها');
    });

    it('الملخّص يُقصّ إلى 600 حرف — يُقرأ ليناقَض لا ليُنسخ', () => {
      const long = 'ا'.repeat(2_000);
      const packet = buildDeliberationPacket({
        seat: 'architect',
        seatNameAr: 'المعماري',
        seatNameEn: 'The Architect',
        content: long,
        simulated: false,
        source: 'claude',
      });
      expect(packet.summary).toHaveLength(600);

      const brief = councilBrief(COUNCIL_SEATS[1], 'مشكلة', {
        deliberationPacket: [packet, { ...packet, fromSeat: 'designer' }, { ...packet, fromSeat: 'auditor' }, packet],
      });
      // ثلاثة مقاعد = ثلاثة آراء؛ رابع لا يُضاف.
      expect(brief.split('— «').length - 1).toBe(3);
    });
  });
});