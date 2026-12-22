import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';
import nexusMap from '@/data/nexusMap.json';
import { SYSTEM_ARCHITECTURE_EVIDENCE } from '@/data/architectureEvidence';
import { SYSTEM_API_ROUTES, SYSTEM_ARCHITECTURE } from '@/data/systemArchitecture';

const ROOT = process.cwd();
const API_ROOT = path.join(ROOT, 'src/app/api');
const APP_ROOT = path.join(ROOT, 'src/app');

function walkFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = path.join(directory, entry.name);
    return entry.isDirectory() ? walkFiles(child) : [child];
  });
}

function apiRouteContract(filePath: string): { path: string; methods: string[]; sourcePath: string } {
  const sourcePath = path.relative(ROOT, filePath).split(path.sep).join('/');
  const routeDirectory = path.relative(API_ROOT, path.dirname(filePath)).split(path.sep).join('/');
  const route = `/api/${routeDirectory === '.' ? '' : `${routeDirectory}/`}`.replace(/\/$/, '');
  const sourceFile = ts.createSourceFile(filePath, readFileSync(filePath, 'utf8'), ts.ScriptTarget.Latest, true);
  const methods: string[] = [];
  function visit(node: ts.Node): void {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name &&
      (node.modifiers ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) &&
      ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].includes(node.name.text)
    ) {
      methods.push(node.name.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return { path: route, methods: methods.sort(), sourcePath };
}

function appRoutePath(filePath: string): string {
  const segments = path.relative(APP_ROOT, filePath).split(path.sep).filter((segment) => segment !== 'page.tsx');
  const routeSegments = segments.filter((segment) => {
    // These are Next.js route-group/slot syntax, not URL path segments.
    if (/^\(.+\)$/.test(segment)) return false;
    if (segment.startsWith('@')) return false;
    return true;
  });
  return routeSegments.length ? `/${routeSegments.join('/')}` : '/';
}

function allArchitectureSources(): string[] {
  const architecture = SYSTEM_ARCHITECTURE;
  return [
    ...architecture.layers.flatMap((item) => item.sourcePaths),
    ...architecture.flows.flatMap((item) => item.sourcePaths),
    ...architecture.screens.map((item) => item.sourcePath),
    ...architecture.featureGroups.flatMap((item) => item.sourcePaths),
    ...architecture.apiGroups.flatMap((group) => group.routes.map((route) => route.sourcePath)),
    ...architecture.database.tables.map((table) => table.sourcePath),
    ...architecture.database.views.flatMap((view) => [view.sourcePath, view.permissionsSourcePath]),
    ...architecture.database.relationships.map((relation) => relation.sourcePath),
    ...architecture.database.functions.map((routine) => routine.sourcePath),
    ...architecture.integrations.flatMap((item) => item.sourcePaths),
    ...architecture.securityControls.flatMap((item) => item.sourcePaths),
    ...architecture.operations.flatMap((item) => item.sourcePaths),
    ...SYSTEM_ARCHITECTURE_EVIDENCE.flatMap((item) => [
      ...item.sourcePaths,
      ...item.implementationPaths,
      ...item.testPaths,
    ]),
  ];
}

function expectedElementIds(): string[] {
  const architecture = SYSTEM_ARCHITECTURE;
  return [
    ...architecture.layers.map((item) => `layer:${item.id}`),
    ...architecture.flows.map((item) => `flow:${item.id}`),
    ...architecture.screens.map((item) => `screen:${item.path}`),
    ...architecture.featureGroups.map((item) => `feature:${item.id}`),
    ...architecture.apiGroups.flatMap((group) => group.routes.map((route) => `api:${route.path}`)),
    ...architecture.database.tables.map((item) => `database:table:${item.name}`),
    ...architecture.database.views.map((item) => `database:view:${item.name}`),
    ...architecture.database.relationships.map((item) => `database:relation:${item.from}->${item.to}`),
    ...architecture.database.functions.map((item) => `database:function:${item.name}`),
    ...architecture.integrations.map((item) => `integration:${item.id}`),
    ...architecture.securityControls.map((item) => `security:${item.id}`),
    ...architecture.operations.map((item) => `operation:${item.id}`),
  ].sort();
}

describe('system architecture map contract', () => {
  it('covers every actual API route file and every exported HTTP method', () => {
    const actual = walkFiles(API_ROOT)
      .filter((filePath) => path.basename(filePath) === 'route.ts')
      .map(apiRouteContract)
      .map((route) => `${route.path} ${route.methods.join(',')} ${route.sourcePath}`)
      .sort();
    const mapped = SYSTEM_API_ROUTES
      .map((route) => `${route.path} ${[...route.methods].sort().join(',')} ${route.sourcePath}`)
      .sort();

    expect(mapped).toEqual(actual);
    expect(new Set(SYSTEM_API_ROUTES.map((route) => route.path)).size).toBe(SYSTEM_API_ROUTES.length);
  });

  it('matches every screens[].path to its App Router URL with no exceptions', () => {
    const actualPages = walkFiles(APP_ROOT)
      .filter((filePath) => path.basename(filePath) === 'page.tsx')
      .map((filePath) => ({
        path: appRoutePath(filePath),
        sourcePath: path.relative(ROOT, filePath).split(path.sep).join('/'),
      }))
      .sort((left, right) => left.path.localeCompare(right.path));
    const mappedPages = SYSTEM_ARCHITECTURE.screens
      .map((screen) => ({ path: screen.path, sourcePath: screen.sourcePath }))
      .sort((left, right) => left.path.localeCompare(right.path));

    expect(new Set(actualPages.map((page) => page.path)).size).toBe(actualPages.length);
    expect(mappedPages).toEqual(actualPages);
  });

  it('points every architecture and evidence anchor at a tracked path or a real directory', () => {
    const entries = new Set(nexusMap.entries.map((entry) => entry.path));
    for (const source of new Set(allArchitectureSources())) {
      expect(existsSync(path.join(ROOT, source)), source).toBe(true);
      expect(entries.has(source), `${source} should be in the repository map`).toBe(true);
    }
  });

  it('matches the complete tables, views and routine-name inventory declared across all migrations', () => {
    const migrationRoot = path.join(ROOT, 'supabase/migrations');
    const migrations = walkFiles(migrationRoot)
      .filter((filePath) => filePath.endsWith('.sql'))
      .map((filePath) => readFileSync(filePath, 'utf8'))
      .join('\n');
    const extractNames = (pattern: RegExp) =>
      [...migrations.matchAll(pattern)].map((match) => match[1]!.toLowerCase()).sort();
    const tableNames = [...new Set(extractNames(/^\s*create\s+table\s+(?:if\s+not\s+exists\s+)?public\.([a-z_][a-z0-9_]*)\b/gim))].sort();
    const viewNames = [...new Set(extractNames(/^\s*create\s+(?:or\s+replace\s+)?view\s+public\.([a-z_][a-z0-9_]*)\b/gim))].sort();
    const functionNames = [...new Set(extractNames(/^\s*create\s+(?:or\s+replace\s+)?function\s+public\.([a-z_][a-z0-9_]*)\s*\(/gim))].sort();

    expect(new Set(SYSTEM_ARCHITECTURE.database.tables.map((table) => table.name)).size)
      .toBe(SYSTEM_ARCHITECTURE.database.tables.length);
    expect(tableNames).toEqual(SYSTEM_ARCHITECTURE.database.tables.map((table) => table.name).sort());
    expect(viewNames).toEqual(SYSTEM_ARCHITECTURE.database.views.map((view) => view.name).sort());
    expect(viewNames).toEqual(['semantic_probe_daily']);
    expect(functionNames).toEqual(SYSTEM_ARCHITECTURE.database.functions.map((routine) => routine.name).sort());
    expect(SYSTEM_ARCHITECTURE.database.tables).toHaveLength(11);
    expect(SYSTEM_ARCHITECTURE.database.views).toHaveLength(1);
    expect(SYSTEM_ARCHITECTURE.database.functions).toHaveLength(15);
  });

  it('records method-specific access where a handler combines public status and protected write', () => {
    const purgeRoute = SYSTEM_API_ROUTES.find((route) => route.path === '/api/supabase/purge');
    expect(purgeRoute?.accessByMethod).toEqual({ GET: 'public-status', POST: 'signed-in' });
  });

  it('has one traceable evidence record for every catalog element, with gaps and test links explicit', () => {
    const elementRecords = SYSTEM_ARCHITECTURE_EVIDENCE.filter((record) => record.kind === 'element');
    expect(elementRecords.map((record) => record.id).sort()).toEqual(expectedElementIds());
    expect(new Set(SYSTEM_ARCHITECTURE_EVIDENCE.map((record) => record.id)).size)
      .toBe(SYSTEM_ARCHITECTURE_EVIDENCE.length);
    for (const record of SYSTEM_ARCHITECTURE_EVIDENCE) {
      expect(record.sourcePaths.length, `${record.id} needs a source`).toBeGreaterThan(0);
      expect(record.implementationPaths.length, `${record.id} needs an implementation anchor`).toBeGreaterThan(0);
      expect(record.knownGaps.length, `${record.id} must state its known gaps`).toBeGreaterThan(0);
      expect(record.verifiedAt, `${record.id} cannot claim a date without an attestation`).toBeNull();
      expect(record.status, `${record.id} remains Unknown until an attestation is attached`).toBe('Unknown');
      expect(['source', 'live', 'unverified']).toContain(record.classification);
      for (const testPath of record.testPaths) {
        expect(existsSync(path.join(ROOT, testPath)), `${record.id} test ${testPath}`).toBe(true);
      }
    }

    const conditionalGroups = [
      ['database:table:', SYSTEM_ARCHITECTURE.database.tables],
      ['database:view:', SYSTEM_ARCHITECTURE.database.views],
      ['database:function:', SYSTEM_ARCHITECTURE.database.functions],
    ] as const;
    const conditionalObjects = conditionalGroups.flatMap(([prefix, items]) => items.flatMap((item) => {
      const extension = 'requiresExtension' in item ? item.requiresExtension : undefined;
      return extension ? [{ id: `${prefix}${item.name}`, extension }] : [];
    }));
    expect(conditionalObjects.length).toBeGreaterThan(0);
    for (const { id, extension } of conditionalObjects) {
      const record = SYSTEM_ARCHITECTURE_EVIDENCE.find((item) => item.id === id);
      expect(record?.knownGaps.join(' '), id).toContain(extension);
    }
  });

  it('distinguishes database foreign keys from application-scoped relations', () => {
    const semanticCacheRelation = SYSTEM_ARCHITECTURE.database.relationships.find(
      (relation) => relation.to === 'response_cache.user_id'
    );
    expect(semanticCacheRelation?.relationType).toBe('application-scope');
    expect(semanticCacheRelation?.onDelete).toBe('purge_user_data');
    expect(SYSTEM_ARCHITECTURE.database.relationships.some(
      (relation) => relation.to === 'agent_messages.session_id' && relation.relationType === 'foreign-key'
    )).toBe(true);
  });

  it('contains no credential-shaped values', () => {
    const serialized = JSON.stringify({ architecture: SYSTEM_ARCHITECTURE, evidence: SYSTEM_ARCHITECTURE_EVIDENCE });
    expect(serialized).not.toMatch(/\bsk-[A-Za-z0-9]{20,}\b/);
    expect(serialized).not.toMatch(/\bsb_secret_[A-Za-z0-9_-]{12,}\b/);
    expect(serialized).not.toMatch(/-----BEGIN [A-Z ]*PRIVATE KEY-----/);
  });
});
