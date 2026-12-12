import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * No file is invisible to a secret scan because of its size.
 *
 * Measured on 2026-12-12: `tools/secret_waiver_audit.py` dropped every file
 * over 2,000,000 bytes from `live_values()` with no output, and
 * `tools/verify_real.py` dropped the same files from its scan. The shipper
 * (`tools/auto_ship.py`) never skipped them — so one promise ("every value in
 * the tree is either waived or reported") was enforced over two different
 * universes of files, and a plain 2.1 MB source file was invisible to half of
 * it. A secret pasted into a large fixture would have shipped unwaived.
 *
 * These tests fail against the old code (the Python equivalents in
 * tests/test_secret_scan_ceiling.py do the same) and they pin the property, not
 * the implementation: a big file is scanned, and a hit in it is reported.
 */

const ROOT = new URL('..', import.meta.url).pathname;
// The token is assembled, not written: this file must not contain a literal
// credential shape, because the scanner it tests is the one that would flag it
// and a waiver here would hide a real leak next to a synthetic one.
const FAKE_TOKEN = ['ghp', 'A1b2C3d4E5f6G7h8I9j0K1xYz'].join('_');
const py = (code) => spawnSync('python3', ['-c', code], { cwd: ROOT, encoding: 'utf8' });

describe('no size ceiling in any secret scanner', () => {
  test('secret_waiver_audit 发现的匹配数在 2.1MB 文件上不为零', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ceiling-'));
    try {
      const big = join(dir, 'big.py');
      // حدّ التنازل القديم: 2,000,000 بايت. الملف أكبر، والرمز بعده.
      writeFileSync(big, 'x = 1\n'.repeat(350_000) + 'api_key = "' + FAKE_TOKEN + '"\n');
      const out = py(`
import sys; sys.path.insert(0, '.')
from pathlib import Path
from tools.secret_waiver_audit import credit_values
print(len(credit_values(Path(${JSON.stringify(big)}))))
`);
      assert.equal(out.status, 0, out.stderr);
      assert.ok(Number(out.stdout.trim()) >= 2, `expected the token and the assignment, got ${out.stdout}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('verify_real 报告的命中跨越 1MB 块边界且只报一次', () => {
    const dir = mkdtempSync(join(tmpdir(), 'chunk-'));
    try {
      const token = FAKE_TOKEN;
      // الحشو يجب أن ينتهي بفاصل، وإلا صار الرمز جزءًا من كلمة أطول
      // (`\b` في النمط لا يطابق بين حرف ورقم)، وهذا كان خطأً في الاختبار
      // نفسه لا في الماسح.
      const pad = ('const x = 1;\n'.repeat(100_000)).slice(0, 999_990);
      const body = pad + '\n' + token + '\n' + 'const y = 2;\n'.repeat(200_000);
      writeFileSync(join(dir, 'straddle.ts'), body);
      // لا رسم: الشكل نفسه يجب أن يُرى مرة واحدة بالضبط بعد العبور.
      const out = py(`
import importlib.util, sys
from pathlib import Path
spec = importlib.util.spec_from_file_location('vr', 'tools/verify_real.py')
vr = importlib.util.module_from_spec(spec); spec.loader.exec_module(vr)
hits = list(vr.chunked_secret_hits(Path(${JSON.stringify(join(dir, 'straddle.ts'))})))
print(len(hits), hits[0] if hits else '')
`);
      assert.equal(out.status, 0, out.stderr);
      const [count, kind] = out.stdout.trim().split(' ');
      assert.equal(count, '1', `straddling token must be reported exactly once, got "${out.stdout.trim()}"`);
      assert.equal(kind, 'github_pat');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('ملف كبير نظيف لا يُبلَّغ عنه', () => {
    const dir = mkdtempSync(join(tmpdir(), 'clean-'));
    try {
      writeFileSync(join(dir, 'clean.ts'), 'const z = 3;\n'.repeat(400_000));
      const out = py(`
import importlib.util
from pathlib import Path
spec = importlib.util.spec_from_file_location('vr', 'tools/verify_real.py')
vr = importlib.util.module_from_spec(spec); spec.loader.exec_module(vr)
print(vr.scan_hardcoded_secrets(Path(${JSON.stringify(dir)}), allowlist=set())['ok'])
`);
      assert.equal(out.status, 0, out.stderr);
      assert.equal(out.stdout.trim(), 'True');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
