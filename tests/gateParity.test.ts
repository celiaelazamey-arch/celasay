import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * [13] توحيد بوابات بايثون — الانحراف يُمنع هنا.
 *
 * `tools/gates/run-all.py` يشغّل البوابات الثابتية من مكان واحد، لكن المشغّلين
 * الآخرين (auto_ship / gate.mjs / ci.yml / package.json) لا يعرفون عنه شيئاً.
 * هذا الحارس يقرأ **الأوامر كما هي مكتوبة عند هؤلاء** ويوجب أن تكون كل بوابة
 * بايثون إمّا داخل الموحِّد أو خارجه بسبب مكتوب — لا أمر يُنسى بين ثلاثة ملفات.
 */

const ROOT = process.cwd();
const read = (p: string) => readFileSync(`${ROOT}/${p}`, 'utf8');

/** الأمر الموحّد كما يعرضه --list (لقطة حيّة لا نسخة يدوية). */
function runAllList(): { labels: string[]; cmds: string[] } {
  const res = spawnSync('python3', ['tools/gates/run-all.py', '--list'], { encoding: 'utf8' });
  expect(res.status, res.stdout + res.stderr).toBe(0);
  const rows = res.stdout
    .split('\n')
    .filter(l => /^\s*\d+\.\s/.test(l))
    .map(l => {
      const [, label, cmd] = l.match(/^\s*\d+\.\s+(.+?)\s+\|\s+(.+)$/) ?? [];
      return { label: (label ?? '').trim(), cmd: (cmd ?? '').trim() };
    });
  return { labels: rows.map(r => r.label), cmds: rows.map(r => r.cmd) };
}

/** أوامر بايثون كما ترد فعلياً في المشغّلين — مع مصدرها للتشخيص. */
function pythonCommandsFromInfrastructure(): Map<string, string> {
  const found = new Map<string, string>();
  const add = (raw: string, source: string) => {
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (cleaned.startsWith('python3 ')) found.set(cleaned, source);
  };

  // auto_ship.py — GATES tuples، سطر واحد لكل بوابة: ("python3", "tools/x.py", "--check")
  for (const line of read('tools/auto_ship.py').split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('("')) continue;
    const parts = [...trimmed.matchAll(/"([^"]+)"/g)].map(x => x[1]);
    if (parts[0] === 'python3') add(parts.join(' '), 'auto_ship.GATES');
  }

  // gate.mjs STEPS — cmd: 'python3 …' أو 'npm run X' يُحلّ عبر package.json
  for (const m of read('tools/gate.mjs').matchAll(/cmd:\s*'([^']+)'/g)) {
    resolveNpm(m[1], 'gate.mjs.STEPS', add);
  }

  // ci.yml — run: python3 … (وبقايا السطور بامتداد \)
  const ci = read('.github/workflows/ci.yml').replace(/\\\n\s*/g, ' ');
  for (const m of ci.matchAll(/(?:run:\s*)?(python3\s+[^\n'"]+)/g)) {
    add(m[1], 'ci.yml');
  }

  // package.json — أي سكربت يشغّل بايثون (حتى أدوات النشر: تُصرَّح أسبابها)
  const scripts = JSON.parse(read('package.json')).scripts as Record<string, string>;
  for (const [name, script] of Object.entries(scripts)) {
    if (typeof script !== 'string') continue;
    for (const clause of script.split('&&')) {
      resolveNpm(clause, `package.json#${name}`, add);
    }
  }
  return found;
}

function resolveNpm(cmd: string, source: string, add: (raw: string, source: string) => void): void {
  const trimmed = cmd.trim();
  const npmRun = trimmed.match(/^npm run ([\w:.-]+)(?:\s*--\s*(.+))?$/);
  if (npmRun) {
    const scripts = JSON.parse(read('package.json')).scripts as Record<string, string>;
    const script = scripts[npmRun[1]];
    if (!script) return;
    // `npm run X -- --check` = إرسال --check للسكربت نفسه، لا فاصل أرجوحة.
    const full = npmRun[2] ? `${script} ${npmRun[2]}` : script;
    for (const clause of full.split('&&')) resolveNpm(clause, `${source}→${npmRun[1]}`, add);
    return;
  }
  add(trimmed, source);
}

/**
 * خارج الموحِّد — بسبب مكتوب لكل مدخلة (يُفحص طول السبب هنا).
 * أي أمر بايثون في البنية التحتية يجب أن يُطابق مدخلاً هنا أو يظهر في --list.
 */
const EXEMPT: Record<string, string> = {
  'python3 tools/hikmah/audit.py --check':
    'ترتبط بتسلسل precommit (--write يُحدّث الألبوم ثم gate.mjs يفحص)؛ الاستقلالية تُعطي stale دائماً',
  'python3 tools/hikmah/audit.py': 'الوضع الافتراضي إصلاحي (write) لـ precommit/gate',
  'python3 tools/nation_builder.py --write': 'وضع إصلاح precommit؛ نسخة --check في الموحِّد',
  'python3 tools/theories_gate.py --write': 'وضع إصلاح precommit؛ نسخة --check في الموحِّد',
  'python3 tools/nexus_map.py --write': 'وضع إصلاح precommit؛ نسخة --check في الموحِّد',
  'python3 tools/manus_pdf_inventory.py': 'يُشغَّل عبر npm run manus:check المتضمَّن أصلاً في الموحِّد',
  'python3 tools/layers.py': 'أداة استكشاف طبقات (probe:layers) لا بوابة تحقق',
  'python3 tools/verify_real.py --probe-local --no-write':
    'فحص حيّ يحتاج خادم next start محلي — خارج البوابات الثابتة',
  'python3 tools/vercel_deploy_agent.py': 'أداة نشر (deploy:agent) لا بوابة',
  'python3 tools/vercel_deploy_agent.py plan --allow-dirty': 'أداة نشر (deploy:plan) لا بوابة',
  'python3 tools/auto_ship.py': 'أداة الشحن نفسها — المشغّل لا بوابة داخلها',
};

describe('[13] unified python gates — runner ↔ infrastructure parity', () => {
  it('--list exposes the declared gates (and the doc lists each one)', () => {
    const { labels, cmds } = runAllList();
    expect(labels.length).toBeGreaterThanOrEqual(9);
    expect(cmds.every(c => c.length > 0)).toBe(true);
    const gatesDoc = read('docs/GATES.md');
    expect(gatesDoc).toContain('tools/gates/run-all.py');
    for (const label of labels) {
      expect(gatesDoc, `GATES.md لا يذكر بوابة «${label}»`).toContain(label);
    }
  });

  it('every python command in auto_ship/gate.mjs/ci.yml/package.json is unified or exempt-with-reason', () => {
    const commands = pythonCommandsFromInfrastructure();
    expect(commands.size).toBeGreaterThanOrEqual(10); // القياس لا يمرّ بعين مغمضة

    const { cmds } = runAllList();
    // التطبّع: --list يطبع بلا `python3` (المحرّك sys.executable) وبلا اقتباسات.
    const norm = (s: string) => s.replace(/^python3\s+/, '').replace(/'/g, '').trim();
    const unified = cmds.filter(Boolean).map(norm);

    const uncovered: string[] = [];
    for (const [cmd, source] of commands) {
      const c = norm(cmd);
      const inUnified = unified.some(u => c === u || c.startsWith(`${u} `) || u.startsWith(`${c} `));
      if (inUnified) continue;
      const exemptReason = Object.keys(EXEMPT).find(k => {
        const e = norm(k);
        return c === e || c.startsWith(`${e} `) || e.startsWith(`${c} `);
      });
      if (exemptReason) continue;
      uncovered.push(`${cmd}  (${source})`);
    }
    expect(
      uncovered,
      `أوامر بايثون خارج الموحِّد بلا سبب — أضفها إلى run-all.py أو إلى EXEMPT بسبب: ${uncovered.join(' | ')}`
    ).toEqual([]);
  });

  it('every exemption carries a real written reason', () => {
    const entries = Object.entries(EXEMPT);
    expect(entries.length).toBeGreaterThanOrEqual(5);
    for (const [cmd, reason] of entries) {
      expect(reason.length, cmd).toBeGreaterThanOrEqual(15);
    }
  });

  it('run-all stays check-only (repairs belong to precommit, not to gates)', () => {
    const source = read('tools/gates/run-all.py');
    const gatesBlock = source.slice(source.indexOf('GATES:'), source.indexOf('EXEMPT ='));
    expect(gatesBlock).not.toContain('--write');
    expect(source).toContain('exit 1');
  });
});
