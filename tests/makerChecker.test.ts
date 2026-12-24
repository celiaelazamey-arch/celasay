import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildCheckerPrompts,
  buildMakerCheckerPayload,
  parseMakerCheckerVerdict,
  reviewWithMakerChecker,
  shouldRunMakerChecker,
  type MakerCheckerClient,
} from '@/lib/makerChecker';
import type { ToolContract } from '@/lib/planVerifier';

/**
 * G2a — بوابة Maker–Checker: مدقق ثانٍ مستقل مغلق الأمان (fail-closed).
 * كل شك (رفض، تشويه، مهلة، غياب، اختلاف بصمة) ⟵ حظر بصفر تنفيذ.
 */

const contract = (over: Partial<ToolContract> = {}): ToolContract => ({
  name: 'some_tool',
  permission: 'READ_ONLY',
  requiredParams: [],
  ...over,
});

function approveChecker(): MakerCheckerClient {
  return vi.fn(async ({ fingerprint }: { fingerprint: string }) =>
    JSON.stringify({ decision: 'approve', fingerprint })
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('shouldRunMakerChecker — محفّز العقد الواحد', () => {
  it('MUTATION_CRITICAL أو requiresApproval ⟵ البوابة تعمل؛ READ_ONLY/WRITE_SAFE بلا علم ⟵ لا تعمل', () => {
    expect(shouldRunMakerChecker(contract({ permission: 'MUTATION_CRITICAL' }))).toBe(true);
    expect(shouldRunMakerChecker(contract({ requiresApproval: true }))).toBe(true);
    expect(shouldRunMakerChecker(contract({ permission: 'READ_ONLY' }))).toBe(false);
    expect(shouldRunMakerChecker(contract({ permission: 'WRITE_SAFE' }))).toBe(false);
    expect(shouldRunMakerChecker(contract({ permission: 'WRITE_SAFE', requiresApproval: true }))).toBe(true);
  });

  it('الإطفاء الصريح الوحيد enabled:false؛ undefined يبقى مفعّلًا (fail-closed افتراضيًا)', () => {
    const critical = contract({ permission: 'MUTATION_CRITICAL' });
    expect(shouldRunMakerChecker(critical, true)).toBe(true);
    expect(shouldRunMakerChecker(critical, undefined)).toBe(true);
    expect(shouldRunMakerChecker(critical, false)).toBe(false);
  });

  it('عقد غائب ⟵ لا بوابة (أداة مجهولة يعالجها المحرك بمساره الخاص)', () => {
    expect(shouldRunMakerChecker(undefined)).toBe(false);
  });
});

describe('buildMakerCheckerPayload — بصمة حتمية مربوطة بالحمولة', () => {
  it('ترتيب المفاتيح لا يغيّر البصمة؛ تغيّر أي معامل يغيّرها', () => {
    const a = buildMakerCheckerPayload({
      toolName: 't',
      args: { x: 1, y: { b: 2, a: 1 } },
      permission: 'MUTATION_CRITICAL',
    });
    const b = buildMakerCheckerPayload({
      toolName: 't',
      args: { y: { a: 1, b: 2 }, x: 1 },
      permission: 'MUTATION_CRITICAL',
    });
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.payloadJson).toBe(b.payloadJson);

    const c = buildMakerCheckerPayload({
      toolName: 't',
      args: { x: 2, y: { b: 2, a: 1 } },
      permission: 'MUTATION_CRITICAL',
    });
    expect(c.fingerprint).not.toBe(a.fingerprint);
  });

  it('سياق بصمة الخطة جزء من البصمة (ربط التنفيذ بخطة معتمدة)', () => {
    const base = { toolName: 't', args: {}, permission: 'MUTATION_CRITICAL' as const };
    const without = buildMakerCheckerPayload(base);
    const withPlan = buildMakerCheckerPayload({ ...base, planFingerprint: 'abc123' });
    expect(withPlan.fingerprint).not.toBe(without.fingerprint);
    expect(without.payloadJson).toContain('"planFingerprint":null');
  });
});

describe('parseMakerCheckerVerdict — صرامة العقد', () => {
  it('يقبل JSON نقيًا وأسوار ```، ويرفض كل ما عداه', () => {
    const good = { decision: 'approve', fingerprint: 'fp1' };
    expect(parseMakerCheckerVerdict(JSON.stringify(good))).toEqual(good);
    expect(parseMakerCheckerVerdict('```json\n' + JSON.stringify(good) + '\n```')).toEqual(good);
    expect(parseMakerCheckerVerdict(good)).toEqual(good);

    for (const bad of [
      'not json at all',
      '{"decision":"maybe","fingerprint":"fp1"}',
      '{"decision":"approve"}',
      '{"decision":"approve","fingerprint":42}',
      '{"decision":"approve","fingerprint":""}',
      '[{"decision":"approve","fingerprint":"fp1"}]',
      42,
      null,
      undefined,
    ]) {
      expect(parseMakerCheckerVerdict(bad), String(bad)).toBeNull();
    }
  });
});

describe('reviewWithMakerChecker — الأحكام', () => {
  const base = {
    toolName: 'deploy_something',
    args: { target: 'prod', dryRun: false },
    permission: 'MUTATION_CRITICAL' as const,
  };

  it('موافقة ببصمة مطابقة ⟵ مسموح، والمدقق يتلقى الحمولة والبصمة نفسها', async () => {
    const checker = approveChecker();
    const fp = buildMakerCheckerPayload(base).fingerprint;
    const result = await reviewWithMakerChecker({ ...base, checker });
    expect(result).toEqual({ allowed: true, fingerprint: fp });
    expect(checker).toHaveBeenCalledTimes(1);
    const arg = (checker as ReturnType<typeof vi.fn>).mock.calls[0][0] as {
      payloadJson: string;
      fingerprint: string;
      system: string;
      user: string;
    };
    expect(arg.fingerprint).toBe(fp);
    expect(arg.payloadJson).toContain('"tool":"deploy_something"');
    expect(arg.system).toContain('independent checker');
  });

  it('رفض المدقق ⟵ محظور checker-rejected مع تسجيل رمزه المقنّن', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const checker: MakerCheckerClient = async ({ fingerprint }) =>
      JSON.stringify({ decision: 'reject', fingerprint, reasonCode: 'unsafe_target' });
    const result = await reviewWithMakerChecker({ ...base, checker });
    expect(result.allowed).toBe(false);
    expect(result).toMatchObject({ reason: 'checker-rejected' });
    expect(logSpy).toHaveBeenCalledTimes(1);
    const line = JSON.parse(String(logSpy.mock.calls[0][0])) as Record<string, unknown>;
    expect(line.event).toBe('maker_checker.blocked');
    expect(line.outcome).toBe('checker-rejected');
    expect(line.code).toBe('unsafe_target');
    expect(line.tool).toBe('deploy_something');
  });

  it('رمز سبب غير مقنّن يُسقَط من السجل (لا تسريب نصوص المدقق)', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const checker: MakerCheckerClient = async ({ fingerprint }) =>
      JSON.stringify({
        decision: 'reject',
        fingerprint,
        reasonCode: 'verboze explanation with SECRET and spaces',
      });
    const result = await reviewWithMakerChecker({ ...base, checker });
    expect(result).toMatchObject({ allowed: false, reason: 'checker-rejected' });
    const line = String(logSpy.mock.calls[0]![0]);
    expect(line).not.toContain('SECRET');
    expect(JSON.parse(line)).not.toHaveProperty('code');
  });

  it('موافقة ببصمة خاطئة ⟵ fingerprint-mismatch (لا ثقة بحكم عن حمولة أخرى)', async () => {
    const checker: MakerCheckerClient = async () =>
      JSON.stringify({ decision: 'approve', fingerprint: 'deadbeef'.repeat(8) });
    const result = await reviewWithMakerChecker({ ...base, checker });
    expect(result).toMatchObject({ allowed: false, reason: 'fingerprint-mismatch' });
  });

  it('حتى الرفض ببصمة خاطئة يُصنَّف mismatch (الحكم غير موثوق أصلًا)', async () => {
    const checker: MakerCheckerClient = async () =>
      JSON.stringify({ decision: 'reject', fingerprint: 'nope' });
    const result = await reviewWithMakerChecker({ ...base, checker });
    expect(result).toMatchObject({ allowed: false, reason: 'fingerprint-mismatch' });
  });

  it('مخرجات مشوهة بكل أشكالها ⟵ checker-malformed', async () => {
    const malformed: MakerCheckerClient[] = [
      async () => 'sure, go ahead!',
      async () => '{"decision":"approve"}',
      async () => '{"decision":"maybe","fingerprint":"x"}',
      async () => null,
      async () => 42,
      async () => ({ decision: 'approve' }),
    ];
    for (const checker of malformed) {
      const result = await reviewWithMakerChecker({ ...base, checker });
      expect(result.allowed, JSON.stringify(result)).toBe(false);
      expect(result).toMatchObject({ reason: 'checker-malformed' });
    }
  });

  it('استثناء المدقق ⟵ checker-unavailable', async () => {
    const checker: MakerCheckerClient = async () => {
      throw new Error('connection refused');
    };
    const result = await reviewWithMakerChecker({ ...base, checker });
    expect(result).toMatchObject({ allowed: false, reason: 'checker-unavailable' });
  });

  it('مدقق لا يجيب أبدًا ⟵ checker-timeout خلال المهلة', async () => {
    const checker: MakerCheckerClient = () => new Promise(() => undefined);
    const started = Date.now();
    const result = await reviewWithMakerChecker({ ...base, checker, timeoutMs: 40 });
    expect(result).toMatchObject({ allowed: false, reason: 'checker-timeout' });
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('مدقق يحترم الإشارة لكنه بطيء ⟵ checker-timeout أيضًا', async () => {
    const checker: MakerCheckerClient = ({ signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      });
    const result = await reviewWithMakerChecker({ ...base, checker, timeoutMs: 40 });
    expect(result).toMatchObject({ allowed: false, reason: 'checker-timeout' });
  });

  it('إشارة متصلة مُلغاة مسبقًا ⟵ حظر فوري بلا استدعاء المدقق', async () => {
    const checker = approveChecker();
    const controller = new AbortController();
    controller.abort();
    const result = await reviewWithMakerChecker({
      ...base,
      checker,
      signal: controller.signal,
    });
    expect(result).toMatchObject({ allowed: false, reason: 'checker-unavailable' });
    expect(checker).not.toHaveBeenCalled();
  });

  it('معاملات دائرية لا تُقنَّن ⟵ payload-unserializable بلا استدعاء', async () => {
    const checker = approveChecker();
    const circular: Record<string, unknown> = { a: 1 };
    circular.self = circular;
    const result = await reviewWithMakerChecker({
      toolName: 't',
      args: circular,
      permission: 'MUTATION_CRITICAL',
      checker,
    });
    expect(result).toMatchObject({ allowed: false, reason: 'payload-unserializable' });
    expect(checker).not.toHaveBeenCalled();
  });

  it('سجل الحظر لا يحمل محتوى المعاملات أبدًا (سرٌّ مزروع لا يظهر)', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const checker: MakerCheckerClient = async () => {
      throw new Error('down');
    };
    await reviewWithMakerChecker({
      toolName: 't',
      args: { token: 'SUPER-SECRET-VALUE-1234' },
      permission: 'MUTATION_CRITICAL',
      checker,
    });
    const line = String(logSpy.mock.calls[0]![0]);
    expect(line).not.toContain('SUPER-SECRET-VALUE-1234');
    expect(JSON.parse(line).event).toBe('maker_checker.blocked');
  });
});

describe('buildCheckerPrompts', () => {
  it('الموجه يفرض JSON وحده ويُمرّر البصمة والحمولة للمستخدم', () => {
    const { system, user } = buildCheckerPrompts('{"tool":"t"}', 'abc123');
    expect(system).toContain('ONLY one JSON object');
    expect(user).toContain('Fingerprint: abc123');
    expect(user).toContain('{"tool":"t"}');
  });
});
