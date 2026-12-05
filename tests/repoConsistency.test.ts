import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

/**
 * Repo-consistency guard rails for the full audit round (2026-12-05).
 *
 * These are source-invariants, not behaviour tests: they lock the governance
 * and documentation facts that drifted in previous rounds so the same drift
 * cannot silently return:
 *   1. Every GitHub Action is pinned to a full 40-char commit SHA (supply chain).
 *   2. `.env.example` documents every OAuth pair the code actually reads.
 *   3. The README states the real test count and migration count.
 *   4. The unified connector state source covers Linear and Dropbox badges.
 */
const read = (path: string) => readFileSync(path, 'utf8');

describe('CI supply-chain pinning', () => {
  const workflows = ['.github/workflows/ci.yml', '.github/workflows/post-deploy-verify.yml'];

  for (const file of workflows) {
    it(`${file} pins every action to a full commit SHA`, () => {
      const src = read(file);
      const uses = src
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.startsWith('uses:') || line.startsWith('- uses:'));
      expect(uses.length).toBeGreaterThan(0);
      for (const line of uses) {
        const ref = line.replace(/^-\s*uses:\s*/, '').replace(/^uses:\s*/, '');
        const [action, version] = ref.split('@');
        expect(action.startsWith('actions/')).toBe(true);
        expect(version.split(' ')[0]).toMatch(/^[0-9a-f]{40}$/);
      }
    });
  }
});

describe('.env.example completeness', () => {
  const envExample = read('.env.example');
  const oauthPairs = [
    'GOOGLE_CLIENT_ID',
    'GOOGLE_CLIENT_SECRET',
    'GITHUB_CLIENT_ID',
    'GITHUB_CLIENT_SECRET',
    'NOTION_CLIENT_ID',
    'NOTION_CLIENT_SECRET',
    'LINEAR_CLIENT_ID',
    'LINEAR_CLIENT_SECRET',
    'DROPBOX_CLIENT_ID',
    'DROPBOX_CLIENT_SECRET',
  ];

  for (const name of oauthPairs) {
    it(`documents ${name}`, () => {
      expect(envExample).toMatch(new RegExp(`^${name}=`, 'm'));
    });
  }

  it('documents a callback path for every connector that has one', () => {
    for (const provider of ['google-drive', 'github', 'notion', 'linear', 'dropbox']) {
      expect(existsSync(`src/app/api/connectors/${provider}/callback/route.ts`)).toBe(true);
    }
  });
});

describe('documentation matches the real suite', () => {
  it('README states the current test count and file count', () => {
    const readme = read('README.md');
    expect(readme).toContain('275 اختباراً في 30 ملفاً');
    expect(readme).not.toContain('159 اختباراً');
  });

  it('README states the real migration count', () => {
    const readme = read('README.md');
    const migrations = execFileSync('sh', ['-c', 'ls supabase/migrations/*.sql | wc -l'], {
      encoding: 'utf8',
    }).trim();
    expect(readme).toContain('سبعة ملفات ترحيل');
    expect(Number(migrations)).toBe(7);
  });

  it('PR template does not pin a stale test floor', () => {
    expect(read('.github/PULL_REQUEST_TEMPLATE.md')).toContain('275');
  });
});

describe('unified connector badge state source', () => {
  it('the apps grid derives live badges for linear and dropbox too', () => {
    const src = read('src/components/ConnectorsModal.tsx');
    const grid = src.slice(src.indexOf('const liveConnected ='));
    const block = grid.slice(0, 700);
    for (const slug of ['supabase', 'vercel', 'google_drive', 'notion', 'github', 'linear', 'dropbox']) {
      expect(block).toContain(`'${slug}'`);
    }
  });
});
