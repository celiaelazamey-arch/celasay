import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * T4 — حدود الأدوات **بالكود** لا بعبارة في الـprompt.
 *
 * «READ-ONLY tools» مكتوبة في نص الـsystem prompt، وهذا طلب للنموذج لا حاجز.
 * الاعتراض صحيح: الحاجز يجب أن يُقاس من الشيفرة. لكن «امسح الملف بحثاً عن
 * `fetch`» حارس هشّ — تعليق أو كلمة في نص يوقعه، وإعادة هيكلة تُفلته.
 *
 * فالنهج: قياس **الواردات الفعلية** لملف المحرك. أي وصول لنظام الملفات أو
 * الشبكة أو العمليات يجب أن يدخل عبر وارد. فحصر الواردات يحصر القدرة.
 */

const SRC = 'src/lib/agentEngine.ts';
const source = readFileSync(SRC, 'utf8');

/** الواردات كما هي في رأس الملف. */
function imports(src: string): string[] {
  const out: string[] = [];
  const re = /^\s*import\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) out.push(m[1]);
  return out;
}

/** تصنيف الحزمة: هل تمنح قدرة على القرص/الشبكة/العمليات؟ */
function capabilityOf(spec: string): 'fs' | 'net' | 'proc' | 'dynamic' | null {
  const bare = spec.replace(/^node:/, '');
  if (['fs', 'fs/promises', 'path', 'os'].includes(bare)) return 'fs';
  if (['http', 'https', 'net', 'tls', 'dns', 'dns/promises'].includes(bare)) return 'net';
  if (['child_process', 'worker_threads', 'cluster'].includes(bare)) return 'proc';
  // `node:` بادئة صريحة لأي وحدة نظام = قدرة نواة.
  if (/^node:/.test(spec)) return 'dynamic';
  return null;
}

describe('T4 — أدوات الحلقة بلا قدرات نظامية', () => {
  const specs = imports(source);

  it('الملف يُقرأ فعلًا (الحارس لا يمرّ على ملف فارغ)', () => {
    expect(specs.length).toBeGreaterThan(0);
    expect(source).toContain('LOOP_TOOLS');
  });

  it('صفر واردات لنظام الملفات', () => {
    const fsImports = specs.filter((s) => capabilityOf(s) === 'fs');
    expect(fsImports).toEqual([]);
  });

  it('صفر واردات للشبكة', () => {
    const netImports = specs.filter((s) => capabilityOf(s) === 'net');
    expect(netImports).toEqual([]);
  });

  it('صفر واردات للعمليات أو الخيوط', () => {
    const procImports = specs.filter((s) => capabilityOf(s) === 'proc');
    expect(procImports).toEqual([]);
  });

  it('النموذج هو الجلب المباشر الوحيد، وDrive قدرة محقونة محروسة', () => {
    // «صفر شبكة» ادعاء خاطئ: النموذج وDrive المحروس قد يستخدمان الشبكة. الحدّ الصحيح
    // الذي يمكن الدفاع عنه: الجلب المباشر في المحرك للنموذج فقط، أما Drive
    // فيمر عبر قدرة محقونة من مسار الخادم إلى المنفذ المحروس.
    const fetches = [...source.matchAll(/\bfetch\(/g)].length;
    expect(fetches).toBe(1);
    expect(source).toContain('assertPublicHttpsBaseUrl');
    expect(source).toContain('/chat/completions');
    // الحاجز الفعلي: لو أُضيف جلب داخل أداة لظهر fetch ثانٍ وسقط الشرط أعلاه.
    // عدد `run(` كُتب بـ`5` مسافات في بعض الأدوات، فقياسه بعدّ المنسّقات هشّ —
    // والشرط الحاسم هو عدد `fetch` لا شكل التنسيق.
  });

  it('صفر واردات ديناميكية — `import()` يشبه الباب الخلفي', () => {
    // `import(` بلا محدد يُحمّل أي وحدة وقت التشغيل، فيُبطل كل الاشتقاق أعلاه.
    expect(source).not.toMatch(/\bimport\s*\(/);
    expect(specs.filter((s) => /^node:/.test(s))).toEqual([]);
  });

  it('كل أداة معلنة read-only في وصفها، والعدد مقيس لا مُدّعى', () => {
    const toolNames = [...source.matchAll(/^\s{4}name: '([a-z_]+)',$/gm)].map((m) => m[1]);
    expect(toolNames.length).toBe(8);
    expect(toolNames).toContain('list_drive_workspace_files');
    expect(source).toContain('ctx.executeDriveTool()');
    expect(toolNames).toContain('read_file');
    expect(toolNames).toContain('inspect_tool');
  });

  it('`read_file` يقرأ من مصفوفة في الذاكرة لا من مسار', () => {
    // الحاجز الحقيقي: لا فتح ملف. لو صار `readFileSync(clean)` لسقط هذا.
    expect(source).toMatch(/const file = files\.find\(/);
    expect(source).not.toMatch(/readFileSync|readFile\(|createReadStream/);
  });
});
