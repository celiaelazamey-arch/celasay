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

/** يستخرج جسم خطوة الإيقاف من الـworkflow (لا نسخة يدوية تُباعد عن الملف). */
function haltScript(): string {
  const src = readFileSync(WORKFLOW, 'utf8');
  const lines = src.split('\n');
  const start = lines.findIndex((l) => l.includes('id: halt'));
  if (start < 0) throw new Error('halt step not found');
  // أول `run: |` بعد معرّف الخطوة، ثم السطور الأكثر إزاحة منه حتى نهايتها.
  const runAt = lines.findIndex((l, i) => i > start && /^\s+run: \|\s*$/.test(l));
  if (runAt < 0) throw new Error('halt step has no run block');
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

function runHalt(value: string | undefined) {
  const dir = mkdtempSync(join(tmpdir(), 'halt-'));
  const outFile = join(dir, 'github_output');
  const summary = join(dir, 'summary');
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: process.env.NODE_ENV ?? 'test',
    PATH: process.env.PATH ?? '',
    // في Actions تُكتب هذه المتغيّرات في الملف، لا في البيئة.
    GITHUB_OUTPUT: outFile,
    GITHUB_STEP_SUMMARY: summary,
  };
  if (value !== undefined) env.OPERATOR_HALT = value;
  const res = spawnSync('bash', ['-eo', 'pipefail', '-c', haltScript()], {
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
    expect(gateOf(deploy)).toBe("if: steps.halt.outputs.halted != 'true'");
    expect(gateOf(verify)).toBe("if: always() && steps.halt.outputs.halted != 'true'");
  });

  it('خطوة الإيقاف تسبق خطوة النشر (وإلا كانت بلا معنى)', () => {
    const lines = readFileSync(WORKFLOW, 'utf8').split('\n');
    const halt = lines.findIndex((l) => l.includes('id: halt'));
    const deploy = lines.findIndex((l) => l.includes('name: Deploy the merged SHA to production'));
    expect(halt).toBeGreaterThan(0);
    expect(deploy).toBeGreaterThan(halt);
  });
});
