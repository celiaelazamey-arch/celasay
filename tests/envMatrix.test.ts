import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * حارس مصفوفة البيئة — في الاتجاهين.
 *
 * الاتجاه الأول: أي متغيّر يقرأه الكود ولا صف له في docs/ENV-MATRIX.md ⇒ فشل.
 * الاتجاه الثاني: أي اسم مذكور في المستند ولا يقرأه الكود ⇒ فشل، إلا إن كان في
 * `tools/env_matrix_allowlist.json` بسببه (يُقرأ في tools/ أو عبر معامل env،
 * أو موثّق للحذف). بلا الاتجاه الثاني يتقادم المستند من الجهة الأخرى بصمت.
 *
 * ما يُمسَح: src/ + next.config.mjs + middleware.ts إن وُجد — لا `src/` وحدها.
 * والوصول الديناميكي (`process.env[key]`) يُرفض صراحةً لأنه لا يُعدّ أسماءً.
 */

const ROOT = process.cwd();
const DOC = join(ROOT, 'docs/ENV-MATRIX.md');
const ALLOW = join(ROOT, 'tools/env_matrix_allowlist.json');

const LITERAL_PATTERNS = [
  /process\.env\.([A-Z][A-Z0-9_]*)/g,
  /process\.env\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]/g,
  /import\.meta\.env\.([A-Z][A-Z0-9_]*)/g,
];
/** `const { A, B: alias } = process.env` */
const DESTRUCTURE_PATTERN = /\{([^{}]*)\}\s*=\s*process\.env\b/g;
/** `process.env[key]` حيث key ليس نصًّا حرفيًا */
const DYNAMIC_PATTERN = /process\.env\[\s*(?!['"])[^\]]+\]/g;

const SECRET_PATTERNS: Array<[string, RegExp]> = [
  ['supabase secret', /sb_secret_[A-Za-z0-9_-]{6,}/],
  ['supabase publishable value', /sb_publishable_[A-Za-z0-9_-]{6,}/],
  ['openai', /sk-[A-Za-z0-9_-]{16,}/],
  ['stripe/groq style', /gsk_[A-Za-z0-9]{20,}/],
  ['github classic', /ghp_[A-Za-z0-9]{20,}/],
  ['github fine-grained', /github_pat_[A-Za-z0-9_]{20,}/],
  ['google api key', /AIza[0-9A-Za-z_-]{30,}/],
  ['jwt', /eyJ[A-Za-z0-9_-]{10,}\./],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

function sourceFiles(): string[] {
  const files: string[] = [];
  const src = join(ROOT, 'src');
  const stack = [src];
  while (stack.length) {
    const dir = stack.pop()!;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
    }
  }
  for (const extra of ['next.config.mjs', 'middleware.ts']) {
    const full = join(ROOT, extra);
    if (existsSync(full)) files.push(full);
  }
  return files;
}

type Scan = { names: string[]; dynamic: string[] };

function scanEnv(files: string[]): Scan {
  const names = new Set<string>();
  const dynamic: string[] = [];

  for (const file of files) {
    const text = readFileSync(file, 'utf8');

    for (const pattern of LITERAL_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) names.add(match[1]);
    }

    DESTRUCTURE_PATTERN.lastIndex = 0;
    let destructured: RegExpExecArray | null;
    while ((destructured = DESTRUCTURE_PATTERN.exec(text)) !== null) {
      for (const part of destructured[1].split(',')) {
        const key = part.split(':')[0].trim().replace(/^\.\.\./, '');
        if (/^[A-Z][A-Z0-9_]*$/.test(key)) names.add(key);
      }
    }

    DYNAMIC_PATTERN.lastIndex = 0;
    let dyn: RegExpExecArray | null;
    while ((dyn = DYNAMIC_PATTERN.exec(text)) !== null) dynamic.push(`${file}: ${dyn[0]}`);
  }

  return { names: [...names].sort(), dynamic };
}

function documentedNames(doc: string): string[] {
  // أسماء داخل backticks تحوي شرطة سفلية — «SAMEORIGIN» ليست متغيّرًا.
  const found = new Set<string>();
  const pattern = /`([A-Z][A-Z0-9_]*_[A-Z0-9_]+)`/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(doc)) !== null) found.add(match[1]);
  return [...found].sort();
}

describe('docs/ENV-MATRIX.md stays true to the code — both directions', () => {
  const doc = readFileSync(DOC, 'utf8');
  const allowlist = JSON.parse(readFileSync(ALLOW, 'utf8')).allowedWithoutSrcRead as Record<
    string,
    string
  >;
  const { names: codeNames, dynamic } = scanEnv(sourceFiles());
  const docNames = documentedNames(doc);

  it('covers a plausible surface (not an empty scan)', () => {
    expect(codeNames.length).toBeGreaterThan(25);
    expect(docNames.length).toBeGreaterThan(25);
  });

  it('never hides a dynamic process.env[...] access', () => {
    // السابق كان يفوّت process.env[name] بلا أي أثر.
    expect(dynamic, `dynamic env access: ${dynamic.join(' | ')}`).toEqual([]);
  });

  it('every env var read by the code is documented', () => {
    const missing = codeNames.filter((name) => !doc.includes(name));
    expect(missing, `undocumented env vars: ${missing.join(', ')}`).toEqual([]);
  });

  it('every documented name is either read by the code or allowlisted with a reason', () => {
    const stale = docNames.filter(
      (name) => !codeNames.includes(name) && !(name in allowlist)
    );
    expect(stale, `documented but unused (add a reason to tools/env_matrix_allowlist.json): ${stale.join(', ')}`).toEqual([]);
  });

  it('allowlist entries keep a reason and stay in the doc', () => {
    for (const [name, reason] of Object.entries(allowlist)) {
      expect(reason.length, `allowlist entry ${name} needs a reason`).toBeGreaterThan(15);
      expect(doc).toContain(name);
    }
  });

  it('never embeds a secret-looking value', () => {
    for (const [label, pattern] of SECRET_PATTERNS) {
      expect(doc, `${label} pattern found in ENV-MATRIX.md`).not.toMatch(pattern);
    }
  });

  it('states where each side lives instead of implying GitHub and Vercel sync', () => {
    expect(doc).toContain('لماذا GitHub ≠ Vercel');
    expect(doc).toContain('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
    expect(doc).toContain('SUPABASE_SERVICE_ROLE_KEY');
    expect(doc).toContain('TOKEN_ENCRYPTION_KEY');
  });
});
