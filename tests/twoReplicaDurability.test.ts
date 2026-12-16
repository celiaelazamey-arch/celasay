import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { enforceRateLimit, isDistributedRateLimitConfigured, resetRateLimits } from '@/lib/rateLimit';

/**
 * [11] اختبار النسختين — نسختان من الخادم، متخزن واحد.
 *
 * المعمارية المُختبَرة: وظيفتا Vercel مستقلّتان تماماً (لا ذاكرة مشتركة بينهما)
 * وتتحدثان إلى **متخزن واحد** — Postgres للجلسات وUpstash للحدود. هنا تُمثَّل
 * النسختان بكائرين منفصلين لا ي-sharingان سوى `db`/الـ`fetch` المشترك (بديل
 * الشبكة)، والمتخزن هو الوحيد الذي يحفظ الحالة.
 *
 * ما يُثبت: (أ) ما تكتبه النسخة A يقرأه النسخة B عبر المسار الفعلي للتطبيق
 * (RPC `sync_owned_session` / استدعاء `enforceRateLimit`); (ب) الحدّ يُفرض
 * عالمياً لا لكل نسخة; (ج) وبدون Redis تبقى الحالة **per-instance** ويُعلَن
 * `memory` بدل أن تُدَّعى توزيعة — الحدّ الصريح للمعيار.
 */

const ownerA = 'owner-token-replica-A-1234';
const ownerB = 'owner-token-replica-B-1234';
const userId = '00000000-0000-4000-8000-000000000011';
const session = (id: string) => ({ id, title: 'replica-title', mode: 'agent', model_id: 'm', repo: 'r', branch: 'b' });

let db: PGlite;

/** النسخة A/B: كائنان لا يُشتركان في أي متغيّر سوى المتخزن — لا ذاكرة مشتركة. */
const replicaA = {
  write: (id: string, messages: unknown[] = []) =>
    db.query<{ result: { ok?: boolean; error?: string } }>(
      'select public.sync_owned_session($1, $2::uuid, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7) as result',
      ['sync', null, ownerA, JSON.stringify(session(id)), '[]', JSON.stringify(messages), false]
    ).then(r => r.rows[0].result),
};
const replicaB = {
  claim: (id: string) =>
    db.query<{ result: { ok?: boolean; error?: string } }>(
      'select public.sync_owned_session($1, $2::uuid, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7) as result',
      ['claim', userId, ownerA, JSON.stringify(session(id)), '[]', '[]', false]
    ).then(r => r.rows[0].result),
  writeAs: (token: string, id: string) =>
    db.query<{ result: { ok?: boolean; error?: string } }>(
      'select public.sync_owned_session($1, $2::uuid, $3, $4::jsonb, $5::jsonb, $6::jsonb, $7) as result',
      ['sync', null, token, JSON.stringify(session(id)), '[]', '[]', false]
    ).then(r => r.rows[0].result),
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    'create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users (id uuid primary key);'
  );
  await db.query('insert into auth.users (id) values ($1) on conflict do nothing', [userId]);
  for (const file of [
    '20261203000000_init_schema.sql',
    '20261203000001_add_user_id_auth.sql',
    '20261204000000_atomic_session_sync.sql',
    '20261205000000_message_ordering.sql',
    '20261206000000_user_connectors.sql',
    '20261207000000_claim_idempotency.sql',
  ]) {
    await db.exec(readFileSync(`supabase/migrations/${file}`, 'utf8'));
  }
});

afterAll(async () => {
  await db.close();
});

afterEach(() => {
  resetRateLimits();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

/** Real Upstash REST reply shape (same harness family as rateLimit.test.ts). */
function sharedUpstashScript(results: unknown[][]) {
  return vi.fn().mockImplementation(async (_input: RequestInfo | URL, init?: RequestInit) => {
    const parsed = JSON.parse(String(init?.body ?? '[]'));
    const body = Array.isArray(parsed)
      ? parsed.map(() => ({ result: results.length ? results.shift() : [-1, 15] }))
      : { result: results.length ? results.shift() : [-1, 15] };
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

describe('[11] نسختان من الخادم ومتخزن واحد (Supabase)', () => {
  it('النسخة B تقرأ جلسة ورسائل كتبتها النسخة A عبر مسار التطبيق الفعلي', async () => {
    const messages = [
      { id: 'replica-msg-1', role: 'user', content: 'from-replica-a', tool_calls: [] },
      { id: 'replica-msg-2', role: 'assistant', content: 'answer', tool_calls: [] },
    ];
    expect((await replicaA.write('replica-session-1', messages)).ok).toBe(true);

    // B لا يملك أي ذاكرة عن A — يقرأ من المتخزن فقط:
    expect((await replicaB.claim('replica-session-1')).ok).toBe(true);
    const row = await db.query<{ title: string; user_id: string }>(
      "select title, user_id from public.agent_sessions where id='replica-session-1'"
    );
    expect(row.rows[0].title).toBe('replica-title');
    expect(row.rows[0].user_id).toBe(userId);
    const stored = await db.query<{ id: string; content: string }>(
      "select id, content from public.agent_messages where session_id='replica-session-1' order by position"
    );
    expect(stored.rows.map(m => m.id)).toEqual(['replica-msg-1', 'replica-msg-2']);
    expect(stored.rows[0].content).toBe('from-replica-a');
  });

  it('العزل يتبع المتخزن لا النسخة: مالك آخر يُرفض من أي نسخة', async () => {
    expect((await replicaA.write('replica-session-2')).ok).toBe(true);
    expect((await replicaB.writeAs(ownerB, 'replica-session-2')).error).toBe('forbidden');
    const row = await db.query<{ owner_token: string }>(
      "select owner_token from public.agent_sessions where id='replica-session-2'"
    );
    expect(row.rows[0].owner_token).toBe(ownerA);
  });
});

describe('[11] نسختان ومتخزن Redis واحد (الحدّ الموزّع)', () => {
  it('النسخة A تستهلك الحصّة والنالخة B تُخزَّم — الحدّ عالمي لا لكل نسخة', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://shared-db.upstash.io');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'shared-token');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    // سكربت واحد يخدم النسختين: [14 باقي (A تسمح)] ثم [-1 (B تتجاوز)]
    const fetchMock = sharedUpstashScript([
      [14, 15],
      [-1, 15],
    ]);
    vi.stubGlobal('fetch', fetchMock);

    const key = `replica-shared-${Math.random().toString(36).slice(2)}`;
    const fromA = await enforceRateLimit(key, 15, 60_000);
    const fromB = await enforceRateLimit(key, 15, 60_000);

    expect(fromA).toEqual({ ok: true, remaining: 14, retryAfterSec: 0, backend: 'upstash' });
    expect(fromB.ok).toBe(false);
    expect(fromB.backend).toBe('upstash');
    expect(fromB.retryAfterSec).toBeGreaterThan(0);
    // كلا النسختين تحدثتان إلى نفس المتخزن:
    const urls = fetchMock.mock.calls.map(call => String(call[0]));
    expect(urls).toHaveLength(2);
    expect(urls[0]).toBe(urls[1]);
    expect(urls[0]).toContain('https://shared-db.upstash.io/');
    expect(isDistributedRateLimitConfigured()).toBe(true);
  });

  it('بدون Redis: الحدّ per-instance ويُعلَن `memory` — الحدّ الصريح لا المدّعى', async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
    expect(isDistributedRateLimitConfigured()).toBe(false);
    const res = await enforceRateLimit(`replica-local-${Math.random().toString(36).slice(2)}`, 5, 60_000);
    expect(res).toMatchObject({ ok: true, backend: 'memory' });
  });
});
