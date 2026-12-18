import { describe, expect, it } from 'vitest';
import { EventEmitter } from 'node:events';
import type tls from 'node:tls';

import { parseHost, planIngest, probeTls, hasBinary } from '../tools/ingestPreflight.mjs';

type Step = { id: string; label: string; possible: boolean; blockedBy: string | null };

type FakeSocket = EventEmitter & { destroyed: boolean; destroy: () => void };
type ConnectLike = typeof tls.connect;

/**
 * مقبس وهمي حتمي: يسمح بإثبات كل فرع من فروع `probeTls` بلا شبكة.
 * النسخة السابقة كانت تضرب DNS حقيقيًا، فسقطت في الحاوية بـ`timeout`
 * بدل `dns-failure` — الاختبار كان يقيس البيئة لا الكود.
 */
function fakeSocket(): FakeSocket {
  const socket = new EventEmitter() as FakeSocket;
  socket.destroyed = false;
  socket.destroy = () => {
    socket.destroyed = true;
  };
  return socket;
}

function injecting(behave: (socket: FakeSocket, onConnect: () => void) => void) {
  const calls: { options: Record<string, unknown>; onConnect: () => void }[] = [];
  const connect = ((options: Record<string, unknown>, onConnect?: () => void) => {
    const ready = onConnect ?? (() => {});
    calls.push({ options, onConnect: ready });
    const socket = fakeSocket();
    behave(socket, ready);
    return socket;
  }) as unknown as ConnectLike;
  return { connect, calls };
}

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

describe('probeTls — قياس الشبكة بلا افتراض الشبكة', () => {
  it('يربط المنفذ 443 باسم المضيف نفسه (SNI) ويحترم المهلة', async () => {
    const { connect, calls } = injecting((_socket, onConnect) => {
      queueMicrotask(onConnect);
    });
    const r = await probeTls('youtu.be', 1234, connect);
    expect(r).toEqual({ reachable: true, reason: 'tls-ok' });
    expect(calls).toHaveLength(1);
    expect(calls[0].options).toMatchObject({
      host: 'youtu.be',
      port: 443,
      servername: 'youtu.be',
      timeout: 1234,
    });
  });

  it('مصافحة ناجحة ⟵ reachable مع إغلاق المقبس', async () => {
    let socket!: FakeSocket;
    const { connect } = injecting((s, onConnect) => {
      socket = s;
      queueMicrotask(onConnect);
    });
    const r = await probeTls('example.com', 100, connect);
    expect(r).toEqual({ reachable: true, reason: 'tls-ok' });
    expect(socket.destroyed).toBe(true);
  });

  it('فشل DNS ⟵ dns-failure مسمّى (لا timeout)', async () => {
    const { connect } = injecting((socket) => {
      queueMicrotask(() => {
        socket.emit('error', Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }));
      });
    });
    const r = await probeTls('definitely-not-a-real-host.invalid', 3000, connect);
    expect(r).toEqual({ reachable: false, reason: 'dns-failure' });
  });

  it('مصافحة مقطوعة ⟵ tls-closed برمز الخطأ لا بتخمين', async () => {
    const { connect } = injecting((socket) => {
      queueMicrotask(() => {
        socket.emit('error', Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }));
      });
    });
    const r = await probeTls('example.com', 100, connect);
    expect(r).toEqual({ reachable: false, reason: 'tls-closed:ECONNRESET' });
  });

  it('خطأ بلا رمز ⟵ اسم الخطأ بدل سلسلة فارغة', async () => {
    const { connect } = injecting((socket) => {
      queueMicrotask(() => socket.emit('error', new TypeError('boom')));
    });
    const r = await probeTls('example.com', 100, connect);
    expect(r).toEqual({ reachable: false, reason: 'tls-closed:TypeError' });
  });

  it('مهلة ⟵ timeout مع إغلاق المقبس', async () => {
    let socket!: FakeSocket;
    const { connect } = injecting((s) => {
      socket = s;
      queueMicrotask(() => s.emit('timeout'));
    });
    const r = await probeTls('example.com', 100, connect);
    expect(r).toEqual({ reachable: false, reason: 'timeout' });
    expect(socket.destroyed).toBe(true);
  });

  it('حدثان متتاليان لا يغيّران النتيجة (settled مرة واحدة)', async () => {
    const { connect } = injecting((socket, onConnect) => {
      queueMicrotask(() => {
        socket.emit('timeout');
        socket.emit('error', Object.assign(new Error('late'), { code: 'ECONNRESET' }));
        onConnect();
      });
    });
    const r = await probeTls('example.com', 100, connect);
    expect(r).toEqual({ reachable: false, reason: 'timeout' });
  });
});

describe('hasBinary — الوجود الفعلي لا الاسم', () => {
  it('sh موجود', () => expect(hasBinary('sh')).toBe(true));
  it('اسم مختلق غير موجود', () => expect(hasBinary('definitely-not-a-binary-xyz')).toBe(false));
});
