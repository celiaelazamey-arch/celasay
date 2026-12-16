import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * [10] حارس ملف حالات الترحيلات — التطابق ثنائي الاتجاه + الصدق:
 *  1) كل ملف `.sql` في الشجرة له صفّ في `supabase/migrations/README.md`؛
 *  2) كل صفّ يشير إلى ملف حقيقي (لا أطياف)؛
 *  3) كل صفّ يحمل حالة إنتاج `untested-live` — لأن القياس الحيّ محجوب،
 *     والحالة غير المعروفة لا تُكتب «مطبَّق».
 */

const DIR = join(process.cwd(), 'supabase', 'migrations');
const README = join(DIR, 'README.md');
const FILE_ROW = /^\| `(\d{14}_[a-z0-9_]+\.sql)` \|/;

const files = readdirSync(DIR)
  .filter(f => f.endsWith('.sql'))
  .sort();
const rows = readFileSync(README, 'utf8')
  .split('\n')
  .map(line => {
    const m = FILE_ROW.exec(line);
    return m ? { name: m[1], line } : null;
  })
  .filter((r): r is { name: string; line: string } => r !== null);

describe('supabase/migrations/README.md — per-migration status', () => {
  it('has exactly one row per migration file (bijection, no phantoms)', () => {
    const rowNames = rows.map(r => r.name);
    expect(rowNames).toEqual(files);
    expect(new Set(rowNames).size).toBe(rowNames.length);
    expect(files.length).toBeGreaterThanOrEqual(18);
  });

  it('marks every production (fjvw) cell untested-live — unknown is not "applied"', () => {
    for (const row of rows) {
      expect(row.line, `${row.name} production status`).toContain('`untested-live`');
    }
    expect(rows.filter(r => r.line.includes('`untested-live`')).length).toBe(files.length);
  });

  it('keeps the two special cases explicitly labelled', () => {
    const personal = rows.find(r => r.name.includes('personal_workspace'));
    expect(personal?.line).toContain('محلي فقط');
    expect(personal?.line).toContain('TENANT-ROLLOUT-AR.md');

    const purgePreview = rows.find(r => r.name.includes('purge_preview'));
    expect(purgePreview?.line).toMatch(/pending|تعارض/);
    expect(purgePreview?.line).toContain('untested-live');
  });

  it('cites its sources — measured evidence and the production gap doc', () => {
    const text = readFileSync(README, 'utf8');
    expect(text).toContain('real-verification-2026-12-06.json');
    expect(text).toContain('ENV-MATRIX.md');
    expect(text).toContain('§12-ب');
    expect(text).toContain('migrationsReadme.test.ts');
  });
});
