import { afterEach, describe, expect, it, vi } from 'vitest';

import { runAgentLoop } from '@/lib/agentEngine';
import { chunkText } from '@/lib/chunking';
import type { DriveIndexMatch } from '@/lib/driveIndex';
import {
  driveMatchesToSources,
  isUnifiedRetrievalEnabled,
  retrieveUnified,
  retrieveUnifiedFromCapabilities,
  UNIFIED_EVIDENCE_MIN_SCORE,
} from '@/lib/unifiedRetrieval';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

/**
 * الموجة 2 — RAG موحّد: تقطيع مموّه بحدود معلنة، دمج معجمي+دلالي بوزن معلن،
 * استناد بنيوي، ووسم `insufficient-evidence` عند غياب الدليل فوق العتبة.
 */

describe('chunkText — تقطيع بتمويه أولًا وحدود طبيعية', () => {
  it('نص قصير = مقطع واحد؛ فارغ = صفر مقاطع صراحةً', () => {
    expect(chunkText('hello world')).toHaveLength(1);
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n ')).toEqual([]);
  });

  it('نص طويل يتقطع ولا مقطع يتجاوز السقف المعلن', () => {
    const content = 'كلمة '.repeat(600); // ~3000 حرف
    const chunks = chunkText(content);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.text.length).toBeLessThanOrEqual(800);
      expect(chunk.text.trim()).toBe(chunk.text);
    }
    expect(chunks.map((c) => c.index)).toEqual(chunks.map((_, i) => i));
  });

  it('القصّ عند فاصل جملة في النصف الثاني من النافذة لا في المنتصف', () => {
    const content = `${'x'.repeat(500)}. ${'y'.repeat(500)}`;
    const chunks = chunkText(content, { maxChars: 800 });
    expect(chunks.length).toBe(2);
    expect(chunks[0].end).toBe(501); // بعد نقطة الجملة مباشرة
    expect(chunks[0].text).toContain('x');
    expect(chunks[1].text).toContain('y');
  });

  it('التمويه يسبق التقطيع: لا بريد خام في أي مقطع', () => {
    const chunks = chunkText('تواصل مع user@example.com لأي استفسار يتعلق بالحساب والدعم الفني');
    expect(chunks.length).toBeGreaterThan(0);
    for (const chunk of chunks) {
      expect(chunk.text).not.toContain('user@example.com');
    }
  });
});

const PRIVACY_TEXT =
  'سياسة الخصوصية: نحذف بيانات الحساب خلال ثلاثين يومًا من طلب الحذف. ' +
  'بيانات الخصوصية لا تُباع لأي طرف ثالث. حذف البيانات يشمل النسخ الاحتياطية.';
const COOKING_TEXT = 'وصفة الطبخ اليوم: نضيف البصل والطماطم ونطهو على نار هادئة عشر دقائق ثم نقدم الطبق ساخنًا.';

describe('retrieveUnified — دمج معلن واستناد ووسم دليل', () => {
  it('استعلام مطابق ⟵ grounded باستناد بنيوي ووسم inferred (لا إثبات حقيقة)', () => {
    const report = retrieveUnified('سياسة الخصوصية وحذف البيانات', [
      { sourceId: 'privacy.md', title: 'privacy.md', kind: 'workspace', text: PRIVACY_TEXT },
      { sourceId: 'cooking.md', title: 'cooking.md', kind: 'workspace', text: COOKING_TEXT },
    ]);
    expect(report.available).toBe(true);
    expect(report.verdict).toBe('grounded');
    expect(report.citations.length).toBeGreaterThan(0);
    expect(report.citations[0].sourceId).toBe('privacy.md');
    expect(report.citations[0].chunkIndex).toBeGreaterThanOrEqual(0);
    expect(report.citations[0].score).toBeGreaterThanOrEqual(UNIFIED_EVIDENCE_MIN_SCORE);
    expect(report.citations[0].excerpt).toContain('الخصوصية');
    expect(report.uncertaintyTag).toBe('inferred');
    expect(report.mayAssertAsFact).toBe(false);
  });

  it('لا دليل فوق العتبة ⟵ insufficient-evidence صراحةً وبلا استناد', () => {
    const report = retrieveUnified('طيران الطائرات الحربية فوق البحار والمحيطات', [
      { sourceId: 'privacy.md', title: 'privacy.md', kind: 'workspace', text: PRIVACY_TEXT },
    ]);
    expect(report.verdict).toBe('insufficient-evidence');
    expect(report.uncertaintyTag).toBe('unavailable');
    expect(report.mayAssertAsFact).toBe(false);
  });

  it('بلا مصادر: available=false صريح لا نتائج صامتة', () => {
    const report = retrieveUnified('أي شيء', []);
    expect(report.available).toBe(false);
    expect(report.verdict).toBe('insufficient-evidence');
    expect(report.citations).toEqual([]);
    expect(report.searchedChunks).toBe(0);
  });

  it('أولوية Drive الدلالية تُحفظ حدًا أدنى لدرجة المقطع', () => {
    const sources = driveMatchesToSources([
      {
        driveFileId: 'drive-1',
        name: 'تقرير مالي.docx',
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        webViewLink: 'https://drive.example/report',
        excerpt: 'مقتطف قصير لا يحمل كلمات الاستعلام حرفيًا',
        source: 'drive-metadata',
        similarity: 0.93,
      },
    ]);
    const report = retrieveUnified('استعلام لا يطابق المقتطف لفظيًا', sources);
    expect(report.citations.length).toBeGreaterThan(0);
    expect(report.citations[0].kind).toBe('drive');
    expect(report.citations[0].semanticScore).toBeGreaterThanOrEqual(0.93);
    expect(report.citations[0].link).toBe('https://drive.example/report');
    expect(report.verdict).toBe('grounded');
  });

  it('كسر التعادل حتمي بالمعرف ثم رقم المقطع (نفس المدخل = نفس الترتيب)', () => {
    const sources = [
      { sourceId: 'b.md', title: 'b.md', kind: 'workspace' as const, text: PRIVACY_TEXT },
      { sourceId: 'a.md', title: 'a.md', kind: 'workspace' as const, text: PRIVACY_TEXT },
    ];
    const first = retrieveUnified('سياسة الخصوصية', sources);
    const second = retrieveUnified('سياسة الخصوصية', sources);
    expect(first.citations.map((c) => c.sourceId)).toEqual(
      second.citations.map((c) => c.sourceId)
    );
    expect(first.citations[0].sourceId).toBe('a.md');
  });
});

describe('retrieveUnifiedFromCapabilities — القدرات المحقونة', () => {
  it('مساحة عمل وحدها تعمل وتُعلن غياب Drive بصراحة', async () => {
    const report = await retrieveUnifiedFromCapabilities('سياسة الخصوصية', {
      workspaceFiles: [{ path: 'privacy.md', content: PRIVACY_TEXT }],
    });
    expect(report.driveAvailable).toBe(false);
    expect(report.verdict).toBe('grounded');
    expect(report.citations[0].kind).toBe('workspace');
  });

  it('Drive متاح ⟵ مصادره تدخل بنفس الاستناد', async () => {
    const match: DriveIndexMatch = {
      driveFileId: 'drive-9',
      name: 'policy.pdf',
      mimeType: 'application/pdf',
      webViewLink: null,
      excerpt: PRIVACY_TEXT,
      source: 'workspace-sync',
      similarity: 0.51,
    };
    const report = await retrieveUnifiedFromCapabilities('حذف البيانات', {
      workspaceFiles: [],
      driveSearch: { search: async () => ({ available: true, matches: [match] }) },
    });
    expect(report.driveAvailable).toBe(true);
    expect(report.citations.some((c) => c.kind === 'drive')).toBe(true);
  });

  it('علم التفعيل: on فقط (بعد التقليم وانخفاض الحالة)', () => {
    expect(isUnifiedRetrievalEnabled({})).toBe(false);
    expect(isUnifiedRetrievalEnabled({ FF_UNIFIED_RETRIEVAL: 'on' })).toBe(true);
    expect(isUnifiedRetrievalEnabled({ FF_UNIFIED_RETRIEVAL: 'ON' })).toBe(true);
    expect(isUnifiedRetrievalEnabled({ FF_UNIFIED_RETRIEVAL: 'true' })).toBe(false);
  });
});

// ---- تكامل: أداة search_drive_index في الحلقة خلف العلم ----

const SETTINGS: ApiSettings = {
  provider: 'openai',
  apiKey: 'user-test-key-loop-fixture',
  baseUrl: '',
  customModel: '',
};

function makeFile(path: string, content: string): WorkspaceFile {
  return {
    path,
    content,
    originalContent: '',
    language: 'markdown',
    updatedAt: '2026-12-07T00:00:00.000Z',
  };
}

function envelope(payload: unknown): Response {
  return Response.json({
    choices: [{ message: { content: JSON.stringify(payload) } }],
  });
}

const finalEnv = (content: string) => ({ action: 'final', thinking: 'done', content, files: [], suggestions: [] });

function queueFetch(queue: (() => Response)[]) {
  const bodies: string[] = [];
  const mock = vi.fn().mockImplementation((_url: string, init: RequestInit) => {
    bodies.push(String(init.body));
    const next = queue.shift();
    if (!next) throw new Error('unexpected-extra-fetch');
    return Promise.resolve(next());
  });
  vi.stubGlobal('fetch', mock);
  return { mock, bodies };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const DRIVE_MATCH: DriveIndexMatch = {
  driveFileId: 'drive-1',
  name: 'privacy-policy.pdf',
  mimeType: 'application/pdf',
  webViewLink: 'https://drive.example/policy',
  excerpt: 'سياسة الخصوصية وحذف البيانات خلال ثلاثين يومًا',
  source: 'workspace-sync',
  similarity: 0.88,
};
const fakeDriveSearch = {
  search: async () => ({ available: true, matches: [DRIVE_MATCH] }),
};

describe('أداة البحث بالاسترجاع الموحّد (تكامل الحلقة)', () => {
  it('العلم مفعّل: مساحة عمل + Drive في مخرج مستند واحد بترويسة دليل', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'search_drive_index', args: { query: 'سياسة الخصوصية وحذف البيانات' } }),
      () => envelope(finalEnv('وجدت المصدرين')),
    ]);

    const result = await runAgentLoop(
      'ابحث عن سياسة الخصوصية وحذف البيانات في مصادري',
      'ar',
      SETTINGS,
      [makeFile('privacy.md', PRIVACY_TEXT)],
      { driveSearch: fakeDriveSearch, unifiedRetrieval: true }
    );

    expect(result).not.toBeNull();
    expect(bodies[1]).toContain('evidence: grounded');
    expect(bodies[1]).toContain('[workspace]');
    expect(bodies[1]).toContain('[drive]');
    expect(bodies[1]).toContain('chunk');
  });

  it('العلم مفعّل ولا دليل: insufficient-evidence معلنة للنموذج لا صمت', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'search_drive_index', args: { query: 'زخرفة الأواني النحاسية القديمة' } }),
      () => envelope(finalEnv('لا دليل كافٍ')),
    ]);

    await runAgentLoop('ابحث عن زخرفة الأواني النحاسية', 'ar', SETTINGS, [makeFile('privacy.md', PRIVACY_TEXT)], {
      driveSearch: { search: async () => ({ available: true, matches: [] }) },
      unifiedRetrieval: true,
    });

    expect(bodies[1]).toContain('insufficient-evidence');
    expect(bodies[1]).toContain('searched');
  });

  it('العلم مطفأ (الافتراضي): سلوك الأداة السابق حرفيًا بلا ترويسة موحّدة', async () => {
    const { bodies } = queueFetch([
      () => envelope({ action: 'tool_call', tool: 'search_drive_index', args: { query: 'سياسة الخصوصية' } }),
      () => envelope(finalEnv('وجدت')),
    ]);

    await runAgentLoop('ابحث في درايف عن الخصوصية', 'ar', SETTINGS, [makeFile('privacy.md', PRIVACY_TEXT)], {
      driveSearch: fakeDriveSearch,
    });

    expect(bodies[1]).toContain('excerpt:');
    expect(bodies[1]).not.toContain('evidence:');
  });
});
