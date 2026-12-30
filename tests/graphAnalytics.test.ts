import { describe, expect, it } from 'vitest';

import {
  adamicAdar,
  articulationPoints,
  betweennessCentrality,
  clusteringCoefficient,
  closenessCentrality,
  commonNeighbors,
  connectedComponents,
  degreeCentrality,
  eigenvectorCentrality,
  embeddedness,
  freemanCentralization,
  graphFromHikmah,
  hits,
  labelPropagation,
  louvain,
  modularity,
  neighborhoodConnectivity,
  normalizeGraph,
  pageRank,
  personalizedPageRank,
  shortestPaths,
  stronglyConnectedComponents,
  type GraphInput,
} from '@/lib/graphAnalytics';

import fixturesJson from './fixtures/graphAnalyticsFixtures.json';

/**
 * الموجة 0 + 1 — نقل DeepGraph النظيف: فيكسشرات ذهبية محسوبة يدويًا
 * (مسار، نجمة، مثلثان بجسر، حلقة موجهة، معزولة، ماسة موزونة) قبل أي
 * كود منتج، ثم خصائص بنيوية. المستودع الأصلي بلا اختبار واحد.
 */

interface FixtureGraph {
  nodes: string[];
  edges: { source: string; target: string; weight?: number }[];
  directed: boolean;
}

const FIXTURES = fixturesJson as unknown as {
  graphs: Record<string, FixtureGraph>;
  expected: Record<string, Record<string, unknown>>;
};

function graph(name: string): GraphInput {
  const fixture = FIXTURES.graphs[name] as FixtureGraph;
  // الحواف غير الموجّهة تُكتب مرة واحدة؛ الدوال ذات خيار الاتجاه
  // تُستدعى بـ{directed:false} والإسقاط غير الموجّه يبني الباقي.
  return { nodes: fixture.nodes, edges: fixture.edges };
}

function expected(name: string): Record<string, unknown> {
  return FIXTURES.expected[name] as Record<string, unknown>;
}

function groupedByLabel(labels: Record<string, string>): string[][] {
  const groups = new Map<string, string[]>();
  for (const [node, label] of Object.entries(labels)) {
    groups.set(label, [...(groups.get(label) ?? []), node]);
  }
  return [...groups.values()].map((g) => [...g].sort()).sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

describe('فيكسشرات ذهبية — مسار ونجمة (درجة، تجميع، قرب، بينية)', () => {
  it('path3: الدرجات والتجميع والقرب والبينية بقيم يدوية', () => {
    const g = graph('path3');
    const exp = expected('path3');
    const degree = degreeCentrality(g, { directed: false });
    for (const [node, total] of Object.entries(exp.degreeTotal as Record<string, number>)) {
      expect(degree[node]?.total).toBe(total);
    }
    expect(clusteringCoefficient(g)).toEqual(exp.clustering);
    const closeness = closenessCentrality(g, { directed: false });
    for (const [node, value] of Object.entries(exp.closeness as Record<string, number>)) {
      expect(closeness[node]).toBeCloseTo(value, 12);
    }
    const betweenness = betweennessCentrality(g, { directed: false });
    for (const [node, value] of Object.entries(exp.betweennessRaw as Record<string, number>)) {
      expect(betweenness[node]).toBeCloseTo(value, 12);
    }
    expect(articulationPoints(g)).toEqual(exp.articulationPoints);
    expect(connectedComponents(g)).toEqual(exp.components);
  });

  it('star4: Freeman = 1 والمحور الأعلى بينية ومتجه ذاتي يدوي', () => {
    const g = graph('star4');
    const exp = expected('star4');
    expect(freemanCentralization(g)).toBeCloseTo(exp.freemanCentralization as number, 12);
    const eigenvector = eigenvectorCentrality(g, { directed: false });
    for (const [node, value] of Object.entries(exp.eigenvector as Record<string, number>)) {
      expect(eigenvector[node]).toBeCloseTo(value, 9);
    }
    const betweenness = betweennessCentrality(g, { directed: false });
    for (const [node, value] of Object.entries(exp.betweennessRaw as Record<string, number>)) {
      expect(betweenness[node]).toBeCloseTo(value, 12);
    }
    expect(neighborhoodConnectivity(g)).toEqual(exp.neighborhoodConnectivity);
    expect(articulationPoints(g)).toEqual(exp.articulationPoints);
  });
});

describe('فيكسشرات ذهبية — مثلثان بجسر (مجتمعات وموديولارية)', () => {
  it('twoTrianglesBridge: جسور البينية ونقاط الارتكاز والتجميع يدويًا', () => {
    const g = graph('twoTrianglesBridge');
    const exp = expected('twoTrianglesBridge');
    const betweenness = betweennessCentrality(g, { directed: false });
    for (const [node, value] of Object.entries(exp.betweennessRaw as Record<string, number>)) {
      expect(betweenness[node]).toBeCloseTo(value, 12);
    }
    expect(articulationPoints(g)).toEqual(exp.articulationPoints);
    const clustering = clusteringCoefficient(g);
    for (const [node, value] of Object.entries(exp.clustering as Record<string, number>)) {
      expect(clustering[node]).toBeCloseTo(value, 12);
    }
  });

  it('Louvain التسلسلي يفصل المثلثين وموديولارية التقسيم = 5/14 يدويًا', () => {
    const g = graph('twoTrianglesBridge');
    const exp = expected('twoTrianglesBridge');
    const result = louvain(g);
    expect(result.communities).toEqual(exp.louvainCommunities);
    expect(result.modularity).toBeCloseTo(exp.modularityOfSplit as number, 9);
    const manual = modularity(g, { a1: 0, a2: 0, a3: 0, b1: 1, b2: 1, b3: 1 });
    expect(manual).toBeCloseTo(5 / 14, 12);
    expect(manual).toBeGreaterThanOrEqual(-1);
    expect(manual).toBeLessThanOrEqual(1);
  });

  it('LPA حتمي: مثلثان منفصلان = مجموعتان، ونفس النتيجة كل تشغيل', () => {
    const g: GraphInput = {
      nodes: ['x', 'y', 'z', 'p', 'q', 'r'],
      edges: [
        { source: 'x', target: 'y' },
        { source: 'y', target: 'z' },
        { source: 'z', target: 'x' },
        { source: 'p', target: 'q' },
        { source: 'q', target: 'r' },
        { source: 'r', target: 'p' },
      ],
    };
    const first = labelPropagation(g);
    const second = labelPropagation(g);
    expect(second).toEqual(first);
    expect(groupedByLabel(first)).toEqual([
      ['p', 'q', 'r'],
      ['x', 'y', 'z'],
    ]);
  });
});

describe('فيكسشرات ذهبية — مثلث وحلقة موجهة ومعزولة', () => {
  it('triangle: تجميع وتضمين = 1، وجيران مشتركون وAdamic–Adar = 1/ln2', () => {
    const g = graph('triangle');
    const exp = expected('triangle');
    expect(clusteringCoefficient(g)).toEqual(exp.clustering);
    expect(embeddedness(g)).toEqual(exp.embeddedness);
    expect(commonNeighbors(g, 'x', 'y')).toBe(exp.commonNeighbors_xy);
    expect(adamicAdar(g, 'x', 'y')).toBeCloseTo(exp.adamicAdar_xy as number, 12);
  });

  it('directedCycle3: مكوّن قوي واحد وPageRank ومتجه ذاتي متماثلان', () => {
    const g = graph('directedCycle3');
    const exp = expected('directedCycle3');
    expect(stronglyConnectedComponents(g)).toEqual(exp.stronglyConnected);
    const rank = pageRank(g);
    for (const node of ['a', 'b', 'c']) {
      expect(rank[node]).toBeCloseTo(exp.pageRankEach as number, 9);
    }
    const eigenvector = eigenvectorCentrality(g);
    for (const node of ['a', 'b', 'c']) {
      expect(eigenvector[node]).toBeCloseTo(exp.eigenvectorEach as number, 9);
    }
  });

  it('isolatedNode: المعزولة مكوّن وحدها ودرجة وقرب صفريان صراحةً', () => {
    const g = graph('isolatedNode');
    const exp = expected('isolatedNode');
    expect(connectedComponents(g)).toEqual(exp.components);
    expect(degreeCentrality(g)['z']?.total).toBe(exp.degreeTotal_z);
    expect(closenessCentrality(g)['z']).toBe(exp.closeness_z);
  });
});

describe('مسارات أقصر موزونة وحتمية كسر التعادل', () => {
  it('weightedDiamond: الطريق الأرخص يمر بالوسيط لا بالحافة المباشرة الثقيلة', () => {
    const g = graph('weightedDiamond');
    const exp = expected('weightedDiamond');
    const paths = shortestPaths(g, ['a']);
    expect(paths['a']?.['b']).toEqual(exp.shortestFromA_b);
    expect(paths['a']?.['c']).toEqual(exp.shortestFromA_c);
  });

  it('تعادل المسافة ⟵ السابق الأصغر معرفيًا (نفس المسار كل مرة)', () => {
    const g: GraphInput = {
      nodes: ['a', 'b', 'c', 'd'],
      edges: [
        { source: 'a', target: 'b' },
        { source: 'a', target: 'c' },
        { source: 'b', target: 'd' },
        { source: 'c', target: 'd' },
      ],
    };
    const paths = shortestPaths(g, ['a']);
    expect(paths['a']?.['d']).toEqual({ distance: 2, path: ['a', 'b', 'd'] });
    expect(shortestPaths(g, ['a'])).toEqual(paths);
  });

  it('غير قابل للوصول ⟵ Infinity ومسار فارغ لا اختلاق', () => {
    const g = graph('isolatedNode');
    const paths = shortestPaths(g, ['b']);
    expect(paths['b']?.['a']?.distance).toBe(Infinity);
    expect(paths['b']?.['a']?.path).toEqual([]);
  });
});

describe('PageRank شخصي وHITS وخصائص المجموع', () => {
  it('personalizedPageRank على مسار موجّه: البذرة الأعلى والترتيب يدوي', () => {
    const g: GraphInput = {
      nodes: ['a', 'b', 'c'],
      edges: [
        { source: 'a', target: 'b' },
        { source: 'b', target: 'c' },
      ],
    };
    const rank = personalizedPageRank(g, ['a']);
    const sum = Object.values(rank).reduce((acc, v) => acc + v, 0);
    expect(sum).toBeCloseTo(1, 9);
    expect(rank['a']).toBeGreaterThan(rank['b'] as number);
    expect(rank['b']).toBeGreaterThan(rank['c'] as number);
    // حل النظام يدويًا عند damping=0.85: a≈0.3887, b≈0.3304, c≈0.2809
    expect(rank['a']).toBeCloseTo(0.3887, 2);
    expect(rank['b']).toBeCloseTo(0.3304, 2);
    expect(rank['c']).toBeCloseTo(0.2809, 2);
  });

  it('PageRank القياسي مجموعه 1 على كل الفيكسشرات', () => {
    for (const name of Object.keys(FIXTURES.graphs)) {
      const rank = pageRank(graph(name), { directed: (FIXTURES.graphs[name] as FixtureGraph).directed });
      const sum = Object.values(rank).reduce((acc, v) => acc + v, 0);
      expect(sum).toBeCloseTo(1, 9);
    }
  });

  it('HITS على نجمة غير موجّهة: المحور والسلطة الأعلى في المركز', () => {
    const result = hits(graph('star4'), { directed: false });
    expect(result.authority['hub']).toBeGreaterThan(result.authority['l1'] as number);
    expect(result.hub['hub']).toBeGreaterThan(result.hub['l1'] as number);
  });
});

describe('تطبيع ورفض صريح وصيغة Hikmah', () => {
  it('normalizeGraph يدمج الحواف المتوازية بجمع الأوزان ويرتب العقد', () => {
    const normalized = normalizeGraph({
      nodes: ['b', 'a'],
      edges: [
        { source: 'a', target: 'b', weight: 1 },
        { source: 'a', target: 'b', weight: 2 },
      ],
    });
    expect(normalized.nodes).toEqual(['a', 'b']);
    expect(normalized.edges).toEqual([{ source: 'a', target: 'b', weight: 3 }]);
  });

  it('وزن غير موجب وعقدة مجهولة وبذور فارغة ⟵ رفض صريح لا صمت', () => {
    expect(() =>
      normalizeGraph({ nodes: ['a', 'b'], edges: [{ source: 'a', target: 'b', weight: 0 }] })
    ).toThrow(RangeError);
    expect(() => adamicAdar(graph('triangle'), 'x', 'nope')).toThrow(RangeError);
    expect(() =>
      personalizedPageRank({ nodes: ['a'], edges: [] }, [])
    ).toThrow(RangeError);
  });

  it('graphFromHikmah يحول الاستيرادات إلى حواف موجّهة (مرجع الموجة 0)', () => {
    const hikmahGraph = {
      'src/a.ts': { imports: ['src/b.ts'] },
      'src/b.ts': { imports: ['src/c.ts'] },
      'src/c.ts': { imports: [] as string[] },
    };
    const g = graphFromHikmah(hikmahGraph);
    expect(g.nodes).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts']);
    const degree = degreeCentrality(g);
    expect(degree['src/a.ts']).toEqual({ in: 0, out: 1, total: 1 });
    expect(degree['src/b.ts']).toEqual({ in: 1, out: 1, total: 2 });
    expect(shortestPaths(g, ['src/a.ts'])['src/a.ts']?.['src/c.ts']).toEqual({
      distance: 2,
      path: ['src/a.ts', 'src/b.ts', 'src/c.ts'],
    });
  });

  it('رسم فارغ: نتائج فارغة معلنة لا انهيار', () => {
    const empty: GraphInput = { nodes: [], edges: [] };
    expect(pageRank(empty)).toEqual({});
    expect(connectedComponents(empty)).toEqual([]);
    expect(louvain(empty)).toEqual({ communities: [], modularity: 0 });
    expect(freemanCentralization(empty)).toBe(0);
  });
});
