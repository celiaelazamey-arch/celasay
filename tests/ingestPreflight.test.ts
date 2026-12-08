import { describe, expect, it } from 'vitest';

import { parseHost, planIngest, probeTls, hasBinary } from '../tools/ingestPreflight.mjs';

type Step = { id: string; label: string; possible: boolean; blockedBy: string | null };

/**
 * الفحص القبلي لـP0: يفصل ثلاثة أهداف مستقلة كان توحيدها يخفي نصف الحقيقة.
 *
 * الدرس الذي وُلدت منه الأداة: في محاولتين اكتُشف الحجب وانعدام `ffmpeg`
 * **بعد** بدء العمل، فأُنتج «فشل» بدل «تعذّر القياس» ووُعد بقدرة غير موجودة.
 */

const ALL = { reachable: true, ytDlp: true, ffmpeg: true, whisper: true, ocr: true };

describe('parseHost', () => {
  it('يستخرج المضيف من رابط صحيح', () => {
    expect(parseHost('https://youtu.be/H4J-NUOQ2xc')).toBe('youtu.be');
  });
  it('لا يخمّن معرّفاً عارياً', () => {
    expect(parseHost('H4J-NUOQ2xc')).toBeNull();
  });
  it('يرفض غير http(s)', () => {
    expect(parseHost('ftp://example.com/x')).toBeNull();
    expect(parseHost('javascript:alert(1)')).toBeNull();
  });
  it('لا يرمي على نص غير صالح', () => {
    expect(parseHost('')).toBeNull();
    expect(parseHost('%%%')).toBeNull();
  });
});

describe('planIngest — قرار صافٍ من قياس صافٍ', () => {
  it('كل شيء متاح ⟵ رمز 0 وكل الخطوات ممكنة', () => {
    const p = planIngest(ALL);
    expect(p.code).toBe(0);
    expect(p.allPossible).toBe(true);
    expect(p.partial).toBe(false);
    expect(p.steps.every((s: Step) => s.possible)).toBe(true);
  });

  it('شبكة محجوبة ⟵ رمز 2 وكل خطوة معطّلة بسببه', () => {
    const p = planIngest({ ...ALL, reachable: false });
    expect(p.code).toBe(2);
    expect(p.partial).toBe(false);
    for (const s of p.steps as Step[]) expect(s.blockedBy).toContain('unreachable');
  });

  it('الحالة الحرجة: transcript ممكن وframes مستحيلة (لا يُوحَّدا)', () => {
    const p = planIngest({ ...ALL, ffmpeg: false, ocr: false });
    expect(p.code).toBe(2);
    expect(p.partial).toBe(true);
    const byId = Object.fromEntries(p.steps.map((s: Step) => [s.id, s])) as Record<string, Step>;
    expect(byId.download.possible).toBe(true);
    expect(byId.transcript.possible).toBe(true);
    expect(byId.frames.possible).toBe(false);
    expect(byId.frames.blockedBy).toContain('ffmpeg');
  });

  it('ffmpeg موجود و OCR غائب ⟵ frames ما زالت مستحيلة', () => {
    const p = planIngest({ ...ALL, ocr: false });
    const frames = p.steps.find((s: Step) => s.id === 'frames') as Step;
    expect(frames.possible).toBe(false);
    expect(frames.blockedBy).toContain('tesseract');
  });

  it('بلا yt-dlp لا شيء ممكن — ولا ادّعاء بأن الشبكة كافية', () => {
    const p = planIngest({ ...ALL, ytDlp: false });
    expect(p.code).toBe(2);
    expect(p.steps.every((s: Step) => !s.possible)).toBe(true);
  });
});

describe('probeTls — قياس الشبكة لا افتراضها', () => {
  it('مضيف غير موجود ⟵ غير قابل للوصول مع سبب مسمّى', async () => {
    const r = await probeTls('definitely-not-a-real-host.invalid', 3000);
    expect(r.reachable).toBe(false);
    expect(r.reason).toMatch(/dns-failure|tls-closed/);
  }, 20000);
});

describe('hasBinary — الوجود الفعلي لا الاسم', () => {
  it('sh موجود', () => expect(hasBinary('sh')).toBe(true));
  it('اسم مختلق غير موجود', () => expect(hasBinary('definitely-not-a-binary-xyz')).toBe(false));
});
