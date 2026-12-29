import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * دستور المستودع: **ترحيل جديد يغيّر ما يملكه فقط.** (CONTRIBUTING §4.6)
 *
 * نشأ من خطأ حقيقي: ترحيل `semantic_probe_samples` أعاد تعريف
 * `purge_user_data` بنسخة منقوصة، فمحا `delete from public.offline_agent_queue`
 * الذي أضافه ترحيل الطابور — بلا فشل، بلا تحذير، وبيانات تُترك بلا حذف.
 *
 * الحارس لا يفتّش النص عن كلمات: يشغّل سلسلة الترحيلات كاملة على PostgreSQL
 * حقيقي (PGlite) ويسأل القاعدة عمّا تفعله الدالة **الآن**. الفرق بين
 * «النص يحتوي» و«الدالة تمحو فعلاً» هو الفرق بين وهم وأمان.
 *
 * قيد صادق: PGlite لا توفّر امتداد `pgvector`، وترحيل الذاكرة الدلالية محروس
 * بـ `to_regtype('vector')` فيتخطّى إنشاء `response_cache` محلياً. لذلك
 * تُغطّى جداول تلك الطبقة في مسار منفصل يقرأ نص الترحيل، ويُعلَن ذلك صراحةً
 * بدل الادّعاء بتغطية لم تحدث.
 */

const USER_A = '77777777-7777-4777-8777-777777777777';
const USER_B = '88888888-8888-4888-8888-888888888888';
const MIGRATIONS_DIR = resolve(__dirname, '../supabase/migrations');

let db: PGlite;
let pgvectorAvailable = false;

/** الجداول المملوكة لمستخدم، القابلة للاختبار محلياً بلا pgvector. */
const MUST_BE_PURGED = ['agent_sessions', 'user_connectors', 'session_op_idempotency', 'offline_agent_queue'] as const;

function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
}

/** النسخة الفعّالة من purge_user_data هي آخر تعريف في ترتيب أسماء الملفات. */
function purgeDefinition(): { file: string; sql: string } {
  let found = { file: '', sql: '' };
  for (const file of migrationFiles()) {
    const content = readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8');
    for (const m of content.matchAll(/create\s+or\s+replace\s+function\s+public\.purge_user_data[\s\S]*?\n\$\$;/gi)) {
      found = { file, sql: m[0] };
    }
  }
  return found;
}

async function seedAll() {
  for (const id of [USER_A, USER_B]) {
    await db.query('insert into auth.users(id) values ($1) on conflict do nothing', [id]);
  }
  await db.query(
    `insert into public.agent_sessions(id, title, mode, model_id, repo, branch, owner_token, user_id)
     values ('sess-a', 'عنوان', 'direct', 'auto', 'r', 'main', 'own-a', $1)
     on conflict (id) do update set user_id = excluded.user_id`,
    [USER_A]
  );
  await db.query(
    `insert into public.user_connectors(user_id, provider, encrypted_refresh_token)
     values ($1, 'notion', 'v1:enc')
     on conflict do nothing`,
    [USER_A]
  );
  await db.query(
    `insert into public.session_op_idempotency(user_id, idempotency_key, action, payload_fingerprint, result)
     values ($1, 'op-aaaaaa', 'claim', 'fp', '{}'::jsonb)
     on conflict (user_id, idempotency_key) do nothing`,
    [USER_A]
  );
  await db.query(
    `insert into public.offline_agent_queue(user_id, idempotency_key, payload)
     values ($1, 'key-aaaaaa', '{"prompt":"اختبار"}'::jsonb)
     on conflict (user_id, idempotency_key) do nothing`,
    [USER_A]
  );
}

async function countOwned(table: string, userId: string) {
  const res = await db.query<{ n: number }>(
    `select count(*)::int as n from public.${table} where user_id = $1`,
    [userId]
  );
  return res.rows[0].n;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key, email text);
    create or replace function auth.uid() returns uuid
      language sql stable as $$ select null::uuid $$;
    create or replace function auth.role() returns text
      language sql stable as $$ select 'service_role'::text $$;
  `);
  for (const file of migrationFiles()) {
    await db.exec(readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8'));
  }
  const probe = await db.query<{ ok: boolean }>(`select to_regtype('vector') is not null as ok`);
  pgvectorAvailable = probe.rows[0].ok;
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('سلسلة الترحيلات كاملة', () => {
  it('تُطبَّق من أولها لآخرها على قاعدة نظيفة بلا خطأ', async () => {
    const res = await db.query<{ n: number }>(
      `select count(*)::int as n from information_schema.tables where table_schema = 'public'`
    );
    // 9 جداول عامة (خُصّ منها جداول pgvector المُتخطّاة محلياً: 8).
    expect(res.rows[0].n).toBeGreaterThanOrEqual(8);
  });

  it('كل دالة PURGE_USER_DATA الفعّالة تصل إلى كل جدول قابل للاختبار', async () => {
    const { sql } = purgeDefinition();
    expect(sql, 'a purge_user_data definition must exist').toBeTruthy();
    for (const table of MUST_BE_PURGED) {
      expect(sql, `purge_user_data lost ${table}`).toContain(`public.${table}`);
    }
  });
});

describe('دستور: ترحيل جديد يغيّر ما يملكه فقط', () => {
  it('purge_user_data يفرّغ كل جدول أضافه أي ترحيل سابق', async () => {
    await seedAll();
    // نثبت أن البذرة نجحت قبل الحذف: اختبار يمرّ لأن الجدول فارغ أصلاً كذبة.
    for (const table of MUST_BE_PURGED) {
      expect(await countOwned(table, USER_A), `${table} must be seeded`).toBe(1);
    }

    await db.query('select public.purge_user_data($1::uuid)', [USER_A]);

    for (const table of MUST_BE_PURGED) {
      expect(
        await countOwned(table, USER_A),
        `${table} survived purge_user_data — a later migration redefined it incompletely`
      ).toBe(0);
    }
  });

  it('لا يمسّ صفوف مستخدم آخر', async () => {
    await seedAll();
    await db.query(
      `insert into public.offline_agent_queue(user_id, idempotency_key, payload)
       values ($1, 'key-bbbbbb', '{"prompt":"اختبار"}'::jsonb)`,
      [USER_B]
    );
    await db.query('select public.purge_user_data($1::uuid)', [USER_A]);
    expect(await countOwned('offline_agent_queue', USER_B)).toBe(1);
    await db.query('delete from public.offline_agent_queue where user_id = $1', [USER_B]);
    await db.query('delete from public.agent_sessions where user_id = $1', [USER_A]);
  });

  it('العقد العام (عدادات JSON) لم يسقط أثناء التعديلات', async () => {
    await seedAll();
    const res = await db.query<{ out: Record<string, number> }>(
      'select public.purge_user_data($1::uuid) as out',
      [USER_A]
    );
    expect(Object.keys(res.rows[0].out).sort()).toEqual([
      'deletedConnectors',
      'deletedIdempotencyRows',
      'deletedSessions',
    ]);
  });

  it('يرفض معرّفاً فارغاً بدل حذف كل شيء', async () => {
    await expect(db.query('select public.purge_user_data(null::uuid)')).rejects.toThrow(/invalid-user-id/);
  });
});

describe('الطبقة الدلالية (pgvector) — مسار منفصل ومعلن', () => {
  it('نص الترحيل يحذف من response_cache ولا يعيد تعريف الدالة', () => {
    // لا يعتمد على PGlite: ما نثبته هو أن **آخر** تعريف يحوي الفروع المشروطة
    // للجداول الاختيارية، وأنه لا يوجد تعريف رابع ينقص شيئاً.
    const { sql } = purgeDefinition();
    expect(sql).toMatch(/delete from public\.response_cache/i);
    expect(sql).toMatch(/to_regclass\('public\.response_cache'\)/i);
  });

  it('كل حذف شرطي في purge_user_data محروس بـ to_regclass (لا فشل عند غياب الجدول)', () => {
    const { sql } = purgeDefinition();
    for (const table of ['response_cache', 'offline_agent_queue', 'drive_file_index']) {
      const deletes = (sql.match(new RegExp(`delete from public\\.${table}\\b`, 'gi')) ?? []).length;
      const guardedDeletes = (sql.match(new RegExp(
        `if\\s+to_regclass\\('public\\.${table}'\\)\\s+is\\s+not\\s+null\\s+then\\s+delete\\s+from\\s+public\\.${table}\\b`,
        'gi'
      )) ?? []).length;
      expect(deletes).toBeGreaterThan(0);
      expect(guardedDeletes).toBe(deletes);
    }
  });

  it('يعمل فعلياً على response_cache عندما يتوفّر pgvector', async () => {
    if (!pgvectorAvailable) {
      // لا نتخطّى بصمت: نعلن الحالة في اسم الاختبار نفسه عبر الطبع.
      console.info('[migration-ownership] pgvector unavailable — response_cache runtime lane skipped');
      expect(pgvectorAvailable).toBe(false);
      return;
    }
    await db.query(
      `insert into public.response_cache(user_id, prompt_hash, prompt_text, response_text, model, embedding)
       values ($1, repeat('a', 64), 'سؤال', 'جواب', 'm', array_fill(0, ARRAY[128])::vector)
       on conflict do nothing`,
      [USER_A]
    );
    await db.query('select public.purge_user_data($1::uuid)', [USER_A]);
    expect(await countOwned('response_cache', USER_A)).toBe(0);
  });
});

describe('كل دالة مشتركة تُعرَّف مرة واحدة كمالك', () => {
  it('إعادة التعريف مسموحة فقط للدوال المعلنة، وبإعلان صريح', () => {
    const seen = new Map<string, string[]>();
    const pattern = /create\s+(?:or\s+)?replace\s+function\s+(public\.\w+)/gi;
    for (const file of migrationFiles()) {
      const sql = readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8');
      for (const m of sql.matchAll(pattern)) {
        const name = m[1].toLowerCase();
        seen.set(name, [...(seen.get(name) ?? []), file]);
      }
    }
    const redefined = [...seen.entries()]
      .filter(([, files]) => files.length > 1)
      .map(([name]) => name)
      .sort();

    // `sync_owned_session` يتطوّر عمداً (الترتيب، ثم مفاتيح الادّعاء، ثم
    // tombstone/generation guard)، وكل نسخة تُختبر في `sessionSync*`.
    // دوال المحو تتطور عمداً مع inventory/coverage completeness: النسخة
    // الفعّالة تُشغّل على PGlite وتُختبر عبر preview/execute/retention.
    // أي دالة أخرى تتكرر ⇒ مراجعة سلوكها الكامل أولاً، ثم إضافتها هنا.
    expect(redefined).toEqual([
      'public.execute_previewed_purge',
      'public.preview_user_data',
      'public.purge_expired_data',
      'public.purge_user_data',
      'public.sync_owned_session',
    ]);
  });

  it('النسخة الفعّالة من sync_owned_session تحتفظ بكتابة الملفات والمفاتيح', async () => {
    const res = await db.query<{ def: string }>(
      `select pg_get_functiondef(p.oid) as def
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = 'sync_owned_session'`
    );
    expect(res.rows).toHaveLength(1);
    const def = res.rows[0].def;
    // ما أضافه كل ترحيل لاحق يجب أن يبقى: الرسائل، الملفات، مفاتيح الادّعاء.
    for (const table of ['agent_messages', 'workspace_files', 'session_op_idempotency']) {
      expect(def, `sync_owned_session lost ${table}`).toContain(`public.${table}`);
    }
  });
});

describe('كل دالة محميّة من anon/authenticated', () => {
  /**
   * الجذر (مقيس حياً 2026-12-07): Supabase يضع default privileges على مخطط
   * public تمنح anon وauthenticated EXECUTE على كل دالة جديدة **صراحةً**.
   * لذلك لا تحمل الدالة الجديدة مدخل PUBLIC، و`revoke ... from public` وحده
   * لا يفعل شيئاً — وهو ما أبقى semantic_probe_rows_today مكشوفة.
   * القاعدة الصحيحة: السحب من الأدوار الثلاثة معاً.
   *
   * الشرط هنا: كل دالة تُنشأ في الشجرة لها revoke يستهدف public وanon
   * وauthenticated (في أي ملف) — لا «سطر revoke» عابر.
   */
  const THREE_ROLES = /\bpublic\b[\s\S]*\banon\b[\s\S]*\bauthenticated\b/;

  function scan() {
    const created = new Map<string, string[]>();
    const revokedAll = new Set<string>();
    const grantedToAnon: string[] = [];
    for (const file of migrationFiles()) {
      const sql = readFileSync(resolve(MIGRATIONS_DIR, file), 'utf8');
      for (const m of sql.matchAll(/create\s+(?:or\s+)?replace\s+function\s+(public\.\w+)/gi)) {
        const n = m[1].toLowerCase();
        created.set(n, [...(created.get(n) ?? []), file]);
      }
      for (const m of sql.matchAll(/revoke\s+all\s+on\s+function\s+(public\.\w+)\s*\([^)]*\)\s+from\s+([^;]+);/gi)) {
        if (THREE_ROLES.test(m[2].toLowerCase())) revokedAll.add(m[1].toLowerCase());
      }
      for (const m of sql.matchAll(/grant\s+execute\s+on\s+function\s+(public\.\w+)\s*\([^)]*\)\s+to\s+([^;]+);/gi)) {
        if (/\b(anon|authenticated)\b/.test(m[2].toLowerCase())) grantedToAnon.push(m[1].toLowerCase());
      }
    }
    return { created, revokedAll, grantedToAnon };
  }

  it('كل دالة مسحوبة من public و anon و authenticated', () => {
    const { created, revokedAll } = scan();
    const unguarded = [...created.keys()].filter((name) => !revokedAll.has(name)).sort();
    // اسم هنا = زائر بلا تسجيل ينفّذ الدالة عبر PostgREST.
    expect(unguarded).toEqual([]);
  });

  it('لا GRANT EXECUTE لـ anon أو authenticated في أي ترحيل', () => {
    expect(scan().grantedToAnon).toEqual([]);
  });

  it('ترحيل الإصلاح يتحقق من نفسه ويفشل إن بقي منفذ', () => {
    const sql = readFileSync(resolve(MIGRATIONS_DIR, '20261213000000_function_public_execute.sql'), 'utf8');
    expect(sql).toMatch(/has_function_privilege\('anon', p\.oid, 'execute'\)/);
    expect(sql).toMatch(/raise exception 'function execute still granted to anon\/authenticated/);
  });
});

describe('first-login workspace', () => {
  it('creates once, restores the same account and participates in preview and purge', async () => {
    const user = '88888888-aaaa-4444-bbbb-999999999999';
    await db.query('insert into auth.users(id) values ($1)', [user]);
    const ensure = async () => (await db.query<{ result: { id: string; created: boolean } }>(
      "select public.ensure_personal_workspace($1, 'ar') result", [user])).rows[0].result;
    const first = await ensure();
    expect(first.created).toBe(true);
    expect(await ensure()).toEqual({ ...first, created: false });
    const result = await db.query<{targets: string[]}>("select public.preview_user_data($1)->'targets' targets", [user]);
    expect(result.rows[0].targets).toEqual([`session:${first.id}`]);
    await db.query('select public.purge_user_data($1)', [user]);
    expect(await countOwned('agent_sessions', user)).toBe(0);
    const grants = await db.query(`select has_function_privilege('authenticated','public.ensure_personal_workspace(uuid,text)','execute') as client,
      has_function_privilege('anon','public.ensure_personal_workspace(uuid,text)','execute') as guest,
      has_function_privilege('service_role','public.ensure_personal_workspace(uuid,text)','execute') as service`);
    expect(grants.rows[0]).toEqual({ client: false, guest: false, service: true });
  });
});
