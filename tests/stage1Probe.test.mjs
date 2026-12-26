import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROVIDERS,
  buildAgentBody,
  buildPrompt,
  EXPECTED_LABEL,
  buildHeaders,
  buildSyncBody,
  buildSyncEvidence,
  classifyReply,
  makeNonce,
  shouldSkipSignup,
  summarize,
} from '../tools/stage1Probe.mjs';

/**
 * المرحلة 1: الحارس الحقيقي هو التصنيف. لو عُدّ ردّ الكاش «حقيقيًا»
 * لصار التقرير ادّعاءً كاذبًا — وهذا ما وقع فعلًا في خطة سابقة.
 */
describe('classifyReply — الفصل بين «حقيقي» و«يبدو حقيقيًا»', () => {
  it('يرفض محرك العرض', () => {
    const r = classifyReply({ simulated: true, modelLabel: 'gpt-4o-mini' }, 'openai');
    assert.equal(r.verdict, 'simulated');
  });

  it('يرفض ردّ الكاش حتى لو حمل simulated:false', () => {
    const r = classifyReply({ simulated: false, modelLabel: 'gpt-4o-mini · semantic-cache' }, 'openai');
    assert.equal(r.verdict, 'cached');
  });

  it('يرفض السقوط إلى بديل', () => {
    const r = classifyReply({ simulated: false, modelLabel: 'gpt-4o-mini', fallbackReason: 'quota' }, 'openai');
    assert.equal(r.verdict, 'fallback');
  });

  it('يرفض ردًّا بلا وسم موديل (لا نسبة ممكنة)', () => {
    assert.equal(classifyReply({ simulated: false, modelLabel: '' }, 'gemini').verdict, 'error');
  });

  it('يرفض ردّ خطأ صريحًا', () => {
    assert.equal(classifyReply({ ok: false, error: 'rate-limited' }, 'gemini').verdict, 'error');
  });

  it('يقبل النداء الجديد بوسم مطابق حرفيًا', () => {
    const r = classifyReply({ simulated: false, modelLabel: EXPECTED_LABEL.gemini }, 'gemini');
    assert.equal(r.verdict, 'real');
    assert.equal(r.attribution, 'match');
  });

  it('يرفض وسمًا لا يطابق المزوّد المطلوب — لا تكهن', () => {
    const r = classifyReply({ simulated: false, modelLabel: 'meta-llama/llama-3.1-70b' }, 'openrouter');
    assert.equal(r.verdict, 'unattributed');
    assert.equal(r.expectedLabel, EXPECTED_LABEL.openrouter);
  });

  it('يميّز openrouter عن openai ولو تشابه الوسم', () => {
    assert.equal(classifyReply({ modelLabel: EXPECTED_LABEL.openai }, 'openai').verdict, 'real');
    assert.equal(classifyReply({ modelLabel: EXPECTED_LABEL.openai }, 'openrouter').verdict, 'unattributed');
    assert.equal(classifyReply({ modelLabel: EXPECTED_LABEL.openrouter }, 'openrouter').verdict, 'real');
  });
});

describe('summarize — النجاح الكلي لا يُشتق من جزء', () => {
  const real = (provider) => ({ provider, verdict: 'real', label: 'x' });

  it('ينجح فقط بثلاثة مزوّدين مطابقين وحفظ/استرجاع مطابق', () => {
    const s = summarize(PROVIDERS.map(real), buildSyncEvidence({ saveOk: true, restoreMatched: true }));
    assert.equal(s.ok, true);
    assert.equal(s.providersProven.length, 3);
  });

  it('يفشل إذا سقط مزوّد واحد', () => {
    const s = summarize([real('openai'), real('gemini'), { provider: 'openrouter', verdict: 'cached' }], {
      saveOk: true,
      restoreMatched: true,
    });
    assert.equal(s.ok, false);
    assert.equal(s.counts.cached, 1);
  });

  it('يفشل إذا لم يثبت الاسترجاع', () => {
    const s = summarize(PROVIDERS.map(real), buildSyncEvidence({ saveOk: true, restoreMatched: false }));
    assert.equal(s.ok, false);
  });

  /**
   * حارس الانفصال الذي وقع فعلًا في 9e04453: `main` كان يبني
   * { saveOk, restoreMatched } و`summarize` يقرأ `save`/`restore`، فصار
   * `syncOk` يساوي false في كل تشغيل ناجح.
   */
  it('يقرأ نفس الكائن الذي يبنيه main — لا انفصال عقد', () => {
    const fromMain = buildSyncEvidence({ saveOk: true, restoreMatched: true, filesRestored: 1, sessionId: 's' });
    assert.equal(fromMain.saveOk, true);
    assert.equal(fromMain.restoreMatched, true);
    assert.equal(summarize(PROVIDERS.map(real), fromMain).syncOk, true);
  });

  it('لا يقبل العقد القديم { save, restore } صامتًا', () => {
    const legacy = { save: true, restore: true, restoreMatched: true };
    assert.equal(summarize(PROVIDERS.map(real), legacy).syncOk, false);
  });

  it('المصنع لا يحوّل القيم غير المنطقية إلى نجاح', () => {
    const junk = buildSyncEvidence({ saveOk: 'yes', restoreMatched: 1, filesRestored: 'x' });
    assert.equal(junk.saveOk, false);
    assert.equal(junk.restoreMatched, false);
    assert.equal(junk.filesRestored, 0);
    assert.equal(junk.sessionId, '');
  });
});

describe('أجسام الطلبات', () => {
  it('تحمل البذرة في السؤال لإبطال الكاش', () => {
    const nonce = makeNonce();
    assert.ok(buildPrompt(nonce).includes(nonce));
    assert.equal(buildAgentBody(nonce, 'openai').apiSettings.provider, 'openai');
    assert.equal(buildAgentBody(nonce, 'openai').modelId, 'auto');
  });

  it('تطابق عقد /api/supabase', () => {
    const body = buildSyncBody('s1', 'x'.repeat(32), 'a/b.txt', 'c');
    assert.equal(body.action, 'sync');
    assert.equal(body.session.id, 's1');
    assert.deepEqual(body.session.files[0], { path: 'a/b.txt', content: 'c' });
    assert.ok(body.ownerToken.length >= 16);
  });
});

describe('تجاوز التسجيل — حساب مُنشأ من لوحة Supabase', () => {
  /**
   * حين يكون التسجيل الذاتي معطّلًا في المشروع، أو الحساب مؤكَّدًا يدويًا،
   * فنداء التسجيل إمّا يفشل أو يُنشئ حالة تأكيد لا نريدها. التجاوز صريح
   * ومعلَن في المخرج (`skipped`) لا صامت.
   */
  it('يُفعَّل بالعلم أو بالمتغيّر', () => {
    assert.equal(shouldSkipSignup(['--skip-signup'], {}), true);
    assert.equal(shouldSkipSignup([], { PROBE_SKIP_SIGNUP: '1' }), true);
    assert.equal(shouldSkipSignup([], { PROBE_SKIP_SIGNUP: 'true' }), true);
  });

  it('لا يُفعَّل افتراضيًا ولا بقيمة عشوائية', () => {
    assert.equal(shouldSkipSignup([], {}), false);
    assert.equal(shouldSkipSignup(['--dry-run'], {}), false);
    assert.equal(shouldSkipSignup([], { PROBE_SKIP_SIGNUP: '0' }), false);
    assert.equal(shouldSkipSignup([], { PROBE_SKIP_SIGNUP: 'yes' }), false);
  });
});

describe('الاعتماد — لا يلمس كلمة المرور', () => {
  it('كل طلب يحمل Origin مطابقًا للأصل (شرط ما بعد الكوكي)', () => {
    const headers = buildHeaders('https://celasay.vercel.app/', { size: () => 0, header: () => '' });
    assert.equal(headers.origin, 'https://celasay.vercel.app');
  });

  it('لا يُصدَّر أي دالة تُجزّئ كلمة مرور أو تولّدها', async () => {
    const mod = await import('../tools/stage1Probe.mjs');
    assert.equal(mod.maskDigest, undefined);
    assert.equal(mod.makePassword, undefined);
  });

  it('البذرة عشوائية ومختلفة في كل نداء', () => {
    assert.notEqual(makeNonce(), makeNonce());
    assert.match(makeNonce(), /^[0-9a-f]{12}$/);
  });
});
