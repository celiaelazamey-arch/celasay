import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PROVIDERS,
  buildAgentBody,
  buildPrompt,
  buildSyncBody,
  classifyReply,
  describeAttribution,
  makeNonce,
  makePassword,
  maskDigest,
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

  it('يقبل نداءً جديدًا بوسم موديل', () => {
    const r = classifyReply({ simulated: false, modelLabel: 'gemini-2.0-flash' }, 'gemini');
    assert.equal(r.verdict, 'real');
    assert.equal(r.attribution, 'match');
  });

  it('يقبل بصيغة openrouter التي تحمل شرطة مائلة', () => {
    const r = classifyReply({ simulated: false, modelLabel: 'meta-llama/llama-3.1-70b' }, 'openrouter');
    assert.equal(r.verdict, 'real');
    assert.equal(r.attribution, 'match');
  });

  it('لا يدّعي انطباقًا لا يراه', () => {
    assert.equal(describeAttribution('gemma-2-9b', 'gemini'), 'unclear');
  });
});

describe('summarize — النجاح الكلي لا يُشتق من جزء', () => {
  const real = (provider) => ({ provider, verdict: 'real', label: 'x' });

  it('ينجح فقط بثلاثة مزوّدين وحفظ/استرجاع مطابق', () => {
    const s = summarize(PROVIDERS.map(real), { save: true, restore: true, restoreMatched: true });
    assert.equal(s.ok, true);
    assert.equal(s.providersProven.length, 3);
  });

  it('يفشل إذا سقط مزوّد واحد', () => {
    const s = summarize([real('openai'), real('gemini'), { provider: 'openrouter', verdict: 'cached' }], {
      save: true,
      restore: true,
      restoreMatched: true,
    });
    assert.equal(s.ok, false);
    assert.equal(s.counts.cached, 1);
  });

  it('يفشل إذا لم يثبت الاسترجاع', () => {
    const s = summarize(PROVIDERS.map(real), { save: true, restore: true, restoreMatched: false });
    assert.equal(s.ok, false);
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

describe('الاعتماد', () => {
  it('لا يُخرج كلمة المرور، بل بصمة', () => {
    const pwd = makePassword();
    const digest = maskDigest(pwd);
    assert.equal(digest.length, 10);
    assert.ok(!digest.includes(pwd));
    assert.equal(maskDigest(pwd), digest);
  });

  it('كلمة المرور عشوائية وطويلة وآمنة للرابط', () => {
    const a = makePassword();
    const b = makePassword();
    assert.notEqual(a, b);
    assert.ok(a.length >= 32);
    assert.match(a, /^[A-Za-z0-9_-]+$/);
  });
});
