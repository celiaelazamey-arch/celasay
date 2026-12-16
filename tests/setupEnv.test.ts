import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { REQUIRED } from '../tools/setupEnv.mjs';

/**
 * [14] `npm run setup` — المُتحقّق لا يكذب ولا يُسقِط بالصمت.
 *
 * ثلاث ملكيات: (1) النجاح عند اكتمال الإلزامي، (2) الفشل عند النقص مع
 * **عدم طبع أي قيمة**، (3) التطابق الحيّ مع صفوف `**إلزامي**` في ENV-MATRIX —
 * فتعديل المصفوفة من دون هذا المُتحقّق (أو العكس) يُسقط الاختبار.
 */

const ROOT = process.cwd();
const tmp = mkdtempSync(join(tmpdir(), 'celasay-setup-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

function runSetup(content: string | null, args: string[] = []) {
  let fileArg: string[] = [];
  if (content !== null) {
    const p = join(tmp, `env-${Math.random().toString(36).slice(2)}`);
    writeFileSync(p, content);
    fileArg = ['--file', p];
  }
  return spawnSync('node', ['tools/setupEnv.mjs', ...fileArg, ...args], {
    encoding: 'utf8',
    cwd: ROOT,
  });
}

const FULL_VALID = [
  'NEXT_PUBLIC_SUPABASE_URL=https://fjvwinhmqrgpegcpkwwb.supabase.co',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_abcdefghijklmnopqrstuvwxyz012345',
  'TOKEN_ENCRYPTION_KEY=' + 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6',
  'SUPABASE_SERVICE_ROLE_KEY=fixture-only-not-a-real-key-0000',
  '',
].join('\n');

describe('[14] npm run setup — env validator', () => {
  it('exits 0 when every required key is present and well-formed', () => {
    const res = runSetup(FULL_VALID);
    expect(res.status, res.stdout + res.stderr).toBe(0);
    expect(res.stdout).toContain('OK: 3/3');
    // لا تُطبع أي قيمة:
    expect(res.stdout).not.toContain('fjvwinhmqrgpegcpkwwb');
    expect(res.stdout).not.toContain('sb_publishable');
  });

  it('fails on a missing required key, names it, and never prints values', () => {
    const res = runSetup('NEXT_PUBLIC_SUPABASE_URL=https://fjvwinhmqrgpegcpkwwb.supabase.co\n');
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY');
    expect(res.stdout).toContain('TOKEN_ENCRYPTION_KEY');
    expect(res.stdout).toContain('FAIL: 2/3');
    expect(res.stdout).not.toContain('fjvwinhmqrgpegcpkwwb');
  });

  it('rejects a malformed URL and a placeholder key (shape, not just presence)', () => {
    const res = runSetup(
      [
        'NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321',
        'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_abcdefghijklmnopqrstuvwxyz012345',
        'TOKEN_ENCRYPTION_KEY=your-secret-here',
        '',
      ].join('\n')
    );
    expect(res.status).toBe(1);
    expect(res.stdout).toContain('NEXT_PUBLIC_SUPABASE_URL');
    expect(res.stdout).toContain('TOKEN_ENCRYPTION_KEY');
    expect(res.stdout).toContain('قيمة غير صالحة');
    expect(res.stdout).not.toContain('your-secret-here');
  });

  it('without any env file it fails with the copy recipe and the required names', () => {
    const res = spawnSync('node', ['tools/setupEnv.mjs', '--file', join(tmp, 'definitely-missing.env')], {
      encoding: 'utf8',
      cwd: ROOT,
    });
    expect(res.status).toBe(1);
    expect(res.stdout + res.stderr).toContain('definitely-missing.env');
  });

  it('REQUIRED is exactly the set of `**إلزامي**` rows in ENV-MATRIX (no drift either way)', () => {
    const matrix = readFileSync(`${ROOT}/docs/ENV-MATRIX.md`, 'utf8');
    const requiredRows = new Set(
      [...matrix.matchAll(/^\|\s*`([A-Z][A-Z0-9_]+)`\s*\|\s*\*\*إلزامي/gm)].map(m => m[1])
    );
    const validatorSet = new Set(REQUIRED.map(r => r.name));
    expect([...validatorSet].sort()).toEqual([...requiredRows].sort());
    // وكل سبب فشل مكتوب فعلاً:
    for (const r of REQUIRED) expect(r.why.length).toBeGreaterThan(20);
  });
});
