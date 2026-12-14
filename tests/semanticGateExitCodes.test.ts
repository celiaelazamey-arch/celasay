import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * رموز خروج بوابة الطبقة الدلالية — أربعة سلوكات أُصلح أحدها بعد فشل CI حقيقي:
 *
 *   0  البوابة مطابقة لخط الأساس (وإن كان الثقب المعروف قائماً)
 *   1  انحدار عن خط الأساس، أو خط أساس مفقود
 *   2  فحص تشخيصي يدوي بلا خط أساس، والثقب المعروف قائم
 *
 * الخطأ الذي وقع: كان الرمز 2 يُورَّث عبر `npm run` فيفشل CI دائماً على حالة
 * مقيسة ومقصودة. والخطأ الثاني (أخطر): تمرير مسار خط أساس غير موجود كان يمرّ
 * صامتاً بلا أي مقارنة. الاختباران هنا يمنعان عودة الاثنين.
 */

const ROOT = process.cwd();
const PROBE = join(ROOT, 'tools', 'semanticLayerProbe.mjs');
const BASELINE = join(ROOT, 'tests', 'fixtures', 'semanticLayerBaseline.json');

function runProbe(args: string[]): { code: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync(process.execPath, [PROBE, ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: 'pipe',
    });
    return { code: 0, stdout, stderr: '' };
  } catch (err) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    return { code: e.status ?? -1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

describe('semanticLayerProbe — exit codes', () => {
  it('diagnostic run without a baseline returns 2 (known, documented gap)', () => {
    const { code, stdout } = runProbe([]);
    expect(code).toBe(2);
    expect(stdout).toContain('أخطاء التمرير');
  }, 120_000);

  it('gate run against the committed baseline returns 0 even though 2 traps are served', () => {
    const { code, stdout } = runProbe(['--baseline', BASELINE]);
    expect(code).toBe(0);
    expect(stdout).toContain('regression gate OK');
    expect(stdout).toContain('فخاخ مخدومة معروفة: 2');
  }, 120_000);

  it('gate run with a missing baseline fails loudly (never a silent pass)', () => {
    const { code, stderr } = runProbe(['--baseline', join(ROOT, 'tests', 'fixtures', '__absent__.json')]);
    expect(code).toBe(1);
    expect(stderr).toContain('BASELINE MISSING');
  }, 120_000);

  it('gate run with any changed similarity returns 1 and names the difference', () => {
    // في tmpdir حصرًا: مجلد مؤقت داخل الشجرة (tests/.gate-*) كان يُرى
    // كملفات غير متتبعة فيُحرّف مولّد nexus أثناء تشغيل gateCoverage
    // المتوازي في CI — انحراف "nexus map" الوهمي في PR #231.
    const dir = mkdtempSync(join(tmpdir(), 'celia-gate-'));
    const tampered = join(dir, 'tampered.json');
    try {
      const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as {
        rows: { id: string; similarity: number }[];
      };
      baseline.rows[0]!.similarity = 0.1234;
      writeFileSync(tampered, JSON.stringify(baseline));
      const { code, stderr } = runProbe(['--baseline', tampered]);
      expect(code).toBe(1);
      expect(stderr).toContain('REGRESSION GATE FAILED');
      expect(stderr).toContain('rows[0].similarity');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);

  it('rejects an in-process threshold change before measuring (THRESHOLD DRIFT)', () => {
    // لا نعدّل المصدر هنا؛ نتحقق فقط أن المجموعة تعلن نفس العتبة التي يقرأها
    // المسبار من الإنتاج، وهو الشرط الذي يُشعل رسالة THRESHOLD DRIFT.
    const fixture = JSON.parse(
      readFileSync(join(ROOT, 'tests', 'fixtures', 'semanticLayerPairs.json'), 'utf8')
    ) as { thresholdUnderTest: number };
    const baseline = JSON.parse(readFileSync(BASELINE, 'utf8')) as {
      thresholds: { cacheSimilarity: number };
    };
    expect(fixture.thresholdUnderTest).toBe(baseline.thresholds.cacheSimilarity);
    expect(baseline.thresholds.cacheSimilarity).toBe(0.92);
  });
});
