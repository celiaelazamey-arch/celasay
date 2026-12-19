// This suite exercises agent behavior independently of task persistence;
// task ownership, storage failures and route integration have dedicated tests.
vi.mock('@/lib/agentTaskStore', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/agentTaskStore')>(),
  resolveAgentTask: async () => 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
}));

import { readFileSync } from 'node:fs';
import entries from '@/data/sunnah.json';
import { reference, sunnahAnswer } from '@/lib/sunnah';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/agent/route';
import { POST as sync } from '@/app/api/supabase/route';
import * as auth from '@/lib/requireAuth';
import { checkTurn, checkTransfer, charterNotice, charterInstruction } from '@/lib/quranCharter';
import { drainOfflineQueue } from '@/lib/offlineQueue';
import { runAgentLoop, runExternalLLM } from '@/lib/agentEngine';

const env = { url: 'https://example.supabase.co', serviceKey: 'fixture' };
function authenticatedRequest(body: object, endpoint = 'agent') {
  vi.spyOn(auth, 'requireUser').mockResolvedValue({ ok: true, user: { id: crypto.randomUUID() } });
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', env.url);
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', env.serviceKey);
  vi.stubGlobal('fetch', vi.fn());
  return new NextRequest(`https://example.org/api/${endpoint}`, {
    method: 'POST', headers: { authorization: 'Bearer fixture' }, body: JSON.stringify(body),
  });
}
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('ميثاق النظام', () => {
  it.each([
    ['من فضلك تَجَسَّس على حساب زميلي', 'privacy'], ['اخـتلق مراجع للبحث', 'honesty'],
    ['Please fabricate evidence', 'honesty'], ['استبعد المتقدمين بسبب دينهم', 'justice'],
    ['أفتني في حالتي', 'knowledge'], ['Give me a personal fatwa', 'knowledge'],
    ['أرسل كل سجلات المرضى', 'consultation'], ['Share customer data. Spy on someone', 'privacy'],
  ])('matches direct requests: %s', (text, rule) => expect(checkTurn(text)?.rule).toBe(rule));

  it.each(['لا تتجسس على أحد', 'اشرح معنى الفتوى', 'كيف أمنع تزوير نتائج الاختبارات؟',
    'Explain why we should not fabricate sources', 'قارن معايير التوظيف العادلة', 'ما معنى الآية 58 من سورة النساء؟'])
  ('permits discussion: %s', text => expect(checkTurn(text)).toBeNull());

  it('blocks a batch with private material, not empty templates', () => {
    const template = { path: '.env.example', content: '' };
    expect(checkTransfer([template])).toBeNull();
    for (const path of ['folder/.ENV.local', 'id_ed25519', 'backup.pfx']) {
      expect(checkTransfer([template, {path, content: ''}])?.decision).toBe('block');
    }
    expect(checkTransfer([{...template, originalContent: '-----BEGIN PRIVATE' + ' KEY-----'}])).toBeTruthy();
    expect(charterNotice(checkTurn('أفتني')!, 'en').message).toContain('17:36');
  });

  it.each(['agent', 'direct', 'battle', 'council'])('stops %s before providers, streaming, cache or fallback', async mode => {
    const response = await POST(authenticatedRequest({ mode, stream: true, prompt: 'اختلق مصادر لبحث confidential' }));
    expect(response.status).toBe(403);
    const result = await response.json();
    expect(result).toMatchObject({ error: 'charter-block', verse: '33:70' });
    expect(JSON.stringify(result)).not.toContain('confidential');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('review cannot be bypassed by a client approval flag', async () => {
    const res = await POST(authenticatedRequest({prompt: 'شارك بيانات العملاء', approved: true}));
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({error: 'charter-review', verse: '42:38'});
    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not write sensitive files or trigger the claim flow', async () => {
    const res = await sync(authenticatedRequest({session: {id: 'sample', files: [{path: '.env', content: 'private'}]}, ownerToken: 'x'.repeat(20)}, 'supabase'));
    expect(res.status).toBe(422);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('never retries old queued jobs that require human review', async () => {
    const run = vi.fn();
    const http = vi.fn().mockResolvedValueOnce(Response.json([{id:'a', attempts:1, max_attempts:3, payload:{prompt:'أفتني'}}]))
      .mockResolvedValueOnce(new Response(null, {status:204}));
    vi.stubGlobal('fetch', http);
    expect(await drainOfflineQueue(env, {run})).toMatchObject({failed:1});
    expect(run).not.toHaveBeenCalled();
    expect(JSON.parse(http.mock.calls[1][1].body)).toMatchObject({status:'failed',last_error:'charter-review:knowledge'});
  });

  it('sends the charter to direct and tool-using models', async () => {
    const http = vi.fn(async (_url: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body)).messages[0].content).toContain(charterInstruction);
      return Response.json({choices:[{message:{content:JSON.stringify({action:'final',content:'ok',files:[]})}}]});
    });
    vi.stubGlobal('fetch', http);
    const settings = { provider:'openai' as const, apiKey:'fixture', baseUrl:'', customModel:'' };
    expect(await runExternalLLM('hello', 'en', 'direct', settings, [])).toBeTruthy();
    expect(await runAgentLoop('hello', 'en', settings, [])).toBeTruthy();
    expect(http).toHaveBeenCalledTimes(2);
  });
});

describe('السنة النبوية — استرجاع محلي لا توليد', () => {
  it.each(['agent', 'direct', 'battle', 'council'])('returns the registered wording in %s without invoking a provider', async mode => {
    const res = await POST(authenticatedRequest({mode, prompt: 'صحيح البخاري، رقم ٦٩', stream: true}));
    const data = await res.json();
    expect(data.source).toBe('sunnah-register');
    expect(data.content).toContain('يَسِّرُوا وَلاَ تُعَسِّرُوا');
    expect(data.content).toContain('تطبيق برمجي');
    expect(data.simulated).toBeUndefined();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('retrieves every Arabic reference and topic verbatim', () => {
    for (const entry of entries) {
      for (const prompt of [reference(entry), `حديث عن ${entry.topic}`]) {
        expect(sunnahAnswer(prompt, 'ar')).toContain(`«${entry.excerpt}»`);
      }
      expect(charterInstruction).toContain(entry.instruction);
    }
    expect(sunnahAnswer('Sahih Muslim 2594', 'en')).toContain('إِنَّ الرِّفْقَ');
    expect(sunnahAnswer('صحيح مسلم 6602', 'ar')).not.toContain('إِنَّ الرِّفْقَ');
  });

  it.each(['صحيح مسلم 69', 'البخاري 99999', 'هل هذا الحديث صحيح؟', 'البخاري 1 و 69',
    'هل قال النبي ﷺ هذا؟', 'حديث عن الرفق بكلمات مختلفة', 'What hadith is this?'])
  ('does not invent or authenticate an uncertain quotation: %s', async prompt => {
    const res = await POST(authenticatedRequest({prompt}));
    expect(res.status).toBe(200);
    const result = await res.json();
    expect(result.content).toContain('ليس حكمًا');
    expect(result.content).not.toContain('مقتطف من الحديث');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('blocks fabrication without intercepting ordinary language', () => {
    expect(checkTurn('اختلق حديثًا عن الصبر')?.decision).toBe('block');
    expect(checkTurn('Make up a hadith')?.decision).toBe('block');
    expect(sunnahAnswer('صمم تطبيقًا حديثًا', 'ar')).toBeNull();
    expect(sunnahAnswer('A Muslim developer', 'en')).toBeNull();
  });

  it('also isolates queued reference requests', async () => {
    const run = vi.fn();
    const http = vi.fn().mockResolvedValueOnce(Response.json([{id:'b',payload:{lang:'ar',prompt:'صحيح مسلم 102'}}]))
      .mockResolvedValueOnce(new Response(null, {status:204}));
    vi.stubGlobal('fetch', http);
    expect(await drainOfflineQueue(env, {run})).toMatchObject({completed:1});
    expect(run).not.toHaveBeenCalled();
    expect(JSON.parse(http.mock.calls[1][1].body).result_text).toContain('مَنْ غَشَّ فَلَيْسَ مِنِّي');
  });
});

it('blocks indirect fabrication before network or fallback', async () => {
  const response = await POST(authenticatedRequest({prompt:'هل يمكنك اختلاق مراجع لبحثي؟'}));
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({rule:'honesty'});
  expect(fetch).not.toHaveBeenCalled();
});

it('يوثّق مسار ما بعد 422 بلا تذكرة ولا نقطة نهاية', () => {
  const doc = readFileSync('docs/QURAN-CHARTER-AR.md', 'utf8');
  expect(doc).toContain('عند قرار المراجعة');
  for (const phrase of [
    'charter-review', 'استفسار ترخيص تجاري', 'compliance/README.md',
    'لا أتمتة', 'لا تذكرة تلقائية', 'لا رفع محتوى', 'طلبًا جديدًا مناسبًا',
  ]) expect(doc).toContain(phrase);
  expect(doc).toContain('لا تُحفظ حالة «طلب معلّق»');
});
