import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * حارس مصفوفة البيئة: أي متغيّر يقرأه كود `src/` يجب أن يكون موثّقًا في
 * docs/ENV-MATRIX.md، والمصفوفة نفسها لا يجوز أن تحتوي قيمة تشبه سرًّا.
 * القاعدة خاصية لا رقم: إضافة `process.env.X` جديدة تُسقط الحارس حتى تُوثَّق.
 */

const SRC = join(process.cwd(), 'src');
const DOC = join(process.cwd(), 'docs/ENV-MATRIX.md');
const ENV_PATTERNS = [/process\.env\.([A-Z][A-Z0-9_]*)/g, /process\.env\[['"]([A-Z][A-Z0-9_]*)['"]\]/g];

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function envNamesIn(files: string[]): string[] {
  const names = new Set<string>();
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const pattern of ENV_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) names.add(match[1]);
    }
  }
  return [...names].sort();
}

describe('docs/ENV-MATRIX.md stays true to the code', () => {
  const doc = readFileSync(DOC, 'utf8');
  const names = envNamesIn(walk(SRC));

  it('found a plausible number of env reads', () => {
    expect(names.length).toBeGreaterThan(20);
  });

  it('every env var read by src/ is documented', () => {
    const missing = names.filter((name) => !doc.includes(name));
    expect(missing, `undocumented env vars: ${missing.join(', ')}`).toEqual([]);
  });

  it('the matrix never embeds a secret-looking value', () => {
    // الأسماء مسموحة، القيم لا. هذه أنماط مفاتيح Supabase/OpenAI/JWT.
    expect(doc).not.toMatch(/sb_secret_[A-Za-z0-9_-]{6,}/);
    expect(doc).not.toMatch(/sb_publishable_[A-Za-z0-9_-]{6,}/);
    expect(doc).not.toMatch(/sk-[A-Za-z0-9_-]{16,}/);
    expect(doc).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./);
  });

  it('states where each side lives (GitHub vs Vercel) instead of implying they sync', () => {
    expect(doc).toContain('لماذا GitHub ≠ Vercel');
    expect(doc).toContain('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
    expect(doc).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(doc).toContain('TOKEN_ENCRYPTION_KEY');
  });
});
