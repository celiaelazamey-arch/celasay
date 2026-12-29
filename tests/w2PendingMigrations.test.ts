import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

/**
 * W2 · تكافؤ قاعدة الإنتاج — حارس رقمَيّ، لا بلاغي (2026-12-26).
 *
 * الخطة كانت تكتب «الملفان المعلَّقان» و«22 → 24». القياس الحيّ عبر موصّل Supabase
 * (مرجع `yqzhgogmtscoqejuxplv`) كذّب الاثنين: سجلّ الترحيلات فيه 22 صفًا لكن تقابله مع
 * `supabase/migrations/` مختلّ (ترحيلان مطبَّقان مرتين، وصفّان بلا مقابل بالاسم)، والمعيار
 * الصادق هو وجود **الجداول**: `account_entitlements` · `workspace_quotas` ·
 * `workspace_quota_reservations` · `quota_policy` — **أربعة معلَّقة**، وكلها غائبة اليوم.
 *
 * لو رجعت الخطة إلى «2» فسيُطبَّق ملفان ويُظنّ أن W2 اكتملت، وتبقى الحصص بلا جداول في الإنتاج.
 *
 * تحديث 2026-12-29: أُضيف ترحيل خامس معلَّق على اللقطة (`20261230000000_agent_spend_ledger.sql`،
 * PR #232 بعد إعادة الترقيم) فصارت المعلَّقات خمسة والجداول المطلوب وجودها خمسة.
 */
const PLAN = 'docs/PRODUCTION-CLOSURE-PLAN-2026-12-26-AR.md';
const doc = readFileSync(PLAN, 'utf8');
const start = doc.indexOf('### W2');
const end = doc.indexOf('### W3', start);
const w2 = start >= 0 && end > start ? doc.slice(start, end) : '';

const PENDING = [
  '20261221000000_account_entitlements.sql',
  '20261222000000_workspace_quotas.sql',
  '20261224000000_workspace_quota_reservations.sql',
  '20261226000000_workspace_quota_provisioning.sql',
  '20261230000000_agent_spend_ledger.sql',
] as const;

const TABLES = [
  'account_entitlements',
  'workspace_quotas',
  'workspace_quota_reservations',
  'quota_policy',
  'agent_spend_ledger',
] as const;

describe('W2 records the measured five pending migrations, not the old two', () => {
  it('فقرة W2 موجودة وتذكر الخمسة بالاسم', () => {
    expect(w2, 'W2 section must exist').toBeTruthy();
    for (const file of PENDING) expect(w2, `W2 فقد ${file}`).toContain(file);
  });

  it('لا رجوع إلى «ملفان» ولا إلى العدّاد 22→24 في صفوف الجدول', () => {
    // النطاق = صفوف الجدول وحدها: الفقرة السردية تقتباس التاريخ («كان مكتوبًا «ملفان معلَّقان»
    // و«⇒ 24 صفًا»… كلاهما قياسٌ كاذب») وهو مطلوب لئلا يُمحى الغلط بصمت. الصفّ هو العقد.
    const heading = w2.split('\n').find((l) => l.startsWith('### ')) ?? '';
    expect(heading, 'عنوان W2 ما زال يحمل 22 → 24').not.toMatch(/22\s*→\s*24/);
    for (const row of w2.split('\n').filter((l) => l.startsWith('|'))) {
      expect(row, `صفّ W2 رجع إلى claim قديم: ${row.slice(0, 60)}`).not.toMatch(/الملف(?:ين|ان) المعلَّقين/);
      expect(row, `صفّ W2 يدّعي عدّاد 24: ${row.slice(0, 60)}`).not.toMatch(/(22\s*→\s*24|⇒\s*24)/);
    }
  });

  it('كل ملف مذكور موجود فعلًا في supabase/migrations، والخمسة هي أحدث خمسة', () => {
    const files = readdirSync('supabase/migrations').filter((f) => f.endsWith('.sql')).sort();
    for (const file of PENDING) expect(files, `لا ملف ${file}`).toContain(file);
    expect(files.slice(-PENDING.length)).toEqual([...PENDING]);
  });

  it('معيار القبول مقيس بالكائنات لا بصفّ التاريخ', () => {
    expect(w2).toContain('information_schema.tables');
    for (const t of TABLES) expect(w2, `W2 لم تسمِ الجدول ${t}`).toContain(t);
    // حالة اليوم موثّقة رقميًا: صفر من الأربعة موجودة، وdrive_file_index بلا صفوف
    expect(w2).toMatch(/0 صف/);
    expect(w2).toMatch(/صفر/);
  });
});
