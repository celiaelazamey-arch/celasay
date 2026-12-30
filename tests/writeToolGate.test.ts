import { afterEach, describe, expect, it, vi } from 'vitest';

import { runAgentLoop } from '@/lib/agentEngine';
import type { MakerCheckerClient } from '@/lib/makerChecker';
import { contractRequiresApproval } from '@/lib/planVerifier';
import {
  gateWorkspaceWrites,
  isExecToolsEnabled,
  planWorkspaceWrites,
  WORKSPACE_WRITE_CONTRACT,
} from '@/lib/writeToolGate';
import type { ApiSettings, WorkspaceFile } from '@/types/arena';

/**
 * الموجة 3 — بوابة الكتابة المرخّصة: dry-run ساكن ← Maker–Checker مستقل ←
 * بصمة لقطة. فشل أي بوابة = صفر ملفات مطبقة وإعلان صريح.
 */

const approveChecker: MakerCheckerClient = async ({ fingerprint }) =>
  JSON.stringify({ decision: 'approve', fingerprint });
const rejectChecker: MakerCheckerClient = async ({ fingerprint }) =>
  JSON.stringify({ decision: 'reject', fingerprint, reasonCode: 'unsafe-content' });
const throwingChecker: MakerCheckerClient = async () => {
  throw new Error('checker down');
};

describe('عقد أداة الكتابة الأولى', () => {
  it('WRITE_SAFE + موافقة إلزامية + قابل للتراجع + أثر مساحة عمل', () => {
    expect(WORKSPACE_WRITE_CONTRACT.permission).toBe('WRITE_SAFE');
    expect(WORKSPACE_WRITE_CONTRACT.requiresApproval).toBe(true);
    expect(WORKSPACE_WRITE_CONTRACT.reversible).toBe(true);
    expect(WORKSPACE_WRITE_CONTRACT.effect).toBe('write-workspace');
    expect(contractRequiresApproval(WORKSPACE_WRITE_CONTRACT)).toBe(true);
  });

  it('dry-run: كتابات سليمة الشكل تجتاز الفحص التركيبي', () => {
    const dry = planWorkspaceWrites([{ path: 'notes.md', content: '# Hi' }]);
    expect(dry.valid).toBe(true);
    expect(dry.problems).toEqual([]);
    expect(dry.steps[0].toolName).toBe('write_workspace_file');
  });
});

describe('gateWorkspaceWrites — البوابات الثلاث', () => {
  it('موافقة الـChecker ⟵ تطبيق مع بصمة لقطة وحساب مسارات', async () => {
    const outcome = await gateWorkspaceWrites({
      writes: [{ path: 'notes.md', content: '# Welcome' }],
      checker: approveChecker,
      traceId: 'trace-1',
    });
    expect(outcome.allowed).toBe(true);
    expect(outcome.applied).toHaveLength(1);
    expect(outcome.proof.dryRunValid).toBe(true);
    expect(outcome.proof.checkerAllowed).toBe(true);
    expect(outcome.proof.checkerFingerprint).toBeTruthy();
    expect(outcome.proof.snapshotHash).toMatch(/^[a-f0-9]{64}$/);
    expect(outcome.proof.appliedPaths).toEqual(['notes.md']);
    expect(outcome.proof.blockReason).toBeNull();
  });

  it('رفض الـChecker ⟵ حظر كامل: صفر مطبق وسبب معلن', async () => {
    const outcome = await gateWorkspaceWrites({
      writes: [{ path: 'notes.md', content: '# Welcome' }],
      checker: rejectChecker,
      traceId: 'trace-2',
    });
    expect(outcome.allowed).toBe(false);
    expect(outcome.applied).toEqual([]);
    expect(outcome.proof.blockReason).toBe('checker-rejected');
    expect(outcome.proof.snapshotHash).toBe('');
    expect(outcome.proof.blockedPaths).toEqual(['notes.md']);
  });

  it('سقوط الـChecker ⟵ فشل مغلق checker-unavailable', async () => {
    const outcome = await gateWorkspaceWrites({
      writes: [{ path: 'notes.md', content: '# Welcome' }],
      checker: throwingChecker,
      traceId: 'trace-3',
    });
    expect(outcome.allowed).toBe(false);
    expect(outcome.proof.blockReason).toBe('checker-unavailable');
  });

  it('مسار فاسد ⟵ حظر عند التعقيم قبل أي مراجعة', async () => {
    const outcome = await gateWorkspaceWrites({
      writes: [{ path: '', content: 'x' }],
      checker: approveChecker,
      traceId: 'trace-4',
    });
    expect(outcome.allowed).toBe(false);
    expect(outcome.proof.blockReason).toBe('dry-run-invalid');
  });

  it('الـChecker يرى البصمات لا المحتوى الخام', async () => {
    let seenPayload = '';
    const capturing: MakerCheckerClient = async (req) => {
      seenPayload = req.payloadJson;
      return JSON.stringify({ decision: 'approve', fingerprint: req.fingerprint });
    };
    await gateWorkspaceWrites({
      writes: [{ path: 'secret.md', content: 'TOPSECRET-CONTENT-123' }],
      checker: capturing,
      traceId: 'trace-5',
    });
    expect(seenPayload).not.toContain('TOPSECRET-CONTENT-123');
    expect(seenPayload).toContain('contentSha256');
    expect(seenPayload).toContain('secret.md');
  });
});

describe('علم التفعيل', () => {
  it('FF_EXEC_TOOLS=on فقط', () => {
    expect(isExecToolsEnabled({})).toBe(false);
    expect(isExecToolsEnabled({ FF_EXEC_TOOLS: 'on' })).toBe(true);
    expect(isExecToolsEnabled({ FF_EXEC_TOOLS: 'true' })).toBe(false);
  });
});

// ---- تكامل: الحلقة الحقيقية خلف العلم ----

const SETTINGS: ApiSettings = {
  provider: 'openai',
  apiKey: 'user-test-key-loop-fixture',
  baseUrl: '',
  customModel: '',
};

function envelope(payload: unknown): Response {
  return Response.json({ choices: [{ message: { content: JSON.stringify(payload) } }] });
}

function queueFetch(queue: (() => Response)[]) {
  const mock = vi.fn().mockImplementation(() => {
    const next = queue.shift();
    if (!next) throw new Error('unexpected-extra-fetch');
    return Promise.resolve(next());
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

const finalWithFile = {
  action: 'final',
  thinking: 'done',
  content: 'Created the file',
  files: [{ path: 'notes.md', content: '# Welcome\n' }],
  suggestions: [],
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

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('runAgentLoop × بوابة الكتابة (تكامل)', () => {
  it('العلم مفعّل والمدقق يوافق ⟵ الملف يُعتمد مع الإثبات', async () => {
    queueFetch([() => envelope(finalWithFile)]);

    const result = await runAgentLoop('Create a new file notes.md containing a welcome heading', 'en', SETTINGS, [], {
      execToolsEnabled: true,
      makerChecker: approveChecker,
    });

    expect(result).not.toBeNull();
    expect(result!.updatedFiles).toHaveLength(1);
    expect(result!.updatedFiles![0].path).toBe('notes.md');
    expect(result!.writeGate).toBeDefined();
    expect(result!.writeGate!.checkerAllowed).toBe(true);
    expect(result!.writeGate!.snapshotHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result!.terminalOutput!.join('\n')).toContain('exec-tools: 1 workspace write(s) approved');
  });

  it('العلم مفعّل والمدقق يرفض ⟵ updatedFiles مفرّغة والحظر معلن', async () => {
    queueFetch([() => envelope(finalWithFile)]);

    const result = await runAgentLoop('Create a new file notes.md containing a welcome heading', 'en', SETTINGS, [], {
      execToolsEnabled: true,
      makerChecker: rejectChecker,
    });

    expect(result!.updatedFiles).toEqual([]);
    expect(result!.writeGate!.blockReason).toBe('checker-rejected');
    expect(result!.terminalOutput!.join('\n')).toContain('exec-tools: BLOCKED');
    expect(result!.terminalOutput!.join('\n')).toContain('0 files applied');
  });

  it('العلم مطفأ (الافتراضي): الملف يمر كما اليوم بلا بوابة ولا إثبات', async () => {
    queueFetch([() => envelope(finalWithFile)]);

    const result = await runAgentLoop('Create a new file notes.md containing a welcome heading', 'en', SETTINGS, [makeFile('old.md', 'x')], {});

    expect(result!.updatedFiles).toHaveLength(1);
    expect(result!.writeGate).toBeUndefined();
  });
});
