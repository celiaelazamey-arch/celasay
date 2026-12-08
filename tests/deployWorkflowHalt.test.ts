import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, mkdtempSync, readFileSync as read } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

/**
 * مفتاح الإيقاف على **مسار الدمج**، لا على `/api/vercel` وحده.
 *
 * المشكلة المقيسة: `deploy-production.yml` يبدأ بنشر إنتاجي عند كل دفعة على
 * `main`. و`VERCEL_DEPLOY_HALTED` الذي تقرأه المكتبة يعيش داخل التطبيق، فلا
 * يصل إلى job يبدأ قبل النشر. فدمجٌ واحد ينشر، بلا أي إيقاف.
 *
 * القياس هنا **تنفيذ** لا قراءة: يُستخرج جسم خطوة الإيقاف من الـworkflow كما
 * هو، ويُشغَّل بـ`bash` مع كل قيمة، ثم يُقرأ ما كتبه في `GITHUB_OUTPUT`.
 * ولهذا السبب لا يُقبل «الملف يحتوي الكلمة» كدليل.
 *
 * وحدّ التصميم معلن: الإيقاف **صريح** لا افتراضي. غياب المتغيّر = استمرار
 * النشر. المفتاح المعكوس (غياب = إيقاف) كان سيوقف كل نشر عند أول خطأ إعداد،
 * وهو عطل صامت أسوأ من الحالة التي يمنعها. لذلك تُقاس الحالتان معًا:
 * القيم المعروفة توقف، وما عداها لا توقف — بلا استنتاج.
 */

const WORKFLOW = '.github/workflows/deploy-production.yml';

/**
 * يستخرج جسم خطوة من الـworkflow بمعرّفها (لا نسخة يدوية تُباعد عن الملف).
 * @param stepId قيمة `id:` للخطوة
 */
function stepScript(stepId: string): string {
  const src = readFileSync(WORKFLOW, 'utf8');
  const lines = src.split('\n');
  const start = lines.findIndex((l) => l.includes(`id: ${stepId}`));
  if (start < 0) throw new Error(`step ${stepId} not found`);
  // أول `run: |` بعد معرّف الخطوة، ثم السطور الأكثر إزاحة منه حتى نهايتها.
  const runAt = lines.findIndex((l, i) => i > start && /^\s+run: \|\s*$/.test(l));
  if (runAt < 0) throw new Error(`step ${stepId} has no run block`);
  const indent = lines[runAt].search(/run:/);
  const body: string[] = [];
  for (let i = runAt + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '') {
      body.push('');
      continue;
    }
    const lead = line.length - line.trimStart().length;
    if (lead <= indent) break;
    body.push(line.slice(indent));
  }
  return body.join('\n');
}

/**
 * يشغّل جسم خطوة كما يشغّله Actions: `bash -e` مع الملفات لا المتغيّرات.
 * @param script جسم الخطوة المستخرج من الـworkflow
 * @param extra متغيّرات الخطوة (قيم `env:` كما تمرّرها Actions)
 */
function runStep(script: string, extra: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'step-'));
  const outFile = join(dir, 'github_output');
  const summary = join(dir, 'summary');
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV ?? 'test',
    PATH: process.env.PATH ?? '',
    // في Actions تُكتب هذه المتغيّرات في الملف، لا في البيئة.
    GITHUB_OUTPUT: outFile,
    GITHUB_STEP_SUMMARY: summary,
    ...extra,
  };
  const res = spawnSync('bash', ['-eo', 'pipefail', '-c', script], {
    env,
    encoding: 'utf8',
  });
  const out = (() => {
    try {
      return read(outFile, 'utf8');
    } catch {
      return '';
    }
  })();
  const summaryText = (() => {
    try {
      return read(summary, 'utf8');
    } catch {
      return '';
    }
  })();
  return { status: res.status, stdout: res.stdout, stderr: res.stderr, out, summary: summaryText };
}

/** يشغّل خطوة الإيقاف بقيمة المتغيّر المعطاة (كما تُمرّرها Actions). */
function runHalt(value: string | undefined) {
  return runStep(stepScript('halt'), value === undefined ? {} : { OPERATOR_HALT: value });
}

afterEach(() => {
  /* لا شيء عالمي — كل نداء يعمل في مجلد مؤقت خاص به */
});

describe('مفتاح إيقاف مسار الدمج — تنفيذ فعلي للخطوة', () => {
  it('القيم المعروفة توقف النشر وتُعلن السبب', () => {
    for (const v of ['1', 'true', 'TRUE', ' yes ', 'YES']) {
      const r = runHalt(v);
      expect(r.status, `value=${v} stderr=${r.stderr}`).toBe(0);
      expect(r.out).toContain('halted=true');
      expect(r.out).not.toContain('halted=false');
      expect(r.summary).toContain('VERCEL_DEPLOY_HALTED');
    }
  });

  it('ما عداها لا يوقف: غياب المتغيّر، 0، false، نص غريب', () => {
    for (const v of [undefined, '', '0', 'false', 'no', 'off', 'yes-please', '2']) {
      const r = runHalt(v);
      expect(r.status, `value=${v} stderr=${r.stderr}`).toBe(0);
      expect(r.out).toContain('halted=false');
      expect(r.out).not.toContain('halted=true');
      // ولا تحذير كاذب في نظرة المشغّل عند عدم الإيقاف.
      expect(r.stdout).not.toContain('::warning::');
    }
  });

  it('الإيقاف يُسجَّل تحذيرًا مرئيًا في Actions — لا صمت', () => {
    const r = runHalt('1');
    expect(r.stdout).toContain('::warning::production deploy skipped: operator halt is on');
  });

  it('خطوتا النشر والتحقق مشروطان فعلاً بمخرج خطوة الإيقاف', () => {
    const src = readFileSync(WORKFLOW, 'utf8');
    const lines = src.split('\n');
    const at = (needle: string) => lines.findIndex((l) => l.includes(needle));
    const deploy = at('name: Deploy the merged SHA to production');
    const verify = at('name: Re-verify the health contract after deploy');
    expect(deploy).toBeGreaterThan(0);
    expect(verify).toBeGreaterThan(deploy);

    const gateOf = (from: number) => {
      for (let i = from; i < Math.min(from + 12, lines.length); i += 1) {
        if (/^\s+if: /.test(lines[i])) return lines[i].trim();
      }
      return '';
    };
    expect(gateOf(deploy)).toBe(
      "if: steps.source.outputs.allowed == 'true' && steps.halt.outputs.halted != 'true'"
    );
    expect(gateOf(verify)).toBe(
      "if: always() && steps.source.outputs.allowed == 'true' && steps.halt.outputs.halted != 'true'"
    );
  });

  /**
   * صيغة تعبير `if:` في Actions ليست JavaScript.
   *
   * السلسلة قد تبدو صحيحة وتُفسَّر خطأً: `&&` و`||` تُقيَّم من اليسار بلا دعم
   * `!` العادية إلا بصيغة `!=`، والأهم أن **أي** خطأ صيغة في التعبير يُسقط
   * التشغيل بفشل بدل التخطي — أي أن الإيقاف الذي نثق به قد لا يُقرأ أصلًا.
   *
   * الحارس هنا لا يقيس «هل التعبير قابل للتنفيذ» (ذلك يحتاج runner)، بل يقيس
   * أنه ضمن الصيغة الجزئية التي يسمح بها Actions: أسماء `steps.<id>.outputs.<k>`،
   * `==`/`!=`، `&&`، `always()`. وأي شكل آخر يُسقط الاختبار بدل أن يمرّ صامتًا.
   */
  it('تعبيرات if: كلها داخل الصيغة التي يقبلها Actions (بلا استنتاج عن الإعداد)', () => {
    const lines = readFileSync(WORKFLOW, 'utf8').split('\n');
    const gates = lines
      .map((l) => l.trim())
      .filter((l) => l.startsWith('if: '))
      .map((l) => l.slice('if: '.length).trim());
    expect(gates.length).toBeGreaterThanOrEqual(2);

    // `steps.<id>.outputs.<key>` ثم مقارنة حرفية بمقتبس واحد.
    const ALLOWED = /^(always\(\)|steps\.[a-zA-Z_]+\.outputs\.[a-zA-Z_]+ [!=]= '[^']*')$/;
    for (const gate of gates) {
      for (const term of gate.split(' && ')) {
        expect(ALLOWED.test(term.trim()), `unsupported if: term -> ${term}`).toBe(true);
      }
      // `!` المفرد ليس عاملًا في Actions؛ وجوده يعني تعبيرًا لن يُقيَّم كما نريد.
      expect(gate).not.toMatch(/(^|[^=!])!(?!=)/);
    }
  });

  /**
   * حارس المصدر: تشغيل الملف من غير main مرفوض.
   *
   * وهذا لا يُثبت أن GitHub يمرّر المتغيّرات كما نتوقع — يُثبت أن الخطوة،
   * بمدخلاتها الموثقة، تأخذ القرار الصحيح في الحالتين. الفرق بين الأمرين
   * مذكور صراحةً في §18 من KNOWN-LIMITS ولا يُطوى.
   */
  it('خطوة المصدر: مرفوض من الفرع، مسموح من refs/heads/main', () => {
    const script = stepScript('source');
    for (const ref of ['refs/heads/arena/a3dad4a7-celasay', 'refs/tags/v1.0.0', '']) {
      const r = runStep(script, { GITHUB_REF: ref });
      expect(r.status, `ref=${ref} stderr=${r.stderr}`).toBe(0);
      expect(r.out).toContain('allowed=false');
      expect(r.out).not.toContain('allowed=true');
      expect(r.stdout).toContain('::warning::production deploy refused');
      expect(r.summary).toContain('ليس main');
    }
    const ok = runStep(script, { GITHUB_REF: 'refs/heads/main' });
    expect(ok.status).toBe(0);
    expect(ok.out).toContain('allowed=true');
    expect(ok.stdout).not.toContain('::warning::');
  });

  it('خطوة المصدر تسبق الإيقاف والنشر — لا نشر بلا بوّابة مصدر خضراء', () => {
    const lines = readFileSync(WORKFLOW, 'utf8').split('\n');
    const at = (n: string) => lines.findIndex((l) => l.includes(n));
    const source = at('id: source');
    const halt = at('id: halt');
    const deploy = at('name: Deploy the merged SHA to production');
    expect(source).toBeGreaterThan(0);
    expect(halt).toBeGreaterThan(source);
    expect(deploy).toBeGreaterThan(halt);
  });

  it('خطوة الإيقاف تسبق خطوة النشر (وإلا كانت بلا معنى)', () => {
    const lines = readFileSync(WORKFLOW, 'utf8').split('\n');
    const halt = lines.findIndex((l) => l.includes('id: halt'));
    const deploy = lines.findIndex((l) => l.includes('name: Deploy the merged SHA to production'));
    expect(halt).toBeGreaterThan(0);
    expect(deploy).toBeGreaterThan(halt);
  });
});
