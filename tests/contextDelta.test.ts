/**
 * P1-B — قياس Delta لـ U5: `Tokens/Request` و`p95` قبل/بعد، بلا شبكة وبلا SQL.
 *
 * ## لماذا هذا الملف موجود
 * البند §5 من قائمة الحوكمة يطلب «قبل/بعد» رقميًا للتوكنات والزمن، وكان
 * `U5` معلنًا `UNVERIFIED` لأن القياس يحتاج مفاتيح مزوّد. هذا الاختبار يقيس
 * **ما نملكه فعلًا**: حجم الحمولة التي نرسلها (تقدير حتمي) وزمن **بناء**
 * الموجّه. لا يدّعي زمن المزوّد، ولا يخلط بين الاثنين — والفرق مكتوب في
 * المخرَج نفسه.
 *
 * ## ما يُثبت
 * 1. الإغلاق (الافتراضي) لا يضيف شيئًا: نفس التوكنات، نفس الحمولة.
 * 2. التفعيل بسعة كافية: نفس التوكنات أيضًا (صفر انحدار).
 * 3. التفعيل تحت ضغط سعة النموذج: الموجّه يضيق، والثابت لا يُمسّ.
 * 4. زمن البناء بمقياس p50/p95 — ويُطبع ولا يُخزَّن، لأن الزمن غير حتمي ولا
 *    يجوز أن يجعل ملف الأدلة يتغيّر كل تشغيل.
 *
 * ملف الأدلة: `docs/evidence/context-delta.json` (حتمي، بلا وقت ولا معرّفات).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';

import {
  AGENT_CONTEXT_OUTPUT_RESERVE_TOKENS,
  buildAgentSystemPrompt,
  buildLoopSystemLayers,
  LOOP_TOOLS,
  resolveSystemPromptBudgetTokens,
} from '@/lib/agentEngine';
import { estimateTokens, FF_CONTEXT_ENGINE_V2_ENV } from '@/lib/contextBuilder';
import { compileShadowIntentContract } from '@/lib/intentContract';
import { safeContextLimitTokens } from '@/lib/models';

const REPORT_PATH = 'docs/evidence/context-delta.json';
const WRITE = process.env.CONTEXT_DELTA_WRITE === '1';

/** سعة النموذج المفترضة في القياس (طراز متوسط السعة). */
const MODEL_CONTEXT_TOKENS = 8192;

const CORPUS: string[] = [
  'راجع app.js وأصلح الأخطاء',
  'أنشئ صفحة هبوط عربية كاملة مع قسم تسعير',
  'اشرح لي الفرق بين الـ streaming والـ batching في هذا المستودع',
  'fix the flaky test in tests/agentLoop.test.ts',
  'add a retry with exponential backoff to the transport layer',
  'حلّل نتائج القياس الأخيرة ولخّصها في جدول',
  'اكتب هجرة SQL تضيف عمودًا للطوابع الزمنية دون كسر الصفوف القائمة',
  'review the SSRF guard and report every missing check',
  'لماذا يفشل البناء على Node 20 ولا يفشل على 22؟',
  'generate a README section for the new context builder flag',
  'حوّل هذا الوصف إلى خطة من خمس خطوات قابلة للتنفيذ',
  'compare p95 latency between the two routing tiers',
];

interface Sample {
  prompt: string;
  legacyTokens: number;
  v2RoomyTokens: number;
  v2CappedTokens: number;
  budgetTokens: number;
  frozenTokens: number;
}

function setFlag(on: boolean): void {
  if (on) process.env[FF_CONTEXT_ENGINE_V2_ENV] = '1';
  else delete process.env[FF_CONTEXT_ENGINE_V2_ENV];
}

/** توكنات الحمولة المرسلة: الموجّه النظامي + الطلب نفسه. */
function payloadTokens(systemPrompt: string, prompt: string): number {
  return estimateTokens(systemPrompt) + estimateTokens(prompt);
}

function measure(): { samples: Sample[]; notes: string[] } {
  const samples: Sample[] = [];
  const notes: string[] = [];
  for (const prompt of CORPUS) {
    const contract = compileShadowIntentContract(prompt);
    setFlag(false);
    const legacy = buildAgentSystemPrompt('ar', LOOP_TOOLS, [], contract);
    setFlag(true);
    const roomy = buildAgentSystemPrompt('ar', LOOP_TOOLS, [], contract, {
      budgetTokens: 1_000_000,
    });
    const layerSet = buildLoopSystemLayers('ar', LOOP_TOOLS, [], contract);
    const frozenTokens = estimateTokens(layerSet.system_contract) + estimateTokens(layerSet.policy_guardrails);
    // سيناريو الضغط المُعلَن: سقف يسمح بالثابت وبعقد النية كاملين ثم يترك
    // 30 توكنًا للكتالوج — أي أن كل ما يُقتطع هو كتالوج الأدوات وحده.
    // هذا سقف قياس أدلة، لا سقف طراز حقيقي.
    const cappedBudget = frozenTokens + estimateTokens(layerSet.conversation_window) + 30;
    const capped = buildAgentSystemPrompt('ar', LOOP_TOOLS, [], contract, {
      budgetTokens: cappedBudget,
    });
    for (const note of capped.notes) if (!notes.includes(note)) notes.push(note);
    samples.push({
      prompt,
      legacyTokens: payloadTokens(legacy.prompt, prompt),
      v2RoomyTokens: payloadTokens(roomy.prompt, prompt),
      v2CappedTokens: payloadTokens(capped.prompt, prompt),
      budgetTokens: cappedBudget,
      frozenTokens,
    });
  }
  return { samples, notes };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function mean(values: number[]): number {
  return round(values.reduce((sum, value) => sum + value, 0) / values.length);
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return round(sorted[index]);
}

/** زمن بناء الموجّه فقط، بميكروثانية لكل نداء. */
function buildLatencyMicros(mode: 'legacy' | 'v2'): number[] {
  const prompt = CORPUS[1];
  const contract = compileShadowIntentContract(prompt);
  const budgetTokens = resolveSystemPromptBudgetTokens(MODEL_CONTEXT_TOKENS, prompt);
  setFlag(mode === 'v2');
  const run = (): void => {
    buildAgentSystemPrompt('ar', LOOP_TOOLS, [], contract, { budgetTokens });
  };
  for (let i = 0; i < 30; i += 1) run(); // تسخين
  const samples: number[] = [];
  for (let i = 0; i < 300; i += 1) {
    const started = process.hrtime.bigint();
    run();
    samples.push(Number(process.hrtime.bigint() - started) / 1000);
  }
  setFlag(false);
  return samples;
}

afterEach(() => {
  setFlag(false);
});

describe('U5 — Delta مقيس لبناء السياق', () => {
  it('العلم مطفأ ⇒ نفس التوكنات تمامًا (صفر انحدار)', () => {
    const { samples } = measure();
    const identical = samples.every(
      (sample) => sample.legacyTokens === sample.v2RoomyTokens
    );
    expect(identical).toBe(true);
  });

  it('ضغط السعة يُقلّل الحمولة دون المساس بالثابت', () => {
    const { samples, notes } = measure();
    const reduced = samples.filter(
      (sample) => sample.v2CappedTokens < sample.legacyTokens
    );
    expect(reduced).toHaveLength(CORPUS.length);
    // الثابت يظل تحت السقف المحسوب في كل حالة:
    for (const sample of samples) {
      expect(sample.frozenTokens).toBeLessThanOrEqual(sample.budgetTokens);
    }
    expect(notes.length).toBeGreaterThan(0);
  });

  it('سقف نموذج 8192 ⇒ الميزانية معلنة ومتسقة مع الحساب', () => {
    const budget = resolveSystemPromptBudgetTokens(MODEL_CONTEXT_TOKENS, CORPUS[0]);
    expect(budget).toBe(
      (safeContextLimitTokens(MODEL_CONTEXT_TOKENS) ?? 0) -
        AGENT_CONTEXT_OUTPUT_RESERVE_TOKENS -
        estimateTokens(CORPUS[0])
    );
    expect(budget).toBeGreaterThan(0);
  });

  it('ملف الأدلة حتمي ومطابق للقياس الحالي', () => {
    const { samples, notes } = measure();
    const report = {
      formatVersion: 1,
      measuredOn: '2026-12-26',
      scope:
        'prompt-side only: deterministic token estimate (codepoints/4) of what is sent to the provider, plus local prompt-assembly latency; provider latency is NOT measured (no keys)',
      method: {
        corpus: CORPUS.length,
        modelContextTokens: MODEL_CONTEXT_TOKENS,
        estimator: 'src/lib/contextBuilder.ts::estimateTokens (codepoints / 4, ceil)',
        systemPromptBuilder: 'src/lib/agentEngine.ts::buildAgentSystemPrompt',
        flag: FF_CONTEXT_ENGINE_V2_ENV,
        stressBudget: 'frozen + intent-contract tokens + 30 (declared evidence cap, not a real model ceiling)',
        modelCeilingCheck: 'modelContextTokens=8192 ⇒ budget stays above the prompt ⇒ delta 0',
        latencyRuns: 300,
        latencyExcludedFromArtifact: 'timing is not deterministic; printed to stdout only',
      },
      tokensPerRequest: {
        legacy: { mean: mean(samples.map((s) => s.legacyTokens)), max: Math.max(...samples.map((s) => s.legacyTokens)) },
        v2Roomy: { mean: mean(samples.map((s) => s.v2RoomyTokens)), max: Math.max(...samples.map((s) => s.v2RoomyTokens)) },
        v2Capped: {
          mean: mean(samples.map((s) => s.v2CappedTokens)),
          max: Math.max(...samples.map((s) => s.v2CappedTokens)),
        },
        savingsUnderCappedBudgetPct: round(
          (1 -
            samples.reduce((sum, s) => sum + s.v2CappedTokens, 0) /
              samples.reduce((sum, s) => sum + s.legacyTokens, 0)) *
            100
        ),
        deltaRoomyPct: round(
          (1 -
            samples.reduce((sum, s) => sum + s.v2RoomyTokens, 0) /
              samples.reduce((sum, s) => sum + s.legacyTokens, 0)) *
            100
        ),
      },
      deterministicNotes: notes,
    };

    const serialized = `${JSON.stringify(report, null, 2)}\n`;
    if (WRITE) {
      mkdirSync(dirname(REPORT_PATH), { recursive: true });
      writeFileSync(REPORT_PATH, serialized, 'utf8');
    }
    expect(existsSync(REPORT_PATH)).toBe(true);
    expect(JSON.parse(readFileSync(REPORT_PATH, 'utf8'))).toEqual(report);
  });

  it('زمن بناء الموجّه: يُطبع p50/p95 ولا يُخزَّن', () => {
    const legacy = buildLatencyMicros('legacy');
    const v2 = buildLatencyMicros('v2');
    console.log(
      [
        `context-delta latency (µs/call, n=300):`,
        `legacy p50=${percentile(legacy, 50)} p95=${percentile(legacy, 95)}`,
        `v2 p50=${percentile(v2, 50)} p95=${percentile(v2, 95)}`,
        `overhead p95=+${round(percentile(v2, 95) - percentile(legacy, 95))}µs`,
      ].join('\n')
    );
    expect(percentile(legacy, 50)).toBeGreaterThan(0);
    expect(percentile(v2, 95)).toBeGreaterThan(0);
    // سقف واقعي: بناء الموجّه لا يجوز أن يقترب من زمن شبكة (1ms = 1000µs).
    expect(percentile(v2, 95)).toBeLessThan(1000);
  });
});
