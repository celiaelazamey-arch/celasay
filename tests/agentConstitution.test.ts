import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * حارس دستور الوكيل (2026-12-19): الدستور وثيقة حاكمة، فلا يجوز أن يشير
 * إلى مسارات وهمية أو يدّعي فرضًا غير موجود. ما يفعله هذا الحارس:
 *  - كل مسار مستودع مذكور في الدستور بصيغة كود يجب أن يوجد على القرص،
 *  - رابط الدستور من AGENTS.md لا يزال موجودًا،
 *  - فجوات الفرض المعلنة (موافقات = 0) باقية مكتوبة لا تُجمَّل.
 * ما لا يفعله: لا يقرأ إعدادات GitHub الحية (تتغير بيد المالك وتتطلب
 * صلاحية) — تواريخ القياس الحي داخل الدستور نفسه مسؤولية مؤلف التعديل.
 */
const read = (path: string) => readFileSync(path, 'utf8');

describe('agent constitution', () => {
  it('exists at the repo root and is linked from AGENTS.md', () => {
    expect(existsSync('AGENT_CONSTITUTION.md')).toBe(true);
    expect(read('AGENTS.md')).toContain('AGENT_CONSTITUTION.md');
  });

  it('cites only paths that exist in the tree', () => {
    const doc = read('AGENT_CONSTITUTION.md');
    const mentioned = new Set<string>();
    for (const match of doc.matchAll(/`((?:src|tests|docs|tools|supabase|\.github)\/[^`\s]+)`/g)) {
      const path = match[1].replace(/[.,;:]+$/, '');
      if (path.includes('*')) continue; // أنماط عامة لا مسارات ملفات
      mentioned.add(path);
    }
    expect(mentioned.size).toBeGreaterThanOrEqual(10);
    const missing = [...mentioned].filter((p) => !existsSync(join(p)));
    expect(missing, `constitution cites missing paths: ${missing.join(', ')}`).toEqual([]);
  });

  it('names the real zero-defect gates from auto_ship', () => {
    const doc = read('AGENT_CONSTITUTION.md');
    const shipper = read('tools/auto_ship.py');
    for (const command of [
      'npm run lint',
      'npm run typecheck',
      'npm test',
      'tools/theories_gate.py',
      'tools/readinessScore.mjs',
      'tools/nation_builder.py',
      'npm run build',
      'tools/secret_waiver_audit.py',
      'tools/precommit.mjs',
    ]) {
      expect(doc, `constitution must name gate ${command}`).toContain(command);
      expect(shipper).toContain(command.split(' ').pop() as string);
    }
  });

  it('keeps the declared enforcement gaps written, not beautified', () => {
    const doc = read('AGENT_CONSTITUTION.md');
    // قواعد GitHub الحية عند كتابة الدستور: موافقات بشرية = 0 وstrict معطّلة.
    expect(doc).toContain('عدد الموافقات البشرية المطلوبة = **0**');
    // G2a: بوابة Maker–Checker منفّذة خلف العقود الحرجة — الحارس يفرض
    // الصدق بالاتجاهين: إثبات وجودها، ومنع بقاء صيغة النفي القديمة.
    expect(doc).toMatch(/Maker–Checker[\s\S]{0,60}?منفّذ/);
    expect(doc).not.toMatch(/Maker–Checker[\s\S]{0,80}?غير\s+منفّذ/);
    // والمالك الحصري على الدمج والتطبيق والأسرار مكتوب صراحة.
    for (const exclusive of ['دمج أي PR', 'تطبيق ترحيل', 'إعدادات GitHub/Vercel']) {
      expect(doc).toContain(exclusive);
    }
  });

  it('the owner-exclusive list covers workflow enable/disable (the silent-disable lesson)', () => {
    const doc = read('AGENT_CONSTITUTION.md');
    expect(doc).toContain('disabled_manually');
    expect(doc).toContain('تفعيل/إيقاف مجدولات GitHub Actions');
  });
});
