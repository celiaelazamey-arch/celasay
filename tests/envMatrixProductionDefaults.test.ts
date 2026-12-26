import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Why this guard exists (measured 2026-12-26).
 *
 * `docs/ENV-MATRIX.md` used to carry the line «`TOKEN_ENCRYPTION_KEY`: لم يُقس (لا يكشفه
 * `/api/health`)». At the time it was written that was the honest state — the flag is not
 * exposed. It stopped being true the moment the production flags were measured, because the
 * Drive row is computed with the same gate:
 *
 *   `src/lib/googleDriveConnector.ts:115` → clientId && clientSecret && serviceKey
 *                                           && isTokenEncryptionConfigured()
 *   `src/lib/tokenEncryption.ts:174-176` → `TOKEN_ENCRYPTION_KEY` trimmed, length ≥ 16
 *
 * `/api/health` reported `googleDriveConnectorConfigured: true`, so the key IS present in
 * Production — proven by the code path, not by guessing. That flips the W1 conclusion: the
 * missing piece for the three 🟡 connectors is not a shared prerequisite, it is each
 * connector's own client id/secret pair.
 *
 * A stale doc line here costs the owner real time: it points them at the wrong secret.
 * These assertions tie the doc's reasoning to the source lines it cites, and refuse any
 * environment-name claim that no code reads. (The sibling guard
 * `tests/liveDocNumbers.test.ts` does the same for the closure plan's W1 table.)
 */
const read = (path: string) => readFileSync(path, 'utf8');
const matrix = read('docs/ENV-MATRIX.md');
/** كل قراءات البيئة في `src/` — القائمة المرجعية لأسماء المصفوفة. */
function walkSrc(): string {
  const out: string[] = [];
  const step = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) step(full);
      else if (/\.tsx?$/.test(name)) out.push(readFileSync(full, 'utf8'));
    }
  };
  step('src');
  return out.join('\n');
}



/** The three connectors the plan marks 🟡 all require the token-encryption key. */
const CONNECTOR_FILES = [
  'src/lib/googleDriveConnector.ts',
  'src/lib/notionConnector.ts',
  'src/lib/connectors/linear.ts',
  'src/lib/connectors/dropbox.ts',
] as const;

describe('ENV-MATRIX production state is derived from the code that computes it', () => {
  it('كل موصّل 🟡 يشترط فعلًا مفتاح تشفير الرموز', () => {
    for (const file of CONNECTOR_FILES) {
      const src = read(file);
      expect(src, `${file} must gate on isTokenEncryptionConfigured`).toMatch(
        /configured[^;]*isTokenEncryptionConfigured\(\)/s,
      );
    }
    const enc = read('src/lib/tokenEncryption.ts');
    expect(enc).toMatch(/TOKEN_ENCRYPTION_KEY/);
    expect(enc).toMatch(/length\s*>=\s*16/);
  });

  it('سطر TOKEN_ENCRYPTION_KEY في §1 يشرح الاستنتاج ولا يدّعي أنه غير مقاس', () => {
    // السطر الخاص بفقرة «الأولوية القصوى» (وليس صفّ §0‑أ الذي يأتي أولًا في الملف).
    const block = matrix.slice(matrix.indexOf('**الأولوية القصوى الآن'));
    const row = block.split('\n').find((l) => l.includes('`TOKEN_ENCRYPTION_KEY`'));
    expect(row, 'TOKEN_ENCRYPTION_KEY row must exist').toBeTruthy();
    expect(row).not.toMatch(/لم يُقس/);
    expect(row).toContain('مُثبت الوجود');
    expect(row).toMatch(/googleDriveConnector\.ts:115/);
    expect(row).toMatch(/isTokenEncryptionConfigured/);
    expect(row).toMatch(/length|≥ 16|>= 16/);
  });

  it('الفصل §0 يفرّق الحالة الموثّقة عن حالة العمل ويحسب الصفوف', () => {
    expect(matrix).toContain('الحالة الموثّقة مقابل حالة العمل');
    const start = matrix.indexOf('## 0‑أ) الحالة الموثّقة');
    const end = matrix.indexOf('\n## ', start + 5);
    expect(start, 'فقرة §0‑أ يجب أن توجد').toBeGreaterThan(-1);
    const section = end > start ? matrix.slice(start, end) : matrix.slice(start);
    const rows = section.split('\n').filter((l) => l.startsWith('|') && !l.includes('---'));
    const dataRows = rows.filter((l) => !l.includes('البند'));
    // 6 بنود موثّقة + 3 بنود لم تُقس = 9 صفوف بيانات
    expect(dataRows.length).toBeGreaterThanOrEqual(9);
    expect(dataRows.length).toBeLessThanOrEqual(12);
    expect(dataRows.filter((l) => l.includes('🟢')).length).toBeGreaterThanOrEqual(9);
    expect(dataRows.filter((l) => l.includes('⚪')).length).toBeGreaterThanOrEqual(3);
    const declared = matrix.match(/العدد المقيس من جدول §0‑أ: \*\*(\d+) موثَّقة \+ (\d+) لم تُقس\*\*/);
    expect(declared, 'the §0 counter line must exist').toBeTruthy();
    expect(Number(declared![1])).toBe(dataRows.filter((l) => !l.includes('⚪')).length);
    expect(Number(declared![2])).toBe(dataRows.filter((l) => l.includes('⚪')).length);
  });

  it('أسماء البيئة المكتوبة في §1 تُقرأ فعلًا في src/', () => {
    const src = walkSrc();
    const section = matrix.slice(matrix.indexOf('**الأولوية القصوى الآن'));
    const names = [...new Set([...section.matchAll(/`([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)(?:=[^`]*)?`/g)].map((m) => m[1]))];
    expect(names.length).toBeGreaterThanOrEqual(5);
    // مسمّيات غير مقروءة في src/ مسموحة فقط إن كانت في قائمة الاستثناء الموثّقة بالسبب
    // (تُقرأ في tools/ أو workflows أو عبر فهرس ثابت) — وهي نفس القائمة التي يقرأها حارس بايثون.
    const allow = JSON.parse(read('tools/env_matrix_allowlist.json')) as {
      allowedWithoutSrcRead: Record<string, string>;
    };
    for (const name of names) {
      const direct = new RegExp(`(?:process\\.env\\.|\\benv\\.)${name}\\b`);
      if (direct.test(src)) continue;
      const reason = allow.allowedWithoutSrcRead[name];
      expect(reason, `${name}: لا قراءة في src/ ولا سبب في tools/env_matrix_allowlist.json`).toBeTruthy();
      expect(reason.length, `${name}: سبب الاستثناء فارغ`).toBeGreaterThan(10);
    }
  });
});
