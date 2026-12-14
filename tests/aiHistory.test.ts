import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { aiHistory, erasByRank, totals } from '@/lib/aiHistory';

/**
 * حارس مسار «سحر بايثون» من جهة الواجهة.
 *
 * طبقتا صدق معلنتان وحارس لكل منهما:
 *   1. «ما يقوله الفيديو» — عصور موسومة المصدر؛ البوابة تفرض 5 «نص مفرّغ»
 *      فقط لأن النص المُستَرجَع ينقطع عند ELIZA (1966).
 *   2. «المختبر الحي» — كل مختبر ملف بايثون حقيقي بعلامته، وبوابة الأداة
 *      --check تمرّ على الشجرة نفسها وتفشل عند أول انزلاق.
 */

const ROOT = process.cwd();
const python = process.platform === 'win32' ? 'python' : 'python3';

// After editing, compare against the reviewed capture before updating this digest.
const REGISTER_SHA256 = '81ef69b0f44d9975bff65407efb660065eb67939f55bed691293aff34bc76926';

describe('بوابة الأداة البايثونية على الشجرة الملتزَمة', () => {
  it('python3 tools/ai_history_engine.py --check تنجح (إعادة بناء + مراسي المختبرات)', () => {
    const out = execFileSync(python, ['tools/ai_history_engine.py', '--check'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(out).toContain('ai history: OK');
  });

  it('البصمة المثبَّتة مطابقة للسجل الملتزَم', () => {
    const out = execFileSync(python, ['tools/ai_history_engine.py', '--digest'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    expect(out.trim()).toBe(REGISTER_SHA256);
  });

  it('--labs تعلن 8 مختبرات كلها «مطبَّق» بملفات موجودة', () => {
    const out = execFileSync(python, ['tools/ai_history_engine.py', '--labs', '--json'], {
      cwd: ROOT,
      encoding: 'utf8',
    });
    const rows = JSON.parse(out) as { status: string; anchor: string }[];
    expect(rows).toHaveLength(8);
    for (const row of rows) {
      expect(row.status).toBe('مطبَّق');
      expect(existsSync(`${ROOT}/${row.anchor}`)).toBe(true);
    }
  });
});

describe('السجل الملتزَم يحقق العقد نفسه', () => {
  it('11 عصرًا بترتيب 1..11، وخمسة فقط موسومة «نص مفرّغ في اللقطة»', () => {
    const eras = erasByRank();
    expect(eras).toHaveLength(11);
    expect(eras.map((e) => e.rank)).toEqual([...Array(11)].map((_, i) => i + 1));
    expect(eras.filter((e) => e.sourceLevel === 'transcript')).toHaveLength(5);
    expect(eras.filter((e) => e.sourceLevel === 'description')).toHaveLength(3);
    expect(eras.filter((e) => e.sourceLevel === 'background')).toHaveLength(3);
    for (const era of eras) {
      expect(era.titleAr.trim()).not.toBe('');
      expect(era.videoSays.trim()).not.toBe('');
      expect(era.secret.trim()).not.toBe('');
      expect(era.limit.trim()).not.toBe('');
    }
  });

  it('كل عصر مربوط بمختبر حقيقي بأمر تشغيل قياسي، و8 مختبرات متميزة', () => {
    const labIds = new Set(aiHistory.labs.map((l) => l.id));
    expect(labIds.size).toBe(8);
    for (const era of erasByRank()) {
      expect(labIds.has(era.lab.id)).toBe(true);
      expect(era.lab.command).toBe(`python3 ${era.lab.path}`);
      expect(existsSync(`${ROOT}/${era.lab.path}`)).toBe(true);
    }
    for (const lab of aiHistory.labs) {
      expect(lab.command).toMatch(/^python3 tools\/ai_history_labs\/lab0\d_[a-z_]+\.py$/);
    }
  });

  it('الميتا تحمل حدود التغطية الصريحة لا ادعاء اكتمال', () => {
    expect(aiHistory.meta.source).toBe('https://www.youtube.com/watch?v=iBQ87RmUnlE');
    expect(aiHistory.meta.transcriptCoverage).toContain('ELIZA (1966)');
    expect(aiHistory.meta.scope).toContain('لا ادعاء فهم آلي');
    const t = totals();
    expect(t.eras).toBe(11);
    expect(t.labs).toBe(8);
    expect(t.transcriptEras).toBe(5);
    expect(t.duration).toBe('21:45');
  });
});
