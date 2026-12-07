import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * عقد الترحيل الحادي عشر — يُثبَّت نصياً لأن PGlite في هذا المستودع لا يحمل
 * إضافة pgvector (تحقّقنا: `create extension vector` يفشل هناك). الحد موثّق:
 * الجدول/الفهرس/الدالة تُثبَّت شكلها هنا، وسلوكها يعمل على Supabase حيث
 * pgvector متاح أصلاً؛ الاختبارات الوظيفية للكاش تعمل على مستوى الشبكة
 * (tests/responseCache.test.ts و tests/semanticCacheRoute.test.ts).
 */
const SQL = readFileSync('supabase/migrations/20261210000000_response_cache.sql', 'utf8');

describe('ترحيل الذاكرة الدلالية (pgvector)', () => {
  it('يُنشئ response_cache بالعقد المطلوب حرفياً', () => {
    for (const column of ['id uuid', 'user_id uuid', 'prompt_hash text', 'embedding vector(128)', 'prompt_text text', 'response_text text', 'model text', 'created_at timestamptz']) {
      expect(SQL, column).toContain(column);
    }
    expect(SQL).toContain('unique (user_id, prompt_hash)');
    expect(SQL).toContain('char_length(prompt_hash) = 64');
  });

  it('فهرس HNSW للبحث الجيبي + فهرس استخدام لكل مستخدم', () => {
    expect(SQL).toMatch(/using hnsw \(embedding vector_cosine_ops\)/);
    expect(SQL).toContain('response_cache_user_created_idx');
  });

  it('دالة المطابقة: عتبة 0.92، مستخدم واحد، وبحد أقصى 5 نتائج', () => {
    expect(SQL).toContain('public.match_response_cache');
    expect(SQL).toContain('p_threshold float8 default 0.92');
    expect(SQL).toContain('where c.user_id = p_user_id');
    expect(SQL).toContain('least(coalesce(p_match_count, 1), 5)');
    expect(SQL).toContain('security invoker');
    expect(SQL).not.toMatch(/security\s+definer/i);
  });

  it('عزل الوصول: RLS مفعّل ولا صلاحيات لـ anon/authenticated', () => {
    expect(SQL).toContain('enable row level security');
    expect(SQL).toContain('revoke all on public.response_cache from anon, authenticated');
    expect(SQL).toContain('grant select, insert, update, delete on public.response_cache to service_role');
    expect(SQL).toContain('revoke all on function public.match_response_cache');
  });

  it('حراسة بيئة بلا pgvector: لا يفشل الترحيل ولا ينشئ جدولاً نصف جاهز', () => {
    expect(SQL).toContain('pg_type where typname = \'vector\'');
    expect(SQL).toContain('pgvector unavailable');
  });

  it('الحذف الكامل للبيانات يشمل كاش الاستجابات بنفس عقد الإرجاع', () => {
    expect(SQL).toContain('create or replace function public.purge_user_data');
    expect(SQL).toContain("delete from public.response_cache where user_id = p_user_id");
    expect(SQL).toContain("'deletedIdempotencyRows', v_operations");
    // لا مفاتيح جديدة في عقد الإرجاع (كسر المستهلكين ممنوع):
    expect(SQL).not.toContain('deletedResponseCache');
  });
});
