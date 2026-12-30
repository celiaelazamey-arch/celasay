import { afterEach, describe, expect, it, vi } from 'vitest';

import { personalizedPageRank, type GraphInput } from '@/lib/graphAnalytics';
import {
  graphFromWorkspaceImports,
  isGraphPriorEnabled,
  retrieveUnified,
  retrieveUnifiedFromCapabilities,
  type KnowledgeSource,
} from '@/lib/unifiedRetrieval';

/**
 * الموجة 2 — أولوية الرسم في الاسترجاع الموحّد (خلف `FF_GRAPH_PRIOR`):
 * مطفأة افتراضيًا (تقرير قياسي حرفيًا)، وعند التفعيل: إعادة ترتيب فوق
 * العتبة فقط ببذور الاستناد الأولي، واقتراحات Adamic–Adar موسومة
 * منفصلة لا تُستشهد أبدًا. صفر انحدار يُقاس هنا بالإضافة إلى بوابة
 * `eval:retrieval` المجمّدة القائمة.
 */

afterEach(() => {
  vi.unstubAllEnvs();
});

const HUB: KnowledgeSource = {
  sourceId: 'hub.ts',
  title: 'hub.ts',
  kind: 'workspace',
  text: 'alpha beta gamma delta retrieval budget cache ranking graph prior',
};
const LEAF: KnowledgeSource = {
  sourceId: 'leaf.ts',
  title: 'leaf.ts',
  kind: 'workspace',
  text: 'retrieval',
};
const MID: KnowledgeSource = {
  sourceId: 'mid.ts',
  title: 'mid.ts',
  kind: 'workspace',
  text: 'zebra quantum flux capacitor magnet vortex',
};

const CHAIN_GRAPH: GraphInput = {
  nodes: ['hub.ts', 'leaf.ts', 'mid.ts'],
  edges: [
    { source: 'hub.ts', target: 'mid.ts' },
    { source: 'leaf.ts', target: 'mid.ts' },
  ],
};

describe('FF_GRAPH_PRIOR — العلم والعقد الافتراضي', () => {
  it('on فقط يفعّل (بعد التقليم وانخفاض الحالة)، والغياب إطفاء', () => {
    expect(isGraphPriorEnabled({})).toBe(false);
    expect(isGraphPriorEnabled({ FF_GRAPH_PRIOR: 'on' })).toBe(true);
    expect(isGraphPriorEnabled({ FF_GRAPH_PRIOR: ' ON ' })).toBe(true);
    expect(isGraphPriorEnabled({ FF_GRAPH_PRIOR: 'true' })).toBe(false);
    expect(isGraphPriorEnabled({ FF_GRAPH_PRIOR: 'off' })).toBe(false);
  });

  it('بلا تفعيل: التقرير القياسي حرفيًا بلا أي حقل أولوية (حتى مع رسم جاهز)', () => {
    const legacy = retrieveUnified('retrieval budget cache alpha', [HUB, LEAF, MID]);
    const withGraphIgnored = retrieveUnified('retrieval budget cache alpha', [HUB, LEAF, MID], {
      graph: CHAIN_GRAPH,
    });
    expect(withGraphIgnored).toEqual(legacy);
    expect(legacy.graphPriorApplied).toBeUndefined();
    expect(legacy.relatedSuggestions).toBeUndefined();
  });
});

describe('أولوية الرسم مفعّلة — إعادة ترتيب فوق العتبة فقط', () => {
  it('حاجز العتبة صلب: مصدر دون العتبة لا يصعد بالرسم أبدًا، ومصدر فوقه يتعزز بصيغة معلنة', () => {
    // k=1: الورقة موجبة الدرجة لكن خارج الاستناد الأولي — مرشحة اقتراح لا دليل.
    const legacy = retrieveUnified('retrieval budget cache alpha', [HUB, LEAF, MID], { k: 1 });
    const prior = retrieveUnified('retrieval budget cache alpha', [HUB, LEAF, MID], {
      graph: CHAIN_GRAPH,
      graphPrior: true,
      k: 1,
    });
    expect(prior.graphPriorApplied).toBe(true);
    expect(prior.citations.map((c) => c.sourceId)).toEqual(
      legacy.citations.map((c) => c.sourceId)
    );
    expect(prior.citations.map((c) => c.sourceId)).not.toContain('leaf.ts');
    expect(prior.citations.map((c) => c.sourceId)).not.toContain('mid.ts');
    // البذرة الأعلى ذاتيًا: priorNorm = 1 ⟵ الدرجة × (1 + 0.5) بالضبط.
    const legacyHub = legacy.citations.find((c) => c.sourceId === 'hub.ts');
    const priorHub = prior.citations.find((c) => c.sourceId === 'hub.ts');
    expect(priorHub?.score).toBeCloseTo((legacyHub?.score as number) * 1.5, 9);
    expect(priorHub?.lexicalScore).toBe(legacyHub?.lexicalScore);
    expect(priorHub?.semanticScore).toBe(legacyHub?.semanticScore);
  });

  it('الترتيب النهائي يتبع الدرجات الممزوجة المحسوبة من الرسم نفسه', () => {
    const sources: KnowledgeSource[] = [
      { sourceId: 'x.ts', title: 'x.ts', kind: 'workspace', text: 'cache budget retrieval alpha beta gamma' },
      { sourceId: 'y.ts', title: 'y.ts', kind: 'workspace', text: 'cache budget retrieval alpha token' },
      { sourceId: 'z.ts', title: 'z.ts', kind: 'workspace', text: 'cache budget retrieval alpha' },
    ];
    const graph: GraphInput = {
      nodes: ['x.ts', 'y.ts', 'z.ts'],
      edges: [{ source: 'x.ts', target: 'y.ts' }],
    };
    const legacy = retrieveUnified('cache budget retrieval alpha', sources);
    const prior = retrieveUnified('cache budget retrieval alpha', sources, {
      graph,
      graphPrior: true,
    });
    expect(prior.graphPriorApplied).toBe(true);
    expect(new Set(prior.citations.map((c) => c.sourceId))).toEqual(
      new Set(legacy.citations.map((c) => c.sourceId))
    );
    const ppr = personalizedPageRank(
      graph,
      legacy.citations.map((c) => c.sourceId),
      { directed: false }
    );
    const maxPrior = Math.max(...legacy.citations.map((c) => ppr[c.sourceId] ?? 0));
    const expectedScores = new Map(
      legacy.citations.map((c) => [
        c.sourceId,
        c.score * (1 + 0.5 * ((ppr[c.sourceId] ?? 0) / maxPrior)),
      ])
    );
    for (const citation of prior.citations) {
      expect(citation.score).toBeCloseTo(expectedScores.get(citation.sourceId) as number, 9);
    }
    const scores = prior.citations.map((c) => c.score);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  it('اقتراحات Adamic–Adar موسومة ومنفصلة: تظهر ولا تُستشهد، وقيمتها يدوية 1/ln2', () => {
    const prior = retrieveUnified('retrieval budget cache alpha', [HUB, LEAF, MID], {
      graph: CHAIN_GRAPH,
      graphPrior: true,
      k: 1,
    });
    expect(prior.relatedSuggestions).toHaveLength(1);
    expect(prior.relatedSuggestions?.[0]?.sourceId).toBe('leaf.ts');
    expect(prior.relatedSuggestions?.[0]?.reason).toBe('adamic-adar');
    expect(prior.relatedSuggestions?.[0]?.score).toBeCloseTo(1 / Math.log(2), 12);
    expect(prior.citations.map((c) => c.sourceId)).not.toContain('leaf.ts');
  });
});

describe('صفر انحدار — مجموعة إعادة صياغة عربية مصغرة', () => {
  it('recall@5 مع الأولوية ≥ القياسي على كل استعلام، والمجموعات المستشهدة محفوظة', () => {
    const sources: KnowledgeSource[] = [
      {
        sourceId: 'privacy.md',
        title: 'privacy.md',
        kind: 'workspace',
        text: 'سياسة الخصوصية: نحذف بيانات الحساب خلال ثلاثين يومًا من طلب الحذف. حذف البيانات يشمل النسخ الاحتياطية.',
      },
      {
        sourceId: 'billing.md',
        title: 'billing.md',
        kind: 'workspace',
        text: 'الفواتير والمدفوعات: تصدر الفاتورة شهريًا وتشمل ضريبة القيمة المضافة ورسوم الاشتراك.',
      },
      {
        sourceId: 'network.md',
        title: 'network.md',
        kind: 'workspace',
        text: 'الشبكة والخوادم: نطاق زمني للاستجابة وأوقات توقف الصيانة المخططة للخوادم.',
      },
    ];
    const graph: GraphInput = {
      nodes: ['privacy.md', 'billing.md', 'network.md'],
      edges: [
        { source: 'privacy.md', target: 'billing.md' },
        { source: 'billing.md', target: 'network.md' },
      ],
    };
    const cases: { query: string; expected: string }[] = [
      { query: 'حذف البيانات وسياسة الخصوصية', expected: 'privacy.md' },
      { query: 'الفواتير والمدفوعات والاشتراك', expected: 'billing.md' },
      { query: 'توافر الشبكة والخوادم والصيانة', expected: 'network.md' },
      { query: 'طيران الطائرات الحربية فوق البحار', expected: '' },
    ];
    for (const { query, expected } of cases) {
      const legacy = retrieveUnified(query, sources);
      const prior = retrieveUnified(query, sources, { graph, graphPrior: true });
      expect(new Set(prior.citations.map((c) => c.sourceId))).toEqual(
        new Set(legacy.citations.map((c) => c.sourceId))
      );
      if (expected) {
        const legacyRecall = legacy.citations.some((c) => c.sourceId === expected) ? 1 : 0;
        const priorRecall = prior.citations.some((c) => c.sourceId === expected) ? 1 : 0;
        expect(priorRecall).toBeGreaterThanOrEqual(legacyRecall);
      }
    }
  });
});

describe('بناء الرسم والقدرات', () => {
  it('graphFromWorkspaceImports يحل النسبي و@ مساراتٍ قائمة فقط', () => {
    const graph = graphFromWorkspaceImports([
      { path: 'src/a.ts', content: "import { x } from './b';\nimport { y } from '@/lib/c';\nimport './missing';" },
      { path: 'src/b.ts', content: 'export const x = 1;' },
      { path: 'src/lib/c.ts', content: 'export const y = 2;' },
    ]);
    expect(graph.edges).toEqual([
      { source: 'src/a.ts', target: 'src/b.ts' },
      { source: 'src/a.ts', target: 'src/lib/c.ts' },
    ]);
  });

  it('القدرات تقرأ العلم من البيئة: on + رسم ⟵ مطبق، وغيابهما ⟵ قياسي', async () => {
    vi.stubEnv('FF_GRAPH_PRIOR', 'on');
    const applied = await retrieveUnifiedFromCapabilities('retrieval budget cache alpha', {
      workspaceFiles: [
        { path: 'hub.ts', content: HUB.text },
        { path: 'leaf.ts', content: LEAF.text },
        { path: 'mid.ts', content: MID.text },
      ],
      graph: CHAIN_GRAPH,
    });
    expect(applied.graphPriorApplied).toBe(true);
    vi.stubEnv('FF_GRAPH_PRIOR', 'off');
    const plain = await retrieveUnifiedFromCapabilities('retrieval budget cache alpha', {
      workspaceFiles: [
        { path: 'hub.ts', content: HUB.text },
        { path: 'leaf.ts', content: LEAF.text },
        { path: 'mid.ts', content: MID.text },
      ],
      graph: CHAIN_GRAPH,
    });
    expect(plain.graphPriorApplied).toBeUndefined();
  });
});
