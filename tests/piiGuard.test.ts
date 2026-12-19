// This suite exercises agent behavior independently of task persistence;
// task ownership, storage failures and route integration have dedicated tests.
vi.mock('@/lib/agentTaskStore', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/agentTaskStore')>(),
  resolveAgentTask: async () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
}));

import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import {
  createPiiVault,
  createStreamRehydrator,
  isPhoneLike,
  isValidEgyptianNationalId,
  luhnValid,
  redactPii,
  rehydratePii,
  vaultSummary,
} from '@/lib/piiGuard';
import { POST as agentPost } from '@/app/api/agent/route';
import * as requireAuth from '@/lib/requireAuth';

// ---------------------------------------------------------------------------
// وحدة piiGuard — إخفاء واستعادة
// ---------------------------------------------------------------------------

describe('piiGuard.redactPii — الأنواع الخمسة', () => {
  it('يخفي البريد الإلكتروني ويستعيده (سياق عربي)', () => {
    const vault = createPiiVault();
    const redacted = redactPii('راسلني على ahmed.mohamed@example.com غداً صباحاً', vault);
    expect(redacted).toBe('راسلني على [EMAIL_1] غداً صباحاً');
    expect(vault.total).toBe(1);
    expect(vault.counts.email).toBe(1);
    expect(rehydratePii('تم الإرسال إلى [EMAIL_1] ✅', vault)).toBe(
      'تم الإرسال إلى ahmed.mohamed@example.com ✅'
    );
  });

  it('القيمة نفسها في موضعين تأخذ الرمز نفسه (dedup)', () => {
    const vault = createPiiVault();
    const redacted = redactPii('من sara@corp.com إلى sara@corp.com مرة أخرى', vault);
    expect(redacted).toBe('من [EMAIL_1] إلى [EMAIL_1] مرة أخرى');
    expect(vault.total).toBe(1);
  });

  it('يخفي الهواتف المصرية بكل الصيغ (محلي، +20، 0020، فواصل، أرقام عربية مشرقية)', () => {
    const cases = ['01012345678', '+201012345678', '00201012345678', '0100 123 4567', '٠١٠١٢٣٤٥٦٧٨'];
    for (const phone of cases) {
      const vault = createPiiVault();
      const redacted = redactPii(`اتصل بـ ${phone} الآن`, vault);
      expect(redacted).toBe('اتصل بـ [PHONE_1] الآن');
      expect(rehydratePii(redacted, vault)).toBe(`اتصل بـ ${phone} الآن`);
    }
  });

  it('يخفي رقم دولي صريح بـ + وطول مقبول', () => {
    const vault = createPiiVault();
    expect(redactPii('call +44 7911 123456 please', vault)).toBe('call [PHONE_1] please');
  });

  it('يخفي الرقم القومي المصري الصالح ويرفض التاريخ المستحيل', () => {
    const vault = createPiiVault();
    expect(redactPii('الرقم القومي 29901011234567 للموظف', vault)).toBe(
      'الرقم القومي [NATIONAL_ID_1] للموظف'
    );
    const vault2 = createPiiVault();
    const invalid = redactPii('القيمة 29913321234567 ليست هوية (شهر 13)', vault2);
    expect(invalid).toContain('29913321234567');
    expect(vault2.total).toBe(0);
  });

  it('يخفي البطاقات المارة بفحص Luhn فقط (بفواصل أو بدون)', () => {
    const vault = createPiiVault();
    expect(redactPii('ادفع ببطاقة 4242 4242 4242 4242 الآن', vault)).toBe('ادفع ببطاقة [CARD_1] الآن');
    const vault2 = createPiiVault();
    // 16 رقماً لكنها تفشل Luhn → ليست بطاقة، تُترك كما هي.
    const notCard = redactPii('المرجع 1234567812345678 للطلب', vault2);
    expect(notCard).toContain('1234567812345678');
    expect(vault2.counts.card).toBe(0);
  });

  it('يخفي الأسرار معروفة البادئات وJWT وBearer', () => {
    const vault = createPiiVault();
    const text = [
      'key=sk-proj-abcdef123456',
      'ghp_abcdefghijklmnop',
      'eyJhbGciOiJIUzI1NiIs.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4',
      'Authorization: Bearer abcdef1234567890ABCD',
    ].join(' ');
    const redacted = redactPii(text, vault);
    expect(redacted).not.toContain('sk-proj');
    expect(redacted).not.toContain('ghp_');
    expect(redacted).not.toContain('eyJhbGciOi');
    expect(redacted).not.toContain('abcdef1234567890ABCD');
    expect(vault.counts.secret).toBe(4);
  });

  it('لا يمس الإيجابيات الكاذبة الشائعة: منافذ، سنوات، تواريخ، إصدارات، أرقام عادية', () => {
    const vault = createPiiVault();
    const text =
      'المنفذ 3000 والعام 2026-12-07 والإصدار 16.5.0 و max_tokens 8192 و node 24/26 والسعر ٣٥٠ جنيه وميتين وخمسين كلمة';
    expect(redactPii(text, vault)).toBe(text);
    expect(vault.total).toBe(0);
  });

  it('لا يخفي رقماً قومياً داخل سلسلة أرقام أطول (حدود صارمة)', () => {
    const vault = createPiiVault();
    const text = 'القيمة 1299010112345678 طويلة جداً';
    expect(redactPii(text, vault)).toBe(text);
  });

  it('نص بلا PII يمر دون تغيير وبلا رموز', () => {
    const vault = createPiiVault();
    const text = 'ابنِ صفحة هبوط لمنتج SaaS بثلاث خطط أسعار';
    expect(redactPii(text, vault)).toBe(text);
    expect(vault.total).toBe(0);
  });
});

describe('piiGuard — أدوات التحقق المنفصلة', () => {
  it('luhnValid', () => {
    expect(luhnValid('4242424242424242')).toBe(true);
    expect(luhnValid('1234567812345678')).toBe(false);
    expect(luhnValid('123')).toBe(false);
  });

  it('isValidEgyptianNationalId', () => {
    expect(isValidEgyptianNationalId('29901011234567')).toBe(true);
    expect(isValidEgyptianNationalId('٣٠٨٠١٢٥١٢٣٤٥٦٧')).toBe(true); // أرقام عربية مشرقية
    expect(isValidEgyptianNationalId('2990101123456')).toBe(false); // 13 رقماً
    expect(isValidEgyptianNationalId('19901011234567')).toBe(false); // قرن غير مدعوم
    expect(isValidEgyptianNationalId('29900321234567')).toBe(false); // يوم 32
  });

  it('isPhoneLike', () => {
    expect(isPhoneLike('01012345678')).toBe(true);
    expect(isPhoneLike('+201512345678')).toBe(true);
    expect(isPhoneLike('0101234567')).toBe(false); // قصير
    expect(isPhoneLike('01412345678')).toBe(false); // 4 ليست من 0125
    expect(isPhoneLike('2026-12-07')).toBe(false);
  });
});

describe('piiGuard.rehydratePii — الاستعادة', () => {
  it('متسامحة مع مسافات داخل القوسين وتترك الرموز المجهولة', () => {
    const vault = createPiiVault();
    redactPii('بريدي user@mail.com', vault);
    expect(rehydratePii('أرسلت إلى [ EMAIL_1 ] و [PHONE_9] مجهول', vault)).toBe(
      'أرسلت إلى user@mail.com و [PHONE_9] مجهول'
    );
  });

  it('بلا vault أو بلا رموز: عودة فورية دون مساس', () => {
    const vault = createPiiVault();
    expect(rehydratePii('نص عادي', vault)).toBe('نص عادي');
    redactPii('mail a@b.co هنا', vault);
    expect(rehydratePii('لا أقواس هنا', vault)).toBe('لا أقواس هنا');
  });

  it('vaultSummary ملخص حيادي بلا قيم', () => {
    const vault = createPiiVault();
    redactPii('a@b.co و a@c.co و 01012345678', vault);
    expect(vaultSummary(vault)).toBe('EMAIL×2, PHONE×1');
    expect(vaultSummary(vault)).not.toContain('a@b.co');
  });
});

describe('piiGuard.createStreamRehydrator — بث آمن عبر حدود المقاطع', () => {
  it('يجمع رمزاً منقسماً على مقطعين ويكمل النص بعده فوراً', () => {
    const vault = createPiiVault();
    redactPii('mail me at ahmed@example.com', vault);
    const rh = createStreamRehydrator(vault);
    expect(rh.push('راسل [EMA')).toBe('راسل ');
    expect(rh.push('IL_1] غداً')).toBe('ahmed@example.com غداً');
    expect(rh.flush()).toBe('');
  });

  it('يخرج النص العادي فوراً ويحجز ما بعد [ المفتوحة فقط', () => {
    const vault = createPiiVault();
    redactPii('call 01012345678', vault);
    const rh = createStreamRehydrator(vault);
    expect(rh.push('تم الاتصال بـ [PHONE_1] بنجاح، ')).toBe('تم الاتصال بـ 01012345678 بنجاح، ');
    expect(rh.push('والباقي [')).toBe('والباقي ');
    expect(rh.flush()).toBe('[');
  });

  it('قوس مفتوحة أطول من أي رمز تُخرج فائضها كنص عادي', () => {
    const vault = createPiiVault();
    redactPii('mail a@b.co', vault);
    const rh = createStreamRehydrator(vault);
    const longOpen = 'نص طويل [' + 'x'.repeat(40);
    // '[' + 40 x = 41 حرفاً محجوزاً؛ الفائض = 41 − 32 = 9 أحرف تُخرج فوراً.
    expect(rh.push(longOpen)).toBe('نص طويل [' + 'x'.repeat(8));
    expect(rh.flush()).toBe('x'.repeat(32));
  });

  it('vault فارغ = تمرير مباشر بلا حجز', () => {
    const rh = createStreamRehydrator(createPiiVault());
    expect(rh.push('أي [ نص')).toBe('أي [ نص');
    expect(rh.flush()).toBe('');
  });
});

// ---------------------------------------------------------------------------
// مستوى المسار — /api/agent: لا PII يغادر نحو المزوّد، والرد يعود مستعاداً
// ---------------------------------------------------------------------------

describe('/api/agent — حارس PII على الحدود', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('ينقّي prompt وhistory وfiles قبل المزوّد ويستعيد الرد مع سطر إفصاح', async () => {
    vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
      ok: true,
      user: { id: '00000000-0000-4000-8000-000000009901' },
      applyCookies: <T extends Response>(res: T): T => res,
    });

    let upstreamBody = '';
    vi.stubGlobal(
      'fetch',
      vi.fn().mockImplementation((_url: string, init: RequestInit) => {
        upstreamBody = String(init.body);
        return Promise.resolve(
          Response.json({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    thinking: 'وجدت البريد',
                    content: 'سأراسل [EMAIL_1] وأتصل بـ [PHONE_1].',
                    files: [],
                    suggestions: ['أكّد لـ [EMAIL_1]'],
                  }),
                },
              },
            ],
          })
        );
      })
    );

    const res = await agentPost(
      new NextRequest('https://celasay.vercel.app/api/agent', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.99.1.1' },
        body: JSON.stringify({
          prompt: 'راسل sara.ali@example.com واتصل بـ 01098765432',
          lang: 'ar',
          mode: 'agent',
          history: [{ role: 'user', content: 'بريدي الاحتياطي backup@mail.net' }],
          files: [
            {
              path: 'notes.md',
              content: 'جهة الاتصال: 01234567890',
              originalContent: '',
              language: 'markdown',
              updatedAt: '2026-12-07T00:00:00.000Z',
            },
          ],
          apiSettings: { provider: 'openai', apiKey: 'user-test-key-redaction-fixture' },
        }),
      })
    );

    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      content: string;
      suggestions: string[];
      terminalOutput: string[];
      simulated: boolean;
    };

    // 1) ما وصل المزوّد: رموز فقط، بلا أي قيمة أصلية.
    expect(upstreamBody).toContain('[EMAIL_1]');
    expect(upstreamBody).toContain('[PHONE_1]');
    expect(upstreamBody).not.toContain('sara.ali@example.com');
    expect(upstreamBody).not.toContain('backup@mail.net');
    expect(upstreamBody).not.toContain('01098765432');
    expect(upstreamBody).not.toContain('01234567890');

    // 2) ما عاد للمستخدم: القيم الأصلية مستعادة في المحتوى والاقتراحات.
    expect(data.simulated).toBe(false);
    expect(data.content).toContain('sara.ali@example.com');
    expect(data.content).toContain('01098765432');
    expect(data.content).not.toContain('[EMAIL_1]');
    expect(data.suggestions[0]).toContain('sara.ali@example.com');

    // 3) إفصاح صادق بلا قيم في سجل الطرفية.
    const disclosure = data.terminalOutput.find((l) => l.includes('pii-guard'));
    expect(disclosure).toBeTruthy();
    expect(disclosure).toContain('EMAIL×2'); // بريد الطلب + بريد السجل (قيمتان)
    expect(disclosure).not.toContain('sara.ali@example.com');
  });

  it('طلب بلا PII: لا سطر إفصاح ولا تغيير', async () => {
    vi.spyOn(requireAuth, 'requireUser').mockResolvedValue({
      ok: true,
      user: { id: '00000000-0000-4000-8000-000000009902' },
      applyCookies: <T extends Response>(res: T): T => res,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        Response.json({ choices: [{ message: { content: JSON.stringify({ content: 'ok', files: [] }) } }] })
      )
    );

    const res = await agentPost(
      new NextRequest('https://celasay.vercel.app/api/agent', {
        method: 'POST',
        headers: { 'x-forwarded-for': '10.99.1.2' },
        body: JSON.stringify({
          prompt: 'ابنِ صفحة هبوط',
          lang: 'ar',
          mode: 'agent',
          apiSettings: { provider: 'openai', apiKey: 'user-test-key-redaction-fixture' },
        }),
      })
    );
    const data = (await res.json()) as { terminalOutput?: string[] };
    expect(res.status).toBe(200);
    expect((data.terminalOutput ?? []).some((l) => l.includes('pii-guard'))).toBe(false);
  });
});
