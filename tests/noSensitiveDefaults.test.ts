import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * [12] لا قيم حساسة افتراضية في `src/`.
 *
 * القياس السابق أزال افتراضي Supabase المدمج ([1])؛ هذا الحارس يُثبّت
 * الملكية نفسها على كامل الشجرة كي لا تعود بصمت. ثلاث قواعد عالية الدقة:
 *
 *  R1 — أي افتراضي حرفية لمتغيّر بيئة (`process.env.X || 'قيمة'`) مرفوض،
 *       إلا لو كان الاسم في القائمة البيضاء بأسبابه (روابط عامة فقط).
 *  R2 — أي ثابت مسمّى كسرّ (SECRET/PASSWORD/API_KEY/…) بقيمة حرفية ≥16
 *       مرفوض، إلا إذا كان أسلوب مفتاح تخزين معروف (`celasay_…`).
 *  R3 — أي `Buffer.from('literal')` مرفوض (لا مادة أولية مضمّنة).
 *
 * النتيجة على الشجرة الحالية: صفر مخالفات + القائمة البيضاء3 مداخل معلَنة.
 * أي افتراضي جديد يسقط البوابة قبل أن يسقط في الإنتاج.
 */

const ROOT = process.cwd();

function collectSourceFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules') continue;
      collectSourceFiles(full, acc);
    } else if (/\.(ts|tsx)$/.test(entry)) {
      acc.push(full);
    }
  }
  return acc;
}

const FILES = collectSourceFiles(join(ROOT, 'src'));

/** R1: أسماء مسموحة لأن قيمتها عامة بطبيعتها (لا سرّ فيها). */
const PUBLIC_ENV_FALLBACKS = new Map([
  ['NEXT_PUBLIC_SITE_URL', 'رابط الموقع العام — يظهر في robots/sitemap أصلاً'],
  ['NEXT_PUBLIC_VERCEL_TEAM_SLUG', 'slug فريق Vercel العام — يظهر في روابط لوحة الفريق'],
  [
    'NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION',
    'قيمة تحقق Google تُطبع في meta tag لكل صفحة HTML — عامة بطبيعتها لا سرّ',
  ],
]);

/** R2: أسلوب مفتاح تخزين معروف — اسم لا قيمة. */
const isStorageKeyStyle = (value: string) => /^celasay[_-]/.test(value);

describe('[12] src/ has no sensitive defaults', () => {
  it('every source file is scanned (the gate cannot pass by being blind)', () => {
    expect(FILES.length).toBeGreaterThan(150);
  });

  it('R1 — no `process.env.X || "literal"` fallback unless publicly benign', () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/process\.env\.([A-Z][A-Z0-9_]*)\s*(?:\|\||\?\?)\s*['"]([^'"]+)['"]/g)) {
        const [, name, value] = m;
        if (PUBLIC_ENV_FALLBACKS.has(name)) continue;
        offenders.push(`${file.replace(ROOT + '/', '')}: ${name} || '${value}'`);
      }
    }
    expect(
      offenders,
      `default env fallbacks are how credentials get committed — use env-only or an explicit null: ${offenders.join(' | ')}`
    ).toEqual([]);
  });

  it('R1 whitelist is honest — only genuinely public names, each with a reason', () => {
    for (const [name, reason] of PUBLIC_ENV_FALLBACKS) {
      expect(name).toMatch(/^NEXT_PUBLIC_/);
      expect(reason.length).toBeGreaterThan(10);
    }
    expect(PUBLIC_ENV_FALLBACKS.size).toBeLessThanOrEqual(5);
  });

  it('R2 — no secret-named constant holds a literal credential', () => {
    const offenders: string[] = [];
    const pattern =
      /\b(?:const|let|var)\s+([A-Za-z0-9_]*(?:SECRET|PASSWORD|PASSPHRASE|PRIVATE_KEY|API_KEY)[A-Za-z0-9_]*)\s*[:=]\s*['"]([^'"]{16,})['"]/g;
    for (const file of FILES) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(pattern)) {
        const [, name, value] = m;
        if (isStorageKeyStyle(value)) continue;
        offenders.push(`${file.replace(ROOT + '/', '')}: ${name}`);
      }
    }
    expect(offenders, `hardcoded credential material: ${offenders.join(', ')}`).toEqual([]);
  });

  it('R3 — no Buffer.from embeds raw material', () => {
    const offenders: string[] = [];
    for (const file of FILES) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/Buffer\.from\(\s*['"]([^'"]{8,})['"]/g)) {
        offenders.push(`${file.replace(ROOT + '/', '')}: Buffer.from('${m[1].slice(0, 12)}…')`);
      }
    }
    expect(offenders, `embedded bytes: ${offenders.join(', ')}`).toEqual([]);
  });
});
