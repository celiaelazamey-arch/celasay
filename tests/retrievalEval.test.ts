import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { rankFiles, type RetrievableFile } from '@/lib/repoRetrieval';

type LanguageGroup = 'ar-fusha' | 'ar-egyptian' | 'en' | 'mixed';

type RetrievalTask = {
  id: string;
  languageGroup: LanguageGroup;
  challenge: string;
  query: string;
  expectedPath: string;
};

type RetrievalTaskSet = {
  version: number;
  purpose: string;
  doesNotMeasure: string;
  groups: Record<LanguageGroup, number>;
  tasks: RetrievalTask[];
};

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TASKS_PATH = path.join(ROOT, 'evals/retrievalTasks.json');
const REPORT_PATH = path.join(ROOT, 'docs/evidence/retrieval-eval-2026-12-16.json');
const TOP_K = 12;
const SCAN_CHARS = 8_000;
const MISS_THRESHOLD = 3;
const rankTimings: Array<{ id: string; ms: number }> = [];

const TEXT_EXTENSIONS = new Set([
  '.css',
  '.html',
  '.js',
  '.json',
  '.md',
  '.mjs',
  '.mts',
  '.py',
  '.sh',
  '.sql',
  '.svg',
  '.toml',
  '.ts',
  '.tsx',
  '.txt',
  '.xml',
  '.yaml',
  '.yml',
]);

const EXCLUDED_EXACT_PATHS = new Set([
  'docs/EXECUTION-PLAN-FROM-HERE-AR.md',
  'docs/KNOWN-LIMITS.md',
  'package-lock.json',
  'package.json',
  'tests/retrievalEval.test.ts',
  'tools/retrievalEval.mjs',
]);

const EXCLUDED_PREFIXES = [
  '.agent/',
  '.github/workflows/',
  'benchmark-results/',
  'coverage/',
  'docs/evidence/',
  'evals/',
];

const TEXT_DECODER = new TextDecoder('utf-8', { fatal: true });

function shouldIncludePath(filePath: string): boolean {
  if (EXCLUDED_EXACT_PATHS.has(filePath)) return false;
  if (EXCLUDED_PREFIXES.some((prefix) => filePath.startsWith(prefix))) return false;
  if (/(^|\/)\.env(?:\.|$)/i.test(filePath)) return false;
  if (/(^|\/)(?:credentials?|secrets?)(?:\/|$)/i.test(filePath)) return false;
  return TEXT_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function loadTrackedCorpus(): RetrievableFile[] {
  const trackedPaths = execFileSync('git', ['ls-files', '-z'], {
    cwd: ROOT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\0')
    .filter(Boolean)
    .filter(shouldIncludePath)
    .sort(compareText);

  const files: RetrievableFile[] = [];
  for (const filePath of trackedPaths) {
    const absolutePath = path.resolve(ROOT, filePath);
    if (!absolutePath.startsWith(`${ROOT}${path.sep}`)) continue;
    if (!lstatSync(absolutePath).isFile()) continue;

    const bytes = readFileSync(absolutePath);
    if (bytes.includes(0)) continue;
    try {
      files.push({ path: filePath, content: TEXT_DECODER.decode(bytes) });
    } catch {
      // Skip non-UTF-8 content rather than coercing binary data into the corpus.
    }
  }
  return files;
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

function roundScore(score: number): number {
  return Number(score.toFixed(4));
}

function fingerprintCorpus(files: RetrievableFile[]): string {
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(file.path).update('\0').update(file.content).update('\0');
  }
  return hash.digest('hex');
}

function fingerprintTasks(tasks: RetrievalTaskSet): string {
  return sha256(JSON.stringify(tasks));
}

function summarizeBy(
  results: Array<{ languageGroup: LanguageGroup; challenge: string; foundInTop12: boolean }>,
  key: 'languageGroup' | 'challenge'
): Record<string, { total: number; hits: number; misses: number }> {
  const summary: Record<string, { total: number; hits: number; misses: number }> = {};
  for (const result of results) {
    const name = result[key];
    summary[name] ??= { total: 0, hits: 0, misses: 0 };
    summary[name].total += 1;
    summary[name][result.foundInTop12 ? 'hits' : 'misses'] += 1;
  }
  return Object.fromEntries(Object.entries(summary).sort(([a], [b]) => compareText(a, b)));
}

function evaluate(tasks: RetrievalTaskSet, corpus: RetrievableFile[]) {
  const corpusIndex = new Map(corpus.map((file, index) => [file.path, index]));
  rankTimings.length = 0;
  const results = tasks.tasks.map((task) => {
    const expectedIndex = corpusIndex.get(task.expectedPath);
    if (expectedIndex === undefined) {
      throw new Error(`Expected file is absent from the retrieval corpus: ${task.expectedPath}`);
    }

    const rankStartedAt = performance.now();
    const { order, scores } = rankFiles(corpus, task.query, SCAN_CHARS);
    rankTimings.push({ id: task.id, ms: performance.now() - rankStartedAt });
    const expectedRankIndex = order.indexOf(expectedIndex);
    const top12 = order.slice(0, TOP_K).map((index) => ({
      path: corpus[index].path,
      score: roundScore(scores[index]),
    }));
    const expectedRank = expectedRankIndex < 0 ? null : expectedRankIndex + 1;
    const foundInTop12 = expectedRank !== null && expectedRank <= TOP_K;

    return {
      id: task.id,
      languageGroup: task.languageGroup,
      challenge: task.challenge,
      query: task.query,
      expectedPath: task.expectedPath,
      expectedScore: roundScore(scores[expectedIndex]),
      expectedRank,
      foundInTop12,
      top12,
    };
  });

  const hits = results.filter((result) => result.foundInTop12).length;
  const misses = results.length - hits;
  const byLanguageGroup = summarizeBy(results, 'languageGroup');
  const byChallenge = summarizeBy(results, 'challenge');

  return {
    formatVersion: 1,
    evaluation: 'G2 lexical repository retrieval hit@12',
    dataset: {
      path: 'evals/retrievalTasks.json',
      sha256: fingerprintTasks(tasks),
      authoredSyntheticQueries: true,
      userLogsUsed: false,
    },
    corpus: {
      source: 'Git-tracked UTF-8 text files read from the local working tree',
      files: corpus.length,
      sha256: fingerprintCorpus(corpus),
      ranker: 'src/lib/repoRetrieval.ts::rankFiles',
      scannedCharactersPerFile: SCAN_CHARS,
      beyondPrefixSymbolLookup: 'exact whole code identifiers from query/alias variants across the remaining file content',
      proseBeyondPrefixScanned: false,
      excludes: [
        '.env* and credential/secret directories',
        '.agent/, benchmark-results/, coverage/, docs/evidence/, evals/',
        'the G2 planning/limits documents, package manifests, and this evaluator',
        'binary and non-UTF-8 files',
      ],
    },
    criteria: {
      topK: TOP_K,
      failure: 'expectedPath is not present among the first 12 ranked files',
      missThreshold: MISS_THRESHOLD,
      atOrAboveThreshold: 'study pgvector with cost and latency measurements; do not activate it from this result alone',
      belowThreshold: 'do not add a new service',
      notMeasured: 'the 12,000-character per-file and 60,000-character aggregate context budgets, or LLM response quality',
    },
    summary: {
      queries: results.length,
      hits,
      misses,
      hitRate: Number((hits / results.length).toFixed(4)),
      missRate: Number((misses / results.length).toFixed(4)),
      decision:
        misses >= MISS_THRESHOLD
          ? 'study-pgvector-cost-and-latency'
          : 'no-new-service',
      byLanguageGroup,
      byChallenge,
    },
    results,
  };
}

const taskSet = JSON.parse(readFileSync(TASKS_PATH, 'utf8')) as RetrievalTaskSet;
const corpus = loadTrackedCorpus();
const report = evaluate(taskSet, corpus);

if (process.env.RETRIEVAL_EVAL_TIMING === '1') {
  const sortedMs = rankTimings.map((sample) => sample.ms).sort((a, b) => a - b);
  const percentile = (p: number): number => {
    const index = (sortedMs.length - 1) * p;
    const low = Math.floor(index);
    const high = Math.ceil(index);
    return sortedMs[low] + (sortedMs[high] - sortedMs[low]) * (index - low);
  };
  console.log('RETRIEVAL_RANK_LATENCY', JSON.stringify({
    files: corpus.length,
    samples: sortedMs.length,
    medianMs: percentile(0.5),
    p95Ms: percentile(0.95),
    maxMs: sortedMs.at(-1),
  }));
}

describe('G2 deterministic retrieval evaluation', () => {
  it('uses the approved 30-query language distribution and existing expected files', () => {
    expect(taskSet.version).toBe(1);
    expect(taskSet.tasks).toHaveLength(30);
    expect(taskSet.groups).toEqual({
      'ar-fusha': 12,
      'ar-egyptian': 6,
      en: 6,
      mixed: 6,
    });
    expect(new Set(taskSet.tasks.map((task) => task.id)).size).toBe(30);
    expect(new Set(report.results.map((result) => result.expectedPath)).size).toBeGreaterThan(10);

    const actualGroups = Object.fromEntries(
      Object.keys(taskSet.groups)
        .sort()
        .map((group) => [
          group,
          taskSet.tasks.filter((task) => task.languageGroup === group).length,
        ])
    );
    expect(actualGroups).toEqual(taskSet.groups);
    for (const task of taskSet.tasks) {
      expect(task.query.trim().length, task.id).toBeGreaterThan(8);
      expect(corpus.some((file) => file.path === task.expectedPath), task.id).toBe(true);
    }
  });

  it('matches the frozen local hit@12 report (or rewrites it only in explicit write mode)', () => {
    if (process.env.RETRIEVAL_EVAL_WRITE === '1') {
      writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
    }

    expect(existsSync(REPORT_PATH)).toBe(true);
    const frozenReport = JSON.parse(readFileSync(REPORT_PATH, 'utf8'));
    expect(report).toEqual(frozenReport);
  });
});
