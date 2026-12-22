import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildDriveIndexRecord,
  buildSafeExcerpt,
  createDriveSearch,
  driveIndexEnabledFromEnv,
  indexDriveFiles,
  searchDriveIndex,
} from '@/lib/driveIndex';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ENV = { url: 'https://yqzhgogmtscoqejuxplv.supabase.co', serviceKey: 'sb_secret_test' };

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('buildSafeExcerpt', () => {
  it('redacts PII before capping, never after', () => {
    const excerpt = buildSafeExcerpt(
      'راسل sara.ali@example.com أو اتصل 01098765432 بخصوص العقد الشهري والتجديد'
    );
    expect(excerpt).not.toContain('sara.ali@example.com');
    expect(excerpt).not.toContain('01098765432');
    expect(excerpt).toContain('[EMAIL_1]');
    expect(excerpt.length).toBeLessThanOrEqual(800);
  });

  it('caps a long document at the stored bound', () => {
    const excerpt = buildSafeExcerpt('كلمة '.repeat(2_000));
    expect(excerpt.length).toBeLessThanOrEqual(800);
  });

  it('returns empty for a metadata-only file', () => {
    expect(buildSafeExcerpt(undefined)).toBe('');
    expect(buildSafeExcerpt('')).toBe('');
  });
});

describe('buildDriveIndexRecord', () => {
  it('metadata records carry no excerpt but a real 128-d embedding', async () => {
    const record = await buildDriveIndexRecord(
      USER_ID,
      { id: 'd1', name: 'تقرير المبيعات الشهري.pdf', mimeType: 'application/pdf' },
      'drive-metadata'
    );
    expect(record).not.toBeNull();
    expect(record!.excerpt).toBe('');
    expect(record!.source).toBe('drive-metadata');
    expect(record!.content_hash).toMatch(/^[0-9a-f]{64}$/);
    const embedding = JSON.parse(record!.embedding) as number[];
    expect(embedding).toHaveLength(128);
    expect(embedding.some((v) => v !== 0)).toBe(true);
  });

  it('sync records embed name plus the redacted excerpt', async () => {
    const record = await buildDriveIndexRecord(
      USER_ID,
      {
        id: 'd2',
        name: '01-readme.md',
        mimeType: 'text/markdown',
        content: 'خطة المشروع: sara.ali@example.com مسؤولة عن التسليم يوم الخميس',
      },
      'workspace-sync'
    );
    expect(record).not.toBeNull();
    expect(record!.excerpt).not.toContain('sara.ali@example.com');
    expect(record!.excerpt).toContain('خطة المشروع');
    // البصمة تتغير عندما يتغير المقتطف — كاشف تغيّر حقيقي لا ختم ثابت.
    const again = await buildDriveIndexRecord(
      USER_ID,
      { id: 'd2', name: '01-readme.md', mimeType: 'text/markdown', content: 'خطة مختلفة تمامًا' },
      'workspace-sync'
    );
    expect(again!.content_hash).not.toBe(record!.content_hash);
  });

  it('skips files without a usable id or name', async () => {
    expect(await buildDriveIndexRecord(USER_ID, { id: '', name: 'x.pdf' }, 'drive-metadata')).toBeNull();
    expect(await buildDriveIndexRecord(USER_ID, { id: 'd3', name: '   ' }, 'drive-metadata')).toBeNull();
  });
});

describe('indexDriveFiles', () => {
  it('reports unavailable honestly when there is no service env', async () => {
    const result = await indexDriveFiles(null, USER_ID, [{ id: 'd1', name: 'a.pdf' }], 'drive-metadata');
    expect(result).toEqual({ available: false, indexed: 0, skipped: 1 });
  });

  it('upserts on (user_id, drive_file_id) and counts what landed', async () => {
    const bodies: unknown[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(null, { status: 201 });
    }));
    const result = await indexDriveFiles(
      ENV,
      USER_ID,
      [
        { id: 'd1', name: 'عقد شهري.pdf', mimeType: 'application/pdf' },
        { id: 'd2', name: 'ميزانية.xlsx', mimeType: 'application/vnd.ms-excel' },
      ],
      'drive-metadata'
    );
    expect(result).toEqual({ available: true, indexed: 2, skipped: 0 });
    const rows = bodies[0] as { user_id: string; source: string }[];
    expect(rows.every((r) => r.user_id === USER_ID)).toBe(true);
    expect(rows.every((r) => r.source === 'drive-metadata')).toBe(true);
  });

  it('a missing table (migration not applied) reads as unavailable, never throws', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"code":"PGRST205"}', { status: 404 })));
    const result = await indexDriveFiles(ENV, USER_ID, [{ id: 'd1', name: 'a.pdf' }], 'drive-metadata');
    expect(result.available).toBe(false);
    expect(result.indexed).toBe(0);
  });
});

describe('searchDriveIndex', () => {
  it('maps RPC rows and re-applies the threshold in code (defense in depth)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([
      {
        drive_file_id: 'd1', name: 'عقد شهري.pdf', mime_type: 'application/pdf',
        web_view_link: 'https://drive.google.com/file/d1', excerpt: 'بنود العقد',
        source: 'workspace-sync', similarity: 0.81,
      },
      {
        drive_file_id: 'd2', name: 'ضجيج.pdf', mime_type: 'application/pdf',
        web_view_link: null, excerpt: '', source: 'drive-metadata', similarity: 0.1,
      },
    ])));
    const result = await searchDriveIndex(ENV, USER_ID, 'عقود الشهر الماضي وبنودها');
    expect(result.available).toBe(true);
    expect(result.matches).toHaveLength(1);
    expect(result.matches[0].driveFileId).toBe('d1');
    expect(result.matches[0].similarity).toBeCloseTo(0.81);
  });

  it('passes the caller user id — never a client-supplied one — to the RPC', async () => {
    let rpcBody: Record<string, unknown> | null = null;
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      rpcBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json([]);
    }));
    await searchDriveIndex(ENV, USER_ID, 'ميزانية');
    expect(rpcBody).not.toBeNull();
    expect(rpcBody!.p_user_id).toBe(USER_ID);
    expect(JSON.parse(String(rpcBody!.p_query_embedding))).toHaveLength(128);
  });

  it('reports unavailable when env is missing or the RPC is absent', async () => {
    expect((await searchDriveIndex(null, USER_ID, 'عقد')).available).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not found', { status: 404 })));
    const result = await searchDriveIndex(ENV, USER_ID, 'عقد');
    expect(result).toEqual({ available: false, matches: [] });
  });
});

describe('driveIndexEnabledFromEnv — علم الميزة مطفأ افتراضيًا', () => {
  it('only explicit 1/true enables it', () => {
    expect(driveIndexEnabledFromEnv({ DRIVE_INDEX_ENABLED: '1' })).toBe(true);
    expect(driveIndexEnabledFromEnv({ DRIVE_INDEX_ENABLED: 'true' })).toBe(true);
    expect(driveIndexEnabledFromEnv({ DRIVE_INDEX_ENABLED: ' TRUE ' })).toBe(true);
  });

  it('absent, 0, false, or any other value keeps it off', () => {
    expect(driveIndexEnabledFromEnv({})).toBe(false);
    expect(driveIndexEnabledFromEnv({ DRIVE_INDEX_ENABLED: undefined })).toBe(false);
    expect(driveIndexEnabledFromEnv({ DRIVE_INDEX_ENABLED: '0' })).toBe(false);
    expect(driveIndexEnabledFromEnv({ DRIVE_INDEX_ENABLED: 'false' })).toBe(false);
    expect(driveIndexEnabledFromEnv({ DRIVE_INDEX_ENABLED: '' })).toBe(false);
    expect(driveIndexEnabledFromEnv({ DRIVE_INDEX_ENABLED: 'yes' })).toBe(false);
  });
});

describe('createDriveSearch — قدرة مُدقَّقة بلا محتوى', () => {
  const auditPayload = (spy: ReturnType<typeof vi.spyOn>) =>
    JSON.parse(String(spy.mock.calls[0]?.[0])) as Record<string, unknown>;

  it('audits ok with count and duration, and passes the pinned user id', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    let rpcBody: Record<string, unknown> | null = null;
    vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      rpcBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json([
        {
          drive_file_id: 'd1', name: 'عقد.pdf', mime_type: 'application/pdf',
          web_view_link: null, excerpt: 'بنود', source: 'workspace-sync', similarity: 0.8,
        },
      ]);
    }));
    const result = await createDriveSearch(ENV, USER_ID).search('عقود');
    expect(result.available).toBe(true);
    expect(result.matches).toHaveLength(1);
    expect(rpcBody!.p_user_id).toBe(USER_ID);
    const event = auditPayload(info);
    expect(event).toMatchObject({
      event: 'celasay-operation', component: 'drive-index', action: 'drive-search',
      outcome: 'succeeded', detail: 'ok', count: 1,
    });
    expect(typeof event.durationMs).toBe('number');
    expect(String(info.mock.calls[0]?.[0])).not.toContain('عقود');
    info.mockRestore();
  });

  it('audits no-matches as success with count 0', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
    const result = await createDriveSearch(ENV, USER_ID).search('موضوع غامض');
    expect(result).toEqual({ available: true, matches: [] });
    expect(auditPayload(info)).toMatchObject({
      outcome: 'succeeded', detail: 'no-matches', count: 0,
    });
    info.mockRestore();
  });

  it('audits unavailable as failure and never throws', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => new Response('gone', { status: 404 })));
    const result = await createDriveSearch(ENV, USER_ID).search('عقد');
    expect(result).toEqual({ available: false, matches: [] });
    expect(auditPayload(info)).toMatchObject({
      outcome: 'failed', detail: 'unavailable', count: 0,
    });
    info.mockRestore();
  });
});
