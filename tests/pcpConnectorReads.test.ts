import { describe, expect, it, vi } from 'vitest';
import {
  grantableModuleIds,
  getPcpModule,
  PCP_OPERATIONS,
} from '@/lib/pcp/catalog';
import type { PcpConnectorReads } from '@/lib/pcp/connectorReads';
import {
  mapDriveMatches,
  mapDropboxEntries,
  mapGitHubRepoSummary,
  mapLinearIssues,
  mapNotionSearchResults,
  mapSessionRows,
} from '@/lib/pcp/connectorReads';
import { handlePcpGet } from '@/lib/pcp/dispatch';
import { createMemoryPcpGrantStore, mintGrant } from '@/lib/pcp/grants';

const NOW = Date.parse('2026-12-26T12:00:00Z');

async function setup(modules: string[]) {
  const store = createMemoryPcpGrantStore();
  const minted = await mintGrant(store, { userId: 'owner-1', modules, ttlMinutes: 60, now: NOW });
  if (!minted.ok) throw new Error('mint failed in test setup');
  return {
    store,
    token: minted.token,
    baseUrl: `https://celasay.example/api/pcp/0.5/${minted.token}`,
  };
}

function makeReads(overrides: Partial<PcpConnectorReads> = {}): PcpConnectorReads {
  return {
    githubRepo: vi.fn(async () => ({
      fullName: 'owner/repo',
      htmlUrl: 'https://github.com/owner/repo',
      description: 'وصف',
      visibility: 'private' as const,
      defaultBranch: 'main',
      updatedAt: '2026-12-26T00:00:00Z',
      recentCommits: [{ sha: 'abc1234', message: 'fix', author: 'Dev', date: '2026-12-26T00:00:00Z' }],
    })),
    linearIssues: vi.fn(async () => [{ identifier: 'ENG-1', title: 'مهمة', state: 'Todo', url: 'https://linear.app/ws/issue/ENG-1' }]),
    notionSearch: vi.fn(async () => [{ title: 'صفحة', kind: 'page' as const, lastEditedAt: null }]),
    dropboxList: vi.fn(async () => [{ name: 'a.txt', path: '/a.txt', kind: 'file' as const, sizeBytes: 12, modifiedAt: null }]),
    driveSearch: vi.fn(async () => [{ name: 'تقرير', mimeType: 'text/plain', excerpt: 'مقتطف', webViewLink: null, similarity: 0.9 }]),
    sessionsList: vi.fn(async () => [{
      id: 's1', title: 'جلسة', mode: 'agent', modelId: 'auto', createdAt: null, updatedAt: '2026-12-26T00:00:00Z',
    }]),
    ...overrides,
  };
}

async function call(setupResult: Awaited<ReturnType<typeof setup>>, reads: PcpConnectorReads | undefined, segments: string[], query = '') {
  return handlePcpGet(
    { store: setupResult.store, now: NOW, connectorReads: reads },
    { token: setupResult.token, segments, query: new URLSearchParams(query), baseUrl: setupResult.baseUrl }
  );
}

describe('محوّلات المرحلة 2 — حاجز التسريب والقصّ', () => {
  it('GitHub: الحقول الزائدة والبريد لا يعبران، والرسالة والوصف مقصوصان', () => {
    const out = mapGitHubRepoSummary(
      {
        full_name: 'owner/repo',
        html_url: 'https://github.com/owner/repo',
        description: 'د'.repeat(900),
        private: true,
        default_branch: 'main',
        updated_at: '2026-12-26T00:00:00Z',
        authorization: 'CANARY_GH_TOKEN',
        owner: { login: 'owner', id: 424242 },
      },
      [{
        sha: 'abcdefg123456789',
        commit: { message: 'م'.repeat(900), author: { name: 'Dev', date: '2026-12-26T00:00:00Z', email: 'CANARY_EMAIL' } },
      }],
      'owner/repo'
    );
    const body = JSON.stringify(out);
    expect(body).not.toContain('CANARY');
    expect(body).not.toContain('424242');
    expect(out.visibility).toBe('private');
    expect(out.description).toHaveLength(300);
    expect(out.recentCommits[0]!.sha).toBe('abcdefg');
    expect(out.recentCommits[0]!.message).toHaveLength(200);
  });

  it('Linear: المعرّفات الداخلية لا تعبر والرابط غير الموثوق يُسقط', () => {
    const out = mapLinearIssues(
      [
        { identifier: 'ENG-7', title: 'ع'.repeat(500), url: 'https://linear.app/ws/issue/ENG-7', state: { name: 'In Progress' }, assigneeId: 'CANARY_ASSIGNEE' },
        { identifier: 'ENG-8', title: 'ثانية', url: 'https://evil.example/phish', state: null },
      ],
      15
    );
    expect(JSON.stringify(out)).not.toContain('CANARY');
    expect(out[0]!.title).toHaveLength(200);
    expect(out[0]!.state).toBe('In Progress');
    expect(out[1]!.url).toBeNull();
    expect(out[1]!.state).toBeNull();
  });

  it('Notion: استخراج العنوان من صفحة وقاعدة بيانات وبلا عنوان، بلا حقول زائدة', () => {
    const out = mapNotionSearchResults(
      [
        {
          object: 'page',
          last_edited_time: '2026-12-26T00:00:00Z',
          properties: {
            Title: { type: 'title', title: [{ plain_text: 'أ' }, { plain_text: 'ب' }] },
            Secret: { type: 'rich_text', rich_text: [{ plain_text: 'CANARY_NOTION' }] },
          },
          id: 'CANARY_PAGE_ID',
        },
        { object: 'database', last_edited_time: null, title: [{ plain_text: 'قاعدة' }] },
        { object: 'page', properties: {} },
        { object: 'comment' },
      ],
      10
    );
    const body = JSON.stringify(out);
    expect(body).not.toContain('CANARY');
    expect(out[0]).toEqual({ title: 'أب', kind: 'page', lastEditedAt: '2026-12-26T00:00:00Z' });
    expect(out[1]!.kind).toBe('database');
    expect(out[2]!.title).toBe('بلا عنوان');
    expect(out[3]!.kind).toBe('other');
  });

  it('Dropbox: الأنواع والأحجام تُطبع، والمعرّفات الداخلية لا تعبر', () => {
    const out = mapDropboxEntries(
      [
        { '.tag': 'folder', name: 'مجلد', path_display: '/مجلد', id: 'CANARY_DROP_ID' },
        { '.tag': 'file', name: 'f.txt', path_display: '/f.txt', size: 2048.9, server_modified: '2026-12-26T00:00:00Z' },
        { '.tag': 'deleted', name: 'x', path_display: '/x', size: 'ضخم' },
      ],
      50
    );
    expect(JSON.stringify(out)).not.toContain('CANARY');
    expect(out[0]!.kind).toBe('folder');
    expect(out[1]!.sizeBytes).toBe(2048);
    expect(out[2]!.kind).toBe('other');
    expect(out[2]!.sizeBytes).toBeNull();
  });

  it('Drive: معرّف الملف الداخلي لا يعبر والمقتطف مقصوص', () => {
    const out = mapDriveMatches([{
      driveFileId: 'CANARY_DRIVE_ID',
      name: 'تقرير.ts',
      mimeType: 'text/plain',
      webViewLink: 'https://drive.example/x',
      excerpt: 'ق'.repeat(900),
      source: 'drive-metadata',
      similarity: 0.87654,
    }]);
    const body = JSON.stringify(out);
    expect(body).not.toContain('CANARY');
    expect(body).not.toContain('driveFileId');
    expect(out[0]!.excerpt).toHaveLength(500);
    expect(out[0]!.similarity).toBe(0.877);
  });

  it('الجلسات: رموز المالك ومعرّفات المستخدم لا تعبر، والعنوان مقصوص', () => {
    // قيمة قنصلة بحقلٍ حسّاس الاسم كما في الصف الخام — المحوّل يجب إسقاطها.
    const canaryValue = 'CANARY_OWNER_TOKEN';
    const out = mapSessionRows(
      [{
        id: 'sess-1',
        title: 'ع'.repeat(300),
        mode: 'agent',
        model_id: 'auto',
        created_at: '2026-12-25T00:00:00Z',
        updated_at: '2026-12-26T00:00:00Z',
        owner_token: canaryValue,
        user_id: 'CANARY_USER_ID',
      }],
      20
    );
    const body = JSON.stringify(out);
    expect(body).not.toContain('CANARY');
    expect(out[0]!.title).toHaveLength(120);
    expect(out[0]!.modelId).toBe('auto');
  });
});

describe('موزّع المرحلة 2 — النطاق والوسائط والأخطاء', () => {
  it('بلا وحدة ممنوحة: 403 SCOPE_DENIED لكل عملية مرحلة 2', async () => {
    const s = await setup(['health.read']);
    const reads = makeReads();
    const paths: [string[], string][] = [
      [['github', 'repo'], 'repo=owner/repo'],
      [['linear', 'issues'], ''],
      [['notion', 'search'], ''],
      [['dropbox', 'list'], ''],
      [['drive', 'search'], 'q=test'],
      [['sessions'], ''],
    ];
    for (const [segments, query] of paths) {
      const res = await call(s, reads, segments, query);
      expect(res.status, segments.join('/')).toBe(403);
      expect(res.body).toContain('SCOPE_DENIED');
    }
  });

  it('GitHub: نجاح بالشكل الكامل وتمرير المستخدم والاسم المُتحقق منه', async () => {
    const s = await setup(['github.repo.read']);
    const reads = makeReads();
    const res = await call(s, reads, ['github', 'repo'], 'repo=owner/repo');
    expect(res.status).toBe(200);
    const parsed = JSON.parse(res.body) as { ok: boolean; repo: { fullName: string; visibility: string } };
    expect(parsed.ok).toBe(true);
    expect(parsed.repo.fullName).toBe('owner/repo');
    expect(reads.githubRepo).toHaveBeenCalledWith('owner-1', 'owner/repo');
  });

  it('Linear وNotion: نجاحان بحقول المخرج المعلنة', async () => {
    const s = await setup(['linear.issues.read', 'notion.read']);
    const reads = makeReads();
    const lin = await call(s, reads, ['linear', 'issues'], 'limit=3');
    expect(lin.status).toBe(200);
    expect(JSON.parse(lin.body).issues[0].identifier).toBe('ENG-1');
    expect(reads.linearIssues).toHaveBeenCalledWith('owner-1', 3);
    const not = await call(s, reads, ['notion', 'search'], 'q=خطة');
    expect(not.status).toBe(200);
    expect(JSON.parse(not.body).pages[0].kind).toBe('page');
    expect(reads.notionSearch).toHaveBeenCalledWith('owner-1', 'خطة');
  });

  it('Dropbox: المسار المطلوب يُصدَّر والقائمة تعود', async () => {
    const s = await setup(['dropbox.files.read']);
    const reads = makeReads();
    const res = await call(s, reads, ['dropbox', 'list'], 'path=/docs');
    expect(res.status).toBe(200);
    const parsed = JSON.parse(res.body) as { path: string; entries: { name: string }[] };
    expect(parsed.path).toBe('/docs');
    expect(parsed.entries[0]!.name).toBe('a.txt');
    expect(reads.dropboxList).toHaveBeenCalledWith('owner-1', '/docs');
  });

  it('Drive: بحث ناجح بالمطابقات المنتقاة', async () => {
    const s = await setup(['drive.index.read']);
    const reads = makeReads();
    const res = await call(s, reads, ['drive', 'search'], 'q=تقرير&limit=5');
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).matches[0].name).toBe('تقرير');
    expect(reads.driveSearch).toHaveBeenCalledWith('owner-1', 'تقرير', 5);
  });

  it('الجلسات: الحد الافتراضي 20 يصل القارئ', async () => {
    const s = await setup(['workspace.sessions.read']);
    const reads = makeReads();
    const res = await call(s, reads, ['sessions'], '');
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body).sessions[0].id).toBe('s1');
    expect(reads.sessionsList).toHaveBeenCalledWith('owner-1', 20);
  });

  it('غير موصول (null من القارئ): 404 NOT_FOUND بلا كشفٍ زائد', async () => {
    const s = await setup(['github.repo.read']);
    const reads = makeReads({ githubRepo: vi.fn(async () => null) });
    const res = await call(s, reads, ['github', 'repo'], 'repo=owner/repo');
    expect(res.status).toBe(404);
    expect(res.body).toContain('NOT_FOUND');
  });

  it('فشل صاعد: 503 برمز عام لكل مزوّد', async () => {
    const s = await setup(['linear.issues.read']);
    const reads = makeReads({
      linearIssues: vi.fn(async () => { throw new Error('linear-upstream-500 CANARY_SECRET'); }),
    });
    const res = await call(s, reads, ['linear', 'issues'], '');
    expect(res.status).toBe(503);
    expect(res.body).toContain('linear-unavailable');
    expect(res.body).not.toContain('CANARY');
  });

  it('غياب القارئات من التبعيات: 503 صادق لا محاكاة', async () => {
    const s = await setup(['workspace.sessions.read']);
    const res = await call(s, undefined, ['sessions'], '');
    expect(res.status).toBe(503);
    expect(res.body).toContain('sessions-unavailable');
  });

  it('أسماء مستودعات مشوّهة: 400 والقارئ لا يُستدعى', async () => {
    const s = await setup(['github.repo.read']);
    const reads = makeReads();
    for (const bad of ['../etc', 'noslash', 'a b/c', 'a/', '/b', 'a/b/c']) {
      const res = await call(s, reads, ['github', 'repo'], `repo=${encodeURIComponent(bad)}`);
      expect(res.status, bad).toBe(400);
    }
    expect(reads.githubRepo).not.toHaveBeenCalled();
  });

  it('Drive: q غائب أو أطول من 200: 400 والقارئ لا يُستدعى', async () => {
    const s = await setup(['drive.index.read']);
    const reads = makeReads();
    const missing = await call(s, reads, ['drive', 'search'], '');
    expect(missing.status).toBe(400);
    const long = await call(s, reads, ['drive', 'search'], `q=${'x'.repeat(201)}`);
    expect(long.status).toBe(400);
    expect(reads.driveSearch).not.toHaveBeenCalled();
  });

  it('Dropbox: مسارات تنقّل «..» أو شرطة خلفية: 400', async () => {
    const s = await setup(['dropbox.files.read']);
    const reads = makeReads();
    const traversal = await call(s, reads, ['dropbox', 'list'], `path=${encodeURIComponent('/../secret')}`);
    expect(traversal.status).toBe(400);
    const backslash = await call(s, reads, ['dropbox', 'list'], `path=${encodeURIComponent('\\windows')}`);
    expect(backslash.status).toBe(400);
    expect(reads.dropboxList).not.toHaveBeenCalled();
  });

  it('حدود مشوّهة أو خارج النطاق: 400 (جلسات/Linear/Drive)', async () => {
    const s = await setup(['workspace.sessions.read', 'linear.issues.read', 'drive.index.read']);
    const reads = makeReads();
    expect((await call(s, reads, ['sessions'], 'limit=abc')).status).toBe(400);
    expect((await call(s, reads, ['sessions'], 'limit=51')).status).toBe(400);
    expect((await call(s, reads, ['linear', 'issues'], 'limit=0')).status).toBe(400);
    expect((await call(s, reads, ['drive', 'search'], 'q=x&limit=99')).status).toBe(400);
    expect(reads.sessionsList).not.toHaveBeenCalled();
  });

  it('HELP والصفحة الأولى يعلنان عمليات المرحلة 2 الممنوحة فقط', async () => {
    const s = await setup(['github.repo.read', 'workspace.sessions.read']);
    const entry = await call(s, undefined, [], '');
    expect(entry.body).toContain('MODULES:');
    expect(entry.body).toContain('github.repo.read');
    expect(entry.body).not.toContain('linear.issues.read');
    const help = await call(s, undefined, ['help'], 'format=json');
    expect(help.body).toContain('github/repo');
    expect(help.body).not.toContain('linear/issues');
  });

  it('الكتالوج: وحدات المرحلة 2 قابلة للمنح ومتاحة، وagent.ask أُضيف لاحقًا بحصةٍ صارمة', () => {
    for (const id of ['drive.index.read', 'github.repo.read', 'linear.issues.read', 'notion.read', 'dropbox.files.read', 'workspace.sessions.read']) {
      const mod = getPcpModule(id);
      expect(mod?.available, id).toBe(true);
      expect(mod?.grantable, id).toBe(true);
      expect(grantableModuleIds()).toContain(id);
    }
    expect(getPcpModule('agent.ask')?.available).toBe(true);
    expect(getPcpModule('agent.ask')?.grantable).toBe(true);
    expect(PCP_OPERATIONS.find((o) => o.id === 'agent-ask')?.available).toBe(true);
  });
});
