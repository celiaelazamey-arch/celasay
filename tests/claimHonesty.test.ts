import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * Why this guard exists (2026-12-14, `docs/RABBANI-LAWS-CRITIQUE-AR.md` م١):
 * the runtime charter blocks fabricated evidence in agent responses, but the
 * two investor documents carried absolute claims ("100% Verified Production
 * Ready", measured-looking savings) with no marker saying what was measured
 * and what was a product target. An honesty card was added to both files.
 *
 * The guard checks the *card*, not just the file: a claim left in the body
 * without a classification in the card is exactly the drift that matters.
 * It deliberately does not edit, delete, or rewrite either document.
 */
const read = (path: string) => readFileSync(path, 'utf8');
const PITCH = 'docs/PITCH-DECK-2027.md';
const INVESTOR = 'docs/INVESTOR-ONE-PAGER-2027.md';

describe('investor documents carry an honesty card', () => {
  it('both documents declare their type, date and claim authority', () => {
    for (const path of [PITCH, INVESTOR]) {
      const doc = read(path);
      expect(doc, path).toContain('بطاقة صدق');
      expect(doc, path).toContain('2026-12-14');
      expect(doc, path).toContain('مسودة');
      expect(doc, path).toContain('UNMEASURED');
      expect(doc, path).toContain('compliance/README.md');
    }
  });

  it('every absolute claim is classified inside the card, not just present in the body', () => {
    const pitch = read(PITCH);
    const pitchCard = pitch.slice(pitch.indexOf('بطاقة صدق'), pitch.indexOf('## Executive Summary'));
    expect(pitchCard.length).toBeGreaterThan(200);
    for (const claim of [
      '100% Verified Production Ready',
      '54%',
      '65%',
      'Zero data leaks',
      '1,797',
      '630/630',
    ]) {
      expect(pitchCard, `${claim} must be classified in the pitch card`).toContain(claim);
    }
    expect(pitch).not.toContain('Every number in this pitch deck is verified');

    const investor = read(INVESTOR);
    const investorCard = investor.slice(
      investor.indexOf('بطاقة صدق'),
      investor.indexOf('### Executive Snapshot')
    );
    for (const claim of ['100% Provable Rigor', '54%', '65%', '11 Enterprise Connectors', '630/630']) {
      expect(investorCard, `${claim} must be classified in the investor card`).toContain(claim);
    }
  });

  it('README keeps the generated "verified" seal distinct from EXISTS_VERIFIED', () => {
    const readme = read('README.md');
    expect(readme).toContain('EXISTS_VERIFIED');
    expect(readme).toContain('لا يساوي ختم');
    expect(readme).toContain('CELIA-ENGINEERING-LAWS-AR.md');
  });

  // م٨ (2026-12-16): the lesson «a gate that cannot fail» was narrative only.
  // It is now a checklist applied to every new guard — including the ones in
  // tests/liveDocNumbers.test.ts added in the same round.
  it('phase 7 of the critique protocol keeps the five fail-able-gate questions', () => {
    const doc = read('docs/CONSTRUCTIVE-CRITIQUE-PROTOCOL.md');
    for (const question of [
      'هل تستطيع البوابة أن تفشل؟',
      'فشل / لم يُقرأ / نجح',
      'اختبار يفشل قبل الإصلاح',
      'في CI',
      'أمر إعادة التشغيل موثّق',
    ]) {
      expect(doc, `the protocol lost: ${question}`).toContain(question);
    }
  });
});
