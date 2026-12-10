import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * حارس مصفوفة البيئة — اتجاهان + منع العمى.
 *
 * 1) متغيّر يقرأه الكود ولا صف له في docs/ENV-MATRIX.md ⇒ فشل.
 * 2) اسم في المستند لا يقرأه الكود ولا سبب له في tools/env_matrix_allowlist.json ⇒ فشل.
 * 3) وصول لا يمكن تعداده (`process.env[key]`, `Object.keys(process.env)`, `{ ...process.env }`) ⇒ فشل.
 * 4) قيمة تشبه سرًّا داخل المستند ⇒ فشل.
 *
 * الأشكال المدعومة: process.env.X · process?.env.X · process["env"].X ·
 * process.env['X'] · import.meta.env.X · { X } = process.env|import.meta.env ·
 * والوصول غير المباشر `const e = process.env; e.X` (أسماؤه تُستخرَج لا تُتجاهل).
 */

const ROOT = process.cwd();
const DOC = join(ROOT, 'docs/ENV-MATRIX.md');
const ALLOW = join(ROOT, 'tools/env_matrix_allowlist.json');

const ENV_OBJ = String.raw`(?:process(?:\?\.|\.)\s*env|process\[\s*['"]env['"]\s*\])`;
const LITERAL_PATTERNS = [
  new RegExp(String.raw`(?:${ENV_OBJ})\s*(?:\?\.|\.)\s*([A-Z][A-Z0-9_]*)`, 'g'),
  new RegExp(String.raw`(?:${ENV_OBJ})\s*\[\s*['"]([A-Z][A-Z0-9_]*)['"]\s*\]`, 'g'),
  /import\.meta\.env\s*(?:\.|\[\s*['"])\s*([A-Z][A-Z0-9_]*)/g,
];
const DESTRUCTURE = /\{([^{}]*)\}\s*=\s*(?:process\.env|import\.meta\.env)\b/g;
const ALIAS = new RegExp(
  String.raw`([A-Za-z_$][\w$]*)\s*(?::[^=;{}\n]+)?=\s*(?:${ENV_OBJ}|import\.meta\.env)(?!\s*(?:\?\.|\.))`,
  'g'
);
const DYNAMIC_PATTERNS = [
  /process\.env\[\s*(?!['"])[^\]]+\]/g,
  /Object\.(?:keys|entries|values)\(\s*process\.env\s*\)/g,
  /\{\s*\.\.\.\s*process\.env/g,
];

const SECRET_PATTERNS: Array<[string, RegExp]> = [
  ['supabase secret', /sb_secret_[A-Za-z0-9_-]{6,}/],
  ['supabase publishable value', /sb_publishable_[A-Za-z0-9_-]{6,}/],
  ['openai/similar', /sk-[A-Za-z0-9_-]{16,}/],
  ['groq style', /gsk_[A-Za-z0-9]{20,}/],
  ['github classic', /ghp_[A-Za-z0-9]{20,}/],
  ['github fine-grained', /github_pat_[A-Za-z0-9_]{20,}/],
  ['google api key', /AIza[0-9A-Za-z_-]{30,}/],
  ['aws access key', /AKIA[0-9A-Z]{16}/],
  ['slack bot token', /xoxb-[0-9A-Za-z-]{20,}/],
  ['jwt', /eyJ[A-Za-z0-9_-]{10,}\./],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

function sourceFiles(): string[] {
  const files: string[] = [];
  const stack = [join(ROOT, 'src')];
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

type Scan = { names: string[]; dynamic: string[]; indirect: string[] };

function scanEnv(files: string[]): Scan {
  const names = new Set<string>();
  const dynamic: string[] = [];
  const indirect: string[] = [];
  const texts = files.map((file) => ({ file, text: readFileSync(file, 'utf8') }));

  for (const { file, text } of texts) {
    for (const pattern of LITERAL_PATTERNS) {
      pattern.lastIndex = 0;
      let match: RegExpExecArray | null;
      while ((match = pattern.exec(text)) !== null) names.add(match[1]);
    }

    DESTRUCTURE.lastIndex = 0;
    let destructured: RegExpExecArray | null;
    while ((destructured = DESTRUCTURE.exec(text)) !== null) {
      for (const part of destructured[1].split(',')) {
        const key = part.split(':')[0].trim().replace(/^\.\.\./, '');
        if (/^[A-Z][A-Z0-9_]*$/.test(key)) names.add(key);
      }
    }

    for (const pattern of DYNAMIC_PATTERNS) {
      pattern.lastIndex = 0;
      let hit: RegExpExecArray | null;
      while ((hit = pattern.exec(text)) !== null) dynamic.push(`${file}: ${hit[0]}`);
    }
  }

  const aliases = new Set<string>();
  for (const { file, text } of texts) {
    ALIAS.lastIndex = 0;
    let alias: RegExpExecArray | null;
    while ((alias = ALIAS.exec(text)) !== null) {
      aliases.add(alias[1]);
      indirect.push(`${file}: ${alias[1]} = process.env`);
    }
  }
  for (const { text } of texts) {
    for (const name of aliases) {
      const memberPattern = new RegExp(String.raw`\b${name}\.([A-Z][A-Z0-9_]*)`, 'g');
      let member: RegExpExecArray | null;
      while ((member = memberPattern.exec(text)) !== null) names.add(member[1]);
    }
  }

  return { names: [...names].sort(), dynamic, indirect };
}

/** الاسم يُعدّ موثّقًا فقط إذا ظهر داخل صفّ جدول — ذكره في جملة شرح لا يكفي. */
function documentedNames(doc: string): string[] {
  const found = new Set<string>();
  const pattern = /`([A-Z][A-Z0-9_]*_[A-Z0-9_]+)`/g;
  const tableLines = doc.split('\n').filter((line) => line.trimStart().startsWith('|'));
  for (const line of tableLines) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(line)) !== null) found.add(match[1]);
  }
  return [...found].sort();
}

describe('docs/ENV-MATRIX.md stays true to the code — both directions', () => {
  const doc = readFileSync(DOC, 'utf8');
  const allowlist = JSON.parse(readFileSync(ALLOW, 'utf8')).allowedWithoutSrcRead as Record<
    string,
    string
  >;
  const { names: codeNames, dynamic, indirect } = scanEnv(sourceFiles());
  const docNames = documentedNames(doc);

  it('covers a plausible surface (not an empty scan)', () => {
    expect(codeNames.length).toBeGreaterThan(30);
    expect(docNames.length).toBeGreaterThan(30);
  });

  it('finds indirect env access and counts its names as read', () => {
    expect(indirect.length).toBeGreaterThan(0);
    // DEPLOY_CONSENT_* تُقرأ فقط عبر معامل env — لو ضاع استخراج النائب لاختفت.
    expect(codeNames).toContain('DEPLOY_CONSENT_SECRET');
    expect(codeNames).toContain('ENABLE_SEMANTIC_PROBE');
  });

  it('never hides an access that cannot be enumerated', () => {
    expect(dynamic, `dynamic env access: ${dynamic.join(' | ')}`).toEqual([]);
  });

  it('every env var read by the code is documented as an exact token', () => {
    // العضوية بالرمز الدقيق (backticks) لا بالنص الحر: ذكر الاسم في جملة شرح
    // لا يُعدّ توثيقًا — وإلا استطاع المستند "تسميم" الفحص الإيجابي.
    const missing = codeNames.filter((name) => !docNames.includes(name));
    expect(missing, `undocumented env vars: ${missing.join(', ')}`).toEqual([]);
  });

  it('every documented name is either read by the code or allowlisted with a reason', () => {
    const stale = docNames.filter((name) => !codeNames.includes(name) && !(name in allowlist));
    expect(
      stale,
      `documented but unused (add a reason to tools/env_matrix_allowlist.json): ${stale.join(', ')}`
    ).toEqual([]);
  });

  it('allowlist entries keep a reason and stay in the doc', () => {
    for (const [name, reason] of Object.entries(allowlist)) {
      expect(reason.length, `allowlist entry ${name} needs a reason`).toBeGreaterThan(15);
      // السبب غير كافٍ: الاسم نفسه يجب أن يبقى موثّقًا داخل صفّ جدول.
      expect(docNames).toContain(name);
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
