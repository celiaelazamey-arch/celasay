import { describe, expect, it } from 'vitest';
import {
  collectCommits,
  exitCodeFor,
  formatReport,
  inspectCommitObject,
  parseIdentity,
  splitCommitObject,
  summarizeCommits,
} from '../tools/commitSignatureAudit.mjs';

/**
 * حارس قياس التوقيع (2026-12-26).
 *
 * المسألة: بند «كل الالتزامات موقّعة» في قائمة الحوكمة كان يُقاس بالعين،
 * و`git log --format=%G?` يسقط في بيئة بلا `gpg`. القياس الحتمي هو ترويسة
 * `gpgsig` داخل كائن الالتزام — وقياسٌ لا يُختبر يحتمل أن يكون قياسًا كاذبًا
 * (يعدّ كل شيء موقّعًا، أو لا يعدّ شيئًا). فهذه الاختبارات تثبت الحالتين:
 * التوقيع يُكتشف، وغيابه لا يُقرأ توقيعًا.
 */

const UNSIGNED = [
  'tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  'parent 1111111111111111111111111111111111111111',
  'author Celia <celia@example.com> 1700000000 +0200',
  'committer Agent <agent@example.com> 1700000001 +0200',
  '',
  'إصلاح حاجز الحصة',
  '',
  'جسم الرسالة',
].join('\n');

const SIGNED_PGP = [
  'tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  'author Celia <celia@example.com> 1700000000 +0200',
  'committer Celia <celia@example.com> 1700000000 +0200',
  'gpgsig -----BEGIN PGP SIGNATURE-----',
  ' ',
  ' iQEzBAABCAAdFiEE0000000000000000000000000000000000000000',
  ' =abcd',
  ' -----END PGP SIGNATURE-----',
  '',
  'التزام موقّع',
].join('\n');

const SIGNED_SSH = [
  'tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  'author Celia <celia@example.com> 1700000000 +0200',
  'committer Celia <celia@example.com> 1700000000 +0200',
  'gpgsig-sha256 -----BEGIN SSH SIGNATURE-----',
  ' U1NIU0lHAAAAAQAAADMAAAALc3NoLWVkMjU1MTkAAAAgAAAAAA==',
  ' -----END SSH SIGNATURE-----',
  '',
  'التزام موقّع بمفتاح SSH',
].join('\n');

const MERGE_SIGNED = [
  'tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  'parent 2222222222222222222222222222222222222222',
  'parent 3333333333333333333333333333333333333333',
  'author Celia <celia@example.com> 1700000000 +0200',
  'committer GitHub <noreply@github.com> 1700000002 +0000',
  'gpgsig -----BEGIN PGP SIGNATURE-----',
  ' ',
  ' wsFcBAABCAAQBQJrL5B3CRC1aQ7uu5UhlAAAZ4sQAH0pSNsfRvg22K0tPAkJPhbi',
  ' -----END PGP SIGNATURE-----',
  '',
  'Merge pull request #316 from celiaelazamey-arch/arena/x',
].join('\n');

const MERGE_UNSIGNED = [
  'tree 4b825dc642cb6eb9a060e54bf8d69288fbee4904',
  'parent 2222222222222222222222222222222222222222',
  'parent 3333333333333333333333333333333333333333',
  'mergetag object 4444444444444444444444444444444444444444',
  ' type commit',
  ' tag v1.0.0',
  'author Celia <celia@example.com> 1700000000 +0200',
  'committer Celia <celia@example.com> 1700000000 +0200',
  '',
  'دمج بلا توقيع التزام (mergetag ليس توقيعًا)',
].join('\n');

const record = (sha: string, raw: string) => ({ sha, ...inspectCommitObject(raw) });

describe('splitCommitObject — فاصل الترويسات والرسالة', () => {
  it('يجمع أسطر التوقيع المتعددة داخل الترويسة ولا يخلطها بالرسالة', () => {
    const { headers, message } = splitCommitObject(SIGNED_PGP);
    const sig = headers.find((h: { key: string }) => h.key === 'gpgsig');
    expect(sig).toBeDefined();
    if (!sig) throw new Error('gpgsig header must exist in a signed commit');
    expect(sig.continuation).toHaveLength(4);
    expect(sig.continuation[0]).toBe('');
    expect(sig.continuation.at(-1)).toContain('END PGP SIGNATURE');
    expect(message.trim()).toBe('التزام موقّع');
  });

  it('لا يُسقط الترويسات التي تسبق التوقيع', () => {
    const { headers } = splitCommitObject(SIGNED_PGP);
    expect(headers.map((h) => h.key)).toEqual(['tree', 'author', 'committer', 'gpgsig']);
  });
});

describe('inspectCommitObject — كشف التوقيع ونوعه', () => {
  it('يقرأ التزامًا غير موقّع على أنه غير موقّع (لا توقيع وهمي)', () => {
    const info = inspectCommitObject(UNSIGNED);
    expect(info.signed).toBe(false);
    expect(info.signatureKind).toBeNull();
    expect(info.isMerge).toBe(false);
    expect(info.parentCount).toBe(1);
    expect(info.subject).toBe('إصلاح حاجز الحصة');
  });

  it('يكتشف توقيع PGP', () => {
    const info = inspectCommitObject(SIGNED_PGP);
    expect(info.signed).toBe(true);
    expect(info.signatureKind).toBe('pgp');
    expect(info.signatureHeader).toBe('gpgsig');
    expect(info.isMerge).toBe(false);
  });

  it('يكتشف توقيع SSH عبر gpgsig-sha256', () => {
    const info = inspectCommitObject(SIGNED_SSH);
    expect(info.signed).toBe(true);
    expect(info.signatureKind).toBe('ssh');
    expect(info.signatureHeader).toBe('gpgsig-sha256');
  });

  it('يعامل الجسم غير المعروف كتوقيع بنوع unknown لا كغياب توقيع', () => {
    const raw = SIGNED_PGP.replace('-----BEGIN PGP SIGNATURE-----', '-----BEGIN SOMETHING-----');
    const info = inspectCommitObject(raw);
    expect(info.signed).toBe(true);
    expect(info.signatureKind).toBe('unknown');
  });

  it('لا يخلط mergetag في الدمج بتوقيع الالتزام', () => {
    const info = inspectCommitObject(MERGE_UNSIGNED);
    expect(info.signed).toBe(false);
    expect(info.isMerge).toBe(true);
    expect(info.parentCount).toBe(2);
  });
});

describe('parseIdentity', () => {
  it('يفصل الاسم والبريد والزمن', () => {
    expect(parseIdentity('Celia <celia@example.com> 1700000000 +0200')).toEqual({
      name: 'Celia',
      email: 'celia@example.com',
      timestamp: 1700000000,
    });
  });

  it('لا يرمي على قيمة مشوّهة', () => {
    expect(parseIdentity('اسم بلا بريد')).toEqual({ name: 'اسم بلا بريد', email: '', timestamp: null });
    expect(parseIdentity(undefined)).toEqual({ name: '', email: '', timestamp: null });
  });
});

describe('summarizeCommits — الدمج لا يخفي فجوة العمل', () => {
  const commits = [
    record('a'.repeat(40), SIGNED_PGP),
    record('b'.repeat(40), UNSIGNED),
    record('c'.repeat(40), MERGE_SIGNED),
    record('d'.repeat(40), MERGE_UNSIGNED),
  ];

  it('يفصل الدمج عن العمل ويعدّ غير الموقّع من العمل فقط', () => {
    const summary = summarizeCommits(commits);
    expect(summary.total).toBe(4);
    expect(summary.merges).toBe(2);
    expect(summary.mergesSigned).toBe(1);
    expect(summary.work).toBe(2);
    expect(summary.workSigned).toBe(1);
    expect(summary.unsignedWork).toBe(1);
    expect(summary.unsignedShas).toEqual(['b'.repeat(40)]);
  });

  it('يصنّف الأنواع بلا فقدان أي التزام', () => {
    const summary = summarizeCommits(commits);
    expect(summary.kinds).toEqual({ pgp: 2, none: 2 });
    expect(Object.values(summary.kinds).reduce((a, b) => a + b, 0)).toBe(4);
  });

  it('يقبل قائمة فارغة ويعيد أصفارًا', () => {
    expect(summarizeCommits([])).toMatchObject({ total: 0, work: 0, unsignedWork: 0, unsignedShas: [] });
  });
});

describe('exitCodeFor — التقرير لا يُسقط، الإنفاذ يُسقط', () => {
  const withUnsigned = summarizeCommits([record('a'.repeat(40), UNSIGNED)]);
  const allSigned = summarizeCommits([record('a'.repeat(40), SIGNED_PGP), record('c'.repeat(40), MERGE_UNSIGNED)]);

  it('افتراضيًا يخرج 0 حتى مع التزام غير موقّع', () => {
    expect(exitCodeFor(withUnsigned)).toBe(0);
  });

  it('بـ--enforce يخرج 1 عند التزام عمل غير موقّع', () => {
    expect(exitCodeFor(withUnsigned, { enforce: true })).toBe(1);
  });

  it('الدمج غير الموقّع لا يُسقط الإنفاذ (توقيعه ليس ملك المستخدم)', () => {
    expect(exitCodeFor(allSigned, { enforce: true })).toBe(0);
  });
});

describe('formatReport — يطبع الأرقام والأسماء لا الأحكام', () => {
  it('يذكر الوضع والتوصية الإصلاحية عند وجود فجوة', () => {
    const summary = summarizeCommits([record('a'.repeat(40), UNSIGNED)]);
    const text = formatReport(summary, { ref: 'HEAD', enforce: false });
    expect(text).toContain('unsigned-work=1');
    expect(text).toContain('mode=report-only');
    expect(text).toContain('commit.gpgsign true');
    expect(text).toContain('verification');
  });

  it('لا يطبع قسم إصلاح حين لا توجد فجوة', () => {
    const summary = summarizeCommits([record('a'.repeat(40), SIGNED_PGP)]);
    const text = formatReport(summary);
    expect(text).not.toContain('unsigned work commits:');
    expect(text).not.toContain('commit.gpgsign true');
  });
});

describe('collectCommits — تكامل مع المستودع الحقيقي', () => {
  it('يقرأ التزامات HEAD ويعيد سجلًا لكل واحد', () => {
    const commits = collectCommits({ ref: 'HEAD', max: 3 });
    expect(commits.length).toBeGreaterThan(0);
    for (const commit of commits) {
      expect(commit.sha).toMatch(/^[0-9a-f]{40}$/);
      expect(typeof commit.signed).toBe('boolean');
      expect(typeof commit.isMerge).toBe('boolean');
    }
  });
});
