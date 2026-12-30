import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { SYSTEM_API_ROUTES, type SystemApiAccess, type SystemHttpMethod } from '@/data/systemArchitecture';

const ROOT = process.cwd();
const API_ROOT = path.join(ROOT, 'src/app/api');
const HTTP_METHODS = new Set<SystemHttpMethod>(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']);
const AUTH_GUARDS = new Set([
  'requireUser',
  'requireAuth',
  'verifyIdentity',
  'checkSupabaseAccessToken',
  'guardWriteRequest',
  // Pilot front guard (src/lib/apiGuard.ts): calls requireUser internally,
  // so a handler wrapped in withApiGuard carries the same guarantee.
  'withApiGuard',
]);
const ADMIN_GUARDS = new Set(['isAdminUser', 'requireAdmin', 'hasAdminRole', 'assertAdmin']);
const CRON_COMPARATORS = new Set(['safeEquals', 'timingSafeEqual']);

interface HandlerSource {
  filePath: string;
  method: SystemHttpMethod;
  body: ts.Block;
  sourceFile: ts.SourceFile;
  localFunctions: Map<string, ts.FunctionLikeDeclaration>;
}

function walkFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const child = path.join(directory, entry.name);
    return entry.isDirectory() ? walkFiles(child) : [child];
  });
}

function routePathForFile(filePath: string): string {
  const relativeDirectory = path.relative(API_ROOT, path.dirname(filePath)).split(path.sep).join('/');
  return `/api/${relativeDirectory === '.' ? '' : `${relativeDirectory}/`}`.replace(/\/$/, '');
}

function isHttpMethod(value: string): value is SystemHttpMethod {
  return HTTP_METHODS.has(value as SystemHttpMethod);
}

function declaredLocalFunctions(sourceFile: ts.SourceFile): Map<string, ts.FunctionLikeDeclaration> {
  const functions = new Map<string, ts.FunctionLikeDeclaration>();
  for (const statement of sourceFile.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name && statement.body) {
      functions.set(statement.name.text, statement);
      continue;
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (
        ts.isIdentifier(declaration.name) &&
        declaration.initializer &&
        (ts.isArrowFunction(declaration.initializer) || ts.isFunctionExpression(declaration.initializer))
      ) {
        functions.set(declaration.name.text, declaration.initializer);
      }
    }
  }
  return functions;
}

function exportedHandlers(filePath: string): HandlerSource[] {
  const source = readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const localFunctions = declaredLocalFunctions(sourceFile);
  const handlers: HandlerSource[] = [];

  function visit(node: ts.Node): void {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name &&
      node.body &&
      isHttpMethod(node.name.text) &&
      (node.modifiers ?? []).some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)
    ) {
      handlers.push({ filePath, method: node.name.text, body: node.body, sourceFile, localFunctions });
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return handlers;
}

function callName(expression: ts.Expression): string | null {
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) return expression.name.text;
  if (ts.isElementAccessExpression(expression) && expression.argumentExpression && ts.isStringLiteral(expression.argumentExpression)) {
    return expression.argumentExpression.text;
  }
  return null;
}

function handlerSignals(handler: HandlerSource): { calls: Set<string>; tokens: Set<string> } {
  const calls = new Set<string>();
  const tokens = new Set<string>();
  const visitedHelpers = new Set<string>();

  function inspect(node: ts.Node): void {
    if (ts.isIdentifier(node)) tokens.add(node.text);
    if (ts.isStringLiteralLike(node)) tokens.add(node.text);
    if (ts.isCallExpression(node)) {
      const name = callName(node.expression);
      if (name) {
        calls.add(name);
        const helper = handler.localFunctions.get(name);
        if (helper && !visitedHelpers.has(name)) {
          visitedHelpers.add(name);
          if (helper.body) inspect(helper.body);
        }
      }
    }
    ts.forEachChild(node, inspect);
  }

  inspect(handler.body);
  return { calls, tokens };
}

function policyForMethod(route: (typeof SYSTEM_API_ROUTES)[number], method: SystemHttpMethod): SystemApiAccess {
  return route.accessByMethod?.[method] ?? route.access;
}

function assertPolicyMatchesHandler(
  policy: SystemApiAccess,
  handler: HandlerSource,
  routePath: string,
  method: SystemHttpMethod
): void {
  const { calls, tokens } = handlerSignals(handler);
  const hasAuth = [...AUTH_GUARDS].some((guard) => calls.has(guard));
  const hasAdmin = [...ADMIN_GUARDS].some((guard) => calls.has(guard));
  const hasCronSecret = [...tokens].some((token) => /^(?:cronSecret|CRON_SECRET|SENTINEL_SECRET)$/.test(token));
  const hasCronComparison = [...CRON_COMPARATORS].some((comparator) => calls.has(comparator));

  switch (policy) {
    case 'signed-in':
      expect(hasAuth, `${method} ${routePath} needs an identity guard in its handler or local guard helper`).toBe(true);
      return;
    case 'signed-in-admin-sensitive':
      expect(hasAuth, `${method} ${routePath} needs a verified user`).toBe(true);
      expect(hasAdmin, `${method} ${routePath} needs an admin/permission guard`).toBe(true);
      return;
    case 'cron-or-signed-in':
      expect(hasAuth, `${method} ${routePath} needs its signed-in fallback`).toBe(true);
      expect(hasCronSecret && hasCronComparison, `${method} ${routePath} needs a compared cron secret`).toBe(true);
      return;
    case 'cron-or-admin':
      expect(hasAuth, `${method} ${routePath} needs its signed-in fallback`).toBe(true);
      expect(hasAdmin, `${method} ${routePath} needs its admin check`).toBe(true);
      expect(hasCronSecret && hasCronComparison, `${method} ${routePath} needs a compared cron secret`).toBe(true);
      return;
    case 'public-health-admin-deep':
      expect(hasAuth && hasAdmin, `${method} ${routePath} must guard the deep health branch`).toBe(true);
      expect(tokens.has('deep'), `${method} ${routePath} must branch on the deep-health option`).toBe(true);
      return;
    case 'capability-link':
      // PCP agent entry: the revocable bearer link IS the credential (a web
      // agent holds no Supabase session). The handler must call the named
      // grant verifier directly — never an anonymous pass-through.
      expect(calls.has('verifyPcpGrant'), `${method} ${routePath} must verify the capability grant by name`).toBe(true);
      expect(hasAuth, `${method} ${routePath} must not silently reuse the session guard`).toBe(false);
      return;
    case 'public-status':
      expect(hasAuth, `${method} ${routePath} is declared public-status but has a signed-in guard`).toBe(false);
      return;
    case 'public-auth-flow': {
      expect(hasAuth, `${method} ${routePath} is an unauthenticated auth-entry flow, not a signed-in route`).toBe(false);
      const expectedCall: Record<string, string> = {
        '/api/auth/callback': 'exchangeCodeForSession',
        '/api/auth/oauth': 'signInWithOAuth',
        '/api/auth/session': 'getUser',
        '/api/auth/signin': 'signInWithPassword',
        '/api/auth/signout': 'signOut',
        '/api/auth/signup': 'signUp',
      };
      const expected = expectedCall[routePath];
      expect(expected, `missing explicit auth-flow policy for ${method} ${routePath}`).toBeTruthy();
      expect(calls.has(expected!), `${method} ${routePath} must invoke ${expected}`).toBe(true);
      return;
    }
  }
}

const actualHandlers = walkFiles(API_ROOT)
  .filter((filePath) => path.basename(filePath) === 'route.ts')
  .flatMap(exportedHandlers)
  .map((handler) => ({ ...handler, path: routePathForFile(handler.filePath) }));

describe('REST access matrix — catalog policy versus route implementation', () => {
  it('assigns exactly one policy to every exported HTTP method and checks its real guard', () => {
    const mappedMethods = new Set<string>();

    for (const route of SYSTEM_API_ROUTES) {
      for (const [method, policy] of Object.entries(route.accessByMethod ?? {})) {
        expect(route.methods, `${method} override on ${route.path} is not an exported method`).toContain(method);
        expect(policy, `${method} override on ${route.path} must name a policy`).toBeTruthy();
      }

      for (const method of route.methods) {
        const key = `${method} ${route.path}`;
        expect(mappedMethods.has(key), `${key} is catalogued more than once`).toBe(false);
        mappedMethods.add(key);
        const handler = actualHandlers.find((candidate) => candidate.path === route.path && candidate.method === method);
        expect(handler, `${key} has no exported route handler`).toBeTruthy();
        assertPolicyMatchesHandler(policyForMethod(route, method), handler!, route.path, method);
      }
    }

    const actualKeys = actualHandlers.map((handler) => `${handler.method} ${handler.path}`).sort();
    expect([...mappedMethods].sort()).toEqual(actualKeys);
  });
});
